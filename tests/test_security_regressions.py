"""Security regression checks using a throwaway SQLite database.

Only synthetic accounts/records are used. Never connects to the real AWS DB.
Run in the project root: python -m pytest -q tests
"""
from __future__ import annotations

import hashlib
import os
import re
import secrets
import tempfile
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from starlette.requests import Request

# Set an isolated DB BEFORE importing the app and configuring its SQLAlchemy engine.
# Do not inherit DATABASE_URL from AWS/.env or the CI runner.
_TEST_ROOT = Path(tempfile.mkdtemp(prefix='bino-security-tests-'))
os.environ['DATABASE_URL'] = 'sqlite:///' + str(_TEST_ROOT / 'test.sqlite')
os.environ['APP_ENV'] = 'development'
os.environ['REQUIRE_VERIFIED_PHONE'] = '1'
os.environ['ADMIN_USERNAME'] = 'security-test-admin'
os.environ['ADMIN_PASSWORD'] = 'RandomSyntheticAdminSecret_4567'
os.environ['WORKER_USERNAME'] = 'security-test-worker'
os.environ['WORKER_PASSWORD'] = 'RandomSyntheticWorkerSecret_4567'
os.environ.pop('TRUSTED_PROXY_IPS', None)

from app import main as m  # noqa: E402


@pytest.fixture(scope='module')
def client():
    with TestClient(m.app) as c:
        yield c


@pytest.fixture(scope='module')
def tokens(client):
    def login(username, password):
        result = client.post('/api/staff/login', json={'username': username, 'password': password})
        assert result.status_code == 200, result.text
        return {'X-Bino-Staff-Token': result.json()['token']}
    return {
        'admin': login('security-test-admin', 'RandomSyntheticAdminSecret_4567'),
        'worker': login('security-test-worker', 'RandomSyntheticWorkerSecret_4567'),
    }


@pytest.fixture(scope='module')
def pending_issue(client):
    # Real user text is intentionally absent from these synthetic test records.
    with m.SessionLocal() as db:
        issue = m.Issue(
            code='BINO-TEST-' + secrets.token_hex(4).upper(),
            title='Private resident issue', category='lights',
            description='PRIVATE NOT FOR PUBLIC', address='SECRET ADDRESS',
            lat=41.56, lng=64.20, phone='+998901111111',
            identity='citizen:1234567', tracking_secret_hash='0' * 64,
            moderation_status='PENDING', status='RESOLVED',
            public_title='Safe public heading',
            public_description='A test-only infrastructure notice',
            public_area='Zarafshon',
            public_photo_name='a' * 32 + '.jpg',
        )
        db.add(issue)
        db.commit()
        return issue.id


def test_https_header_like_browser_protection(client):
    response = client.get('/healthz')
    assert response.status_code == 200
    assert response.headers['x-content-type-options'] == 'nosniff'
    assert response.headers['x-frame-options'] == 'SAMEORIGIN'
    assert 'default-src' in response.headers['content-security-policy']


def test_csrf_rejects_cross_site_browser_writes(client):
    form = {'username': 'does-not-exist', 'password': 'does-not-exist'}
    assert client.post('/api/staff/login', json=form,
                       headers={'Origin': 'https://evil.example'}).status_code == 403
    assert client.post('/api/staff/login', json=form,
                       headers={'Sec-Fetch-Site': 'cross-site'}).status_code == 403
    # A different *scheme* is not the same origin, even if the host matches.
    assert client.post('/api/staff/login', json=form,
                       headers={'Origin': 'https://testserver'}).status_code == 403
    # Same-origin request reaches the login handler and fails for bad credentials.
    assert client.post('/api/staff/login', json=form,
                       headers={'Origin': 'http://testserver'}).status_code == 401


def test_staging_origin_check_requires_public_https(monkeypatch):
    # TLS termination at Nginx can make the internal request's scheme http.
    req = Request({'type': 'http', 'method': 'POST', 'path': '/api/staff/login',
                   'scheme': 'http', 'server': ('testserver', 80),
                   'client': ('127.0.0.1', 1000),
                   'headers': [(b'host', b'bino-signal.duckdns.org')]})
    monkeypatch.setenv('APP_ENV', 'staging')
    monkeypatch.setenv('PUBLIC_URL', 'https://bino-signal.duckdns.org')
    assert m.allowed_write_origin(req, 'https://bino-signal.duckdns.org')
    assert not m.allowed_write_origin(req, 'http://bino-signal.duckdns.org')
    assert not m.allowed_write_origin(req, 'https://evil.example')
    assert not m.allowed_write_origin(req, 'https://bino-signal.duckdns.org.evil.example')
    assert not m.allowed_write_origin(req, 'https://bino-signal.duckdns.org/private')
    assert not m.allowed_write_origin(req, 'null')


def test_private_api_needs_staff_token(client):
    assert client.get('/api/staff/issues').status_code == 401
    assert client.get('/api/staff/me').status_code == 401


def test_citizen_directory_is_admin_only_and_paginated(client, tokens):
    path = '/api/staff/admin/citizens'
    start = datetime(2090, 1, 1, tzinfo=UTC)
    with m.SessionLocal() as db:
        db.add_all([
            m.SmsCitizen(
                full_name=f'Synthetic citizen {i}', phone=f'+998000005{i:03}',
                created_at=start + timedelta(minutes=i),
            )
            for i in range(51)
        ])
        db.commit()

    assert client.get(path).status_code == 401
    blocked = client.get(path, headers=tokens['worker'])
    assert blocked.status_code == 403
    assert 'Synthetic citizen' not in blocked.text and '+998000005' not in blocked.text

    first = client.get(path, headers=tokens['admin'])
    assert first.status_code == 200
    assert first.headers['cache-control'] == 'no-store'
    payload = first.json()
    assert len(payload['items']) == 50 and payload['has_more'] is True
    assert payload['items'][0] == {
        'full_name': 'Synthetic citizen 50',
        'phone': '+998000005050',
        'created_at': (start + timedelta(minutes=50)).isoformat(),
    }
    second = client.get(path, params={'page': 2}, headers=tokens['admin'])
    assert second.status_code == 200
    assert second.json()['items'][0]['full_name'] == 'Synthetic citizen 0'


