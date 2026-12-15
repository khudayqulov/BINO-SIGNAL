#!/usr/bin/env bash
# Run from the live checkout as ubuntu. The caller supplies the pinned tools revision.
set -euo pipefail
revision=${1:?Missing revision}
[[ $revision =~ ^[0-9a-f]{40}$ && $(git rev-parse HEAD:app/main.py) == "$(git rev-parse "$revision:app/main.py")" ]] || exit 1
[[ $(id -u) != 0 ]] || exit 1
sudo -n true
worker=$(git show "$revision:scripts/verify_recovery.py")
backup=/var/backups/bino-signal
verify_archive() {
    local kind=$1 pattern=$2 latest archive
    latest=$(sudo -n find "$backup" -maxdepth 1 -type f -name "$pattern" -size +0c -printf '%T@ %p\n' | sort -rn | sed -n '1p')
    archive=${latest#* }
    [[ -n "$archive" ]] || return 1
    shift 2
    sudo -n cat -- "$archive" | sudo -n systemd-run --quiet --wait --pipe --collect \
        -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p ProtectHome=yes \
        -p ProtectSystem=strict -p NoNewPrivileges=yes -p RuntimeMaxSec=600 \
        -p MemoryMax=384M -p LimitCORE=0 -p CPUQuota=50% -p Nice=15 \
        /usr/bin/python3 -I -c "$worker" "$kind" "$@"
}

if [[ ${2:-} == --telegram ]]; then
    git show "$revision:scripts/verify_telegram_delivery.py" | .venv/bin/python -
    exit
fi
pgbin=$(pg_lsclusters --no-header | awk '$3 == 5432 && $4 == "online" {print "/usr/lib/postgresql/"$1"/bin"}')
[[ -x "$pgbin/initdb" ]] || { echo 'PostgreSQL 5432 not found'; exit 1; }
verify_archive db 'bino_signal_*.dump' --bin "$pgbin"
verify_archive media 'media_*.tar.gz'
