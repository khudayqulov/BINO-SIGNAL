"""Deliver queued opt-in BINO SIGNAL local advertisement Web Push notifications.

Run from repo root with configured DATABASE_URL and WebPush VAPID environment.
Intended for a SINGLE periodic service/timer, not on every web request.
Example (staging): python -m scripts.deliver_ads_push_v139
"""
from __future__ import annotations

import os
import sys

from app.main import SessionLocal, _bino_ads_public_v139


def main():
    names = ('WEBPUSH_VAPID_PRIVATE_KEY',
             'WEBPUSH_VAPID_PUBLIC_KEY',
             'WEBPUSH_VAPID_SUBJECT')
    if not all(os.getenv(name) for name in names):
        print('ADS PUSH: VAPID sozlanmagan. Xabar yuborilmadi.')
        return 2
    with SessionLocal() as db:
        sent = _bino_ads_public_v139['process_pending'](db, batch=30)
    print(f'ADS PUSH: {sent} ta push xizmat tomonidan qabul qilindi.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