def test_staff_and_ads_login_remain_separated(client):
    """An ADS account must remain blocked from staff login and ADS routes removed."""
    username = 'security-test-ads-role'
    password = 'SyntheticAdsOnlyPassword_84726'
    salt = secrets.token_hex(16)
    with m.SessionLocal() as db:
        ads = m.Staff(
            username=username, display_name='Synthetic Ads Role',
            salt=salt, password_hash=m.hash_password(password, salt),
            role='ads_admin', is_active=True, must_change_password=False)
        db.add(ads)
        db.commit()

    credentials = {'username': username, 'password': password}
    staff_login = client.post('/api/staff/login', json=credentials)
    assert staff_login.status_code == 401
    assert 'token' not in staff_login.json()

    assert client.post('/api/ads/admin/login', json=credentials).status_code == 404
    assert client.get('/reklamalar').status_code == 404
    assert client.get('/ads-admin').status_code == 404
    assert client.get('/api/ads/public/list').status_code == 404


def test_pending_issue_and_photo_not_public(client, pending_issue):
    response = client.get('/api/issues')
    assert response.status_code == 200
    assert response.json() == []
    assert client.get(f'/api/issues/{pending_issue}').status_code == 404
    assert client.get('/public-photos/' + 'a' * 32 + '.jpg').status_code == 404
    assert client.get('/photos/' + 'a' * 32 + '.jpg').status_code == 404
    assert client.get(f'/api/my/issues/{pending_issue}/photo').status_code in (401, 404)


def test_worker_cannot_publish_or_see_draft(client, tokens, pending_issue):
    assert client.patch(f'/api/staff/issues/{pending_issue}/moderation',
                        headers=tokens['worker'], json={'status': 'PUBLISHED'}).status_code == 403
    assert client.get(f'/api/staff/issues/{pending_issue}/public-draft',
                      headers=tokens['worker']).status_code == 403
    assert client.get(f'/api/staff/issues/{pending_issue}/public-photo-draft',
                      headers=tokens['worker']).status_code == 403
    assert client.get(f'/api/staff/issues/{pending_issue}/publication-preflight',
                      headers=tokens['worker']).status_code == 403


def test_admin_publication_remains_locked(client, tokens, pending_issue):
    result = client.patch(f'/api/staff/issues/{pending_issue}/moderation',
                          headers=tokens['admin'], json={'status': 'PUBLISHED'})
    assert result.status_code == 409
    with m.SessionLocal() as db:
        assert db.get(m.Issue, pending_issue).moderation_status == 'PENDING'


def test_private_text_not_exposed_in_safe_serializer(client, pending_issue):
    with m.SessionLocal() as db:
        issue = db.get(m.Issue, pending_issue)
        public = m.issue_public_safe(issue, db)
        assert 'SECRET ADDRESS' not in repr(public)
        assert 'PRIVATE NOT FOR PUBLIC' not in repr(public)
        assert 'phone' not in public and public['lat'] is None and public['lng'] is None
        assert public['photo_url'] is None


def test_rate_limit_trusts_only_configured_reverse_proxy(monkeypatch):
    def req(peer, claimed):
        return Request({'type': 'http', 'method': 'GET', 'path': '/healthz',
                        'scheme': 'http', 'server': ('testserver', 80),
                        'client': (peer, 1000),
                        'headers': [(b'x-real-ip', claimed.encode()), (b'host', b'testserver')]})

    # Internet callers cannot spoof X-Real-IP to bypass per-address limits.
    monkeypatch.delenv('TRUSTED_PROXY_IPS', raising=False)
    untrusted = req('198.51.100.5', '8.8.8.8')
    assert m.rate_client_ip(untrusted) == '198.51.100.5'
    monkeypatch.setenv('TRUSTED_PROXY_IPS', '127.0.0.1,::1')
    assert m.rate_client_ip(untrusted) == '198.51.100.5'
    assert m.rate_client_ip(req('127.0.0.1', '203.0.113.9')) == '203.0.113.9'
    assert m.rate_client_ip(req('127.0.0.1', 'not-an-ip')) == '127.0.0.1'

    m._rate_hits.clear()
    try:
        m.check_rate(req('127.0.0.1', '203.0.113.9'), 'test_proxy', 1, 60)
        m.check_rate(req('127.0.0.1', '203.0.113.10'), 'test_proxy', 1, 60)
        with pytest.raises(m.HTTPException) as ex:
            m.check_rate(req('127.0.0.1', '203.0.113.9'), 'test_proxy', 1, 60)
        assert ex.value.status_code == 429
    finally:
        m._rate_hits.clear()


def test_secure_one_time_citizen_cookie(client, monkeypatch):
    # Synthetic code and synthetic phone; never use a real Telegram/SMS account.
    code = secrets.token_hex(6).upper()
    uid = 1500000000 + secrets.randbelow(20000000)
    phone = '+9989' + str(10000000 + secrets.randbelow(89999999))
    with m.SessionLocal() as db:
        db.add(m.CitizenPhone(telegram_id=uid, chat_id=uid, phone=phone))
        db.add(m.CitizenPhoneCode(
            code_hash=hashlib.sha256(code.encode()).hexdigest(),
            telegram_id=uid, expires_at=datetime.now(timezone.utc) + timedelta(minutes=10)))
        db.commit()
    monkeypatch.setenv('COOKIE_SECURE', '1')
    r = client.post('/api/citizen/phone/confirm', json={'code': code})
    assert r.status_code == 200, r.text
    cookie = r.headers['set-cookie'].lower()
    assert 'bino_sms_session=' in cookie
    assert 'httponly' in cookie and 'secure' in cookie and 'samesite=lax' in cookie
    assert client.post('/api/citizen/phone/confirm', json={'code': code}).status_code == 400
    # The one-time code is gone and a single website session was created.
    with m.SessionLocal() as db:
        assert db.get(m.CitizenPhoneCode, hashlib.sha256(code.encode()).hexdigest()) is None
        citizen = db.scalar(select(m.SmsCitizen).where(m.SmsCitizen.phone == phone))
        assert citizen is not None
        sessions = db.scalars(select(m.SmsCitizenSession).where(
            m.SmsCitizenSession.citizen_id == citizen.id)).all()
        assert len(sessions) == 1


