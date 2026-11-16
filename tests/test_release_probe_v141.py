"""Offline unit tests for the v141 read-only release probe."""
import pytest

from scripts.release_probe_v141 import public_issues_safe, validate_base


@pytest.mark.parametrize('value', [
    'https://bino-signal.duckdns.org',
    'https://bino-signal.duckdns.org/',
    'http://127.0.0.1:8000',
    'http://localhost:8010',
])
def test_readonly_probe_valid_targets(value):
    assert validate_base(value)


@pytest.mark.parametrize('value', [
    'http://example.org',
    'https://name:secret@example.org',
    'https://example.org/private',
    'https://example.org/?key=abc',
    'https://example.org/#panel',
    'file:///etc/passwd',
])
def test_probe_rejects_insecure_or_ambiguous_target(value):
    with pytest.raises(ValueError):
        validate_base(value)


def test_public_safe_allowlist():
    ok, _ = public_issues_safe([{
        'id': 17, 'title': 'Reviewed title', 'description': 'Reviewed summary',
        'address': 'Zarafshon shahri', 'building': None, 'building_id': None,
        'lat': None, 'lng': None, 'photo_url': '/public-photos/' + 'a' * 32 + '.jpg',
    }])
    assert ok


@pytest.mark.parametrize('field,value', [
    ('phone', '+998900000000'),
    ('identity', 'private'),
    ('tracking_secret', 'private'),
    ('lat', 41.0),
    ('lng', 64.0),
    ('building_id', 11),
    ('photo_url', '/photos/original.jpg'),
])
def test_public_list_detects_sensitive_data(field, value):
    item = {'id': 1, field: value}
    ok, _ = public_issues_safe([item])
    assert not ok


def test_public_list_empty_requires_manual_follow_up():
    ok, detail = public_issues_safe([])
    assert ok and 'alohida sinov' in detail
