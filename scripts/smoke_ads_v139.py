"""Standalone v139 citizen advertising + opt-in push smoke test (SQLite only)."""
import os
import secrets
import tempfile
from pathlib import Path

os.environ['DATABASE_URL'] = 'sqlite:///' + str(Path(tempfile.mkdtemp(prefix='bino-ads-v139-')) / 'test.sqlite')
os.environ['APP_ENV'] = 'development'
os.environ['ADMIN_USERNAME'] = 'test-root-ads-v139'
os.environ['ADMIN_PASSWORD'] = 'SyntheticRootAdsV139Password_12'
os.environ['WEBPUSH_VAPID_PUBLIC_KEY'] = 'synthetic-public-key-for-tests-only'
os.environ['WEBPUSH_VAPID_PRIVATE_KEY'] = 'synthetic-private-key-for-tests-only'
os.environ['WEBPUSH_VAPID_SUBJECT'] = 'mailto:test@example.org'

from fastapi.testclient import TestClient
from app import main as m

if __name__ == '__main__':
    with TestClient(m.app) as client:
        assert client.get('/reklamalar').status_code == 200
        assert 'Mahalliy reklamalar' in client.get('/reklamalar').text
        no_ads = client.get('/api/ads/public/list')
        assert no_ads.status_code == 200 and no_ads.json()['items'] == []
        with m.SessionLocal() as db:
            salt = secrets.token_hex(16)
            db.add(m.Staff(username='ads-v139-test', role='ads_admin',
                           display_name='Ads test', is_active=True,
                           salt=salt, password_hash=m.hash_password('SyntheticAdsV139Password_123', salt)))
            db.commit()
        login = client.post('/api/ads/admin/login', json={
            'username': 'ads-v139-test', 'password': 'SyntheticAdsV139Password_123'})
        assert login.status_code == 200, login.text
        headers = {'X-Bino-Ads-Token': login.json()['token']}
        noauth = client.post('/api/ads/admin/push/announce/1')
        assert noauth.status_code == 401
        adv = client.post('/api/ads/admin/advertisers', headers=headers,
                          json={'name': 'Sinov mahalliy biznes', 'contact_phone': '+998900000000'})
        assert adv.status_code == 201, adv.text
        campaign = client.post('/api/ads/admin/campaigns', headers=headers,
                               json={'advertiser_id': adv.json()['id'],
                                     'title': 'Sinov reklama',
                                     'description': 'Xavfsiz test', 'target_url': 'https://example.org',
                                     'price_som': 100000, 'start_date': '2020-01-01',
                                     'end_date': '2099-12-31', 'status': 'active'})
        assert campaign.status_code == 201, campaign.text
        cid = campaign.json()['id']
        public = client.get('/api/ads/public/list')
        assert public.status_code == 200
        items = public.json()['items']
        assert len(items) == 1 and items[0]['id'] == cid
        assert 'contact_phone' not in public.text and '+998900000000' not in public.text
        assert 'target_url' not in public.text and 'https://example.org' not in public.text
        # No advertising blast when nobody has explicitly subscribed.
        no_subscribers = client.post('/api/ads/admin/push/announce/'+str(cid), headers=headers)
        assert no_subscribers.status_code == 409
        sub = {'endpoint': 'https://fcm.googleapis.com/fcm/send/' + 'a'*60,
               'p256dh': 'a'*43, 'auth': 'b'*22}
        invalid = client.post('/api/ads/push/subscribe',
                              json={**sub, 'endpoint':'http://localhost/private'})
        assert invalid.status_code == 422
        good = client.post('/api/ads/push/subscribe', json=sub)
        assert good.status_code == 200, good.text
        queue = client.post('/api/ads/admin/push/announce/'+str(cid), headers=headers)
        assert queue.status_code == 200 and queue.json()['queued'] == 1, queue.text
        assert client.post('/api/ads/admin/push/announce/'+str(cid),
                           headers=headers).status_code == 409
        status = client.get('/api/ads/admin/push/status', headers=headers)
        assert status.status_code == 200
        assert status.json()['subscribers'] == 1 and status.json()['queued'] == 1
        off = client.post('/api/ads/push/unsubscribe', json={'endpoint':sub['endpoint']})
        assert off.status_code == 200
        status = client.get('/api/ads/admin/push/status', headers=headers).json()
        assert status['subscribers'] == 0 and status['queued'] == 0
        assert client.patch('/api/ads/admin/campaigns/'+str(cid),
                            headers=headers, json={'status':'paused'}).status_code == 200
        assert client.get('/api/ads/public/list').json()['items'] == []
    print('ADS V139 CITIZEN/PUSH SMOKE: PASS')
