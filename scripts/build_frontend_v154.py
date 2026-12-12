"""Build the citizen and staff bundles from the ordered source manifest."""

import hashlib
import json
import re
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
WEB_DIR = SCRIPT_DIR.parent / "web"
DIST_DIR = WEB_DIR / "dist"
MANIFEST = SCRIPT_DIR / "frontend_bundles.json"
PAGES = {"citizen": "index.html", "staff": "staff.html"}
EXTENSIONS = ("css", "js")
CSS_URL_RE = re.compile(
    r"""url\(\s*(['"]?)(?!/|https?:|data:|#|\.\./|%23)([^'")]+)\1\s*\)""",
    re.IGNORECASE,
)
CACHE_RE = re.compile(r"bino-public-static-v(\d+)")


def read_source(rel_path: str, ext: str) -> str:
    source = (WEB_DIR / rel_path).read_text(encoding="utf-8")
    header = f"/* === {rel_path} === */\n"
    if ext == "js":
        return f";\n{header}{source}"

    source = re.sub(r"""@charset\s+["'][^"']+["']\s*;""", "", source, flags=re.IGNORECASE)
    if "/" not in rel_path:
        source = CSS_URL_RE.sub(r"url(\1../\2\1)", source)
    return header + source


def bundle_pattern(prefix: str, ext: str) -> str:
    return rf"{prefix}-bundle\.[0-9a-f]+\.{ext}"


def update_references(path: Path, bundles: dict[tuple[str, str], str]) -> str:
    original = path.read_text(encoding="utf-8")
    updated = original
    for (prefix, ext), filename in bundles.items():
        updated, count = re.subn(
            rf"/static/dist/{bundle_pattern(prefix, ext)}",
            f"/static/dist/{filename}",
            updated,
        )
        if count != 1:
            raise ValueError(f"{path.name} must reference exactly one {prefix} {ext} bundle")

    if path.name == "sw.js" and updated != original:
        updated, count = CACHE_RE.subn(
            lambda match: f"bino-public-static-v{int(match[1]) + 1}", updated, count=1,
        )
        if count != 1:
            raise ValueError("sw.js must declare a versioned static cache")
    return updated


def write_if_changed(path: Path, content: str) -> None:
    if not path.exists() or path.read_text(encoding="utf-8") != content:
        path.write_text(content, encoding="utf-8", newline="\n")


def build_all() -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    bundles: dict[tuple[str, str], str] = {}
    contents: dict[str, str] = {}
    updates: dict[Path, str] = {}

    for prefix, page in PAGES.items():
        page_bundles = {}
        for ext in EXTENSIONS:
            sources = manifest[prefix][ext]
            if not sources:
                raise ValueError(f"No {ext} sources for {prefix}")
            content = "\n".join(read_source(path, ext) for path in sources)
            digest = hashlib.sha256(content.encode("utf-8")).hexdigest()[:10]
            filename = f"{prefix}-bundle.{digest}.{ext}"
            contents[filename] = content
            page_bundles[prefix, ext] = filename
        bundles.update(page_bundles)
        page_path = WEB_DIR / page
        updates[page_path] = update_references(page_path, page_bundles)

    sw_path = WEB_DIR / "sw.js"
    updates[sw_path] = update_references(sw_path, bundles)

    # Validate all sources and references before publishing any files.
    DIST_DIR.mkdir(exist_ok=True)
    for filename, content in contents.items():
        write_if_changed(DIST_DIR / filename, content)
    for path, content in updates.items():
        write_if_changed(path, content)

    for (prefix, ext), filename in bundles.items():
        pattern = bundle_pattern(prefix, ext)
        for old in DIST_DIR.glob(f"{prefix}-bundle.*.{ext}"):
            if old.name != filename and old.is_file() and re.fullmatch(pattern, old.name):
                old.unlink()
        print(f"{prefix}: {len(manifest[prefix][ext])} {ext.upper()} sources -> {filename}")


if __name__ == "__main__":
    build_all()
