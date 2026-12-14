"""BINO SIGNAL V153 — read-only AWS server audit.

No user records, passwords, file names, environment values, or media content
are printed. This script never starts/stops services, writes a file, runs a
load test, performs SQL queries, or contacts S3. All subprocesses are read-only.
Requires Linux standard tools (git, systemctl, ss, nginx, pg_isready).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import stat
import subprocess
import sys
import time
from pathlib import Path


EXPECTED_PRIVATE = ('uploads', 'proofs', 'staff_photos', 'public_photo_drafts')
OTHER_MEDIA = ('public_photos', 'ads-media')
SERVICE_NAMES = (
    'nginx', 'postgresql', 'bino-signal.service',
    'bino-signal-bot.service', 'bino-signal-backup.timer',
    'bino-signal-monitor.timer',
)
ENV_FLAGS = ('APP_ENV', 'PUBLIC_URL', 'COOKIE_SECURE',
             'ALLOWED_HOSTS', 'TRUSTED_PROXY_IPS', 'REQUIRE_VERIFIED_PHONE')


def command(args: list[str], *, cwd: Path | None = None, timeout: float = 8.0) -> tuple[int, str]:
    try:
        p = subprocess.run(args, cwd=cwd, capture_output=True, text=True,
                           timeout=timeout, check=False)
        return p.returncode, p.stdout.strip()
    except (OSError, subprocess.TimeoutExpired, UnicodeError):
        return -1, ''


def environment_flags(path: Path) -> dict[str, bool]:
    """Read only the key names; never return an env value."""
    if path.is_symlink() or not path.is_file():
        return {key: False for key in ENV_FLAGS}
    try:
        keys = set()
        for line in path.read_text(encoding='utf-8').splitlines():
            match = re.match(r'^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=', line)
            if match:
                keys.add(match.group(1))
        return {key: key in keys for key in ENV_FLAGS}
    except (OSError, UnicodeError):
        return {key: False for key in ENV_FLAGS}


def private_permissions(root: Path, max_files: int = 100000) -> dict:
    """Report counts by category, not media names. Never follow symlinks."""
    base = root / 'data'
    result: dict = {}
    paths = ('data-root',) + EXPECTED_PRIVATE + OTHER_MEDIA
    for group in paths:
        path = base if group == 'data-root' else base / group
        info = {'exists': False, 'world_accessible_dirs': 0,
                'world_accessible_files': 0, 'symlinks': 0,
                'files': 0, 'scan_limit_hit': False}
        if path.is_symlink():
            info['symlinks'] += 1
        elif path.is_dir():
            info['exists'] = True
            st = path.stat()
            if st.st_mode & 0o007:
                info['world_accessible_dirs'] += 1
            if group != 'data-root':
                for idx, item in enumerate(path.rglob('*')):
                    if idx >= max_files:
                        info['scan_limit_hit'] = True
                        break
                    if item.is_symlink():
                        info['symlinks'] += 1
                        continue
                    try:
                        mode = item.stat().st_mode
                    except OSError:
                        info['scan_limit_hit'] = True
                        continue
                    if stat.S_ISDIR(mode) and mode & 0o007:
                        info['world_accessible_dirs'] += 1
                    if stat.S_ISREG(mode):
                        info['files'] += 1
                        if mode & 0o007:
                            info['world_accessible_files'] += 1
        result[group] = info
    return result


def listener_exposure(text: str) -> dict[str, dict]:
    ports = {'8000': [], '8081': [], '80': [], '443': []}
    for line in text.splitlines():
        fields = line.split()
        # Linux ss -lntH: State Recv-Q Send-Q Local-Address:Port Peer-Address:Port
        if len(fields) < 5:
            continue
        local = fields[3]
        for port in ports:
            if local.endswith(':' + port):
                ports[port].append(local[:-len(port)-1])
    result = {}
    for port, addresses in ports.items():
        allowed = {'127.0.0.1', '[::1]', '::1', 'localhost'}
        result[port] = {'listeners': len(addresses),
                        'loopback_only': bool(addresses) and all(a in allowed for a in addresses)}
    return result


def age_hours(path: Path) -> float | None:
    try:
        if not path.is_file() or path.is_symlink():
            return None
        return round(max(0, time.time() - path.stat().st_mtime) / 3600, 2)
    except OSError:
        return None


def traffic_flags(config: str) -> dict[str, bool]:
    """Only report directive presence. Scope and AWS edge policy require separate review."""
    clean = re.sub(r'#.*', '', config)
    def has(name: str, value: str = r'[^;{}]+') -> bool:
        return bool(re.search(r'(?:^|[;{}])\s*' + name + r'\s+' + value + r'\s*;', clean))
    return {
        'request_rate': has('limit_req_zone') and has('limit_req') and not has('limit_req_dry_run', 'on'),
        'connection_limit': has('limit_conn_zone') and has('limit_conn') and not has('limit_conn_dry_run', 'on'),
        'body_size': has('client_max_body_size', r'[1-9]\d*[kKmMgG]?'),
        'timeouts': has('client_body_timeout') and has('client_header_timeout'),
    }


def audit(root: Path, backup_dir: Path) -> dict:
    result: dict = {'checks': [], 'private_permissions': {}, 'settings_flags': {},
                    'backup': {}}

    def record(name: str, status: str, detail: str):
        result['checks'].append({'name': name, 'status': status, 'detail': detail})

    if not root.is_dir():
        record('project_root', 'FAIL', 'Loyiha katalogi mavjud emas')
        return result

    # The audit may be run with sudo; only these read-only Git calls trust
    # the operator-specified checkout path, without editing global git config.
    read_only_git = ['git', '-c', 'safe.directory=' + str(root.resolve())]
    code, local = command(read_only_git + ['rev-parse', '--short', 'HEAD'], cwd=root)
    remote_code, origin = command(read_only_git + ['rev-parse', '--short', 'origin/main'], cwd=root)
    if code == 0:
        record('git_head', 'PASS', 'Local: ' + local[:16] +
               ('; origin/main: ' + origin[:16] if remote_code == 0 else '; remote ref unknown'))
    else:
        record('git_head', 'WARN', 'Git versiya maʼlum emas')
    code, changes = command(read_only_git + ['status', '--porcelain=v1', '--untracked-files=normal'], cwd=root)
    if code == 0:
        lines = changes.splitlines()
        untracked = sum(line.startswith('??') for line in lines)
        tracked = len(lines) - untracked
        record('git_worktree', 'PASS' if tracked == 0 else 'WARN',
               'Tracked changes=' + str(tracked) + ', untracked=' + str(untracked))
    else:
        record('git_worktree', 'WARN', 'Git ish holatini o‘qib bo‘lmadi')

    flags = environment_flags(root / '.env')
    result['settings_flags'] = flags
    record('env_flags', 'PASS' if flags['APP_ENV'] and flags['PUBLIC_URL'] else 'WARN',
           'Faqat konfiguratsiya kalitlari mavjudligi tekshirildi, qiymatlar o‘qilmadi')

    env_file = root / '.env'
    if env_file.is_file() and not env_file.is_symlink():
        unsafe = bool(env_file.stat().st_mode & 0o077)
        record('env_permissions', 'FAIL' if unsafe else 'PASS',
               'Environment fayli guruh yoki begona foydalanuvchiga o‘qilishi mumkin'
               if unsafe else 'Environment fayli boshqalarga ochiq emas')
    else:
        record('env_permissions', 'WARN', 'Environment fayli mavjud emas yoki symlink')

    for service in SERVICE_NAMES:
        code, active = command(['systemctl', 'is-active', service], timeout=4)
        record('service:' + service, 'PASS' if code == 0 and active == 'active' else 'WARN',
               'ACTIVE' if code == 0 and active == 'active' else 'not active/unknown')

    code, config = command(['nginx', '-T'])
    for key, present in traffic_flags(config if code == 0 else '').items():
        record('nginx_' + key, 'INFO' if present else 'WARN',
               'Directive present, confirm site scope' if present else 'Not confirmed or dry-run')
    code, _ = command(['nginx', '-t'])
    record('nginx_syntax', 'PASS' if code == 0 else 'WARN',
           'Nginx konfiguratsiyasi o‘qilib tekshirildi' if code == 0 else 'Nginx syntax/read tekshiruvi muvaffaqiyatsiz')

    code, _ = command(['pg_isready', '-h', '127.0.0.1', '-p', '5432'])
    record('postgres_readiness', 'PASS' if code == 0 else 'WARN',
           '5432 local PostgreSQL aloqaga tayyor' if code == 0 else 'DB tayyor emas yoki tekshiruv imkonsiz')

    code, lines = command(['ss', '-lntH'])
    if code == 0:
        listeners = listener_exposure(lines)
        result['listeners'] = listeners
        for port in ('8000', '8081'):
            info = listeners[port]
            record('listener:' + port,
                   'PASS' if info['loopback_only'] else ('FAIL' if info['listeners'] else 'WARN'),
                   'Only localhost' if info['loopback_only'] else
                   ('May be exposed externally' if info['listeners'] else 'Not listening'))
    else:
        record('listeners', 'WARN', 'Socketlar ro‘yxatini o‘qib bo‘lmadi')

    private = private_permissions(root)
    result['private_permissions'] = private
    for category, counts in private.items():
        if not counts['exists'] or counts['scan_limit_hit']:
            status = 'WARN'
        elif counts['symlinks'] or counts['world_accessible_dirs'] or counts['world_accessible_files']:
            status = 'FAIL' if category in EXPECTED_PRIVATE or category == 'data-root' else 'WARN'
        else:
            status = 'PASS'
        record('media_permissions:' + category, status,
               'files={files}, world_dirs={world_accessible_dirs}, '
               'world_files={world_accessible_files}, symlinks={symlinks}, '
               'exists={exists}'.format(**counts))

    for kind, pattern in (('postgres', 'bino_signal_*.dump'), ('media', 'media_*.tar.gz')):
        try:
            candidates = [p for p in backup_dir.glob(pattern) if p.is_file() and not p.is_symlink()]
            youngest = max(candidates, key=lambda p: p.stat().st_mtime) if candidates else None
            hours = age_hours(youngest) if youngest else None
        except OSError:
            candidates, hours = [], None
        result['backup'][kind] = {'file_count': len(candidates), 'latest_age_hours': hours}
        status = 'PASS' if hours is not None and hours <= 36 else 'WARN'
        record('backup:' + kind, status,
               'archives=' + str(len(candidates)) + ', latest_age_hours=' + str(hours))

    return result


def main() -> int:
    parser = argparse.ArgumentParser(description='V153 AWS read-only infrastructure inventory')
    parser.add_argument('--root', type=Path, required=True)
    parser.add_argument('--backup-dir', type=Path, default=Path('/var/backups/bino-signal'))
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args()
    state = audit(args.root, args.backup_dir)
    if args.json:
        print(json.dumps(state, ensure_ascii=False, indent=2))
    else:
        print('BINO SIGNAL — V153 READ-ONLY AWS INFRA AUDIT')
        for row in state['checks']:
            print('[' + row['status'] + '] ' + row['name'] + ': ' + row['detail'])
        print('TOTALS:', {name: sum(x['status'] == name for x in state['checks'])
                          for name in ('PASS', 'INFO', 'WARN', 'FAIL')})
        print('No configuration or data was changed. PASS != public launch clearance.')
    return 1 if any(row['status'] == 'FAIL' for row in state['checks']) else 0


if __name__ == '__main__':
    sys.exit(main())
