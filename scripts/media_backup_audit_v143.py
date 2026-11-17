"""BINO SIGNAL V143: read-only media archive completeness audit.

Run on a backup archive owned by your deployment. No extraction, writes, user
identifiers or filenames are printed. Counts are safe for a public support chat.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

# These are all media paths created by current FastAPI modules, including
# ads-media and *private* public-photo drafts that an old backup omitted.
MEDIA_DIRS = (
    'uploads',
    'proofs',
    'staff_photos',
    'public_photos',
    'public_photo_drafts',
    'ads-media',
)


def audit(root: Path, archive: Path) -> dict:
    """Read only. If original is newer than archive, that is not a backup failure."""
    result = {'categories': {}, 'errors': [], 'warnings': [],
              'media_files_in_archive': 0}
    if not root.is_dir() or not (root / 'data').is_dir():
        result['errors'].append('Ilova data katalogi mavjud emas yoki o‘qilmadi')
        return result
    if archive.is_symlink() or not archive.is_file():
        result['errors'].append('Backup arxivi topilmadi yoki symlink')
        return result

    archive_time = archive.stat().st_mtime
    entries: dict[str, tarfile.TarInfo] = {}
    archived_hashes: dict[str, str] = {}
    covered_dirs: set[str] = set()
    try:
        with tarfile.open(archive, 'r:gz') as tar:
            for entry in tar:
                posix = PurePosixPath(entry.name)
                parts = posix.parts
                if posix.is_absolute() or '..' in parts:
                    result['errors'].append('Arxivda xavfli nisbiy manzil mavjud')
                    continue
                if len(parts) < 2 or parts[0] != 'data':
                    continue
                if parts[1] not in MEDIA_DIRS:
                    continue
                cat = parts[1]
                covered_dirs.add(cat)
                if entry.issym() or entry.islnk():
                    result['errors'].append('Media arxivida kutilmagan havola mavjud')
                elif entry.isfile():
                    result['media_files_in_archive'] += 1
                    if entry.name in entries:
                        result['errors'].append('Arxivda takroriy media yo‘li mavjud')
                    entries[entry.name] = entry
                    # Read bytes to EOF to verify content stream is decompressed.
                    stream = tar.extractfile(entry)
                    if stream is None:
                        result['errors'].append('Arxiv fayli o‘qilmadi')
                        continue
                    digest = hashlib.sha256()
                    with stream:
                        while True:
                            chunk = stream.read(128 * 1024)
                            if not chunk:
                                break
                            digest.update(chunk)
                    archived_hashes[entry.name] = digest.hexdigest()
    except (tarfile.TarError, OSError, EOFError, ValueError):
        result['errors'].append('Media arxivi ochilmadi yoki to‘liq o‘qilmadi')
        return result

    for cat in MEDIA_DIRS:
        folder = root / 'data' / cat
        found = 0
        missing = 0
        stale = 0
        different_hash = 0
        new = 0
        if not folder.is_dir():
            result['warnings'].append(cat + ': katalog hali mavjud emas')
        else:
            for file in folder.rglob('*'):
                # Ignore directories, but report symlinks rather than following them.
                if file.is_symlink():
                    result['errors'].append(cat + ': manba katalogda symlink topildi')
                    continue
                if not file.is_file():
                    continue
                found += 1
                path = file.relative_to(root).as_posix()
                member = entries.get(path)
                meta = file.stat()
                if member is None:
                    if meta.st_mtime <= archive_time:
                        missing += 1
                    else:
                        new += 1
                    continue
                if meta.st_mtime > archive_time:
                    new += 1
                    continue
                if member.size != meta.st_size:
                    stale += 1
                    continue
                digest = hashlib.sha256()
                with file.open('rb') as src:
                    while True:
                        chunk = src.read(128 * 1024)
                        if not chunk:
                            break
                        digest.update(chunk)
                # Avoid false alarms if a file changed while it was being read.
                if file.stat().st_mtime != meta.st_mtime or file.stat().st_size != meta.st_size:
                    new += 1
                elif digest.hexdigest() != archived_hashes.get(path):
                    different_hash += 1
        archived_count = sum(1 for name in entries if PurePosixPath(name).parts[1] == cat)
        covered = cat in covered_dirs
        result['categories'][cat] = {
            'source_files': found,
            'archived_files': archived_count,
            'missing_before_backup': missing,
            'mismatched_size': stale,
            'mismatched_hash': different_hash,
            'changed_after_backup': new,
            'directory_present_in_archive': covered,
        }
        if missing or stale or different_hash:
            result['errors'].append(cat + ': backupda eski fayllar yo‘q yoki mazmuni mos emas')
        if found and not covered:
            result['errors'].append(cat + ': katalog backupga kiritilmagan')
        if not covered and not found:
            result['warnings'].append(cat + ': arxivda katalog izi yo‘q; kelajakdagi backup sozlamasini tekshiring')
        if new:
            result['warnings'].append(cat + ': backupdan keyin o‘zgargan fayllar bor')
    result['archive_timestamp_utc'] = datetime.fromtimestamp(archive_time, timezone.utc).isoformat()
    result['ok'] = not result['errors']
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description='V143 read-only media backup audit')
    parser.add_argument('--root', required=True, type=Path, help='BINO SIGNAL loyiha katalogi')
    parser.add_argument('--archive', required=True, type=Path, help='media_*.tar.gz arxivi')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args()
    state = audit(args.root, args.archive)
    if args.json:
        print(json.dumps(state, ensure_ascii=False, indent=2))
    else:
        print('BINO SIGNAL — V143 MEDIA BACKUP AUDIT (READ-ONLY)')
        for category, item in state['categories'].items():
            status = 'FAIL' if item['missing_before_backup'] or item['mismatched_size'] or item['mismatched_hash'] else (
                'WARN' if not item['directory_present_in_archive'] else 'PASS')
            print(f"[{status}] {category}: live={item['source_files']}, "
                  f"archive={item['archived_files']}, missing={item['missing_before_backup']}, "
                  f"size_diff={item['mismatched_size']}, hash_diff={item['mismatched_hash']}, "
                  f"newer={item['changed_after_backup']}")
        for msg in state['warnings']:
            print('[WARN] ' + msg)
        for msg in state['errors']:
            print('[FAIL] ' + msg)
        print('MEDIA BACKUP READ CHECK:', 'PASS' if state.get('ok') else 'FAIL')
    return 0 if state.get('ok') else 1


if __name__ == '__main__':
    raise SystemExit(main())
