import os
from time import time

from app.backup_health import backup_status


def test_both_archives_required(tmp_path, monkeypatch):
    monkeypatch.setenv('BINO_BACKUP_DIR', str(tmp_path))
    assert backup_status()['status'] == 'unknown'
    dump = tmp_path / 'bino_signal_sample.dump'
    dump.write_bytes(b'synthetic')
    assert backup_status()['archives']['postgres']['status'] == 'ok'
    assert backup_status()['status'] == 'unknown'
    media = tmp_path / 'media_sample.tar.gz'
    media.write_bytes(b'synthetic')
    assert backup_status()['status'] == 'ok'
    old = time() - 37 * 3600
    os.utime(media, (old, old))
    result = backup_status()
    assert result['status'] == 'stale' and result['age_hours'] == 37
    assert result['archives']['media']['status'] == 'stale'
    assert 'sample' not in str(result)


def test_bad_files_do_not_refresh_status(tmp_path, monkeypatch):
    monkeypatch.setenv('BINO_BACKUP_DIR', str(tmp_path))
    (tmp_path / 'bino_signal_empty.dump').touch()
    (tmp_path / 'media_link.tar.gz').symlink_to(__file__)
    future = tmp_path / 'media_future.tar.gz'
    future.write_bytes(b'synthetic')
    later = time() + 3600
    os.utime(future, (later, later))
    assert all(item['status'] == 'unknown' for item in backup_status()['archives'].values())
