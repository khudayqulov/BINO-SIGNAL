"""V143: verify media archive audit against synthetic files, no live data."""
import io
import tarfile
import time
from pathlib import Path

from scripts.media_backup_audit_v143 import MEDIA_DIRS, audit


def make_archive(tmp_path: Path, included: dict[str, bytes], dirs=MEDIA_DIRS):
    archive = tmp_path / 'backup.tar.gz'
    with tarfile.open(archive, 'w:gz') as tar:
        for folder in dirs:
            info = tarfile.TarInfo('data/' + folder + '/')
            info.type = tarfile.DIRTYPE
            tar.addfile(info)
        for name, data in included.items():
            info = tarfile.TarInfo('data/' + name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return archive


def setup(tmp_path):
    root = tmp_path / 'app'
    for cat in MEDIA_DIRS:
        (root / 'data' / cat).mkdir(parents=True)
    return root


def test_complete_media_archive_passes(tmp_path):
    root = setup(tmp_path)
    paths = {'proofs/proof.jpg': b'synthetic proof', 'public_photos/public.jpg': b'synthetic public'}
    for p, content in paths.items():
        (root / 'data' / p).write_bytes(content)
    archive = make_archive(tmp_path, paths)
    state = audit(root, archive)
    assert state['ok'], state
    assert state['categories']['public_photos']['archived_files'] == 1
    assert state['categories']['proofs']['archived_files'] == 1


def test_missing_older_public_photo_is_detected(tmp_path):
    root = setup(tmp_path)
    (root / 'data' / 'public_photos' / 'photo.jpg').write_bytes(b'synthetic photo')
    archive = make_archive(tmp_path, {'proofs/test.jpg': b'proof'}, dirs=[
        'uploads', 'proofs', 'staff_photos'])
    state = audit(root, archive)
    assert not state['ok']
    assert state['categories']['public_photos']['missing_before_backup'] == 1


def test_newer_files_are_warned_not_falsely_failed(tmp_path):
    root = setup(tmp_path)
    archive = make_archive(tmp_path, {})
    time.sleep(0.03)
    (root / 'data' / 'ads-media' / 'new.webp').write_bytes(b'synthetic later image')
    state = audit(root, archive)
    assert state['ok']
    assert state['categories']['ads-media']['changed_after_backup'] == 1


def test_mismatched_size_is_flagged(tmp_path):
    root = setup(tmp_path)
    file = root / 'data' / 'proofs' / 'old.jpg'
    file.write_bytes(b'longer than stored')
    archive = make_archive(tmp_path, {'proofs/old.jpg': b'short'})
    state = audit(root, archive)
    assert not state['ok']
    assert state['categories']['proofs']['mismatched_size'] == 1


def test_same_size_modified_content_is_detected(tmp_path):
    root = setup(tmp_path)
    file = root / 'data' / 'public_photos' / 'old.jpg'
    file.write_bytes(b'hello')
    archive = make_archive(tmp_path, {'public_photos/old.jpg': b'world'})
    state = audit(root, archive)
    assert not state['ok']
    assert state['categories']['public_photos']['mismatched_size'] == 0
    assert state['categories']['public_photos']['mismatched_hash'] == 1


def test_archive_symlink_is_not_accepted(tmp_path):
    root = setup(tmp_path)
    archive = tmp_path / 'bad.tar.gz'
    with tarfile.open(archive, 'w:gz') as tar:
        info = tarfile.TarInfo('data/proofs/outside.jpg')
        info.type = tarfile.SYMTYPE
        info.linkname = '/etc/passwd'
        tar.addfile(info)
    assert not audit(root, archive)['ok']


def test_backup_script_required_categories_are_documented():
    from pathlib import Path
    src = Path(__file__).resolve().parent.parent
    assert "DATA / 'public_photo_drafts'" in (src / 'app' / 'main.py').read_text(encoding="utf-8")
    assert "data_root / 'ads-media'" in (src / 'app' / 'ads_v138.py').read_text(encoding="utf-8")
    assert {'public_photos', 'public_photo_drafts', 'ads-media'}.issubset(set(MEDIA_DIRS))
