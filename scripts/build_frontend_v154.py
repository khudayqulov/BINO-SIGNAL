import hashlib
import re
from pathlib import Path

WEB_DIR = Path("web")
DIST_DIR = WEB_DIR / "dist"
DIST_DIR.mkdir(exist_ok=True)

LINK_RE = re.compile(r"<link\b[^>]*?>", re.IGNORECASE | re.DOTALL)
SCRIPT_RE = re.compile(r"<script\b[^>]*?>\s*</script>", re.IGNORECASE | re.DOTALL)
CSS_URL_RE = re.compile(r"""url\(\s*(['"]?)(?!/|https?:|data:|#|\.\./)([^'")]+)\1\s*\)""", re.IGNORECASE)


def _extract_attr(tag: str, attr: str) -> str | None:
    m = re.search(rf"""\b{attr}\s*=\s*(['"])(.*?)\1""", tag, re.IGNORECASE | re.DOTALL)
    return m.group(2) if m else None


def _read_css(rel_path: str) -> str:
    fpath = WEB_DIR / rel_path
    text = fpath.read_text(encoding="utf-8")
    text = re.sub(r'@charset\s+["\'][^"\']+["\']\s*;', "", text, flags=re.IGNORECASE)
    if "/" not in rel_path:
        text = CSS_URL_RE.sub(r"url(\1../\2\1)", text)
    return f"/* === {rel_path} === */\n{text}"


def _read_js(rel_path: str) -> str:
    fpath = WEB_DIR / rel_path
    text = fpath.read_text(encoding="utf-8")
    return f";\n/* === {rel_path} === */\n{text}"


def bundle_page(page_name: str, prefix: str) -> tuple[str, str, int, int]:
    bak_path = WEB_DIR / f"{page_name}.bak"
    out_path = WEB_DIR / page_name
    html = bak_path.read_text(encoding="utf-8")

    css_files: list[str] = []
    for m in LINK_RE.finditer(html):
        tag = m.group(0)
        rel = (_extract_attr(tag, "rel") or "").lower()
        href = _extract_attr(tag, "href") or ""
        if "stylesheet" in rel and href.startswith("/static/"):
            clean = href.removeprefix("/static/").split("?", 1)[0]
            if (WEB_DIR / clean).is_file():
                css_files.append(clean)

    js_files: list[str] = []
    for m in SCRIPT_RE.finditer(html):
        tag = m.group(0)
        src = _extract_attr(tag, "src") or ""
        if src.startswith("/static/"):
            clean = src.removeprefix("/static/").split("?", 1)[0]
            if (WEB_DIR / clean).is_file():
                js_files.append(clean)

    css_files.append("ui-upgrade-v154.css")
    css_content = "\n".join(_read_css(f) for f in css_files)
    css_hash = hashlib.sha256(css_content.encode("utf-8")).hexdigest()[:10]
    css_bundle = f"{prefix}-bundle.{css_hash}.css"
    (DIST_DIR / css_bundle).write_text(css_content, encoding="utf-8")

    js_files.append("ui-upgrade-v154.js")
    js_content = "\n".join(_read_js(f) for f in js_files)
    js_hash = hashlib.sha256(js_content.encode("utf-8")).hexdigest()[:10]
    js_bundle = f"{prefix}-bundle.{js_hash}.js"
    (DIST_DIR / js_bundle).write_text(js_content, encoding="utf-8")

    css_set = set(css_files)
    css_inserted = False

    def replace_css(match: re.Match) -> str:
        nonlocal css_inserted
        tag = match.group(0)
        rel = (_extract_attr(tag, "rel") or "").lower()
        href = _extract_attr(tag, "href") or ""
        if "stylesheet" in rel and href.startswith("/static/"):
            clean = href.removeprefix("/static/").split("?", 1)[0]
            if clean in css_set:
                if not css_inserted:
                    css_inserted = True
                    return f'<link rel="stylesheet" href="/static/dist/{css_bundle}">'
                return ""
        return tag

    js_set = set(js_files)
    js_inserted = False

    def replace_js(match: re.Match) -> str:
        nonlocal js_inserted
        tag = match.group(0)
        src = _extract_attr(tag, "src") or ""
        if src.startswith("/static/"):
            clean = src.removeprefix("/static/").split("?", 1)[0]
            if clean in js_set:
                if not js_inserted:
                    js_inserted = True
                    return f'<script defer src="/static/dist/{js_bundle}"></script>'
                return ""
        return tag

    html = LINK_RE.sub(replace_css, html)
    html = SCRIPT_RE.sub(replace_js, html)
    out_path.write_text(html, encoding="utf-8")
    return css_bundle, js_bundle, len(css_files), len(js_files)


def build_all():
    for old in DIST_DIR.glob("*"):
        if old.is_file():
            old.unlink()

    c_css, c_js, c_css_n, c_js_n = bundle_page("index.html", "citizen")
    s_css, s_js, s_css_n, s_js_n = bundle_page("staff.html", "staff")

    sw_bak = WEB_DIR / "sw.js.bak"
    sw_out = WEB_DIR / "sw.js"
    if sw_bak.exists():
        sw = sw_bak.read_text(encoding="utf-8")
        extra_assets = f"'/static/dist/{c_css}','/static/dist/{c_js}','/static/dist/{s_css}','/static/dist/{s_js}'"
        sw = sw.replace("'/static/offline-worker-v62.css'", f"'/static/offline-worker-v62.css',{extra_assets}")
        sw_out.write_text(sw, encoding="utf-8")

    print(f"index.html: {c_css_n} ta CSS -> {c_css}, {c_js_n} ta JS -> {c_js}")
    print(f"staff.html: {s_css_n} ta CSS -> {s_css}, {s_js_n} ta JS -> {s_js}")


if __name__ == "__main__":
    build_all()
