"""v140 citizen advertising entry and admin publishing contract tests.

The v139 smoke test covers the actual FastAPI create -> public/list DB flow.
These checks pin the UI wiring and safe default for publishing.
"""
from html.parser import HTMLParser
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent


class AdsFormParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_status = False
        self.default_status = None
        self.price_default = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "select" and a.get("id") == "campaign-status":
            self.in_status = True
        if tag == "option" and self.in_status and "selected" in a:
            self.default_status = a.get("value")
        if tag == "input" and a.get("id") == "campaign-price":
            self.price_default = a.get("value")

    def handle_endtag(self, tag):
        if tag == "select":
            self.in_status = False


def test_citizen_ad_entry_is_public_and_linked():
    home = (ROOT / "web/index.html").read_text(encoding="utf-8")
    assert 'class="bs76-citizen-card bino-citizen-ads-card-v140"' in home
    assert 'href="/reklamalar"' in home
    assert '/static/ads-citizen-v140.js?v=140' in home
    assert 'id="bino-ads-count-v140"' in home
    assert "/api/ads/public/list" in (
        ROOT / "web/ads-citizen-v140.js"
    ).read_text(encoding="utf-8")


def test_ad_admin_defaults_to_visible_publication():
    html = (ROOT / "web/ads-admin-v138.html").read_text(encoding="utf-8")
    js = (ROOT / "web/ads-admin-v138.js").read_text(encoding="utf-8")
    parser = AdsFormParser()
    parser.feed(html)
    assert parser.default_status == "active"
    assert parser.price_default == "0"
    assert 'id="campaign-publish-result-v140"' in html
    assert "Saqlash va e’lon qilish" in html
    assert "const publicData = await api('/api/ads/public/list')" in js
    assert "publicData.items.some(ad => ad.id === created.id)" in js
    assert "$('business-select').value = String(created.id)" in js


def test_catalog_auto_refresh_does_not_require_push():
    js = (ROOT / "web/ads-public-v139.js").read_text(encoding="utf-8")
    assert "window.setInterval(" in js
    assert "visibilitychange" in js
    assert "if (!document.hidden) loadAds()" in js
