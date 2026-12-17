"""Report local archive freshness without opening backups or exposing paths."""
import os
import stat
import time
from pathlib import Path

ARCHIVES = {'postgres': 'bino_signal_*.dump', 'media': 'media_*.tar.gz'}
MAX_AGE_HOURS = 36


def _archive_status(directory: Path, pattern: str, now: float) -> dict:
    try:
        newest = None
        for path in directory.glob(pattern):
            info = path.lstat()
            if stat.S_ISREG(info.st_mode) and info.st_size > 0 and info.st_mtime <= now:
                newest = max(newest or 0, info.st_mtime)
    except OSError:
        return {'status': 'unknown'}
    if newest is None:
        return {'status': 'unknown'}
    age = (now - newest) / 3600
    return {'status': 'ok' if age <= MAX_AGE_HOURS else 'stale', 'age_hours': round(age, 1)}


def backup_status() -> dict:
    directory = Path(os.getenv('BINO_BACKUP_DIR', '/var/backups/bino-signal'))
    now = time.time()
    archives = {key: _archive_status(directory, pattern, now) for key, pattern in ARCHIVES.items()}
    states = {item['status'] for item in archives.values()}
    overall = 'stale' if 'stale' in states else 'unknown' if 'unknown' in states else 'ok'
    age = None if 'unknown' in states else max(item['age_hours'] for item in archives.values())
    return {'status': overall, 'age_hours': age, 'archives': archives}
