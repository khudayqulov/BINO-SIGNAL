"""Restore a PostgreSQL custom dump or media archive from stdin in a disposable sandbox."""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

MEDIA = {'proofs', 'uploads', 'staff_photos', 'public_photos', 'public_photo_drafts', 'ads-media'}


def restore_media(root: Path) -> None:
    files = 0
    folders = set()
    with tarfile.open(fileobj=sys.stdin.buffer, mode='r|gz') as archive:
        for item in archive:
            parts = Path(item.name).parts
            if not parts or parts[0] != 'data' or '..' in parts or not (item.isdir() or item.isfile()):
                raise ValueError('Unsupported entry')
            if len(parts) == 1 and item.isdir():
                continue
            if len(parts) < 2 or parts[1] not in MEDIA:
                raise ValueError('Unexpected media folder')
            folders.add(parts[1])
            if item.isdir():
                continue
            output = root.joinpath(*parts)
            output.parent.mkdir(parents=True, exist_ok=True)
            expected = hashlib.sha256()
            with archive.extractfile(item) as source, output.open('xb') as dest:
                while chunk := source.read(1024 * 256):
                    expected.update(chunk)
                    dest.write(chunk)
            actual = hashlib.sha256()
            with output.open('rb') as restored:
                while chunk := restored.read(1024 * 256):
                    actual.update(chunk)
            if output.stat().st_size != item.size or actual.digest() != expected.digest():
                raise ValueError('Media mismatch')
            files += 1
    if not folders or not files:
        raise ValueError('No media to verify')
    print(f'MEDIA RESTORE OK — {files} files')


def restore_database(root: Path, binaries: Path) -> None:
    cluster = root / 'db'
    def run(tool: str, *args: str, stream: bool = False) -> bytes:
        return subprocess.run([str(binaries / tool), *args], cwd=root, check=True,
                              env={'PATH': '/usr/bin:/bin', 'LC_ALL': 'C'},
                              stdin=sys.stdin.buffer if stream else subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout

    run('initdb', '-D', str(cluster), '--no-locale', '-E', 'UTF8', '-A', 'trust', '-U', 'restore_check')
    connect = ('-h', str(root), '-U', 'restore_check', '-d', 'postgres', '-p', '54391')
    run('pg_ctl', '-D', str(cluster), '-l', str(root / 'server.log'), '-w', 'start',
        '-o', f"-k {root} -h '' -p 54391 -c shared_buffers=16MB -c max_connections=12")
    try:
        run('pg_restore', *connect, '--no-owner', '--no-privileges', '--exit-on-error',
            '--single-transaction', stream=True)
        result = run('psql', *connect, '-XAt', '-v', 'ON_ERROR_STOP=1', '-c',
                     'SELECT EXISTS(SELECT 1 FROM public.staff), '
                     'count(*) >= 0 FROM public.issues; SELECT count(*) >= 0 FROM public.staff_tokens;')
        if result.strip() != b't|t\nt':
            raise ValueError('Required data missing')
    finally:
        run('pg_ctl', '-D', str(cluster), '-w', 'stop', '-m', 'fast')
    print('POSTGRES RESTORE OK')


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('kind', choices=('db', 'media'))
    parser.add_argument('--bin', type=Path)
    args = parser.parse_args()
    if os.geteuid() == 0:
        raise SystemExit('Non-root sandbox required')
    with tempfile.TemporaryDirectory(dir='/tmp', prefix='bino-restore-') as folder:
        root = Path(folder)
        if shutil.disk_usage(root).free < 2 * 1024**3:
            raise SystemExit('Less than 2 GiB free')
        if args.kind == 'media':
            restore_media(root)
        elif args.bin:
            restore_database(root, args.bin.resolve())
        else:
            raise SystemExit('PostgreSQL binary directory required')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        raise SystemExit('RESTORE FAILED — ' + type(error).__name__) from None
