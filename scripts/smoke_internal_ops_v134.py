"""v134 isolated test. Never touches production DB or live user records."""
import hashlib
import os
import tempfile
from pathlib import Path

folder = Path(tempfile.mkdtemp(prefix='bino-ops-v134-'))
os.environ['DATABASE_URL'] = 'sqlite:///' + str(folder / 'db.sqlite')
os.environ['APP_ENV'] = 'development'
os.environ['ADMIN_USERNAME'] = 'ops-test-admin'
os.environ['ADMIN_PASSWORD'] = 'ops-test-admin-password-long-synthetic'
os.environ['WORKER_USERNAME'] = 'ops-test-worker'
os.environ['WORKER_PASSWORD'] = 'ops-test-worker-password-long-synthetic'
os.environ.pop('SENTRY_DSN', None)

from fastapi.testclient import TestClient
from sqlalchemy import select, inspect
from app import main as m

with TestClient(m.app) as c:
    def login(name, pw):
        r = c.post('/api/staff/login', json={'username': name, 'password': pw})
        assert r.status_code == 200, r.text
        return {'X-Bino-Staff-Token': r.json()['token']}

    admin = login('ops-test-admin', 'ops-test-admin-password-long-synthetic')
    worker = login('ops-test-worker', 'ops-test-worker-password-long-synthetic')

    # RBAC + health
    for url in ('/api/staff/admin/internal/audit', '/api/staff/admin/internal/photos',
                '/api/staff/admin/internal/health'):
        assert c.get(url, headers=worker).status_code == 403, url
        assert c.get(url).status_code == 401, url
        assert c.get(url, headers=admin).status_code == 200, url
    health = c.get('/api/staff/admin/internal/health', headers=admin).json()
    assert health['database'] == 'ok' and health['backend'] == 'ok'

    with m.SessionLocal() as db:
        admin_actor = db.scalar(select(m.Staff).where(m.Staff.username=='ops-test-admin'))
        issue = m.Issue(code='OPS-TEST-00001',title='Private title',description='Private description',
                        category='lights',address='Private address',phone='+998901111111',
                        identity='web:test',tracking_secret_hash='0'*64,status='NEW',
                        photo_name='a'*32+'.jpg',moderation_status='PENDING')
        db.add(issue); db.commit()
        issue_id=issue.id
        # No raw detail should appear in audit. Same DB transaction.
        db.info['bino_actor']=(admin_actor.id,admin_actor.username,admin_actor.role)
        issue.status='FORWARDED'; issue.description='new sensitive contents'; db.commit()

    audit = c.get('/api/staff/admin/internal/audit', headers=admin).json()['items']
    assert audit and audit[0]['action']=='ISSUE_CHANGE'
    assert audit[0]['details']['status']['after']=='FORWARDED'
    assert '+998' not in str(audit) and 'Private address' not in str(audit)

    q = c.get('/api/staff/admin/internal/photos', headers=admin)
    assert q.status_code==200 and issue_id in [i['issue_id'] for i in q.json()['items']]
    with m.SessionLocal() as db:
        i=db.get(m.Issue,issue_id)
        try:
            m._bino_internal_ops_v134['require_approved_raw_photo'](db,i)
            raise AssertionError('expected review gate')
        except m.HTTPException as e:
            assert e.status_code==409

    # Public-photo approval must fail until human review completed.
    res=c.post(f'/api/staff/issues/{issue_id}/public-photo/approve', headers=admin,
               json={'draft_sha256':'0'*64,'privacy_reviewed':True})
    assert res.status_code==409 and 'moderatsiya' in res.text, res.text

    res=c.post(f'/api/staff/admin/internal/photos/{issue_id}/decision', headers=worker,
               json={'decision':'APPROVED','reason_code':''})
    assert res.status_code==403
    res=c.post(f'/api/staff/admin/internal/photos/{issue_id}/decision', headers=admin,
               json={'decision':'REJECTED','reason_code':'personal_data'})
    assert res.status_code==200, res.text
    assert issue_id not in [i['issue_id'] for i in c.get('/api/staff/admin/internal/photos',headers=admin).json()['items']]
    with m.SessionLocal() as db:
        try:
            m._bino_internal_ops_v134['require_approved_raw_photo'](db, db.get(m.Issue,issue_id))
            raise AssertionError('rejected picture must be blocked')
        except m.HTTPException as e:
            assert e.status_code==409
    res=c.post(f'/api/staff/admin/internal/photos/{issue_id}/decision', headers=admin,
               json={'decision':'APPROVED','reason_code':''})
    assert res.status_code==200, res.text
    with m.SessionLocal() as db:
        assert m._bino_internal_ops_v134['require_approved_raw_photo'](db,db.get(m.Issue,issue_id)) is None

    assert c.get('/staff/ops').status_code==200
    print('OPS V134 SMOKE: PASS (RBAC, DB, audit, photo review, approval gate, HTML)')