def test_citizen_code_claim_uses_atomic_delete():
    # Structural regression: SELECT followed by DELETE permits concurrent OTP reuse
    # under PostgreSQL READ COMMITTED, even if a sequential reuse test passes.
    import inspect
    source = inspect.getsource(m.confirm_citizen_phone)
    assert 'delete(CitizenPhoneCode)' in source
    assert '.returning(CitizenPhoneCode.telegram_id)' in source


@pytest.mark.parametrize('channel', ['telegram', 'sms'])
def test_invalid_name_leaves_citizen_code_available(client, monkeypatch, channel):
    phone = '+9989' + str(10000000 + secrets.randbelow(89999999))
    now = datetime.now(UTC)
    with m.SessionLocal() as db:
        if channel == 'telegram':
            code = secrets.token_hex(6).upper()
            uid = 1500000000 + secrets.randbelow(20000000)
            db.add(m.CitizenPhone(telegram_id=uid, chat_id=uid, phone=phone))
            db.add(m.CitizenPhoneCode(
                code_hash=hashlib.sha256(code.encode()).hexdigest(),
                telegram_id=uid, expires_at=now + timedelta(minutes=5),
            ))
            path = '/api/citizen/phone/confirm'
            payload = {'code': code}
        else:
            monkeypatch.setenv('SMS_PROVIDER', 'console')
            code = '123456'
            db.add(m.SmsChallenge(
                phone=phone, code_hash=m.sms_digest(phone, code),
                sent_at=now, expires_at=now + timedelta(minutes=5),
            ))
            path = '/api/citizen/sms/confirm'
            payload = {'phone': phone, 'code': code}
        db.commit()

    with TestClient(client.app) as citizen_client:
        invalid = citizen_client.post(path, json={**payload, 'full_name': '<>'})
        assert invalid.status_code == 422
        assert 'set-cookie' not in invalid.headers
        with m.SessionLocal() as db:
            assert db.scalar(select(m.SmsCitizen).where(m.SmsCitizen.phone == phone)) is None

        valid = citizen_client.post(path, json={**payload, 'full_name': '  Ali   Valiyev  '})
        assert valid.status_code == 200
        dashboard = citizen_client.get('/api/citizen/dashboard')
        assert dashboard.status_code == 200
        assert dashboard.json()['full_name'] == 'Ali Valiyev'


@pytest.mark.parametrize('override', [
    {'title': '     '},
    {'description': '          '},
    {'building_id': '0'},
])
def test_report_rejects_invalid_normalized_fields(client, monkeypatch, override):
    monkeypatch.setenv('REQUIRE_VERIFIED_PHONE', '0')
    response = client.post('/api/issues', data={
        'title': 'Broken street light',
        'description': 'A light needs repair',
        'category': 'lights',
        'address': 'Test street',
        'phone': '+998901234567',
        **override,
    })
    assert response.status_code == 422


def test_worker_plan_date_is_visible_only_to_report_owner_or_key_holder(client, tokens, monkeypatch):
    owner_token = secrets.token_urlsafe(42)
    key = secrets.token_urlsafe(24)
    code = 'BINO-' + secrets.token_hex(5).upper()
    planned = (m.tashkent_today() + timedelta(days=3)).isoformat()
    with m.SessionLocal() as db:
        assignee = db.scalar(select(m.Staff).where(m.Staff.username == 'security-test-worker'))
        owner = m.SmsCitizen(phone='+9989' + str(10000000 + secrets.randbelow(89999999)))
        db.add(owner)
        db.flush()
        db.add(m.SmsCitizenSession(
            token_hash=hashlib.sha256(owner_token.encode()).hexdigest(), citizen_id=owner.id,
            expires_at=datetime.now(UTC) + timedelta(days=1),
        ))
        report = m.Issue(
            code=code, title='Synthetic repair', description='Private test description',
            category='lights', address='Test street', phone=owner.phone, identity=f'sms:{owner.id}',
            tracking_secret_hash=hashlib.sha256(key.encode()).hexdigest(), status='IN_PROGRESS',
            moderation_status='PUBLISHED', assigned_to=assignee.id,
        )
        db.add(report)
        db.flush()
        issue_id = report.id
        db.commit()

    path = f'/api/staff/worker-pro/issues/{issue_id}/plan'
    response = client.put(path, headers=tokens['worker'], json={'planned_on': planned})
    assert response.status_code == 200, response.text
    assert response.json()['planned_on'] == planned

    with TestClient(client.app, cookies={'bino_sms_session': owner_token}) as owner_client:
        assert owner_client.get('/api/my/issues').json()[0]['planned_on'] == planned
        assert client.post('/api/track', json={'code': code, 'key': key}).json()['planned_on'] == planned
        assert client.post('/api/track', json={'code': code, 'key': 'wrong-key-for-test'}).status_code == 404
        assert all(row['id'] != issue_id for row in client.get('/api/my/issues').json())

        monkeypatch.setattr(m, 'public_issue_publication_enabled', lambda: True)
        public = client.get(f'/api/issues/{issue_id}')
        assert public.status_code == 200
        assert 'planned_on' not in public.json()

        cleared = client.put(path, headers=tokens['worker'], json={'planned_on': None})
        assert cleared.status_code == 200
        assert owner_client.get('/api/my/issues').json()[0]['planned_on'] is None
        assert client.post('/api/track', json={'code': code, 'key': key}).json()['planned_on'] is None

    with m.SessionLocal() as db:
        report = db.get(m.Issue, issue_id)
        report.moderation_status = 'PENDING'
        report.status = 'RESOLVED'
        db.commit()


