"""HTTPS availability checks independent of the web server and its DB."""
from __future__ import annotations

import asyncio
import os
from collections.abc import Callable
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import httpx


@dataclass
class Availability:
    failures: int = 0
    notified: set[int] = field(default_factory=set)

    async def update(self, healthy: bool, admins: set[int], send: Callable) -> None:
        self.failures = 0 if healthy else self.failures + 1
        self.notified.intersection_update(admins)
        if not healthy and self.failures < 2:
            return
        targets = self.notified.copy() if healthy else admins - self.notified
        for chat in targets:
            try:
                await send(chat, '✅ BINO SIGNAL yana ishlayapti.' if healthy else
                           '⚠️ BINO SIGNAL ketma-ket ikki tekshiruvga javob bermadi. Saytni tekshiring.')
            except (httpx.HTTPError, ValueError, RuntimeError, OSError):
                print('BINO SIGNAL monitor: Telegram delivery failed', flush=True)
                continue
            if healthy:
                self.notified.discard(chat)
            else:
                self.notified.add(chat)


async def check(client: httpx.AsyncClient, url: str) -> bool:
    try:
        response = await asyncio.wait_for(
            client.get(url, headers={'Cache-Control': 'no-cache'}), timeout=10
        )
        return response.status_code == 200 and response.json().get('ok') is True
    except (httpx.HTTPError, ValueError, AttributeError, asyncio.TimeoutError):
        return False


async def monitor(recipients: Callable[[], set[int]]) -> None:
    base = os.environ['PUBLIC_URL'].rstrip('/')
    parsed = urlsplit(base)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.query or parsed.fragment or parsed.path:
        raise ValueError('PUBLIC_URL must be an HTTPS origin')
    token = os.environ['BOT_TOKEN']
    status = Availability()
    admins: set[int] = set()
    async with httpx.AsyncClient(timeout=6, follow_redirects=False) as client:
        async def send(chat: int, message: str) -> None:
            response = await client.post(f'https://api.telegram.org/bot{token}/sendMessage',
                                         json={'chat_id': chat, 'text': message, 'protect_content': True})
            result = response.json()
            if response.status_code != 200 or not isinstance(result, dict) or result.get('ok') is not True:
                raise RuntimeError('Telegram failed')

        while True:
            healthy = await check(client, base + '/healthz')
            try:
                admins = await asyncio.wait_for(asyncio.to_thread(recipients), timeout=8)
            except Exception:
                # Retain the last verified recipients for generic outage notices during a DB outage.
                print('BINO SIGNAL monitor: admin lookup failed', flush=True)
            await status.update(healthy, admins, send)
            await asyncio.sleep(30)


if __name__ == '__main__':
    # Optional independent host, with a dedicated monitoring bot and one private administrator chat.
    chat_id = int(os.environ['MONITOR_ADMIN_CHAT_ID'])
    if chat_id <= 0:
        raise SystemExit('Private chat required')
    asyncio.run(monitor(lambda: {chat_id}))
