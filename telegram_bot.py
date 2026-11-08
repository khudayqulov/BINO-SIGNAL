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
from datetime import datetime, timezone
from sqlalchemy import select
import httpx
from app.main import (SessionLocal, StaffTelegramCode, StaffTelegramLink,
                      StaffNotification, ProfileReviewAlert, CitizenNotification, CitizenPhone)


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
    with SessionLocal() as db:
        valid = db.get(StaffTelegramCode, digest)
        expires = (valid.expires_at.replace(tzinfo=timezone.utc) if valid and
                   valid.expires_at.tzinfo is None else valid.expires_at if valid else None)
        existing = db.scalar(select(StaffTelegramLink).where(StaffTelegramLink.chat_id == chatid))
        target = db.get(StaffTelegramLink, valid.staff_id) if valid else None
        if not valid or expires <= _now() or existing or target:
            text = '❌ Kod ishlatilgan, eskirgan yoki Telegram avval bog‘langan.'
        else:
            db.add(StaffTelegramLink(staff_id=valid.staff_id, chat_id=chatid))
            db.delete(valid)
            db.commit()
            text = '✅ Xodim kabineti Telegramga bog‘landi.'
    await method(client, 'sendMessage', chat_id=chatid, text=text)


async def send_pending(client, limit=40):
    """Only send already-queued, intentionally minimal text (no private phone)."""
    sent=0
    with SessionLocal() as db:
        for model in (StaffNotification, ProfileReviewAlert, CitizenNotification):
            rows=db.scalars(select(model).where(model.delivered_at.is_(None))
                            .order_by(model.created_at).limit(limit)).all()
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
