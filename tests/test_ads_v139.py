"""Run citizen ad and opt-in Web Push tests in a separate disposable process."""
import subprocess
import sys
from pathlib import Path


def test_ads_v139_gallery_and_push():
    root = Path(__file__).resolve().parent.parent
    result = subprocess.run(
        [sys.executable, '-m', 'scripts.smoke_ads_v139'],
        cwd=root, capture_output=True, text=True, timeout=90,
    )
    assert result.returncode == 0, result.stdout + '\n' + result.stderr
    assert 'ADS V139 CITIZEN/PUSH SMOKE: PASS' in result.stdout
