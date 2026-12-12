"""Check same-origin static dependencies in HTML pages before shipping a release.

Only checks links explicitly rooted at /static/ or /assets/.
"""
from __future__ import annotations

import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

PAGES = (
    'web/index.html',
    'web/staff.html',
    'web/worker-offline-v62.html',
    'map.html',
    'portal.html',
)


class AssetLinks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.paths = []

    def handle_starttag(self, tag, attrs):
        if tag not in ('script', 'link', 'img', 'source'):
            return
        for name, value in attrs:
            if name not in ('src', 'href') or not value:
                continue
            path = urlsplit(value).path
            if path.startswith('/static/'):
                self.paths.append('web/' + path[len('/static/'):])
            elif path.startswith('/assets/'):
                self.paths.append('assets/' + path[len('/assets/'):])


def staff_page_loads_script(web_dir: Path, filename: str) -> bool:
    parser = AssetLinks()
    parser.feed((web_dir / 'staff.html').read_text(encoding='utf-8'))
    if f'web/{filename}' in parser.paths:
        return True
    marker = f'/* === {filename} === */'
    for path in parser.paths:
        if re.fullmatch(r'web/dist/staff-bundle\.[0-9a-f]+\.js', path):
            bundle = web_dir / path.removeprefix('web/')
            if marker in bundle.read_text(encoding='utf-8').splitlines():
                return True
    return False


def validate_assets(root: Path) -> dict:
    issues = []
    count = 0
    for page in PAGES:
        location = root / page
        if not location.is_file():
            issues.append(page + ': HTML fayli mavjud emas')
            continue
        parser = AssetLinks()
        parser.feed(location.read_text(encoding='utf-8'))
        for path in parser.paths:
            count += 1
            target = root / path
            if not target.is_file():
                issues.append(page + ': manba fayl yetishmayapti: ' + path)
    return {'asset_references': count, 'errors': issues, 'ok': not issues}


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    result = validate_assets(root)
    print('FRONTEND STATIC ASSET SCAN:', result['asset_references'], 'references')
    for error in result['errors']:
        print('FAIL:', error)
    print('FRONTEND ASSET CHECK:', 'PASS' if result['ok'] else 'FAIL')
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
