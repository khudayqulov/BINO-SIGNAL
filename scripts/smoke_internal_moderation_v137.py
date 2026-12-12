"""Isolated smoke for v137. Local disposable SQLite, synthetic identities only."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

root=Path(tempfile.mkdtemp(prefix='bino-v137-'))
os.environ['DATABASE_URL']='sqlite:///' + str(root/'database.sqlite')
os.environ['APP_ENV']='development'
os.environ['ADMIN_USERNAME']='synthetic-v137-admin'
os.environ['ADMIN_PASSWORD']='SYNTHETIC_v137_admin_password_very_long'
os.environ['WORKER_USERNAME']='synthetic-v137-worker'
os.environ['WORKER_PASSWORD']='SYNTHETIC_v137_worker_password_very_long'
os.environ.pop('SENTRY_DSN', None)

from fastapi.testclient import TestClient
from sqlalchemy import select

from app import main as m
from scripts.check_frontend_assets_v143 import staff_page_loads_script


@m.app.get('/__v137_synthetic_500_test')
def synthetic_error():
    raise ValueError('TEST_PRIVATE_BODY_NOT_FOR_TELEMETRY')

with TestClient(m.app, raise_server_exceptions=False) as c:
    def login(user, password):
        r=c.post('/api/staff/login',json={'username':user,'password':password})
        assert r.status_code==200, r.text
        return {'X-Bino-Staff-Token':r.json()['token']}
    admin=login('synthetic-v137-admin','SYNTHETIC_v137_admin_password_very_long')
    worker=login('synthetic-v137-worker','SYNTHETIC_v137_worker_password_very_long')
    overview='/api/staff/internal/v137/overview'
    photos='/api/staff/internal/v137/photos'
    errors='/api/staff/internal/v137/errors'
    assert c.get(overview).status_code==401
    assert c.get(overview,headers=worker).status_code==403
    assert c.get(photos,headers=worker).status_code==403
    assert c.get(errors,headers=worker).status_code==403
    assert c.get(overview,headers=admin).status_code==200
    with m.SessionLocal() as db:
        issues=[]
        for n in range(3):
            issue=m.Issue(code=f'V137-SYN-{n}',title=f'Synthetic test {n}',
                category='lights',description='NO_PUBLIC_DATA',address='SANITIZED_ADDRESS',
                phone='SYNTHETIC_PHONE_NO_PUBLIC',identity='web:test',
                tracking_secret_hash='0'*64,status='NEW',photo_name=f'synthetic-photo-{n}.jpg')
            db.add(issue);db.flush();issues.append(issue.id)
        db.commit()
    info=c.get(overview,headers=admin).json()
    assert info['photo']['pending']==3, info
    first=c.get(photos,headers=admin,params={'limit':2}).json()
    assert len(first['items'])==2 and first['next_before_id']
    next_=c.get(photos,headers=admin,params={'limit':2,'before_id':first['next_before_id']}).json()
    assert len(next_['items'])==1
    item=first['items'][0]
    assert item['revision'] and 'synthetic-photo-' not in str(first)
    assert c.post(photos+'/'+str(item['issue_id'])+'/decision',headers=worker,
        json={'decision':'APPROVED','revision':item['revision']}).status_code==403
    assert c.post(photos+'/'+str(item['issue_id'])+'/decision',headers=admin,
        json={'decision':'REJECTED','revision':item['revision']}).status_code==422
    rejected=c.post(photos+'/'+str(item['issue_id'])+'/decision',headers=admin,
        json={'decision':'REJECTED','reason_code':'personal_data','revision':item['revision']})
    assert rejected.status_code==200, rejected.text
    assert c.post(photos+'/'+str(item['issue_id'])+'/decision',headers=admin,
        json={'decision':'APPROVED','revision':item['revision']}).status_code==409
    assert c.get(overview,headers=admin).json()['photo']=={'pending':2,'approved':0,'rejected':1}
    assert len(c.get(photos,headers=admin,params={'status':'REJECTED'}).json()['items'])==1
    old_all=c.get(photos,headers=admin).json()['items']
    old_revision=next(x['revision'] for x in old_all if x['issue_id']==issues[0])
    with m.SessionLocal() as db:
        issue=db.get(m.Issue,issues[0]);issue.photo_name='newer-synthetic-photo.jpg';db.commit()
    refreshed=c.get(photos,headers=admin).json()['items']
    newer=next(x for x in refreshed if x['issue_id']==issues[0])
    assert c.post(photos+'/'+str(issues[0])+'/decision',headers=admin,
        json={'decision':'APPROVED','revision':old_revision}).status_code==409
    assert newer['decision']=='PENDING'
    approved=c.post(photos+'/'+str(issues[0])+'/decision',headers=admin,
       json={'decision':'APPROVED','revision':newer['revision']})
    assert approved.status_code==200, approved.text
    assert c.get(overview,headers=admin).json()['photo']=={'pending':1,'approved':1,'rejected':1}
    # Errors are no user text, URL, query, cookie, paths or raw traceback.
    r=c.get('/__v137_synthetic_500_test?token=PRIVATE_TEST_NEVER_PERSIST',
            headers={'Cookie':'some_private_cookie=NOPE'})
    assert r.status_code==500, r.text
    listed=c.get(errors,headers=admin).json()['items']
    assert listed and listed[0]['kind'] in ('UNHANDLED','HTTP_5XX'), listed
    serialized=str(listed)
    for private in ('TEST_PRIVATE_BODY_NOT_FOR_TELEMETRY','PRIVATE_TEST_NEVER_PERSIST',
                    '/__v137_synthetic_500_test','some_private_cookie','SYNTHETIC_PHONE_NO_PUBLIC'):
        assert private not in serialized, private
    err_id=listed[0]['id']
    assert c.post(errors+f'/{err_id}/ack',headers=worker).status_code==403
    assert c.post(errors+f'/{err_id}/ack',headers=admin).json()['already_acknowledged'] is False
    assert c.post(errors+f'/{err_id}/ack',headers=admin).json()['already_acknowledged'] is True
    assert c.get(overview,headers=admin).json()['errors']['unacknowledged']==0
    assert c.get('/staff/moderation-center').status_code==200
    with m.SessionLocal() as db:
        action_rows=db.scalars(select(m._bino_internal_ops_v134['Audit'])).all()
        actions=[r.action for r in action_rows]
        assert actions.count('CITIZEN_PHOTO_APPROVED')==1
        assert actions.count('CITIZEN_PHOTO_REJECTED')==1
        assert actions.count('ERROR_ACKNOWLEDGED')==1
    assert staff_page_loads_script(m.WEB, 'internal-moderation-link-v137.js')
    print('MODERATION V137 SMOKE: PASS (RBAC, queue pagination, stale photo guard, atomic audit, private 5xx metadata, ACK)')
