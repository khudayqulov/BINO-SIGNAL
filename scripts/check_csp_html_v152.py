"""Reject HTML inline JavaScript incompatible with BINO SIGNAL's CSP.

The FastAPI security middleware uses script-src 'self' without 'unsafe-inline'.
Maintaining that protection requires all event handlers and scripts to be
external assets or script-free navigation. This scan is read-only.
"""
from __future__ import annotations

import sys
from html.parser import HTMLParser
from pathlib import Path


class CSPSafetyParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.errors: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = {key.lower(): value for key, value in attrs}
        if tag.lower() == 'script' and not attributes.get('src'):
            self.errors.append('Inline <script> cannot run with current CSP')
        for key, value in attrs:
            key = key.lower()
            if key.startswith('on') and len(key) > 2:
                self.errors.append('Inline event handler found: ' + key)
            if key in ('src', 'href', 'action') and (value or '').strip().lower().startswith('javascript:'):
                self.errors.append('javascript: URI found in ' + key)


def scan_project(root: Path) -> dict:
    errors: list[str] = []
    pages = sorted(set(root.glob('*.html')) | set((root / 'web').rglob('*.html')))
    if not pages:
        errors.append('No HTML pages found in repository')
    for path in pages:
        parser = CSPSafetyParser()
        try:
            parser.feed(path.read_text(encoding='utf-8'))
        except (UnicodeDecodeError, OSError, ValueError) as exc:
            errors.append(str(path.relative_to(root)) + ': could not parse (' + type(exc).__name__ + ')')
            continue
        errors.extend(str(path.relative_to(root)) + ': ' + issue for issue in parser.errors)
    return {'pages': len(pages), 'ok': not errors, 'errors': errors}


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    result = scan_project(root)
    print('HTML CSP AUDIT:', result['pages'], 'pages')
    for error in result['errors']:
        print('FAIL:', error)
    print('HTML CSP CHECK:', 'PASS' if result['ok'] else 'FAIL')
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
