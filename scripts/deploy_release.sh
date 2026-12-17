#!/usr/bin/env bash
# Run as the repository owner after fetching and verifying the reviewed main commit.
set -Eeuo pipefail
target=${1:?Supply the full reviewed commit}
domain=bino-signal.duckdns.org
web=bino-signal.service
bot=bino-signal-bot.service
backups=/var/backups/bino-signal
stop() { echo "XATO — $*" >&2; exit 1; }

[[ "$target" =~ ^[0-9a-f]{40}$ ]] || stop "Commit formati xato"
[[ $(git rev-parse FETCH_HEAD) == "$target" ]] || stop "PR versiyasi o‘zgargan"
exec 9>"$(git rev-parse --git-path bino-deploy.lock)"
flock -n 9 || stop "Boshqa deploy davom etmoqda"
old=$(git rev-parse HEAD)
if ! git diff --quiet || ! git diff --cached --quiet; then stop "Mahalliy o‘zgarishlar bor"; fi
[[ "$old" == 1439a1facc15b85f22b6c755cb53775fcbb687c6 || "$old" == "$target" ]] ||
    stop "Server kutilgan PR #36 versiyasida emas"
git merge-base --is-ancestor "$old" "$target" || stop "Git tarixi mos kelmadi"
if ! systemctl is-active --quiet "$web" || ! systemctl is-active --quiet "$bot"; then
    stop "Sayt yoki bot avvaldan faol emas"
fi
echo "Eski versiya — $old"
started=$(date +%s)
sudo -n systemctl start bino-signal-backup.service || stop "Backup bajarilmadi"
for pattern in 'bino_signal_*.dump' 'media_*.tar.gz'; do
    file=$(sudo -n find "$backups" -maxdepth 1 -type f -name "$pattern" -size +0c -newermt "@$started" -print -quit)
    [[ -n "$file" ]] || stop "Yangi zaxira topilmadi — $pattern"
done
echo "BACKUP OK"

health() {
    curl -fs --max-time 4 -H "Host: $domain" http://127.0.0.1:8000/healthz >/dev/null
}
ready() {
    for _ in {1..20}; do
        if systemctl is-active --quiet "$web" && health; then return 0; fi
        sleep 2
    done
    return 1
}
verify_site() {
    local base=$1 path asset
    local files=(web/dist/{citizen,staff}-bundle.*.{css,js})
    [[ ${#files[@]} == 4 ]] || return 1
    for asset in web/index.html web/staff.html web/sw.js web/offline.html "${files[@]}"; do
        case "$asset" in
            web/index.html) path=/ ;;
            web/staff.html) path=/xodim ;;
            web/sw.js) path=/sw.js ;;
            *) path=/static/${asset#web/} ;;
        esac
        curl -fsS --max-time 15 -H "Host: $domain" -H 'Cache-Control: no-cache' "$base$path" |
            cmp -s - "$asset" || return 1
    done
}
rollback() {
    trap - EXIT
    echo "Deploy to‘xtadi. Eski kod tiklanmoqda." >&2
    if git checkout --detach "$old" && sudo -n systemctl restart "$web" &&
       ready && sudo -n systemctl restart "$bot" && sleep 4 && systemctl is-active --quiet "$bot"; then
        echo "Eski kod tiklandi. Baza avtomatik tiklanmadi."
    else
        echo "DIQQAT — tiklashni tekshiring. Eski commit $old" >&2
    fi
    exit 1
}
git checkout --detach "$target"
trap rollback EXIT
sudo -n systemctl restart "$web"
ready || stop "Sayt ishga tushmadi"
verify_site http://127.0.0.1:8000 || stop "Mahalliy fayllar mos kelmadi"
sudo -n systemctl restart "$bot"
sleep 5
if ! systemctl is-active --quiet "$bot" || ! health; then stop "Bot yoki sayt ishga tushmadi"; fi
trap - EXIT
echo "DEPLOY OK — $target"
if verify_site "https://$domain"; then
    echo "JONLI SAYT OK"
else
    echo "DIQQAT — tashqi sayt versiyasi tasdiqlanmadi"
fi
sudo -n python3 scripts/audit_aws_readonly_v153.py --root "$PWD" ||
    echo "DIQQAT — AWS tekshiruvi natijasini ko‘ring"
