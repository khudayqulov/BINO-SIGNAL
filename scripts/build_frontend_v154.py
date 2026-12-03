import hashlib
import re
from pathlib import Path

WEB_DIR = Path("web")
DIST_DIR = WEB_DIR / "dist"
DIST_DIR.mkdir(exist_ok=True)

LINK_RE = re.compile(r"<link\b[^>]*?>", re.IGNORECASE | re.DOTALL)
SCRIPT_RE = re.compile(r"<script\b[^>]*?>\s*</script>", re.IGNORECASE | re.DOTALL)
CSS_URL_RE = re.compile(r"""url\(\s*(['"]?)(?!/|https?:|data:|#|\.\./|%23)([^'")]+)\1\s*\)""", re.IGNORECASE)
HEADER_RE = re.compile(r"^/\* === (.+?) === \*/$", re.MULTILINE)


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


def _files_from_existing_bundle(prefix: str, ext: str) -> list[str]:
    candidates = sorted(DIST_DIR.glob(f"{prefix}-bundle.*.{ext}"))
    if not candidates:
        return []
    text = candidates[0].read_text(encoding="utf-8")
    return [f for f in HEADER_RE.findall(text) if (WEB_DIR / f).is_file()]


def bundle_page(page_name: str, prefix: str, existing_css: list[str], existing_js: list[str]) -> tuple[str, str, int, int]:
    bak_path = WEB_DIR / f"{page_name}.bak"
    out_path = WEB_DIR / page_name
    from_bak = bak_path.exists()
    html = (bak_path if from_bak else out_path).read_text(encoding="utf-8")

    css_files: list[str] = []
    if from_bak:
        for m in LINK_RE.finditer(html):
            tag = m.group(0)
            rel = (_extract_attr(tag, "rel") or "").lower()
            href = _extract_attr(tag, "href") or ""
            if "stylesheet" in rel and href.startswith("/static/"):
                clean = href.removeprefix("/static/").split("?", 1)[0]
                if (WEB_DIR / clean).is_file():
                    css_files.append(clean)
        css_files.append("ui-upgrade-v154.css")
    else:
        css_files = existing_css

    js_files: list[str] = []
    if from_bak:
        for m in SCRIPT_RE.finditer(html):
            tag = m.group(0)
            src = _extract_attr(tag, "src") or ""
            if src.startswith("/static/"):
                clean = src.removeprefix("/static/").split("?", 1)[0]
                if (WEB_DIR / clean).is_file():
                    js_files.append(clean)
        js_files.append("ui-upgrade-v154.js")
    else:
        js_files = existing_js

    css_content = "\n".join(_read_css(f) for f in css_files)
    css_hash = hashlib.sha256(css_content.encode("utf-8")).hexdigest()[:10]
    css_bundle = f"{prefix}-bundle.{css_hash}.css"
    (DIST_DIR / css_bundle).write_text(css_content, encoding="utf-8")

    js_content = "\n".join(_read_js(f) for f in js_files)
    js_hash = hashlib.sha256(js_content.encode("utf-8")).hexdigest()[:10]
    js_bundle = f"{prefix}-bundle.{js_hash}.js"
    (DIST_DIR / js_bundle).write_text(js_content, encoding="utf-8")

    if from_bak:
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
    else:
        html = re.sub(
            rf"/static/dist/{re.escape(prefix)}-bundle\.[0-9a-f]+\.css",
            f"/static/dist/{css_bundle}",
            html,
        )
        html = re.sub(
            rf"/static/dist/{re.escape(prefix)}-bundle\.[0-9a-f]+\.js",
            f"/static/dist/{js_bundle}",
            html,
        )

    out_path.write_text(html, encoding="utf-8")
    return css_bundle, js_bundle, len(css_files), len(js_files)


def build_all():
    manifests = {
        "citizen": (_files_from_existing_bundle("citizen", "css"), _files_from_existing_bundle("citizen", "js")),
        "staff": (_files_from_existing_bundle("staff", "css"), _files_from_existing_bundle("staff", "js")),
    }

    for old in DIST_DIR.glob("*"):
        if old.is_file():
            old.unlink()

    c_css, c_js, c_css_n, c_js_n = bundle_page("index.html", "citizen", *manifests["citizen"])
    s_css, s_js, s_css_n, s_js_n = bundle_page("staff.html", "staff", *manifests["staff"])

    sw_bak = WEB_DIR / "sw.js.bak"
    sw_out = WEB_DIR / "sw.js"
    if sw_bak.exists():
        sw = sw_bak.read_text(encoding="utf-8")
        extra_assets = f"'/static/dist/{c_css}','/static/dist/{c_js}','/static/dist/{s_css}','/static/dist/{s_js}'"
        sw = sw.replace("'/static/offline-worker-v62.css'", f"'/static/offline-worker-v62.css',{extra_assets}")
        sw_out.write_text(sw, encoding="utf-8")
    elif sw_out.exists():
        old_sw = sw_out.read_text(encoding="utf-8")
        sw = re.sub(r"/static/dist/citizen-bundle\.[0-9a-f]+\.css", f"/static/dist/{c_css}", old_sw)
        sw = re.sub(r"/static/dist/citizen-bundle\.[0-9a-f]+\.js", f"/static/dist/{c_js}", sw)
        sw = re.sub(r"/static/dist/staff-bundle\.[0-9a-f]+\.css", f"/static/dist/{s_css}", sw)
        sw = re.sub(r"/static/dist/staff-bundle\.[0-9a-f]+\.js", f"/static/dist/{s_js}", sw)
        if sw != old_sw:
            sw = re.sub(
                r"bino-public-static-v(\d+)",
                lambda m: f"bino-public-static-v{int(m.group(1)) + 1}",
                sw,
                count=1,
            )
            sw_out.write_text(sw, encoding="utf-8")

    print(f"index.html: {c_css_n} ta CSS -> {c_css}, {c_js_n} ta JS -> {c_js}")
    print(f"staff.html: {s_css_n} ta CSS -> {s_css}, {s_js_n} ta JS -> {s_js}")


if __name__ == "__main__":
    build_all()
