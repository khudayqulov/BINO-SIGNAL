"""Repair the LOCAL v138 ADS Center demo account without touching AWS/production.

Run from repository root, with APP_ENV=development and the exact demo DATABASE_URL.
Passwords are read via getpass, never accepted as CLI arguments or printed.
"""
from __future__ import annotations

import getpass
import hashlib
import hmac
import os
import secrets

from sqlalchemy import delete, inspect, select

# Strictly pin this maintenance command to the dedicated local demo DB.
_ALLOWED_DATABASE = 'sqlite:///./data/ads_v138_demo.sqlite'
if os.getenv('APP_ENV') != 'development' or os.getenv('DATABASE_URL') != _ALLOWED_DATABASE:
    raise SystemExit(
        'Xavfsizlik: faqat LOCAL demo uchun. '
        'APP_ENV=development va '
        'DATABASE_URL=sqlite:///./data/ads_v138_demo.sqlite kerak.'
    )

from app.main import (  # noqa: E402
    SessionLocal, Staff, StaffToken, engine, hash_password,
)


def main():
    print('BINO SIGNAL v138 · ADS CENTER demo akkauntini tuzatish')
    print('DB: faqat local data/ads_v138_demo.sqlite')
    if not inspect(engine).has_table('staff'):
        raise SystemExit(
            'Demo bazada staff jadvali yo‘q. Avval lokal Uvicorn serverini '
            'shu DATABASE_URL bilan bir marta ishga tushiring.'
        )
    username = input('Reklama admin login [admin_ads]: ').strip().casefold() or 'admin_ads'
    if not 3 <= len(username) <= 90 or not all(
        c.isascii() and (c.isalnum() or c in '_-.') for c in username
    ):
        raise SystemExit('Login formati noto‘g‘ri.')

    with SessionLocal() as db:
        existing = db.scalar(select(Staff).where(Staff.username == username))
        if existing and existing.role != 'ads_admin':
            raise SystemExit(
                'Bu login boshqa rolga tegishli. Uning huquqi o‘zgartirilmadi.'
            )
        print('Holat:', 'Mavjud ADS admin — paroli yangilanadi' if existing
              else 'ADS admin mavjud emas — yangi akkaunt yaratiladi')

    password = getpass.getpass('Yangi parol (kamida 16 belgi): ')
    repeated = getpass.getpass('Parolni qaytadan yozing: ')
    if len(password) < 16 or len(password) > 128 or password != repeated:
        raise SystemExit('Parollar mos kelmadi yoki uzunligi 16–128 belgidan tashqarida.')
    salt = secrets.token_hex(16)
    hashed = hash_password(password, salt)
    with SessionLocal.begin() as db:
        staff = db.scalar(select(Staff).where(Staff.username == username))
        if staff and staff.role != 'ads_admin':
            raise SystemExit('Rol mos emas; o‘zgartirish bekor qilindi.')
        if staff:
            staff.salt = salt
            staff.password_hash = hashed
            staff.is_active = True
            staff.must_change_password = False
            db.execute(delete(StaffToken).where(StaffToken.staff_id == staff.id))
        else:
            staff = Staff(
                username=username, display_name='Reklama administratori',
                role='ads_admin', salt=salt, password_hash=hashed,
                is_active=True, must_change_password=False,
            )
            db.add(staff)
            db.flush()
        staff_id = staff.id
    with SessionLocal() as db:
        current = db.get(Staff, staff_id)
        verified = (
            current is not None and current.role == 'ads_admin'
            and current.is_active and not current.must_change_password
            and hmac.compare_digest(
                hash_password(password, current.salt), current.password_hash
            )
        )
        if not verified:
            raise SystemExit('Tekshiruv muvaffaqiyatsiz: akkauntni ko‘rib chiqing.')
    # A local in-process HTTP call verifies the REAL FastAPI login path,
    # using the same demo database; it never calls the live AWS server.
    from fastapi.testclient import TestClient
    with TestClient(__import__('app.main', fromlist=['app']).app) as client:
        result = client.post(
            '/api/ads/admin/login',
            json={'username': username, 'password': password},
        )
        if result.status_code != 200:
            raise SystemExit(
                f'FAIL: lokal login API HTTP {result.status_code}. '
                'Parolni brauzerda qayta-qayta sinamang.'
            )
        body = result.json()
        if body.get('role') != 'ads_admin' or not body.get('token'):
            raise SystemExit('FAIL: reklama admin sessiyasi noto‘g‘ri.')
        # The diagnostic token should not remain valid after the check.
        response = client.post(
            '/api/ads/admin/logout',
            headers={'X-Bino-Ads-Token': body['token']},
        )
        if response.status_code != 200:
            raise SystemExit('FAIL: demo sessiyani yakunlab bo‘lmadi.')
    print('PASS: FastAPI login endpoint HTTP 200, ads_admin role; test sessiya yopildi.')
    print('PASS: akkaunt demo bazada yaratildi/yangi parol tasdiqlandi.')
    print('Login:', username)
    print('Parol ko‘rsatilmaydi. Lokal Uvicorn serverini qayta ishga tushiring.')


if __name__ == '__main__':
    main()
