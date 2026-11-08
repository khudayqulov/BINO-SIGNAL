"""BINO SIGNAL v46: shared SQLite Telegram-contact confirmation and one-time codes.
No Telegram ID, telephone number or one-time code is persisted in plaintext.
A contact with contact.user_id == message.from.id is *Telegram account contact*,
NOT an independent telecom/SIM ownership guarantee.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time

ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
TTL_SECONDS = 600
COOLDOWN_SECONDS = 60


class VerificationError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def configured() -> bool:
    return (len(os.environ.get('BINO_CODE_SECRET', '').encode('utf8')) >= 32
            and '<' not in os.environ.get('BINO_CODE_SECRET', '')
            and '>' not in os.environ.get('BINO_CODE_SECRET', ''))


def secret() -> bytes:
    if not configured():
        raise VerificationError('Telegram tasdiqlash uchun BINO_CODE_SECRET sozlanmagan', 503)
    return os.environ['BINO_CODE_SECRET'].encode('utf8')


def digest(kind: str, value: str) -> str:
    return hmac.new(secret(), (kind + ':' + value).encode('utf8'), hashlib.sha256).hexdigest()


def normalize_phone(raw: str) -> str:
    # Keep only phone numbers in international format; do not accept arbitrary content.
    if not isinstance(raw, str) or not re.fullmatch(r'\+?[0-9 ()-]{9,26}', raw):
        raise VerificationError('Telefon formati noto‘g‘ri')
    digits = re.sub(r'\D', '', raw)
    if not 9 <= len(digits) <= 15:
        raise VerificationError('Telefon uzunligi noto‘g‘ri')
    return '+' + digits


def clean_code(code: str) -> str:
    if not isinstance(code, str):
        raise VerificationError('Kod noto‘g‘ri')
    raw = code.strip().upper().replace(' ', '').replace('-', '')
    if len(raw) != 12 or any(ch not in ALPHABET for ch in raw):
        raise VerificationError('Kod 12 belgidan iborat bo‘lishi kerak')
    return raw


def initialize(db: sqlite3.Connection):
    db.executescript('''
        CREATE TABLE IF NOT EXISTS telegram_contacts (
            telegram_digest TEXT PRIMARY KEY,
            phone_digest TEXT NOT NULL UNIQUE,
            phone_hint TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            issued_at INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS telegram_codes (
            code_digest TEXT PRIMARY KEY,
            telegram_digest TEXT NOT NULL REFERENCES telegram_contacts(telegram_digest) ON DELETE CASCADE,
            issued_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            consumed_at INTEGER);
        CREATE INDEX IF NOT EXISTS ix_telegram_codes_identity ON telegram_codes(telegram_digest,expires_at);
        CREATE TABLE IF NOT EXISTS telegram_links (
            user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            telegram_digest TEXT NOT NULL UNIQUE REFERENCES telegram_contacts(telegram_digest) ON DELETE CASCADE,
            phone_digest TEXT NOT NULL UNIQUE,
            linked_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS telegram_attempts (
            identity_digest TEXT PRIMARY KEY,
            count INTEGER NOT NULL,
            window_started INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS telegram_issuance (
            id INTEGER PRIMARY KEY,
            telegram_digest TEXT NOT NULL,
            issued_at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS ix_tg_issue_identity ON telegram_issuance(telegram_digest,issued_at);
    ''')
    db.execute('DELETE FROM telegram_codes WHERE expires_at < ? OR consumed_at IS NOT NULL', (int(time.time()) - 86400,))
    db.execute('DELETE FROM telegram_attempts WHERE window_started < ?', (int(time.time()) - 86400,))
    db.execute('DELETE FROM telegram_issuance WHERE issued_at < ?', (int(time.time()) - 86400,))


def require_citizen(user):
    if not user or user['role'] != 'citizen':
        raise VerificationError('Faqat fuqaro hisobi uchun', 403)


def public_status(db, user):
    row = db.execute('''SELECT c.phone_hint,l.linked_at FROM telegram_links l
                        JOIN telegram_contacts c ON c.telegram_digest=l.telegram_digest
                        WHERE l.user_id=?''', (user['id'],)).fetchone()
    return {'verified': bool(row), 'phone_hint': row['phone_hint'] if row else None}


def has_link(db, user_id: int) -> bool:
    return bool(db.execute('SELECT 1 FROM telegram_links WHERE user_id=?', (user_id,)).fetchone())


def save_contact(db, telegram_id: int, phone: str):
    if type(telegram_id) is not int or not 0 < telegram_id < 2**63:
        raise VerificationError('Telegram identifikatori noto‘g‘ri')
    phone = normalize_phone(phone)
    tg_key = digest('tg-id-v46', str(telegram_id))
    phone_key = digest('tg-phone-v46', phone)
    now = int(time.time())
    db.execute('BEGIN IMMEDIATE')
    existing = db.execute('SELECT * FROM telegram_contacts WHERE telegram_digest=?', (tg_key,)).fetchone()
    conflict = db.execute('SELECT telegram_digest FROM telegram_contacts WHERE phone_digest=?', (phone_key,)).fetchone()
    if conflict and conflict['telegram_digest'] != tg_key:
        raise VerificationError('Bu telefon boshqa Telegram hisobiga bog‘langan', 409)
    if existing and existing['phone_digest'] != phone_key and db.execute(
            'SELECT 1 FROM telegram_links WHERE telegram_digest=?', (tg_key,)).fetchone():
        raise VerificationError('Telefonni almashtirishdan oldin saytdan hisobni uzing', 409)
    if existing and existing['phone_digest'] != phone_key:
        db.execute('DELETE FROM telegram_codes WHERE telegram_digest=?', (tg_key,))
    if existing:
        db.execute('UPDATE telegram_contacts SET phone_digest=?,phone_hint=? WHERE telegram_digest=?',
                   (phone_key, '•••' + phone[-4:], tg_key))
    else:
        db.execute('INSERT INTO telegram_contacts(telegram_digest,phone_digest,phone_hint,created_at) VALUES(?,?,?,?)',
                   (tg_key, phone_key, '•••' + phone[-4:], now))
    return tg_key


def issue_code(db, telegram_id: int) -> str:
    if type(telegram_id) is not int or not 0 < telegram_id < 2**63:
        raise VerificationError('Telegram identifikatori noto‘g‘ri')
    tg_key = digest('tg-id-v46', str(telegram_id))
    now = int(time.time())
    db.execute('BEGIN IMMEDIATE')
    contact = db.execute('SELECT * FROM telegram_contacts WHERE telegram_digest=?', (tg_key,)).fetchone()
    if not contact:
        raise VerificationError('Avval o‘z kontaktingizni ulashingiz kerak', 403)
    if now - contact['issued_at'] < COOLDOWN_SECONDS:
        raise VerificationError('Yangi kod uchun birozdan keyin urinib ko‘ring', 429)
    issued = db.execute('SELECT count(*) FROM telegram_issuance WHERE telegram_digest=? AND issued_at>?',
                        (tg_key, now - 3600)).fetchone()[0]
    if issued >= 5:
        raise VerificationError('Bir soatlik kod limiti tugadi', 429)
    code = ''.join(secrets.choice(ALPHABET) for _ in range(12))
    db.execute('DELETE FROM telegram_codes WHERE telegram_digest=?', (tg_key,))
    db.execute('INSERT INTO telegram_codes(code_digest,telegram_digest,issued_at,expires_at) VALUES(?,?,?,?)',
               (digest('code-v46', code), tg_key, now, now + TTL_SECONDS))
    db.execute('UPDATE telegram_contacts SET issued_at=? WHERE telegram_digest=?', (now, tg_key))
    db.execute('INSERT INTO telegram_issuance(telegram_digest,issued_at) VALUES(?,?)', (tg_key, now))
    return code


def _limited(db, identity: str):
    """Database-backed per-IP & per-user throttling (cross-process, no plain IP stored)."""
    key = digest('attempt-v46', identity)
    now = int(time.time())
    row = db.execute('SELECT count,window_started FROM telegram_attempts WHERE identity_digest=?', (key,)).fetchone()
    if row and now - row['window_started'] < 600 and row['count'] >= 12:
        raise VerificationError('Kod kiritish limiti oshdi (10 daqiqa)', 429)
    if not row or now - row['window_started'] >= 600:
        db.execute('INSERT INTO telegram_attempts(identity_digest,count,window_started) VALUES(?,?,?) '
                   'ON CONFLICT(identity_digest) DO UPDATE SET count=excluded.count,window_started=excluded.window_started',
                   (key, 1, now))
    else:
        db.execute('UPDATE telegram_attempts SET count=count+1 WHERE identity_digest=?', (key,))


def consume_code(db, code: str, *, ip: str, user=None) -> int:
    """One-time code: user supplied => link; anonymous => login EXISTING linked citizen only.
    Must be called in a transaction. A failed attempt must be committed for throttling.
    Returns the target user_id for login or link, NOT a session.
    """
    db.execute('BEGIN IMMEDIATE')
    _limited(db, 'ip:' + ip)
    if user:
        require_citizen(user)
        _limited(db, 'user:' + str(user['id']))
    try:code=clean_code(code)
    except VerificationError:return -1
    now = int(time.time())
    row = db.execute('''SELECT c.telegram_digest,t.phone_digest,c.expires_at,c.consumed_at
        FROM telegram_codes c JOIN telegram_contacts t ON t.telegram_digest=c.telegram_digest
        WHERE c.code_digest=?''', (digest('code-v46', code),)).fetchone()
    if not row or row['consumed_at'] is not None or row['expires_at'] <= now:
        return -1  # Commit attempt counters, then caller returns a generic auth error.
    linked = db.execute('SELECT user_id FROM telegram_links WHERE telegram_digest=? OR phone_digest=?',
                        (row['telegram_digest'], row['phone_digest'])).fetchone()
    if user is None:
        if not linked:
            return -2  # Code belongs to unlinked account.
        target = db.execute("SELECT id FROM users WHERE id=? AND role='citizen'",(linked['user_id'],)).fetchone()
        if not target: return -1
        uid = target['id']
    else:
        if has_link(db,user['id']):return -3
        if linked:return -4
        uid = user['id']
        db.execute('INSERT INTO telegram_links(user_id,telegram_digest,phone_digest,linked_at) VALUES(?,?,?,?)',
                   (uid,row['telegram_digest'],row['phone_digest'],now))
    changed = db.execute('UPDATE telegram_codes SET consumed_at=? WHERE code_digest=? AND consumed_at IS NULL AND expires_at>?',
                         (now, digest('code-v46', code), now))
    if changed.rowcount != 1:
        raise VerificationError('Kod allaqachon ishlatilgan', 409)
    return uid


def unlink_site(db, user_id: int):
    db.execute('BEGIN IMMEDIATE')
    row = db.execute('SELECT telegram_digest FROM telegram_links WHERE user_id=?', (user_id,)).fetchone()
    if row:
        db.execute('DELETE FROM telegram_codes WHERE telegram_digest=?', (row['telegram_digest'],))
    db.execute('DELETE FROM telegram_links WHERE user_id=?', (user_id,))


def unlink_bot(db, telegram_id: int):
    tg_key = digest('tg-id-v46', str(telegram_id))
    db.execute('BEGIN IMMEDIATE')
    db.execute('DELETE FROM telegram_contacts WHERE telegram_digest=?',(tg_key,))
    # ON DELETE CASCADE cleans codes and links, but NEVER deletes the user's website account.
