"""Compatibility helper for BINO SIGNAL legacy staff notification outbox.

This module does NOT poll Telegram or offer the deprecated v26 multi-role Mini App.
The running OTP bot calls send_pending periodically so assignments and admin
profile reviews continue to reach already-linked staff chats. An unadvertised
/link command is retained for one-time staff chat pairing, using a code created
only by an authenticated staff member on the website.
"""
from __future__ import annotations
import hashlib
import os
from datetime import datetime, timezone, timedelta
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
import httpx
from app.main import (SessionLocal, StaffTelegramCode, StaffTelegramLink,
                      StaffNotification, ProfileReviewAlert, CitizenNotification, CitizenPhone, Staff, SecurityAlert)


def _now():
    return datetime.now(timezone.utc)


async def method(client, name: str, **params):
    token = os.getenv('BOT_TOKEN', '')
    if not token:
        raise RuntimeError('BOT_TOKEN sozlanmagan')
    if client is None:
        async with httpx.AsyncClient(timeout=15) as active:
            return await method(active, name, **params)
    result = await client.post(f'https://api.telegram.org/bot{token}/{name}', json=params)
    result.raise_for_status()
    data = result.json()
    if not data.get('ok'):
        raise RuntimeError('Telegram API xatoligi')
    return data.get('result')


async def handle_message(client, message: dict):
    chat = message.get('chat') or {}
    chatid = chat.get('id')
    if chat.get('type') != 'private' or type(chatid) is not int or chatid <= 0:
        return
    txt = str(message.get('text') or '').strip()
    if not txt.startswith('/link '):
        return
    code = txt[6:].strip()
    if not 8 <= len(code) <= 80:
        await method(client, 'sendMessage', chat_id=chatid, text='❌ Kod noto‘g‘ri.')
        return
    digest = hashlib.sha256(code.encode()).hexdigest()
    invalid = '❌ Kod ishlatilgan, eskirgan yoki Telegram avval bog‘langan.'
    with SessionLocal() as db:
        existing = db.scalar(select(StaffTelegramLink).where(StaffTelegramLink.chat_id == chatid))
        if existing:
            text = invalid
        else:
            # DELETE ... RETURNING atomically consumes the single-use pairing
            # code. Two concurrent chats cannot both claim it on PostgreSQL.
            staff_id = db.execute(
                delete(StaffTelegramCode)
                .where(StaffTelegramCode.code_hash == digest,
                       StaffTelegramCode.expires_at > _now())
                .returning(StaffTelegramCode.staff_id)
            ).scalar_one_or_none()
            if staff_id is None:
                db.rollback()
                text = invalid
            elif db.get(StaffTelegramLink, staff_id):
                # Do not burn the code if the staff account was already linked.
                db.rollback()
                text = invalid
            else:
                db.add(StaffTelegramLink(staff_id=staff_id, chat_id=chatid))
                try:
                    db.commit()
                except IntegrityError:
                    # Another pairing may have won a unique-link race.
                    db.rollback()
                    text = invalid
                else:
                    text = '✅ Xodim kabineti Telegramga bog‘landi.'
    await method(client, 'sendMessage', chat_id=chatid, text=text)


async def send_pending(client, limit=40):
    """Only send already-queued, intentionally minimal text (no private phone)."""
    sent=0
    with SessionLocal() as db:
        for model in (SecurityAlert, StaffNotification, ProfileReviewAlert, CitizenNotification):
            pending = select(model).where(model.delivered_at.is_(None))
            if model is SecurityAlert:
                pending = pending.join(Staff).join(StaffTelegramLink, StaffTelegramLink.staff_id == Staff.id).where(
                    Staff.is_active.is_(True), Staff.role == 'admin', StaffTelegramLink.chat_id > 0,
                    model.attempt_count < 5, model.created_at > _now() - timedelta(hours=1))
            rows = db.scalars(pending.order_by(model.created_at).limit(limit)).all()
            for item in rows:
                if model is CitizenNotification:
                    owner=db.get(CitizenPhone, item.telegram_id)
                    chatid=owner.chat_id if owner else None
                else:
                    link=db.get(StaffTelegramLink, item.staff_id)
                    chatid=link.chat_id if link else None
                if not chatid:
                    continue
                try:
                    await method(client,'sendMessage',chat_id=chatid,text=item.text,
                                 protect_content=True)
                except (httpx.HTTPError, OSError, RuntimeError, ValueError):
                    item.attempt_count=(item.attempt_count or 0)+1
                else:
                    item.delivered_at=_now()
                    sent+=1
                db.commit()
    return sent
