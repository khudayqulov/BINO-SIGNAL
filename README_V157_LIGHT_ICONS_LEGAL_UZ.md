# BINO SIGNAL V157 — light UI, SVG icons, legal drafts

This branch is **a review candidate**, not a production deployment.

## Included
- Light-first styling shared by citizen, staff, and ADS admin pages.
- Inline SVG icon substitutions for selected visible emoji while preserving existing interaction handlers.
- Linked draft Terms of Use and Privacy Policy served as static pages under `/static/legal/`.
- Dark theme remains a possible explicit `data-theme="dark"` state.

## Important limitations
- Not every emoji on every dynamically rendered page has been replaced. Audit all workflows before claiming complete icon migration.
- The old theme consists of multiple CSS layers; inspect contrast and responsiveness manually on desktop and mobile.
- Legal pages are **drafts**. Confirm operator identity/contact, retention periods, lawful processing bases, user requests, vendors/data flows, and required consent before public release.
- No new checkbox or legal consent record was added to backend: do not describe the current flow as collecting consent to new Terms.
- No database, authentication, API, or AWS configuration modified.

## Check
```bash
python -m pytest -q tests/test_v157_light_legal.py
python scripts/check_source_secrets.py
python -m pytest -q tests
```

## Manual QA
Check public report submission, phone verification, map selection, staff/admin authentication, ads, theme contrast, mobile navigation, and legal links.
