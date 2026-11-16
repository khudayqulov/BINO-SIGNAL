"""Synthetic V142 publication test. NEVER uses the live DATABASE_URL."""
import os
import secrets
import tempfile
from pathlib import Path

dbfile = Path(tempfile.mkdtemp(prefix='bino-v142-')) / 'test.sqlite'
os.environ['DATABASE_URL'] = 'sqlite:///' + str(dbfile)
os.environ['APP_ENV'] = 'development'
os.environ['REQUIRE_VERIFIED_PHONE'] = '1'
os.environ['ENABLE_PUBLIC_ISSUE_PUBLISH'] = '0'
os.environ['ADMIN_USERNAME'] = 'v142-smoke-admin'
os.environ['ADMIN_PASSWORD'] = 'Synthetic-V142-OnlyAdminSecret!234'
os.environ['WORKER_USERNAME'] = 'v142-smoke-worker'
os.environ['WORKER_PASSWORD'] = 'Synthetic-V142-OnlyWorkerSecret!234'

from fastapi.testclient import TestClient
from app import main as m


def login(client, username, password):
    response = client.post('/api/staff/login', json={
        'username': username, 'password': password})
    assert response.status_code == 200, response.text
    return {'X-Bino-Staff-Token': response.json()['token']}


if __name__ == '__main__':
    with TestClient(m.app) as client:
        admin = login(client, os.environ['ADMIN_USERNAME'], os.environ['ADMIN_PASSWORD'])
        worker = login(client, os.environ['WORKER_USERNAME'], os.environ['WORKER_PASSWORD'])

        def add_issue(photo_name=None):
            with m.SessionLocal() as db:
                issue = m.Issue(
                    code='BINO-V142-' + secrets.token_hex(5).upper(),
                    title='RAW USER PRIVATE TITLE', category='lights',
                    description='RAW USER PRIVATE DESCRIPTION',
                    address='RAW EXACT ADDRESS', lat=41.57, lng=64.20,
                    phone='+998901234567', identity='citizen:142',
                    tracking_secret_hash='0' * 64, photo_name=photo_name,
                    public_title='Light outage in general district',
                    public_description='Municipal public lighting requires maintenance.',
                    public_area='Zarafshon shahri', moderation_status='PENDING',
                )
                db.add(issue)
                db.commit()
                return issue.id

        issue_id = add_issue()
        url = f'/api/staff/issues/{issue_id}/moderation'
        # Production is never enabled by the staging-only flag.
        assert client.get('/api/issues').json() == []
        assert client.patch(url, headers=admin, json={
            'status': 'PUBLISHED', 'privacy_reviewed': True}).status_code == 409
        os.environ['APP_ENV'] = 'staging'
        os.environ['ENABLE_PUBLIC_ISSUE_PUBLISH'] = '1'

        # The flag alone does not bypass role checks and approvals.
        assert client.patch(url, headers=worker, json={
            'status': 'PUBLISHED', 'privacy_reviewed': True}).status_code == 403
        assert client.patch(url, headers=admin, json={
            'status': 'PUBLISHED', 'privacy_reviewed': True}).status_code == 409
        draft = client.get(f'/api/staff/issues/{issue_id}/public-draft',
                           headers=admin)
        assert draft.status_code == 200, draft.text
        sha = draft.json()['draft_sha256']
        assert sha
        review = client.post(f'/api/staff/issues/{issue_id}/public-draft/approve',
                             headers=admin, json={
                                 'draft_sha256': sha, 'privacy_reviewed': True})
        assert review.status_code == 200, review.text
        pre = client.get(f'/api/staff/issues/{issue_id}/publication-preflight',
                         headers=admin).json()
        assert pre['ready_for_publication'] is True, pre
        assert client.patch(url, headers=admin, json={
            'status': 'PUBLISHED'}).status_code == 409

        published = client.patch(url, headers=admin, json={
            'status': 'PUBLISHED', 'privacy_reviewed': True})
        assert published.status_code == 200, published.text
        listing = client.get('/api/issues')
        assert listing.status_code == 200, listing.text
        items = listing.json()
        assert len(items) == 1, items
        result = items[0]
        assert result['id'] == issue_id
        assert result['title'] == 'Light outage in general district'
        assert result['address'] == 'Zarafshon shahri'
        assert result['lat'] is None and result['lng'] is None
        assert result['building_id'] is None and result['photo_url'] is None
        for secret in ('RAW USER PRIVATE', 'RAW EXACT ADDRESS', '+998901234567'):
            assert secret not in listing.text
        assert 'phone' not in result and 'identity' not in result
        assert client.get('/photos/' + 'a' * 32 + '.jpg').status_code == 404

        # Closing the flag hides even a previously published row.
        os.environ['ENABLE_PUBLIC_ISSUE_PUBLISH'] = '0'
        assert client.get('/api/issues').json() == []
        assert client.get(f'/api/issues/{issue_id}').status_code == 404
        assert client.get('/public-photos/' + 'a' * 32 + '.jpg').status_code == 404
        os.environ['APP_ENV'] = 'production'
        os.environ['ENABLE_PUBLIC_ISSUE_PUBLISH'] = '1'
        assert client.get('/api/issues').json() == []
        assert client.patch(url, headers=admin, json={
            'status': 'PUBLISHED', 'privacy_reviewed': True}).status_code == 409

        # A source photo must never be published without reviewed safe copy.
        os.environ['APP_ENV'] = 'staging'
        issue_photo = add_issue('b' * 32 + '.jpg')
        d = client.get(f'/api/staff/issues/{issue_photo}/public-draft',
                       headers=admin).json()['draft_sha256']
        assert client.post(f'/api/staff/issues/{issue_photo}/public-draft/approve',
                           headers=admin, json={
                               'draft_sha256': d, 'privacy_reviewed': True}).status_code == 200
        pre_photo = client.get(
            f'/api/staff/issues/{issue_photo}/publication-preflight',
            headers=admin).json()
        assert pre_photo['ready_for_publication'] is False, pre_photo
        assert client.patch(f'/api/staff/issues/{issue_photo}/moderation',
                            headers=admin, json={
                                'status': 'PUBLISHED',
                                'privacy_reviewed': True}).status_code == 409

        # Authenticated admin may hide public content without needing the flag.
        os.environ['ENABLE_PUBLIC_ISSUE_PUBLISH'] = '0'
        assert client.patch(url, headers=admin, json={'status': 'HIDDEN'}).status_code == 200
        os.environ['ENABLE_PUBLIC_ISSUE_PUBLISH'] = '1'
        assert client.get('/api/issues').json() == []
    print('V142 CONTROLLED STAGING PUBLICATION: PASS')
