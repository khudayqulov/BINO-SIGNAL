"""V157 presentation/legal wiring smoke tests (offline, no DB required)."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"

def test_v157_assets_exist():
    for filename in ("v157-light.css", "v157-icons-legal.js",
                     "legal/terms-v157.html", "legal/privacy-v157.html"):
        assert (WEB / filename).is_file(), filename

def test_v157_entrypoints_load_assets_and_default_light():
    for page in ("index.html", "staff.html", "ads-admin-v138.html"):
        content = (WEB / page).read_text(encoding="utf-8")
        assert 'data-theme="light"' in content, page
        assert "/static/v157-light.css?v=157.1" in content, page
        assert "/static/v157-icons-legal.js?v=157.1" in content, page

def test_legal_documents_have_no_fake_operator_contact():
    for filename in ("legal/terms-v157.html", "legal/privacy-v157.html"):
        text = (WEB / filename).read_text(encoding="utf-8")
        assert 'dastlabki huquqiy loyiha' in text.lower()
        assert "<h1>" in text
        assert 'href="/"' in text

def test_legal_links_are_exposed_in_shared_ui():
    text = (WEB / "v157-icons-legal.js").read_text(encoding="utf-8")
    assert "/static/legal/terms-v157.html" in text
    assert "/static/legal/privacy-v157.html" in text

def test_v157_light_is_not_reset_by_legacy_language_script():
    i18n = (WEB / "i18n.js").read_text(encoding="utf-8")
    theme_fn = i18n.split("function applyTheme(){", 1)[1].split("\n}", 1)[0]
    assert "dataset.theme='dark'" not in theme_fn
    assert "theme==='dark'?'dark':'light'" in theme_fn


def test_v157_public_styles_override_legacy_dark_rules():
    css = (WEB / "v157-light.css").read_text(encoding="utf-8")
    assert 'html[data-theme="light"] body.bs93-gold-public' in css
    assert 'html[data-theme="light"] body.pg101.bs93-gold-public #page-home>.hero' in css
