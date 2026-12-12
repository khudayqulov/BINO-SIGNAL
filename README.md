# BINO SIGNAL

Civic Issue Reporting and Management Platform.

## Technology
- Python FastAPI
- PostgreSQL
- JavaScript
- Telegram Bot
- AWS EC2

## Deployment
GitHub Actions CI with controlled AWS deployment.

## Security
Production publication remains restricted until final approval.
GitHub to AWS deployment test

## Security review (2026-11-08)

See `SECURITY_AUDIT_2026-11-08.md` for reviewed controls, test evidence,
remaining deployment risks, and the intentionally enforced publication lock.

Before deploying changes, verify GitHub Actions status. Locally run:

```bash
python -m pip install -r requirements.txt
python scripts/check_source_secrets.py
python -m pytest -q tests
```

After editing frontend assets, run `python scripts/build_frontend_v154.py`.
The load order for the citizen and staff bundles is defined in
`scripts/frontend_bundles.json`.

For a local Nginx reverse proxy, `TRUSTED_PROXY_IPS=127.0.0.1,::1` is an
**explicit opt-in** and is only safe when Nginx overrides `X-Real-IP` using
`$remote_addr` and Uvicorn is not directly Internet-accessible. Without this
opt-in, FastAPI uses the socket peer for its per-process rate limits.

The new offline worker UI checks the active worker ID before displaying locally
cached notes; IndexedDB notes remain unencrypted and must not contain PII.

Do not include `.env`, database files, tokens, SSH keys or personal data in
code archives. Production and public publication remain locked.
