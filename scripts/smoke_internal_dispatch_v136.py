"""Fast isolated v136 smoke: RBAC, dispatch audit, notification ownership/ack.

Never connects to live DB or sends any actual Telegram messages.
"""
from __future__ import annotations

import json
import os
import secrets
import tempfile
from pathlib import Path

root = Path(tempfile.mkdtemp(prefix='bino-dispatch-v136-'))
os.environ['DATABASE_URL'] = 'sqlite:///' + str(root / 'db.sqlite')
os.environ['APP_ENV'] = 'development'
os.environ['ADMIN_USERNAME'] = 'v136-test-admin'
os.environ['ADMIN_PASSWORD'] = 'SYNTHETIC_v136_admin_password_very_long'
os.environ['WORKER_USERNAME'] = 'v136-test-worker'
os.environ['WORKER_PASSWORD'] = 'SYNTHETIC_v136_worker_password_very_long'
os.environ.pop('SENTRY_DSN', None)

from fastapi.testclient import TestClient
from sqlalchemy import select

from app import main as m
from scripts.check_frontend_assets_v143 import staff_page_loads_script

with TestClient(m.app) as c:
    def login(username, password):
        response = c.post('/api/staff/login', json={'username': username, 'password': password})
        assert response.status_code == 200, response.text
        return {'X-Bino-Staff-Token': response.json()['token']}

    admin = login('v136-test-admin', 'SYNTHETIC_v136_admin_password_very_long')
    worker = login('v136-test-worker', 'SYNTHETIC_v136_worker_password_very_long')
    second_name = 'v136-synthetic-other'
    second_password = 'SYNTHETIC_v136_other_password_very_long'

    with m.SessionLocal() as db:
        first = db.scalar(select(m.Staff).where(m.Staff.username == 'v136-test-worker'))
        salt = secrets.token_hex(16)
        second = m.Staff(username=second_name, display_name='Synthetic Worker B',
                         role='worker', salt=salt,
                         password_hash=m.hash_password(second_password, salt))
        db.add(second)
        db.flush()
        first_id, second_id = first.id, second.id
        for worker_id in (first_id, second_id):
            db.add(m.StaffDispatchProfile(staff_id=worker_id,
                categories_json=json.dumps(['lights']), capacity=5, available=True))
        new_issues = []
        for num in (1, 2, 3):
            issue = m.Issue(code=f'V136-SYNTHETIC-{num}', title=f'Synthetic test issue {num}',
                            category='lights', description='Synthetic only',
                            address='Synthetic area', phone='TEST-PRIVATE-NOT-EXPOSED',
                            identity='web:synthetic', tracking_secret_hash='0' * 64,
                            status='NEW')
            db.add(issue)
            db.flush()
            new_issues.append(issue.id)
        db.commit()

    overview = '/api/staff/internal/v136/overview'
    events = '/api/staff/internal/v136/events'
    inbox = '/api/staff/internal/v136/inbox'
    assert c.get(overview).status_code == 401
    assert c.get(overview, headers=worker).status_code == 403
    assert c.get(events, headers=worker).status_code == 403
    assert c.get(inbox, headers=admin).status_code == 403
    assert c.get(inbox, headers=worker).status_code == 200
    assert c.get(overview, headers=admin).json()['summary']['unassigned_open'] == 3

    other = login(second_name, second_password)
    assert c.post('/api/staff/dispatch/assign', headers=worker,
                  json={'issue_id': new_issues[0], 'worker_id': first_id}).status_code == 403
    assigned = c.post('/api/staff/dispatch/assign', headers=admin,
                      json={'issue_id': new_issues[0], 'worker_id': first_id})
    assert assigned.status_code == 200, assigned.text
    # Ensure duplicate assignment attempts do not append an audit entry.
    assert c.post('/api/staff/dispatch/assign', headers=admin,
                  json={'issue_id': new_issues[0], 'worker_id': second_id}).status_code == 409

    mine = c.get(inbox, headers=worker).json()['items']
    assert len(mine) == 1 and mine[0]['issue_id'] == new_issues[0]
    assert 'phone' not in mine[0] and 'address' not in mine[0]
    note_id = mine[0]['id']
    assert c.get(inbox, headers=other).json()['items'] == []
    assert c.post(inbox + f'/{note_id}/ack', headers=other).status_code == 404
    assert c.post(inbox + f'/{note_id}/ack', headers=admin).status_code == 403
    assert c.post(inbox + f'/{note_id}/ack', headers=worker).json()['ok'] is True
    assert c.post(inbox + f'/{note_id}/ack', headers=worker).json()['already_read'] is True
    assert c.get(inbox, headers=worker).json()['items'][0]['read'] is True

    legacy = c.patch('/api/staff/issues/' + str(new_issues[1]), headers=admin,
                     json={'assigned_to': second_id})
    assert legacy.status_code == 200, legacy.text
    assert c.get(inbox, headers=other).json()['items'][0]['issue_id'] == new_issues[1]

    made = c.post('/api/staff/brigades', headers=admin,
        json={'name':'Synthetic Dispatch Team', 'leader_id':first_id,
              'member_ids':[first_id,second_id], 'active':True})
    assert made.status_code == 201, made.text
    brigade = c.post('/api/staff/brigades/assign', headers=admin,
        json={'brigade_id':made.json()['id'], 'issue_id':new_issues[2]})
    assert brigade.status_code == 200, brigade.text
    assert any(x['issue_id']==new_issues[2] for x in c.get(inbox,headers=worker).json()['items'])
    assert any(x['issue_id']==new_issues[2] for x in c.get(inbox,headers=other).json()['items'])

    overview_data = c.get(overview, headers=admin).json()
    assert overview_data['summary']['unassigned_open'] == 0
    assert overview_data['summary']['staff_telegram_pending'] >= 4
    actions = [x['action'] for x in c.get(events, headers=admin).json()['items']]
    for action in ('DISPATCH_WORKER_ASSIGNED', 'DISPATCH_BRIGADE_ASSIGNED',
                   'ISSUE_ADMIN_EDIT', 'STAFF_TASK_ACK'):
        assert action in actions, action
    assert actions.count('DISPATCH_WORKER_ASSIGNED') == 1
    events_raw = str(overview_data) + str(c.get(events,headers=admin).json())
    assert 'TEST-PRIVATE-NOT-EXPOSED' not in events_raw
    assert 'Synthetic area' not in events_raw
    assert c.get('/staff/dispatch-center').status_code == 200
    assert staff_page_loads_script(m.WEB, 'internal-dispatch-link-v136.js')
    print('DISPATCH V136 SMOKE: PASS (RBAC, 3 assignment paths, outbox, ACK ownership, metadata-only audit)')
