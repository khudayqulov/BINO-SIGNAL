"""Isolated BINO SIGNAL v135 internal staff and brigade smoke test.

Uses a throwaway SQLite database; NEVER imports production configuration.
Run from project root: python -m scripts.smoke_internal_teams_v135
"""
import os
import tempfile
from pathlib import Path

folder = Path(tempfile.mkdtemp(prefix='bino-teams-v135-'))
os.environ['DATABASE_URL'] = 'sqlite:///' + str(folder / 'db.sqlite')
os.environ['APP_ENV'] = 'development'
os.environ['ADMIN_USERNAME'] = 'v135-synthetic-admin'
os.environ['ADMIN_PASSWORD'] = 'SyntheticAdminPass_v135_wxyz'
os.environ['WORKER_USERNAME'] = 'v135-synthetic-worker'
os.environ['WORKER_PASSWORD'] = 'SyntheticWorkerPass_v135_wxyz'
os.environ.pop('SENTRY_DSN', None)

from fastapi.testclient import TestClient
from sqlalchemy import inspect, select

from app import main as m
from scripts.check_frontend_assets_v143 import staff_page_loads_script

with TestClient(m.app) as client:
    def login(username, password):
        response = client.post('/api/staff/login', json={'username': username, 'password': password})
        assert response.status_code == 200, response.text
        return {'X-Bino-Staff-Token': response.json()['token']}

    admin = login('v135-synthetic-admin', 'SyntheticAdminPass_v135_wxyz')
    worker = login('v135-synthetic-worker', 'SyntheticWorkerPass_v135_wxyz')
    path = '/api/staff/internal/v135/overview'
    assert client.get(path).status_code == 401
    a = client.get(path, headers=admin)
    w = client.get(path, headers=worker)
    assert a.status_code == 200 and a.json()['role'] == 'admin', a.text
    assert w.status_code == 200 and w.json()['role'] == 'worker', w.text
    assert 'workers' in a.json() and 'workers' not in w.json()
    assert w.json()['me']['available'] is True
    assert 'staff_availability_requests_v135' in inspect(m.engine).get_table_names()

    # Existing brigade with a single member must be marked, not silently fixed.
    with m.SessionLocal() as db:
        s = db.scalar(select(m.Staff).where(m.Staff.username == 'v135-synthetic-worker'))
        team = m.Brigade(name='Synthetic single-member review', leader_id=s.id, active=True)
        db.add(team)
        db.flush()
        db.add(m.BrigadeMember(brigade_id=team.id, staff_id=s.id))
        db.commit()
    a = client.get(path, headers=admin).json()
    assert a['summary']['brigades_with_warnings'] == 1
    assert a['brigades'][0]['warnings'] == ['MEMBER_COUNT']
    assert client.get(path, headers=worker).json()['brigades'][0]['is_leader'] is True

    # Admin/brigade/dispatch mutations must produce metadata-only durable audit rows.
    created = client.post('/api/staff/admin/workers', headers=admin, json={
        'username': 'v135-synthetic-second', 'display_name': 'Synthetic Second Worker',
        'categories': ['lights'], 'zone': '', 'capacity': 5, 'available': True,
    })
    assert created.status_code == 201, created.text
    second_id = created.json()['id']
    with m.SessionLocal() as db:
        original_id = db.scalar(select(m.Staff.id).where(m.Staff.username == 'v135-synthetic-worker'))
    created_team = client.post('/api/staff/brigades', headers=admin, json={
        'name': 'Synthetic Review Brigade', 'leader_id': original_id,
        'member_ids': [original_id, second_id], 'active': True,
    })
    assert created_team.status_code == 201, created_team.text
    team_id = created_team.json()['id']
    updated_team = client.put(f'/api/staff/brigades/{team_id}', headers=admin, json={
        'name': 'Synthetic Review Brigade V2', 'leader_id': second_id,
        'member_ids': [original_id, second_id], 'active': True,
    })
    assert updated_team.status_code == 200, updated_team.text
    updated_worker = client.put(f'/api/staff/dispatch/workers/{second_id}', headers=admin, json={
        'categories': ['lights'], 'zone': 'test', 'capacity': 4, 'available': True,
    })
    assert updated_worker.status_code == 200, updated_worker.text

    submit = '/api/staff/internal/v135/availability'
    reject = lambda iid, role, decision: client.post(f'{submit}/{iid}/decision',
            headers=role, json={'decision':decision})
    assert client.post(submit,headers=admin,json={'desired_available':False,'reason_code':'break'}).status_code == 403
    assert client.post(submit,headers=worker,json={'desired_available':False,'reason_code':'unsafe'}).status_code == 422
    r = client.post(submit,headers=worker,json={'desired_available':False,'reason_code':'break'})
    assert r.status_code == 201, r.text
    rid = r.json()['id']
    assert client.post(submit,headers=worker,json={'desired_available':False,'reason_code':'break'}).status_code == 409
    assert client.get(path,headers=worker).json()['me']['available'] is True
    assert client.get(path,headers=admin).json()['summary']['pending_requests'] == 1
    assert reject(rid,worker,'APPROVED').status_code == 403
    assert reject(rid,admin,'REJECTED').status_code == 200
    assert reject(rid,admin,'APPROVED').status_code == 409
    assert client.get(path,headers=worker).json()['me']['available'] is True

    r = client.post(submit,headers=worker,json={'desired_available':False,'reason_code':'shift_end'})
    assert r.status_code == 201, r.text
    assert reject(r.json()['id'],admin,'APPROVED').status_code == 200
    assert client.get(path,headers=worker).json()['me']['available'] is False
    r = client.post(submit,headers=worker,json={'desired_available':True,'reason_code':'shift_start'})
    assert r.status_code == 201, r.text
    assert reject(r.json()['id'],admin,'APPROVED').status_code == 200
    assert client.get(path,headers=worker).json()['me']['available'] is True
    assert client.get(path,headers=admin).json()['summary']['pending_requests'] == 0

    audit = client.get('/api/staff/admin/internal/audit',headers=admin)
    assert audit.status_code == 200
    actions = [x['action'] for x in audit.json()['items']]
    assert 'AVAILABILITY_APPROVED' in actions and 'AVAILABILITY_REJECTED' in actions
    assert 'AVAILABILITY_REQUESTED' in actions
    assert {'WORKER_CREATED','BRIGADE_CREATED','BRIGADE_UPDATED','WORKER_DISPATCH_UPDATED'} <= set(actions)
    assert client.get('/staff/teams').status_code == 200
    html = (m.WEB / 'internal-teams-v135.html').read_text('utf-8')
    assert 'internal-teams-v135.js' in html
    assert staff_page_loads_script(m.WEB, 'internal-teams-link-v135.js')
    print('TEAMS V135 SMOKE: PASS (RBAC, work readiness approvals, audit, brigade diagnostics, UI)')
