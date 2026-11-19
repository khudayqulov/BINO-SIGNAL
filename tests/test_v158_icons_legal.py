"""V158: light UI must NOT leak back into restored V155 black-gold theme."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"


def test_legal_pages_present():
    for p in ("legal/terms-v157.html", "legal/privacy-v157.html"):
        s = (WEB / p).read_text(encoding="utf-8")
        assert "<h1>" in s
        assert "dastlabki huquqiy loyiha" in s.lower()


def test_v155_dark_theme_intact():
    for p in ("index.html", "staff.html", "ads-admin-v138.html"):
        s = (WEB / p).read_text(encoding="utf-8")
        assert 'data-theme="dark"' in s
        assert "v157-light.css" not in s
        assert "/static/v158-icons-legal.css?v=158.1" in s
        assert "/static/v158-icons.js?v=158.1" in s


def test_terms_acknowledgement_on_citizen_submission_form():
    page = (WEB / "index.html").read_text(encoding="utf-8")
    form = page.split('id="report-form"', 1)[1].split("</form>", 1)[0]
    assert 'id="bino-v158-terms"' in form
    assert 'type="checkbox" required' in form
    assert "/static/legal/terms-v157.html" in form
    assert "/static/legal/privacy-v157.html" in form


def test_svg_icons_are_local_and_do_not_replace_labels():
    code = (WEB / "v158-icons.js").read_text(encoding="utf-8")
    assert "createElementNS" in code
    assert ".bs76-card-symbol" in code
    assert "querySelectorAll('.bs76-card-symbol')" in code
    assert "textContent=" not in code
