"""Synthetic tests for safe, idempotent external backup patch."""
from pathlib import Path

import pytest

from scripts.patch_aws_media_backup_v145 import MARKER, make_patch, patch_file


def original(with_public=True):
    paths = ['data/uploads', 'data/proofs', 'data/staff_photos']
    if with_public:
        paths.append('data/public_photos')
    lines = ['tar -czf "$MEDIA_TMP" -C "$ROOT" \\']
    for i, path in enumerate(paths):
        lines.append('    ' + path + (' \\' if i < len(paths)-1 else ''))
    return '#!/usr/bin/env bash\nset -Eeuo pipefail\n' + '\n'.join(lines) + '\ntar -tzf "$MEDIA_TMP" > /dev/null\n'


@pytest.mark.parametrize('public', [True, False])
def test_known_tar_stanzas_are_patched_and_idempotent(public):
    source = original(public)
    replacement = make_patch(source)
    assert MARKER in replacement
    assert 'data/public_photo_drafts' in replacement
    assert 'data/ads-media' in replacement
    assert 'tar -tzf "$MEDIA_TMP"' in replacement
    assert make_patch(replacement) == replacement


def test_unknown_media_stanza_is_rejected():
    source = original() + '\n'
    bad = source.replace('data/staff_photos \\', 'data/other \\')
    with pytest.raises(ValueError):
        make_patch(bad)


def test_dry_run_never_writes(tmp_path):
    path = tmp_path / 'bino-signal-backup.sh'
    path.write_text(original(), encoding='utf-8')
    before = path.read_bytes()
    result = patch_file(path)
    assert result['state'] == 'ready_to_apply'
    assert path.read_bytes() == before
    assert list(tmp_path.iterdir()) == [path]


def test_apply_saves_original_and_validates_shell(tmp_path):
    path = tmp_path / 'bino-signal-backup.sh'
    path.write_text(original(), encoding='utf-8')
    result = patch_file(path, apply=True)
    assert result['state'] == 'patched'
    assert MARKER in path.read_text(encoding='utf-8')
    assert (tmp_path / result['backup_filename']).read_text(encoding='utf-8') == original()
    assert patch_file(path, apply=True)['state'] == 'already_patched'
