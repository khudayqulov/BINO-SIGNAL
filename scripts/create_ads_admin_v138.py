"""Provision a dedicated ADS Center account interactively on a trusted machine.

Use only with the intended DATABASE_URL and after DB schema initialization.
Never put a password in shell history, CLI arguments or Git.
"""
from __future__ import annotations

import getpass
import secrets

from sqlalchemy import select

from app.main import SessionLocal, Staff, hash_password


def main():
    print('BINO SIGNAL ADS CENTER · ads_admin account setup')
    username = input('Yangi reklama admin login: ').strip().casefold()
    if not 3 <= len(username) <= 90 or not all(ch.isascii() and (ch.isalnum() or ch in '_-.') for ch in username):
        raise SystemExit('Login: 3–90 belgi, faqat lotin harfi/raqam/_/./-')
    password = getpass.getpass('Yangi parol (kamida 16 belgi): ')
    confirm = getpass.getpass('Parolni takrorlang: ')
    if len(password) < 16 or len(password) > 128 or password != confirm:
        raise SystemExit('Parol qisqa/uzun yoki mos emas')
    with SessionLocal() as db:
        if db.scalar(select(Staff).where(Staff.username == username)):
            raise SystemExit('Bu login mavjud; akkaunt o‘zgartirilmadi')
        salt = secrets.token_hex(16)
        db.add(Staff(username=username, display_name='Reklama administratori',
                     role='ads_admin', salt=salt,
                     password_hash=hash_password(password, salt),
                     is_active=True, must_change_password=False))
        db.commit()
    print('ADS admin yaratildi. Parol hech qayerga chiqarilmadi.')


if __name__ == '__main__':
    main()
