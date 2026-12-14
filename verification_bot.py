"""BINO SIGNAL: Telegram contact and one-time login code for the ORIGINAL MVP database.

This bot intentionally uses app.main's SQLAlchemy models and data/bino.db, not the
separate v44-v46 experiment database. Only a Telegram user's own shared contact
is accepted. The code is valid for ten minutes and stored as a hash.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.main import Base, CitizenPhone, CitizenPhoneCode, CitizenSession, SmsCitizen, SmsCitizenSession, SessionLocal, engine
from app.availability import monitor
import telegram_bot as LEGACY

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / 'runtime'
OFFSET = RUNTIME / 'original_bot_offset.json'
LOCK = RUNTIME / 'original_bot.lock'
CODE_LIFETIME = timedelta(minutes=10)
COOLDOWN = timedelta(seconds=60)
SHARE_CONTACT = '📱 Raqamimni ulash'
GET_CODE = '🔐 Kirish kodini olish'
REFRESH_CODE = 'new_login_code'
PRIVATE_API = 'https://api.telegram.org/bot'

# Only these two commands should be advertised by Telegram's slash-command UI.
# Hidden legacy /link staff pairing is retained for already-deployed staff workflows.
VISIBLE_BOT_COMMANDS = [
    {'command': 'start', 'description': 'Telefon raqamini ulash'},
    {'command': 'code', 'description': 'Saytga kirish kodini olish'},
]


# Telegram stores command scopes and Mini App menu buttons independently.
# Writing only setMyCommands leaves the former blue Web App button untouched.
LANGUAGES = (None, 'uz', 'ru', 'en')


async def sync_bot_commands(client: httpx.AsyncClient):
    """Reset the public commands AND replace a former Web App menu button.

    Do not use {type: default} here: that may fall back to BotFather's old
    Mini App button. {type: commands} explicitly switches back to slash commands.
    """
    for scope in ({'type': 'default'}, {'type': 'all_private_chats'}):
        for lang in LANGUAGES:
            params = {'scope': scope, 'commands': VISIBLE_BOT_COMMANDS}
            if lang:
                params['language_code'] = lang
            await api(client, 'setMyCommands', **params)
    for scope in ({'type': 'all_group_chats'}, {'type': 'all_chat_administrators'}):
        for lang in LANGUAGES:
            params = {'scope': scope}
            if lang:
                params['language_code'] = lang
            await api(client, 'deleteMyCommands', **params)
    # Critical fix for the blue "BINO SIGNAL" Mini App button.
    await api(client, 'setChatMenuButton', menu_button={'type': 'commands'})


async def reset_private_chat_menu(client: httpx.AsyncClient, chat_id: int):
    """Clear an old chat-specific override (higher priority than global menu)."""
    if type(chat_id) is not int or chat_id <= 0:
        return
    await api(client, 'setChatMenuButton', chat_id=chat_id,
              menu_button={'type': 'commands'})
    # Earlier versions might have set /mine,/tasks with chat-specific scopes.
    # Clear language-specific overrides and inherit the new global menu.
    for lang in LANGUAGES:
        params = {'scope': {'type': 'chat', 'chat_id': chat_id}}
        if lang:
            params['language_code'] = lang
        await api(client, 'deleteMyCommands', **params)


async def reset_known_private_chat_menus(client: httpx.AsyncClient, limit: int = 35):
    """Fix saved old private chats on startup; do not alter citizen records."""
    from app.main import StaffTelegramLink
    with SessionLocal() as db:
        citizen_chats = db.scalars(select(CitizenPhone.chat_id).limit(limit)).all()
        staff_chats = db.scalars(select(StaffTelegramLink.chat_id).limit(limit)).all()
    saved = {int(x) for x in [*citizen_chats, *staff_chats]
             if type(x) is int and x > 0}
    done = 0
    for chat_id in list(sorted(saved))[:limit]:
        try:
            await reset_private_chat_menu(client, chat_id)
        except (httpx.HTTPError, OSError, RuntimeError, ValueError):
            # A blocked / deactivated chat must not stop OTP for others.
            continue
        done += 1
    return done



def _utc(dt):
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _phone(raw):
    if not isinstance(raw, str):
        return ''
    value = re.sub(r'[ ()-]', '', raw.strip())
    if value.startswith('998'):
        value = '+' + value
    return value if re.fullmatch(r'\+998\d{9}', value) else ''


def save_contact(user_id: int, chat_id: int, contact: dict) -> str:
    """Retain old v33 function signature and ownership checks."""
    if (type(user_id) is not int or type(chat_id) is not int or chat_id != user_id
            or not isinstance(contact, dict) or type(contact.get('user_id')) is not int
            or contact['user_id'] != user_id):
        return '⚠️ Faqat o‘zingizning Telegram kontaktingizni yuboring.'
    phone = _phone(contact.get('phone_number'))
    if not phone:
        return '⚠️ Telefon raqami +998 bilan boshlanadigan O‘zbekiston raqami bo‘lishi kerak.'
    with SessionLocal() as db:
        owned = db.scalar(select(CitizenPhone).where(CitizenPhone.phone == phone))
        if owned is not None and owned.telegram_id != user_id:
            return '⚠️ Bu telefon boshqa Telegram akkauntiga bog‘langan.'
        row = db.get(CitizenPhone, user_id)
        if row is None:
            db.add(CitizenPhone(telegram_id=user_id, chat_id=chat_id, phone=phone,
                                verified_at=datetime.now(timezone.utc)))
        else:
            row.chat_id = chat_id
            row.phone = phone
            row.verified_at = datetime.now(timezone.utc)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return '⚠️ Telefonni bog‘lashda konflikt yuz berdi.'
    return '✅ Telefon Telegram hisobingizga bog‘landi.'


def is_verified(user_id: int) -> bool:
    if type(user_id) is not int or user_id <= 0:
        return False
    with SessionLocal() as db:
        return db.get(CitizenPhone, user_id) is not None


def issue_code(user_id: int) -> str:
    """Create ONE code with a DB-backed 60s cooldown, replacing the previous code."""
    if type(user_id) is not int or user_id <= 0:
        return '⚠️ Telegram hisobingiz noto‘g‘ri.'
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        if not db.get(CitizenPhone, user_id):
            return '⚠️ Avval /start orqali o‘z kontaktingizni yuboring.'
        old = db.scalar(select(CitizenPhoneCode).where(CitizenPhoneCode.telegram_id == user_id)
                        .order_by(CitizenPhoneCode.expires_at.desc()))
        if old is not None and now < _utc(old.expires_at) - CODE_LIFETIME + COOLDOWN:
            return '⏳ Yangi kodni olishdan oldin 60 soniya o‘tishi kerak.'
        db.execute(delete(CitizenPhoneCode).where(CitizenPhoneCode.telegram_id == user_id))
        code = ''.join(secrets.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(5))
        db.add(CitizenPhoneCode(code_hash=hashlib.sha256(code.encode()).hexdigest(),
                                telegram_id=user_id, expires_at=now + CODE_LIFETIME))
        db.commit()
    return f'🔑 BINO SIGNAL kirish kodi: {code}\n⏱ 10 daqiqa amal qiladi, faqat bir marta ishlaydi. Hech kimga yubormang.'


def _copy_markup(code: str) -> dict:
    return {'inline_keyboard': [
        [{'text': '📋 ' + code, 'copy_text': {'text': code}}],
        [{'text': GET_CODE, 'callback_data': REFRESH_CODE}],
    ]}


async def api(client: httpx.AsyncClient, method: str, **params):
    token = os.getenv('BOT_TOKEN', '').strip()
    if not re.fullmatch(r'\d{4,}:[A-Za-z0-9_-]{25,}', token):
        raise RuntimeError('BOT_TOKEN xato yoki .env sozlanmagan')
    result = await client.post(f'{PRIVATE_API}{token}/{method}', json=params)
    result.raise_for_status()
    value = result.json()
    if not value.get('ok'):
        raise RuntimeError('Telegram Bot API so‘rovi muvaffaqiyatsiz')
    return value['result']


async def _send(client, user_id: int, text: str, markup=None):
    params = {'chat_id': user_id, 'text': text, 'protect_content': True}
    if markup is not None:
        params['reply_markup'] = markup
    await api(client, 'sendMessage', **params)


async def _code(client, user_id: int):
    result = issue_code(user_id)
    match = re.search(r'\b[A-Z0-9]{5}\b', result)
    await _send(client, user_id, result, _copy_markup(match.group()) if match else {'inline_keyboard': []})


async def handle(client, update: dict):
    """Handle a single Telegram update. Reject group chats and forged callbacks."""
    if not isinstance(update, dict):
        return
    callback = update.get('callback_query')
    if isinstance(callback, dict):
        sender = callback.get('from') or {}
        msg = callback.get('message') or {}
        chat = msg.get('chat') or {}
        uid = sender.get('id')
        if (type(uid) is not int or uid <= 0 or chat.get('type') != 'private'
                or chat.get('id') != uid or callback.get('data') != REFRESH_CODE):
            return
        await api(client, 'answerCallbackQuery', callback_query_id=callback.get('id'))
        await _code(client, uid)
        return
    message = update.get('message')
    if not isinstance(message, dict):
        return
    sender = message.get('from') or {}
    chat = message.get('chat') or {}
    uid = sender.get('id')
    if (type(uid) is not int or uid <= 0 or chat.get('type') != 'private'
            or chat.get('id') != uid):
        return
    contact = message.get('contact')
    if contact is not None:
        status = save_contact(uid, uid, contact)
        if status.startswith('✅'):
            await _send(
                client,
                uid,
                status + '\n🔐 Kirish kodini olish uchun pastdagi tugmani bosing.',
                {
                    'keyboard': [
                        [{'text': GET_CODE}]
                    ],
                    'resize_keyboard': True,
                    'is_persistent': True
                }
            )
        else:
            await _send(client, uid, status)
        return
    command = str(message.get('text') or '').strip().split('@', 1)[0]
    # Avoid unnecessary Telegram menu reset requests.
    if command in ('/start', '/help'):
        if is_verified(uid):
            await _send(
                client,
                uid,
                '✅ Telefoningiz tasdiqlangan. Kod olish uchun pastdagi tugmani bosing.',
                {
                    'keyboard': [
                        [{'text': GET_CODE}]
                    ],
                    'resize_keyboard': True,
                    'is_persistent': True
                }
            )
        else:
            await _send(client, uid, 'BINO SIGNAL — Zarafshon. Kirish kodi uchun faqat o‘zingizning Telegram kontaktingizni yuboring.',
                        {'keyboard': [[{'text': SHARE_CONTACT, 'request_contact': True}]],
                         'resize_keyboard': True, 'one_time_keyboard': True})
    elif command in ('/code', GET_CODE):
        await _code(client, uid)
    elif command.startswith('/link '):
        await LEGACY.handle_message(client, message)
    elif command == '/status':
        await _send(client, uid, '✅ Kontakt tasdiqlangan.' if is_verified(uid) else '⚠️ Avval kontaktingizni yuboring.')
    elif command == '/unlink':
        with SessionLocal() as db:
            phone_owner = db.get(CitizenPhone, uid)
            if phone_owner:
                linked = db.scalar(select(SmsCitizen).where(SmsCitizen.phone == phone_owner.phone))
                if linked:
                    db.execute(delete(SmsCitizenSession).where(SmsCitizenSession.citizen_id == linked.id))
            db.execute(delete(CitizenSession).where(CitizenSession.telegram_id == uid))
            db.execute(delete(CitizenPhoneCode).where(CitizenPhoneCode.telegram_id == uid))
            db.execute(delete(CitizenPhone).where(CitizenPhone.telegram_id == uid))
            db.commit()
        await _send(client, uid, '✅ Telegram kontakti uzildi. Sayt sessiyasidan alohida chiqish uchun kabinetdagi chiqish tugmasini bosing.')


def _read_offset():
    try:
        value = json.loads(OFFSET.read_text('utf-8'))
        return value if type(value) is int and value >= 0 else 0
    except (OSError, ValueError):
        return 0


def _save_offset(value: int):
    new = OFFSET.with_suffix('.tmp')
    new.write_text(json.dumps(value), encoding='utf-8')
    new.replace(OFFSET)


def _acquire_instance_lock():
    """Single-instance guard held by the OPERATING SYSTEM, not by a leftover file.

    The old O_EXCL lock file stayed behind after a hard kill (task manager,
    power loss, `docker stop` timeout), and the next start refused to run with
    «eski lock fayli bor». An OS advisory lock is released by the kernel the
    moment the process dies, so a crash can never block the next start while a
    genuinely running second instance is still rejected.
    """
    RUNTIME.mkdir(parents=True, exist_ok=True)
    try:
        # 'r+' (not 'a+'): append mode would ignore seek() and write the PID at
        # the end of the file instead of replacing it.
        handle = os.fdopen(os.open(LOCK, os.O_RDWR | os.O_CREAT, 0o600), 'r+', encoding='utf-8')
    except OSError:
        return None
    try:
        if os.name == 'nt':
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    handle.seek(0)
    handle.truncate()
    handle.write(str(os.getpid()))
    handle.flush()
    try:
        os.fsync(handle.fileno())
    except OSError:
        pass
    return handle


def _release_instance_lock(handle):
    if not handle:
        return
    try:
        if os.name == 'nt':
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass
    try:
        handle.close()
    except OSError:
        pass
    # Keep the lock path and its inode stable after unlock. Unlinking it
    # creates a race: another process can lock the old inode just before the
    # unlink, while a third process creates and locks a new file at this path.
    # The OS lock itself is released on process exit, so cleanup is unnecessary.


def monitor_recipients() -> set[int]:
    from app.main import StaffTelegramLink, Staff
    with SessionLocal() as db:
        return set(db.scalars(select(StaffTelegramLink.chat_id).join(Staff).where(
            Staff.is_active.is_(True), Staff.role == 'admin', StaffTelegramLink.chat_id > 0)))


async def main():
    if not os.getenv('BOT_TOKEN'):
        raise SystemExit('.env faylida BOT_TOKEN ni sozlang.')
    Base.metadata.create_all(engine)
    RUNTIME.mkdir(parents=True, exist_ok=True)
    lock_handle = _acquire_instance_lock()
    if lock_handle is None:
        raise SystemExit('Bot allaqachon ishlayapti: boshqa jarayon lockni ushlab turibdi.')
    offset = _read_offset()
    last_outbox_poll = 0.0
    watcher = None
    if os.getenv('PUBLIC_URL', '').startswith('https://') and os.getenv('BINO_MONITOR', '1') != '0':
        watcher = asyncio.create_task(monitor(monitor_recipients))
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(40, connect=10)) as client:
            print('BINO SIGNAL ORIGINAL DB Telegram boti ishga tushdi.')
            try:
                await sync_bot_commands(client)
                print('Telegram buyruqlari va Mini App menyu tugmasi yangilandi.')
                cleaned = await reset_known_private_chat_menus(client)
                print('Eski shaxsiy chat menyulari tozalandi:', cleaned)
            except (httpx.HTTPError, OSError, RuntimeError, ValueError) as exc:
                # The OTP service must still run if Telegram's menu endpoint is unavailable.
                print('Telegram menyusini yangilashda xato:', type(exc).__name__)
            while True:
                try:
                    updates = await api(client, 'getUpdates', offset=offset, timeout=30,
                                        limit=30, allowed_updates=['message', 'callback_query'])
                    if time.monotonic() - last_outbox_poll > 12:
                        try:
                            await LEGACY.send_pending(client)
                        except Exception as exc:
                            print('Xodim bildirishnomasini yuborishda xato:', type(exc).__name__)
                        last_outbox_poll = time.monotonic()
                    for update in updates:
                        uid = update.get('update_id')
                        if type(uid) is not int:
                            continue
                        try:
                            await handle(client, update)
                        except Exception as exc:
                            print('Bot xabarini qayta ishlashda xato:', type(exc).__name__)
                            await asyncio.sleep(2)
                            break
                        offset = max(offset, uid + 1)
                        _save_offset(offset)
                except (httpx.HTTPError, OSError, RuntimeError, ValueError) as exc:
                    print('Telegramga ulanishda muammo:', type(exc).__name__)
                    await asyncio.sleep(5)
    finally:
        if watcher:
            watcher.cancel()
            await asyncio.gather(watcher, return_exceptions=True)
        _release_instance_lock(lock_handle)


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print('Bot to‘xtatildi.')