def test_expired_citizen_code_rejected_without_login(client):
    code = secrets.token_hex(6).upper()
    uid = 1500000000 + secrets.randbelow(20000000)
    phone = '+9989' + str(10000000 + secrets.randbelow(89999999))
    hashed = hashlib.sha256(code.encode()).hexdigest()
    with m.SessionLocal() as db:
        db.add(m.CitizenPhone(telegram_id=uid, chat_id=uid, phone=phone))
        db.add(m.CitizenPhoneCode(code_hash=hashed, telegram_id=uid,
                                  expires_at=datetime.now(timezone.utc) - timedelta(seconds=5)))
        db.commit()
    response = client.post('/api/citizen/phone/confirm', json={'code': code})
    assert response.status_code == 400
    with m.SessionLocal() as db:
        assert db.get(m.CitizenPhoneCode, hashed) is None
        assert db.scalar(select(m.SmsCitizen).where(m.SmsCitizen.phone == phone)) is None


def test_production_mode_does_not_start(client, monkeypatch):
    monkeypatch.setenv('APP_ENV', 'production')
    monkeypatch.setenv('COOKIE_SECURE', '1')
    with pytest.raises(RuntimeError, match='Production vaqtincha bloklangan'):
        m.startup()


def test_public_text_revision_requires_new_approval(client, tokens, pending_issue):
    path = f'/api/staff/issues/{pending_issue}/public-draft'
    initial = client.get(path, headers=tokens['admin'])
    assert initial.status_code == 200
    digest = initial.json()['draft_sha256']
    assert digest and len(digest) == 64
    approved = client.post(path + '/approve', headers=tokens['admin'],
                           json={'draft_sha256': digest, 'privacy_reviewed': True})
    assert approved.status_code == 200, approved.text
    assert approved.json()['text_approved'] is True
    # Any edit invalidates the prior manual privacy review.
    modified = client.patch(path, headers=tokens['admin'], json={
        'title': 'New safe public heading',
        'description': 'A different safe infrastructure notice',
        'area': 'Zarafshon'})
    assert modified.status_code == 200, modified.text
    assert modified.json()['text_approved'] is False
    stale = client.post(path + '/approve', headers=tokens['admin'],
                        json={'draft_sha256': digest, 'privacy_reviewed': True})
    assert stale.status_code == 409
    assert client.get('/api/issues').json() == []


def test_photo_draft_review_and_private_approval(client, tokens, monkeypatch):
    from PIL import Image
    import io

    safe_dir = _TEST_ROOT / 'test_photo_storage'
    (safe_dir / 'public_photo_drafts').mkdir(parents=True, exist_ok=True)
    (safe_dir / 'public_photos').mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(m, 'DATA', safe_dir)

    with m.SessionLocal() as db:
        issue = m.Issue(
            code='BINO-TEST-PHOTO-' + secrets.token_hex(3).upper(),
            title='Synthetic photo review', category='lights',
            description='Synthetic public-approval photo test',
            address='Synthetic test location', phone='+998900000000',
            identity='citizen:photo-test', tracking_secret_hash='1' * 64,
            moderation_status='PENDING', status='NEW',
        )
        db.add(issue)
        db.commit()
        issue_id = issue.id

    output = io.BytesIO()
    Image.new('RGB', (100, 80), (10, 90, 120)).save(output, 'JPEG')
    upload = client.post(f'/api/staff/issues/{issue_id}/public-photo-draft',
                         headers=tokens['admin'],
                         files={'photo': ('synthetic.jpg', output.getvalue(), 'image/jpeg')})
    assert upload.status_code == 200, upload.text
    assert client.get(f'/api/staff/issues/{issue_id}/public-photo-review',
                      headers=tokens['worker']).status_code == 403
    review = client.get(f'/api/staff/issues/{issue_id}/public-photo-review',
                        headers=tokens['admin'])
    assert review.status_code == 200
    assert review.json()['has_draft'] is True
    digest = review.json()['draft_sha256']
    assert len(digest) == 64
    stale = client.post(f'/api/staff/issues/{issue_id}/public-photo/approve',
                        headers=tokens['admin'],
                        json={'draft_sha256': '0' * 64, 'privacy_reviewed': True})
    assert stale.status_code == 409
    accepted = client.post(f'/api/staff/issues/{issue_id}/public-photo/approve',
                           headers=tokens['admin'],
                           json={'draft_sha256': digest, 'privacy_reviewed': True})
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()['approved'] is True
    with m.SessionLocal() as db:
        issue = db.get(m.Issue, issue_id)
        assert issue.moderation_status == 'PENDING'
        assert issue.public_photo_name and not issue.public_photo_draft_name
        approved_name = issue.public_photo_name
    # The *approved* file remains inaccessible until separately published.
    assert client.get('/public-photos/' + approved_name).status_code == 404
    assert client.get(f'/api/issues/{issue_id}').status_code == 404


def test_private_photo_is_reencoded_and_created_owner_only():
    import io
    import stat
    from PIL import Image
    from starlette.datastructures import UploadFile

    private = _TEST_ROOT / 'new_private_uploads'
    private.mkdir(mode=0o700)
    source = io.BytesIO()
    im = Image.new('RGB', (64, 64), (80, 30, 10))
    im.save(source, format='JPEG', exif=b'EXIF test metadata')
    upload = UploadFile(filename='user-supplied-name.jpg', file=io.BytesIO(source.getvalue()),
                        headers={'content-type': 'image/jpeg'})
    filename = m.save_image(upload, private)
    assert filename.endswith('.jpg') and filename != 'user-supplied-name.jpg'
    result = private / filename
    assert result.exists()
    if os.name != 'nt':
        assert stat.S_IMODE(result.stat().st_mode) == 0o600
    with Image.open(result) as decoded:
        assert decoded.format == 'JPEG'
        assert not decoded.getexif()


