"""Run synthetic staging publication smoke in an isolated process."""
import subprocess
import sys
from pathlib import Path


def test_controlled_staging_publication():
    root = Path(__file__).resolve().parent.parent
    result = subprocess.run(
        [sys.executable, '-m', 'scripts.smoke_staging_publication_v142'],
        cwd=root, capture_output=True, text=True, timeout=90,
    )
    assert result.returncode == 0, result.stdout + '\n' + result.stderr
    assert 'V142 CONTROLLED STAGING PUBLICATION: PASS' in result.stdout
