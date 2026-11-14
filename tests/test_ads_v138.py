"""Run ADS smoke in a separate Python process to isolate app module and SQLite."""
import subprocess
import sys
from pathlib import Path


def test_ads_v138_isolated():
    root = Path(__file__).resolve().parent.parent
    result = subprocess.run(
        [sys.executable, '-m', 'scripts.smoke_ads_v138'],
        cwd=root, capture_output=True, text=True, timeout=90
    )
    assert result.returncode == 0, result.stdout + '\n' + result.stderr
    assert 'ADS V138 SMOKE: PASS' in result.stdout


def test_ads_v138_login_ui_async_current_target():
    """Validate the actual browser handler when Event.currentTarget becomes null."""
    import shutil
    import pytest

    node = shutil.which('node')
    if node is None:
        pytest.skip('Node.js is required for ADS frontend smoke test')
    root = Path(__file__).resolve().parent.parent
    result = subprocess.run(
        [node, 'scripts/smoke_ads_login_ui_v138.cjs'],
        cwd=root, capture_output=True, text=True, timeout=30,
    )
    assert result.returncode == 0, result.stdout + '\\n' + result.stderr
    assert 'ADS V138 LOGIN UI: PASS' in result.stdout
