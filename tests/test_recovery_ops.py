import io
import sys
import tarfile
from types import SimpleNamespace

import pytest

from scripts.verify_recovery import restore_media


@pytest.mark.parametrize('name', ['data/proofs/a.jpg', 'data/../outside', 'data/tokens/key'])
def test_isolated_media_restore(name, tmp_path, monkeypatch):
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode='w:gz') as tar:
        entry = tarfile.TarInfo(name)
        entry.size = 4
        tar.addfile(entry, io.BytesIO(b'test'))
    archive.seek(0)
    monkeypatch.setattr(sys, 'stdin', SimpleNamespace(buffer=archive))
    if name == 'data/proofs/a.jpg':
        restore_media(tmp_path)
        assert (tmp_path / name).read_bytes() == b'test'
    else:
        with pytest.raises(ValueError):
            restore_media(tmp_path)
