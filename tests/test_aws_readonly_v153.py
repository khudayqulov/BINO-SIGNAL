"""Safety and parser regression checks; never touch live AWS data."""
import os
import time
from pathlib import Path

from scripts.audit_aws_readonly_v153 import environment_flags, listener_exposure, private_permissions, age_hours


def test_environment_values_are_not_exposed(tmp_path):
    env = tmp_path / '.env'
    env.write_text('APP_ENV=staging\nPUBLIC_URL=https://example.test\n'
                   'BOT_TOKEN=synthetic-not-real-secret\n', encoding='utf-8')
    found = environment_flags(env)
    assert found['APP_ENV'] and found['PUBLIC_URL']
    assert 'BOT_TOKEN' not in found
    assert all(isinstance(val, bool) for val in found.values())


def test_listener_localhost_only():
    local = ('LISTEN 0 128 127.0.0.1:8000 0.0.0.0:*\n'
             'LISTEN 0 128 127.0.0.1:8081 0.0.0.0:*\n')
    a = listener_exposure(local)
    assert a['8000']['loopback_only']
    assert a['8081']['loopback_only']
    external = listener_exposure('LISTEN 0 128 0.0.0.0:8000 0.0.0.0:*\n')
    assert external['8000']['listeners'] == 1
    assert not external['8000']['loopback_only']


def test_world_readable_private_file_is_counted_not_exposed(tmp_path):
    folder = tmp_path / 'data' / 'proofs'
    folder.mkdir(parents=True, mode=0o700)
    src = folder / 'synthetic.jpg'
    src.write_bytes(b'fake bytes')
    src.chmod(0o644)
    found = private_permissions(tmp_path)
    assert found['proofs']['files'] == 1
    assert found['proofs']['world_accessible_files'] == 1
    assert found['proofs']['symlinks'] == 0
    assert 'synthetic.jpg' not in repr(found)


def test_backup_age_positive_without_reading_contents(tmp_path):
    f = tmp_path / 'media.tar.gz'
    f.write_bytes(b'fake')
    assert age_hours(f) is not None
    assert age_hours(tmp_path / 'not-present') is None
