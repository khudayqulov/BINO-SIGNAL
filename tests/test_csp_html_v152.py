"""Synthetic and repository-level tests for strict CSP compatibility."""
import re
from pathlib import Path

from scripts.check_csp_html_v152 import CSPSafetyParser, scan_project


ROOT = Path(__file__).resolve().parent.parent


def test_all_html_pages_follow_server_csp():
    state = scan_project(ROOT)
    assert state['pages'] >= 12
    assert state['ok'], state['errors']


def test_inline_handler_and_script_are_caught():
    parser = CSPSafetyParser()
    parser.feed('<button onclick="alert(1)">Click</button>'
                '<script>window.x=1</script><a href="javascript:alert(2)">link</a>')
    assert len(parser.errors) == 3


def test_external_same_origin_script_passes():
    parser = CSPSafetyParser()
    parser.feed('<script defer src="/static/gps-test-v57.js"></script>'
                '<a href="/">Home</a>')
    assert not parser.errors


def test_gps_page_uses_local_script_not_inline():
    src = (ROOT / 'web' / 'gps-test-v57.html').read_text(encoding='utf-8')
    assert '/static/gps-test-v57.js' in src
    js = (ROOT / 'web' / 'gps-test-v57.js').read_text(encoding='utf-8')
    assert 'navigator.geolocation.watchPosition' in js
    assert 'clearWatch' in js


def test_offline_retry_requires_no_javascript():
    src = (ROOT / 'web' / 'offline.html').read_text(encoding='utf-8')
    assert 'href="/"' in src
    assert 'class="retry"' in src
    assert 'onclick=' not in src
    sw = (ROOT / 'web' / 'sw.js').read_text(encoding='utf-8')
    assert re.search(r"bino-public-static-v\d+", sw)
