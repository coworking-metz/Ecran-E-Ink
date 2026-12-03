#!/usr/bin/env bash
# Teste la configuration écrite par pi/flash-sd.sh sur de faux dossiers boot/root (aucun disque touché).
set -euo pipefail
cd "$(dirname "$0")/../.."

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
boot=$tmp/boot root=$tmp/root
mkdir -p "$boot" "$root"
printf '# Options\n#dtparam=spi=on\n\n[all]\n' > "$boot/config.txt"
printf 'console=tty1 root=PARTUUID=abc rootwait\n' > "$boot/cmdline.txt"
echo 'ssh-ed25519 AAAAFAKEKEY test@test' > "$tmp/key.pub"

export FLASH_LIB=1 SUDO= PI_HOSTNAME=hote-test PI_USER=util-test WIFI_COUNTRY=FR
export WIFI_SSID='Reseau test' WIFI_PSK='motdepasse-wifi-test' PI_PASSWORD='mdp-utilisateur-test' SSH_PUBKEY="$tmp/key.pub"
# shellcheck source=../flash-sd.sh
source pi/flash-sd.sh

fail() { echo "ÉCHEC : $*" >&2; exit 1; }
count() { grep -c -- "$1" "$2" || true; }

for _ in 1 2; do # deux passes : la configuration doit être idempotente
  configure_boot "$boot"
  configure_root "$root"
done

[ "$(count '^dtparam=spi=on' "$boot/config.txt")" = 1 ] || fail "SPI : une seule ligne attendue"
[ "$(count '^#dtparam=spi' "$boot/config.txt")" = 0 ] || fail "SPI : la ligne commentée devait disparaître"
[ "$(grep -o 'cfg80211.ieee80211_regdom=FR' "$boot/cmdline.txt" | wc -l)" = 1 ] || fail "pays Wi-Fi : une seule occurrence attendue"
[ "$(wc -l < "$boot/cmdline.txt")" = 1 ] || fail "cmdline.txt doit rester sur une ligne"
grep -q 'hostname: hote-test' "$boot/user-data" || fail "hostname"
grep -q 'name: util-test' "$boot/user-data" || fail "utilisateur"
grep -q 'AAAAFAKEKEY' "$boot/user-data" || fail "clé SSH"
grep -q 'passwd: \$6\$' "$boot/user-data" || fail "mot de passe non haché"
grep -q 'mdp-utilisateur-test' "$boot/user-data" && fail "mot de passe en clair dans user-data"
wifi=$root/etc/NetworkManager/system-connections/wifi.nmconnection
grep -q '^ssid=Reseau test$' "$wifi" || fail "SSID"
grep -q '^key-mgmt=wpa-psk$' "$wifi" || fail "WPA-PSK strict"
grep -q 'SAE\|FT' "$wifi" && fail "pas de SAE/FT dans le profil"
[ "$(stat -c %a "$wifi")" = 600 ] || fail "profil Wi-Fi en 600"
grep -q 'Storage=persistent' "$root/etc/systemd/journald.conf.d/persistent.conf" || fail "journal persistant"
[ -x "$root/usr/local/sbin/eink-diag" ] || fail "script de diagnostic exécutable"
[ "$(readlink "$root/etc/systemd/system/multi-user.target.wants/eink-diag.service")" = /etc/systemd/system/eink-diag.service ] || fail "service de diagnostic activé"
grep -q 'motdepasse-wifi-test\|mdp-utilisateur-test' "$root/usr/local/sbin/eink-diag" && fail "secret dans le script de diagnostic"
echo OK
