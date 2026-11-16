"""BINO SIGNAL v141 — read-only release smoke checks for a staging deployment.

No POST/PATCH/DELETE requests; no credentials, user data or response bodies printed.
Run only against a deployment you administer.
"""
from __future__ import annotations

import argparse
import json
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def validate_base(value: str) -> str:
    """Allow HTTPS sites or HTTP loopback. Reject path/query/credential surprises."""
    parsed = urlsplit(value.strip())
    if (parsed.scheme not in ('http', 'https') or not parsed.hostname
            or parsed.username or parsed.password or parsed.query or parsed.fragment
            or parsed.path not in ('', '/')):
        raise ValueError('Manzil https://domain.uz yoki http://127.0.0.1:8000 shaklida bo‘lsin')
    if parsed.scheme == 'http' and parsed.hostname not in ('localhost', '127.0.0.1', '::1'):
        raise ValueError('Tashqi manzil uchun HTTPS shart')
    return value.strip().rstrip('/')


def public_issues_safe(items: object) -> tuple[bool, str]:
    """Conservative structural check; does NOT replace a human privacy review."""
    if not isinstance(items, list):
        return False, 'Javob ro‘yxat emas'
    forbidden = {
        'phone', 'identity', 'tracking_secret', 'tracking_secret_hash',
        'photo_name', 'public_photo_name', 'password', 'password_hash',
        'telegram_id', 'citizen_id', 'public_text_approved_hash',
    }
    for issue in items:
        if not isinstance(issue, dict):
            return False, 'Murojaat obyekt emas'
        if forbidden.intersection(issue):
            return False, 'Murojaatda maxfiy maydon bor'
        if issue.get('lat') is not None or issue.get('lng') is not None:
            return False, 'Aniq koordinatalar ochiq'
        if issue.get('building_id') is not None or issue.get('building') is not None:
            return False, 'Aniq bino ma’lumoti ochiq'
        photo = issue.get('photo_url')
        if photo is not None and (not isinstance(photo, str) or
                                  not photo.startswith('/public-photos/')):
            return False, 'Surat tasdiqlangan ommaviy yo‘ldan berilmagan'
    if not items:
        return True, 'Ro‘yxat bo‘sh; real tasdiqlangan murojaat bilan alohida sinov shart'
    return True, 'Maydonlar tuzilmasida oshkorlik topilmadi; matnlarni inson ko‘rib chiqishi shart'


def fetch_status(base: str, path: str, timeout: float) -> tuple[int | None, dict, object | None]:
    req = Request(base + path, headers={'Accept': 'application/json',
                                         'User-Agent': 'BINO-SIGNAL-ReadOnly-Release-Probe/141'},
                  method='GET')
    try:
        response = urlopen(req, timeout=timeout)
    except HTTPError as err:
        response = err  # 401/403/404 are expected for private routes.
    except (URLError, TimeoutError, OSError):
        return None, {}, None
    try:
        with response:
            status = response.status
            headers = {k.lower(): v for k, v in response.headers.items()}
            # Limit read size; never print remote body or private details.
            raw = response.read(250_001)
            if len(raw) > 250_000:
                return status, headers, None
            if 'json' in headers.get('content-type', ''):
                try:
                    return status, headers, json.loads(raw)
                except (UnicodeError, ValueError):
                    return status, headers, None
            return status, headers, None
    except (OSError, TimeoutError):
        return None, {}, None


def inspect(base: str, timeout: float = 5.0) -> list[dict]:
    checks = []
    def record(name: str, ok: bool, message: str, warning: bool = False):
        checks.append({'name': name, 'result': 'WARN' if warning else ('PASS' if ok else 'FAIL'),
                       'detail': message})

    endpoints = [
        ('Bosh sahifa', '/', {200}),
        ('DB health', '/healthz', {200}),
        ('API health', '/api/health', {200}),
        ('Ommaviy murojaatlar', '/api/issues', {200}),
        ('Fuqarolar reklamalari', '/reklamalar', {200}),
        ('Reklama API', '/api/ads/public/list', {200}),
        ('Staff me tokensiz', '/api/staff/me', {401, 403}),
        ('Staff issues tokensiz', '/api/staff/issues', {401, 403}),
        ('ADS admin tokensiz', '/api/ads/admin/dashboard', {401, 403}),
        ('Citizen dashboard tokensiz', '/api/citizen/dashboard', {401, 403}),
        ('API docs yopiq', '/docs', {404}),
        ('OpenAPI yopiq', '/openapi.json', {404}),
        ('Original fotosurat yopiq', '/photos/not-a-photo.jpg', {404}),
    ]
    captured = {}
    for title, path, allowed in endpoints:
        status, headers, payload = fetch_status(base, path, timeout)
        captured[path] = (status, headers, payload)
        record(title, status in allowed, 'HTTP ' + str(status) if status is not None
               else 'Ulanish amalga oshmadi')
    home = captured['/'][1]
    record('MIME himoyasi', home.get('x-content-type-options') == 'nosniff',
           'X-Content-Type-Options')
    record('CSP himoyasi', bool(home.get('content-security-policy')),
           'Content-Security-Policy')
    if base.startswith('https://'):
        record('HTTPS HSTS', bool(home.get('strict-transport-security')),
               'Strict-Transport-Security')
    issues = captured['/api/issues'][2]
    if captured['/api/issues'][0] == 200:
        ok, info = public_issues_safe(issues)
        record('Ommaviy ma’lumotlar tuzilmasi', ok, info,
               warning=ok and isinstance(issues, list) and not issues)
    ads = captured['/api/ads/public/list'][2]
    if captured['/api/ads/public/list'][0] == 200:
        ok = isinstance(ads, dict) and isinstance(ads.get('items'), list)
        if ok:
            for item in ads['items']:
                if not isinstance(item, dict) or any(k in item for k in (
                        'contact_phone', 'phone', 'target_url', 'identity', 'price_som')):
                    ok = False
                    break
        record('Reklama API maxfiyligi', ok,
               'Biznes kontakti va maxfiy redirect manzili ommaga chiqmasligi kerak')
    return checks


def main() -> int:
    parser = argparse.ArgumentParser(description='Read-only BINO SIGNAL staging readiness probe')
    parser.add_argument('--base-url', required=True, help='HTTPS sinov domeni yoki localhost')
    parser.add_argument('--timeout', type=float, default=5.0)
    parser.add_argument('--json', action='store_true', help='Natijani JSON formatida chiqarish')
    args = parser.parse_args()
    try:
        base = validate_base(args.base_url)
        if not (0 < args.timeout <= 20):
            raise ValueError('Timeout 0-20 soniya orasida bo‘lishi kerak')
    except ValueError as error:
        parser.error(str(error))
    checks = inspect(base, args.timeout)
    if args.json:
        print(json.dumps({'target': base, 'checks': checks}, ensure_ascii=False, indent=2))
    else:
        print('BINO SIGNAL — V141 READ-ONLY STAGING PROBE')
        for item in checks:
            print('[{result}] {name}: {detail}'.format(**item))
    if any(c['result'] == 'FAIL' for c in checks):
        print('NO-GO: ayrim tekshiruvlar muvaffaqiyatsiz.', file=sys.stderr)
        return 1
    print('HTTP checks PASS/WARN. Bu production ruxsatnomasi emas.', file=sys.stderr)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