def test_every_staff_and_ads_admin_api_has_auth_dependency():
    """Guard all registered private routes, not just two example endpoints.

    The app may include routes installed by feature modules; recursively walk
    FastAPI's actual dependency graph so wrappers cannot mask a missing check.
    Never sends HTTP calls and never touches a production database.
    """
    from fastapi.routing import APIRoute

    staff_guard = m.current_staff

    def depends_on(dependant, expected):
        seen = set()
        queue = [dependant]
        while queue:
            dep = queue.pop()
            if id(dep) in seen:
                continue
            seen.add(id(dep))
            if dep.call is expected:
                return True
            queue.extend(dep.dependencies)
        return False

    audited_staff = 0
    ads_routes = []
    missing = []
    for route in m.app.routes:
        if not isinstance(route, APIRoute):
            continue
        path = route.path
        if path.startswith('/api/staff/') and path != '/api/staff/login':
            audited_staff += 1
            if not depends_on(route.dependant, staff_guard):
                missing.append(path)
        if path.startswith('/api/ads/'):
            ads_routes.append(path)
    assert audited_staff >= 45, 'Staff API guard scope is unexpectedly small'
    assert not ads_routes, 'Removed ADS routes should not be registered: ' + ', '.join(ads_routes)
    assert not missing, 'Missing authentication dependency: ' + ', '.join(sorted(set(missing)))


def test_telegram_bot_instance_lock_keeps_stable_inode(monkeypatch, tmp_path):
    """Releasing the OS lock must NOT unlink its path: that permits 2 lock inodes.

    Run only with synthetic test database (configured above); never start bot
    polling, send Telegram requests, or read any real user records.
    """
    import verification_bot as bot

    monkeypatch.setattr(bot, 'RUNTIME', tmp_path)
    lock_path = tmp_path / 'synthetic_bot.lock'
    monkeypatch.setattr(bot, 'LOCK', lock_path)

    first = bot._acquire_instance_lock()
    assert first is not None
    try:
        assert bot._acquire_instance_lock() is None
        assert lock_path.exists()
    finally:
        bot._release_instance_lock(first)

    # No unlink window: later processes see the SAME inode at this path.
    assert lock_path.exists()
    next_instance = bot._acquire_instance_lock()
    assert next_instance is not None
    try:
        assert bot._acquire_instance_lock() is None
    finally:
        bot._release_instance_lock(next_instance)
    assert lock_path.exists()


def test_staff_telegram_link_code_is_one_time(client, monkeypatch):
    """Synthetic staff code: second chat cannot link the same account or reuse it."""
    import asyncio
    import telegram_bot as bot

    worker = None
    code = secrets.token_urlsafe(12)
    digest = hashlib.sha256(code.encode()).hexdigest()
    with m.SessionLocal() as db:
        worker = db.scalar(select(m.Staff).where(
            m.Staff.username == 'security-test-worker'))
        assert worker is not None
        db.add(m.StaffTelegramCode(
            code_hash=digest, staff_id=worker.id,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=10)))
        db.commit()
        staff_id = worker.id

    texts = []

    async def fake_method(_client, name, **params):
        assert name == 'sendMessage'
        texts.append(params['text'])
        return True

    monkeypatch.setattr(bot, 'method', fake_method)

    async def send_link(chat_id):
        await bot.handle_message(None, {
            'chat': {'type': 'private', 'id': chat_id},
            'text': '/link ' + code,
        })

    first_chat = 1800000000 + secrets.randbelow(10000000)
    asyncio.run(send_link(first_chat))
    asyncio.run(send_link(first_chat + 1))
    assert len(texts) == 2
    assert 'bog‘landi' in texts[0]
    assert 'ishlatilgan' in texts[1]
    with m.SessionLocal() as db:
        assert db.get(m.StaffTelegramCode, digest) is None
        link = db.get(m.StaffTelegramLink, staff_id)
        assert link is not None and link.chat_id == first_chat


