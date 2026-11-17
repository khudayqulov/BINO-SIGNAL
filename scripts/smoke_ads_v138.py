"""Standalone v138 ADS Center smoke test against throwaway SQLite."""
import os
import secrets
import tempfile
from pathlib import Path

os.environ['DATABASE_URL'] = 'sqlite:///' + str(Path(tempfile.mkdtemp(prefix='bino-ads-v138-')) / 'tests.db')
os.environ['APP_ENV'] = 'development'
os.environ['ADMIN_USERNAME'] = 'test-standard-admin'
os.environ['ADMIN_PASSWORD'] = 'SyntheticStandardAdminSecret_987'
os.environ['WORKER_USERNAME'] = 'test-standard-worker'
os.environ['WORKER_PASSWORD'] = 'SyntheticStandardWorkerSecret_987'
from fastapi.testclient import TestClient
from sqlalchemy import select
from app import main as m


if __name__ == '__main__':
    with TestClient(m.app) as client:
        with m.SessionLocal() as db:
            salt = secrets.token_hex(16)
            db.add(m.Staff(username='test-ads-admin', display_name='Test ads',
                           role='ads_admin', salt=salt, is_active=True,
                           password_hash=m.hash_password('SyntheticAdsSecret_3210', salt)))
            db.commit()
        login = client.post('/api/ads/admin/login', json={'username':'test-ads-admin','password':'SyntheticAdsSecret_3210'})
        assert login.status_code == 200, login.text
        ads_headers = {'X-Bino-Ads-Token':login.json()['token']}
        assert client.get('/api/staff/me', headers={'X-Bino-Staff-Token':login.json()['token']}).status_code == 403
        assert client.get('/api/ads/admin/dashboard').status_code == 401
        ordinary = client.post('/api/staff/login',json={'username':'test-standard-admin',
                                                         'password':'SyntheticStandardAdminSecret_987'})
        assert ordinary.status_code == 200
        assert client.get('/api/ads/admin/dashboard',headers={'X-Bino-Ads-Token':ordinary.json()['token']}).status_code == 403
        assert client.get('/api/ads/admin/dashboard', headers=ads_headers).json()['profit_som'] == 0
        adver = client.post('/api/ads/admin/advertisers', headers=ads_headers,
            json={'name':'Zarafshon Test Biznes'}); assert adver.status_code == 201, adver.text
        advertiser_id = adver.json()['id']
        bad = client.post('/api/ads/admin/campaigns', headers=ads_headers,
             json={'advertiser_id':advertiser_id,'title':'Test reklama',
                   'target_url':'http://unsafe.example','price_som':450000,
                   'start_date':'2020-01-01','end_date':'2099-12-31'})
        assert bad.status_code == 422
        c = client.post('/api/ads/admin/campaigns',headers=ads_headers,
             json={'advertiser_id':advertiser_id,'title':'Test reklama',
                   'description':'Test only', 'target_url':'https://example.org',
                   'price_som':450000,'start_date':'2020-01-01','end_date':'2099-12-31',
                   'status':'active'})
        assert c.status_code == 201, c.text
        cid = c.json()['id']
        public = client.get('/api/ads/public')
        assert public.status_code == 200 and public.json()['id'] == cid
        second_view = client.get('/api/ads/public')
        assert second_view.status_code == 200 and second_view.json()['id'] == cid
        assert 'contact_phone' not in public.text
        clicked = client.get('/ads/go/'+str(cid), follow_redirects=False)
        assert clicked.status_code == 302 and clicked.headers['location']=='https://example.org'
        second_click = client.get('/ads/go/'+str(cid), follow_redirects=False)
        assert second_click.status_code == 302
        payment = client.post('/api/ads/admin/payments',headers=ads_headers,
                json={'campaign_id':cid,'amount_som':300000})
        expense = client.post('/api/ads/admin/expenses',headers=ads_headers,
                json={'amount_som':50000,'category':'server'})
        assert payment.status_code == 201 and expense.status_code == 201
        dash = client.get('/api/ads/admin/dashboard',headers=ads_headers).json()
        assert dash['revenue_som']==300000 and dash['profit_som']==250000
        assert dash['views'] == 2 and dash['clicks'] == 2
        assert client.get('/api/ads/admin/report.csv',headers=ads_headers).status_code==200
        paused = client.patch('/api/ads/admin/campaigns/'+str(cid),
                   headers=ads_headers,json={'status':'paused'})
        assert paused.status_code==200
        assert client.get('/api/ads/public').json()=={}
        assert client.get('/ads/go/'+str(cid),follow_redirects=False).status_code==404
        assert client.post('/api/ads/admin/logout',headers=ads_headers).status_code==200
        assert client.get('/api/ads/admin/dashboard',headers=ads_headers).status_code==401

    print('ADS V138 SMOKE: PASS')
