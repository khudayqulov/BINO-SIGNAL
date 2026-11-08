"""Fail CI when high-confidence secrets or secret files enter the source tree.

Only reports filenames, never echoes secret values. This is a narrow guard,
not a replacement for git-history scanning or dedicated scanners (e.g. gitleaks).
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

BLOCKED_NAMES = {
    '.env', 'id_rsa', 'id_ed25519', 'credentials.json',
}
BLOCKED_EXTENSIONS = {'.pem', '.pfx', '.p12', '.key', '.sqlite', '.db', '.dump'}
BLOCKED_PATTERNS = [
    re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),
    re.compile(rb'\bAKIA[A-Z0-9]{16}\b'),
    re.compile(rb'\b[0-9]{6,12}:[A-Za-z0-9_-]{35,}\b'),
]


def candidates():
    result = subprocess.run(['git', '-C', str(ROOT), 'ls-files', '-z'],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            check=False)
    if result.returncode == 0:
        return [ROOT / p.decode('utf-8', 'surrogateescape')
                for p in result.stdout.split(b'\0') if p]
    # ZIP-based code reviews can run without a .git directory.
    excluded = {'data', '.git', '.venv', 'venv', '__pycache__', '.pytest_cache', 'runtime', 'node_modules'}
    return [p for p in ROOT.rglob('*') if p.is_file() and not set(p.relative_to(ROOT).parts) & excluded]


def main():
    suspicious = []
    for p in candidates():
        if not p.is_file():
            continue
        name = p.name.lower()
        if name in BLOCKED_NAMES or name.startswith('.env.') or p.suffix.lower() in BLOCKED_EXTENSIONS:
            suspicious.append((p, 'secret file'))
            continue
        if p.stat().st_size > 2_000_000:
            continue
        raw = p.read_bytes()
        if any(pattern.search(raw) for pattern in BLOCKED_PATTERNS):
            suspicious.append((p, 'credential pattern'))
    if suspicious:
        for path, reason in suspicious:
            print(f'BLOCKED ({reason}): {path.relative_to(ROOT)}')
        return 1
    print('SOURCE SECRET GUARD: PASS (source files only, not Git history)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