def test_staff_telegram_expired_link_code_rejected(client, monkeypatch):
    import asyncio
    import telegram_bot as bot

    code = secrets.token_urlsafe(12)
    digest = hashlib.sha256(code.encode()).hexdigest()
    with m.SessionLocal() as db:
        worker = db.scalar(select(m.Staff).where(
            m.Staff.username == 'security-test-worker'))
        db.add(m.StaffTelegramCode(
            code_hash=digest, staff_id=worker.id,
            expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
        db.commit()

    result = []

    async def fake_method(_client, name, **params):
        result.append(params['text'])
        return True

    monkeypatch.setattr(bot, 'method', fake_method)
    asyncio.run(bot.handle_message(None, {
        'chat': {'type': 'private', 'id': 1900000000 + secrets.randbelow(10000000)},
        'text': '/link ' + code,
    }))
    assert len(result) == 1 and 'ishlatilgan' in result[0]


def test_staff_telegram_link_claim_is_atomic():
    """Prevent reintroducing a non-atomic SELECT then DELETE pairing-code flow."""
    import inspect
    import telegram_bot as bot

    source = inspect.getsource(bot.handle_message)
    assert 'delete(StaffTelegramCode)' in source
    assert '.returning(StaffTelegramCode.staff_id)' in source


def test_telegram_outbox_retries_after_synthetic_failure(client, monkeypatch):
    """An unsuccessful send must remain pending and be marked on later success."""
    import asyncio
    import httpx
    import telegram_bot as bot

    marker = 'Synthetic v150 notification ' + secrets.token_hex(4)
    with m.SessionLocal() as db:
        worker = db.scalar(select(m.Staff).where(
            m.Staff.username == 'security-test-worker'))
        issue = m.Issue(
            code='BINO-TEST-BOT-' + secrets.token_hex(4).upper(),
            title='Synthetic test issue', category='lights',
            description='Synthetic notification only', address='Test area',
            phone='+998900000000', identity='citizen:bot-test',
            tracking_secret_hash='0' * 64, status='NEW',
        )
        db.add(issue)
        db.flush()
        notice = m.StaffNotification(
            staff_id=worker.id, issue_id=issue.id, text=marker,
            attempt_count=0)
        db.add(notice)
        db.commit()
        notice_id = notice.id

    attempts = []

    async def fake_method(_client, name, **params):
        assert name == 'sendMessage'
        if params['text'] == marker:
            attempts.append(marker)
            if len(attempts) == 1:
                raise httpx.ReadTimeout('Synthetic Telegram outage')
        return True

    monkeypatch.setattr(bot, 'method', fake_method)
    asyncio.run(bot.send_pending(None, limit=200))
    with m.SessionLocal() as db:
        row = db.get(m.StaffNotification, notice_id)
        assert row.delivered_at is None
        assert row.attempt_count == 1
    asyncio.run(bot.send_pending(None, limit=200))
    with m.SessionLocal() as db:
        row = db.get(m.StaffNotification, notice_id)
        assert row.delivered_at is not None
        assert row.attempt_count == 1
    assert len(attempts) == 2


def test_admin_photo_queue_keeps_older_pending_after_200_reviewed(client, tokens):
    """Moderation must not hide older unreviewed photos behind 200 newer reviews."""
    now = datetime.now(timezone.utc)
    Review = m._bino_internal_ops_v134['PhotoReview']
    prefix = 'BINO-PHOTO-QUEUE-' + secrets.token_hex(3).upper()
    with m.SessionLocal() as db:
        old = m.Issue(
            code=prefix + '-OLD', title='Synthetic older pending photo',
            category='lights', description='Synthetic test only',
            address='Test district', phone='+998900000000',
            identity='citizen:queue-test', tracking_secret_hash='0' * 64,
            photo_name='synthetic-old.jpg', status='NEW',
            created_at=now - timedelta(days=10))
        db.add(old)
        db.flush()
        old_id = old.id

        # Previously only the latest 200 were fetched before filtering out
        # already-reviewed photos, so this older pending row was invisible.
        for number in range(205):
            issue = m.Issue(
                code=f'{prefix}-{number:03d}',
                title='Synthetic reviewed photo', category='lights',
                description='Synthetic test only', address='Test district',
                phone='+998900000000', identity='citizen:queue-test',
                tracking_secret_hash='0' * 64,
                photo_name=f'synthetic-{number}.jpg',
                status='NEW', created_at=now)
            db.add(issue)
            db.flush()
            db.add(Review(issue_id=issue.id, photo_name=issue.photo_name,
                          decision='APPROVED'))
        db.commit()

    url = '/api/staff/admin/internal/photos?limit=20'
    assert client.get(url).status_code == 401
    assert client.get(url, headers=tokens['worker']).status_code == 403
    found = client.get(url, headers=tokens['admin'])
    assert found.status_code == 200, found.text
    ids = {item['issue_id'] for item in found.json()['items']}
    assert old_id in ids, 'Older pending photo disappeared behind reviewed rows'

    with m.SessionLocal() as db:
        old_review = Review(issue_id=old_id, photo_name='synthetic-old.jpg',
                            decision='APPROVED')
        db.add(old_review)
        db.commit()
    refreshed = client.get(url, headers=tokens['admin'])
    assert refreshed.status_code == 200
    assert old_id not in {item['issue_id'] for item in refreshed.json()['items']}


def test_verification_bot_issues_5_char_code_accepted_by_api(client):
    """Citizen bot generates a 5-char one-time code that confirms cleanly."""
    import verification_bot as bot

    uid = 1500000000 + secrets.randbelow(20000000)
    phone = '+9989' + str(10000000 + secrets.randbelow(89999999))
    with m.SessionLocal() as db:
        db.add(m.CitizenPhone(telegram_id=uid, chat_id=uid, phone=phone))
        db.commit()
    msg = bot.issue_code(uid)
    match = re.search(r'\b[A-Z0-9]{5}\b', msg)
    assert match, msg
    code = match.group()
    assert len(code) == 5
    r = client.post('/api/citizen/phone/confirm', json={'code': code.lower()})
    assert r.status_code == 200, r.text
    assert r.json()['verified'] is True


def test_staff_pages_deny_embedding_and_cache(client):
    page = client.get('/xodim')
    assert page.status_code == 200
    assert "frame-ancestors 'none'" in page.headers['content-security-policy']
    assert page.headers['cache-control'] == 'no-store'
    assert 'page-panel' not in client.get('/').text


def test_private_search_authorization_and_literal_matching(client, tokens):
    path = '/api/staff/admin/citizens/search'
    with m.SessionLocal() as db:
        db.add(m.SmsCitizen(full_name='Name_41%', phone='+998000000491'))
        db.commit()
    query = {'query': 'name_41%'}
    assert client.post(path, json=query).status_code == 401
    assert client.post(path, headers=tokens['worker'], json=query).status_code == 403
    for value in ['name_41%', '+998 (00) 000-04-91', '41%']:
        response = client.post(path, headers=tokens['admin'], json={'query': value})
        assert response.headers['cache-control'] == 'no-store'
        assert [item['phone'] for item in response.json()['items']] == ['+998000000491']
    assert client.post(path, headers=tokens['admin'], json={'query': 'x'*101}).status_code == 422


def test_suggestions_obey_publication_and_review(client, monkeypatch):
    path = '/api/similar-issues'
    data = {'category': 'lights', 'title': 'Streetlamps'}
    with m.SessionLocal() as db:
        item = m.Issue(code='BINO-SYNTHETIC-21', title='Streetlamps private original', category='lights',
                       description='Private description', address='Private address', status='NEW',
                       identity='citizen:test', phone='+998000000012', tracking_secret_hash='0'*64,
                       moderation_status='PUBLISHED', public_title='Streetlamps repaired',
                       public_description='Public text', public_area='Public area')
        db.add(item)
        db.flush()
        item.public_text_approved_hash = m._bino_public_text_digest(item)
        db.commit()
    assert client.post(path, json=data).json()['similar'] == []
    monkeypatch.setattr(m, 'public_issue_publication_enabled', lambda: True)
    for response in [client.post(path, json=data), client.get(path, params=data)]:
        assert response.headers['cache-control'] == 'no-store'
        assert response.json()['similar'][0]['address'] == 'Public area'
        assert 'private' not in response.text.lower()
        assert 'lat' not in response.json()['similar'][0]
    with m.SessionLocal() as db:
        db.scalar(select(m.Issue).where(m.Issue.code == 'BINO-SYNTHETIC-21')).moderation_status = 'PENDING'
        db.commit()
    assert client.post(path, json=data).json()['similar'] == []


def test_recheck_is_owner_only_idempotent_and_preserves_resolution(client):
    key = secrets.token_urlsafe(30)
    with m.SessionLocal() as db:
        issue = m.Issue(code='BINO-SYNTHETIC-22', title='Synthetic lamp', category='lights',
                        description='Example', address='Example', status='RESOLVED',
                        identity='citizen:test', phone='+998000000012',
                        tracking_secret_hash=hashlib.sha256(key.encode()).hexdigest())
        db.add(issue)
        db.commit()
        issue_id = issue.id
    path = f'/api/issues/{issue_id}/recheck'
    assert client.post(path, json={}).status_code == 403
    for _ in range(2):
        assert client.post(path, json={'tracking_secret': key}).status_code == 200
    with m.SessionLocal() as db:
        assert db.get(m.Issue, issue_id).status == 'RESOLVED'
        assert len(db.scalars(select(m.IssueEvent).where(m.IssueEvent.issue_id == issue_id)).all()) == 1
        assert db.scalar(select(m.StaffNotification).where(m.StaffNotification.issue_id == issue_id))


def test_admin_queue_deadlines_and_worker_scope(client, tokens):
    from app.smart_features import SmartIssuePolicy
    with m.SessionLocal() as db:
        issue = m.Issue(code='BINO-SYNTHETIC-23', title='Synthetic lamp', category='lights',
                        description='Example', address='Example', status='NEW', identity='citizen:test',
                        phone='+998000000012', tracking_secret_hash='0'*64)
        db.add(issue)
        db.flush()
        issue_id = issue.id
        db.add(SmartIssuePolicy(issue_id=issue.id, due_at=datetime.now(UTC)-timedelta(hours=1)))
        db.commit()
    path = '/api/staff/admin/queue?kind=overdue'
    assert client.get(path, headers=tokens['worker']).status_code == 403
    assert client.get('/api/staff/issues', params={'issue_id': issue_id}, headers=tokens['worker']).json() == []
    rows = client.get(path, headers=tokens['admin']).json()['items']
    assert any(row['id'] == issue_id for row in rows)
    assert all('phone' not in row and 'identity' not in row for row in rows)
    data = client.get('/api/staff/admin/command-center', headers=tokens['admin']).json()['metrics']
    assert data['overdue'] >= 1 and data['citizens'] >= data['joined_today']
    for days in [1, 7, 30]:
        result = client.get('/api/staff/admin/analytics-pro', params={'days': days}, headers=tokens['admin'])
        assert result.json()['period']['days'] == days


def test_after_photo_requires_review_owner_and_exact_file(client, tokens, tmp_path, monkeypatch):
    from PIL import Image

    monkeypatch.setattr(m, 'PROOF_UPLOAD', tmp_path)
    photo = tmp_path / ('e'*32 + '.jpg')
    Image.new('RGB', (30, 20), 'blue').save(photo, 'JPEG')
    content = photo.read_bytes()
    owner_token = secrets.token_urlsafe(42)
    other_token = secrets.token_urlsafe(42)
    with m.SessionLocal() as db:
        owner = m.SmsCitizen(phone='+998000000332')
        db.add(owner)
        db.flush()
        db.add(m.SmsCitizenSession(token_hash=hashlib.sha256(owner_token.encode()).hexdigest(),
                                  citizen_id=owner.id, expires_at=datetime.now(UTC)+timedelta(days=1)))
        other = m.SmsCitizen(phone='+998000000333')
        db.add(other)
        db.flush()
        db.add(m.SmsCitizenSession(token_hash=hashlib.sha256(other_token.encode()).hexdigest(),
                                  citizen_id=other.id, expires_at=datetime.now(UTC)+timedelta(days=1)))
        worker = db.scalar(select(m.Staff).where(m.Staff.username == 'security-test-worker'))
        task = m.Issue(code='BINO-SYNTHETIC-24', title='Test repair', category='lights',
                       description='Example', address='Example', status='PENDING_REVIEW',
                       assigned_to=worker.id, identity=f'sms:{owner.id}', phone=owner.phone,
                       tracking_secret_hash='0'*64)
        db.add(task)
        db.flush()
        proof = m.WorkerEvidence(issue_id=task.id, staff_id=worker.id, phase='after', filename=photo.name)
        db.add(proof)
        db.flush()
        issue_id, photo_id = task.id, proof.id
        db.commit()
    path = f'/api/my/issues/{issue_id}/after-photo'
    review = f'/api/staff/worker-pro/issues/{issue_id}/review'
    revoke = f'/api/staff/admin/issues/{issue_id}/after-photo'
    body = {'decision': 'approve', 'note': 'Checked repair', 'owner_photo': {
        'photo_id': photo_id, 'legacy': False, 'digest': '0'*64}}
    with TestClient(client.app, cookies={'bino_sms_session': owner_token}) as owner_client:
        assert owner_client.get(path).status_code == 404
        assert client.post(review, headers=tokens['worker'], json=body).status_code == 403
        assert client.post(review, headers=tokens['admin'], json=body).status_code == 409
        body['owner_photo']['digest'] = hashlib.sha256(content).hexdigest()
        assert client.post(review, headers=tokens['admin'], json=body).status_code == 200
        with TestClient(client.app) as stranger:
            assert stranger.get(path).status_code == 401
            stranger.cookies.set('bino_sms_session', other_token)
            assert stranger.get(path).status_code == 404
        assert owner_client.get('/api/my/issues').json()[0]['has_after_photo']
        result = owner_client.get(path)
        assert result.headers['cache-control'] == 'no-store'
        assert result.content == content
        photo.write_bytes(b'changed')
        assert owner_client.get(path).status_code == 409
        assert client.delete(revoke, headers=tokens['worker']).status_code == 403
        assert client.delete(revoke, headers=tokens['admin']).status_code == 200
        assert owner_client.get(path).status_code == 404


def test_guard_aliases_expiry_and_private_telegram(client, monkeypatch):
    import asyncio
    import telegram_bot as bot
    password = secrets.token_urlsafe(24)
    salt = secrets.token_hex(16)
    with m.SessionLocal() as db:
        worker = m.Staff(username='guard-test', display_name='Guard Alias', role='worker',
                         salt=salt, password_hash=m.hash_password(password, salt))
        admin = m.Staff(username='guard-admin', role='admin', salt=salt,
                        password_hash=m.hash_password(password, salt))
        db.add_all([worker, admin])
        db.flush()
        db.add_all([m.StaffTelegramLink(staff_id=admin.id, chat_id=998111),
                    m.StaffTelegramLink(staff_id=worker.id, chat_id=998112)])
        db.commit()

    def login(name, value):
        return client.post('/api/staff/login', json={'username': name, 'password': value})

    assert login('guard-test', 'wrong').status_code == 401
    assert login('Guard Alias', password).status_code == 200
    for name in ['guard-test', 'Guard Alias'] * 2 + ['guard-test']:
        assert login(name, 'wrong').status_code == 401
    with m._rate_lock:
        m._rate_hits.clear()
    blocked = login('Guard Alias', password)
    assert blocked.status_code == 429 and 0 < int(blocked.headers['retry-after']) <= 900
    with m.SessionLocal() as db:
        alerts = db.scalars(select(m.SecurityAlert).where(m.SecurityAlert.staff_id == admin.id)).all()
        assert len(alerts) == 1 and password not in alerts[0].text and 'Guard Alias' not in alerts[0].text
        db.get(m.LoginGuard, worker.id).blocked_until = datetime.now(UTC) - timedelta(seconds=1)
        db.commit()
    assert login('guard-test', password).status_code == 200
    sent = []

    async def fake_method(client, name, **params):
        if '15 daqiqaga' in params['text']:
            sent.append(params['chat_id'])

    monkeypatch.setattr(bot, 'method', fake_method)
    asyncio.run(bot.send_pending(None))
    asyncio.run(bot.send_pending(None))
    assert sent == [998111]


def test_staff_revoke_others_and_filtered_audit(client):
    name = 'guard-history'
    password = secrets.token_urlsafe(24)
    salt = secrets.token_hex(16)
    with m.SessionLocal() as db:
        admin = m.Staff(username=name, role='admin', salt=salt, password_hash=m.hash_password(password, salt))
        db.add(admin)
        db.commit()

    def login():
        response = client.post('/api/staff/login', json={'username': name, 'password': password})
        return {'X-Bino-Staff-Token': response.json()['token']}

    old, current = login(), login()
    path = '/api/staff/sessions/revoke-others'
    assert client.post(path).status_code == 401
    assert client.post(path, headers=current).json() == {'revoked': 1}
    assert client.get('/api/staff/me', headers=old).status_code == 401
    assert client.get('/api/staff/me', headers=current).status_code == 200
    rows = client.get(f'/api/staff/admin/internal/audit?actor_id={admin.id}', headers=current).json()['items']
    assert [row['action'] for row in rows] == ['SESSIONS_REVOKED', 'ADMIN_LOGIN', 'ADMIN_LOGIN']
    assert password not in str(rows) and current['X-Bino-Staff-Token'] not in str(rows)


def test_citizen_revoke_others_keeps_current_and_other_people(client):
    path = '/api/citizen/sessions/revoke-others'
    client.cookies.clear()
    assert client.post(path).status_code == 401
    tokens = [secrets.token_urlsafe(20) for _ in range(3)]
    hashes = [hashlib.sha256(token.encode()).hexdigest() for token in tokens]
    with m.SessionLocal() as db:
        for i in range(3):
            person = m.SmsCitizen(phone='+99899000200' + str(i))
            db.add(person)
            db.flush()
            if i == 0:
                owner = person.id
            db.add(m.SmsCitizenSession(token_hash=hashes[i], citizen_id=owner if i < 2 else person.id,
                                       expires_at=datetime.now(UTC) + timedelta(days=1)))
        db.commit()
    client.cookies.set('bino_sms_session', tokens[0])
    assert client.post(path).json() == {'revoked': 1}
    client.cookies.clear()
    with m.SessionLocal() as db:
        assert [bool(db.get(m.SmsCitizenSession, key)) for key in hashes] == [True, False, True]


def test_health_not_cached(client):
    result = client.get('/healthz')
    assert result.json() == {'ok': True}
    assert result.headers['cache-control'] == 'no-store'
