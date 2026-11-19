"""Safe, opt-in patch for the external BINO SIGNAL AWS media backup script.

Default mode is read-only CHECK. --apply edits only a strictly recognized tar
stanza; makes a timestamped original backup first, validates bash -n, and
atomically replaces the script. Does not run backup, touch DB/S3 or restart
services. Run only on an AWS instance you administer.
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

EXPECTED = ('data/uploads', 'data/proofs', 'data/staff_photos')
OPTIONAL = ('data/public_photos',)
WANTED = (
    'data/uploads', 'data/proofs', 'data/staff_photos', 'data/public_photos',
    'data/public_photo_drafts', 'data/ads-media',
)
START = 'tar -czf "$MEDIA_TMP" -C "$ROOT" \\'
MARKER = '# BINO_MEDIA_BACKUP_COMPLETE_V145'
REPLACEMENT = r"""# BINO_MEDIA_BACKUP_COMPLETE_V145
# Paths may not exist until the corresponding media is first uploaded.
MEDIA_DIRS=(data/uploads data/proofs data/staff_photos data/public_photos data/public_photo_drafts data/ads-media)
MEDIA_PRESENT=()
for media_dir in "\${MEDIA_DIRS[@]}"; do
    if [ -d "$ROOT/$media_dir" ]; then
        MEDIA_PRESENT+=("$media_dir")
    fi
done
if [ "\${#MEDIA_PRESENT[@]}" -eq 0 ]; then
    echo "No media directories found; refusing empty archive" >&2
    exit 1
fi
tar -czf "$MEDIA_TMP" -C "$ROOT" "\${MEDIA_PRESENT[@]}"
""".replace('\\$', '$')


def make_patch(source: str) -> str:
    """Fail closed if the deployed shell script differs from the known stanza."""
    if MARKER in source:
        return source  # Idempotent.
    lines = source.splitlines(keepends=True)
    found = [i for i, line in enumerate(lines) if line.strip() == START]
    if len(found) != 1:
        raise ValueError('Kutilgan tar qatori topilmadi yoki bir nechta')
    i = found[0]
    dirs = []
    j = i + 1
    while j < len(lines):
        chunk = lines[j].strip()
        match = re.fullmatch(r'(data/[a-z_-]+)(\s*\\)?', chunk)
        if not match:
            raise ValueError('Media tar qatorlari kutilgan formatda emas')
        dirs.append(match.group(1))
        j += 1
        if not chunk.endswith('\\'):
            break
    if tuple(dirs) not in (EXPECTED, EXPECTED + OPTIONAL):
        raise ValueError('Media tar kataloglari kutilgan tartibda emas; qo‘lda ko‘rib chiqish shart')
    return ''.join(lines[:i]) + REPLACEMENT + ''.join(lines[j:])



def resolve_bash() -> str:
    """Prefer Git for Windows Bash rather than the Windows WSL bash.exe shim."""
    if os.name == 'nt':
        candidates = []
        git = shutil.which('git')
        if git:
            git_path = Path(git).resolve()
            for parent in list(git_path.parents)[:4]:
                candidates.extend((parent / 'bin' / 'bash.exe',
                                   parent / 'usr' / 'bin' / 'bash.exe'))
        for env_name in ('ProgramFiles', 'ProgramFiles(x86)'):
            base = os.environ.get(env_name)
            if base:
                candidates.append(Path(base) / 'Git' / 'bin' / 'bash.exe')
        for candidate in candidates:
            if candidate.is_file():
                return str(candidate)
    bash = shutil.which('bash')
    if not bash:
        raise RuntimeError('Bash topilmadi: Git for Windows Bash yoki Bash o‘rnating')
    return bash


def patch_file(path: Path, apply: bool = False) -> dict:
    if not path.is_absolute() or path.name != 'bino-signal-backup.sh':
        raise ValueError('Backup skriptining aynan absolut /.../bino-signal-backup.sh yo‘lini kiriting')
    if path.is_symlink() or not path.is_file():
        raise ValueError('Skript mavjud emas yoki symlink')
    src = path.read_text(encoding='utf-8')
    if not (src.startswith('#!/bin/bash') or src.startswith('#!/usr/bin/env bash')):
        raise ValueError('Skript Bash ekanini tasdiqlab bo‘lmadi')
    target = make_patch(src)
    if target == src:
        return {'state': 'already_patched'}
    if not apply:
        return {'state': 'ready_to_apply', 'directories': list(WANTED)}

    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    backup = path.with_name(path.name + '.before-v145-' + stamp)
    if backup.exists():
        raise FileExistsError('Backup nusxasi allaqachon mavjud; qayta urinib ko‘ring')
    shutil.copy2(path, backup)
    mode = path.stat()
    temporary = None
    try:
        fd, temporary = tempfile.mkstemp(prefix='.bino-backup-v145-', dir=path.parent)
        with os.fdopen(fd, 'w', encoding='utf-8', newline='') as f:
            f.write(target)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(temporary, mode.st_mode & 0o7777)
        if hasattr(os, 'chown'):
            os.chown(temporary, mode.st_uid, mode.st_gid)
        # Validate through stdin to avoid Git Bash rejecting Windows-style temp paths.
        # This checks the exact candidate content before atomic replacement.
        checked = subprocess.run([resolve_bash(), '-n'], input=target,
                                 capture_output=True, text=True, check=False)
        if checked.returncode != 0:
            detail = (checked.stderr or checked.stdout or '').strip()[:350]
            raise RuntimeError('Yangi skript bash -n tekshiruvidan o‘tmadi'
                               + (': ' + detail if detail else f' (exit {checked.returncode})'))
        os.replace(temporary, path)
        temporary = None
        return {'state': 'patched', 'backup_filename': backup.name}
    finally:
        if temporary is not None:
            Path(temporary).unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description='BINO SIGNAL safe AWS media backup patch')
    parser.add_argument('--script', required=True, type=Path)
    parser.add_argument('--apply', action='store_true',
                        help='Explicitly apply an atomic patch, saving the original')
    args = parser.parse_args()
    try:
        status = patch_file(args.script, apply=args.apply)
    except (OSError, ValueError, RuntimeError) as exc:
        print('FAIL:', type(exc).__name__, str(exc), file=sys.stderr)
        return 1
    print('V145 BACKUP PATCH:', status['state'])
    if status['state'] == 'ready_to_apply':
        print('DRY RUN: hech narsa o‘zgartirilmadi; 6 ta katalog nazarda tutilgan')
    elif status['state'] == 'patched':
        print('ORIGINAL BACKUP:', status['backup_filename'])
        print('SYNTAX PASS; bu end-to-end backup/restore tasdig‘i emas')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
