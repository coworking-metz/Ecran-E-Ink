#!/usr/bin/env bash
# Prépare une carte SD pour le Pi : écrit Raspberry Pi OS Lite 32 bits, puis configure le premier démarrage
# (utilisateur, clé SSH, Wi-Fi, SPI, journal persistant, instantané de diagnostic dans la partition de démarrage).
#
#   WIFI_SSID=… WIFI_PSK=… PI_PASSWORD=… SSH_PUBKEY=~/.ssh/xxx.pub pi/flash-sd.sh /dev/sdX
#
# Variables : PI_HOSTNAME (défaut eink), PI_USER (eink), WIFI_COUNTRY (FR), TIMEZONE (Europe/Paris),
#             IMAGE (chemin d'un .img.xz déjà téléchargé), ASSUME_YES=1 (pas de confirmation), ALLOW_LARGE=1 (disque > 256 Go).
# Les secrets ne viennent que de l'environnement : rien n'est écrit dans le dépôt, tout part sur la carte.
# Le Wi-Fi est un profil NetworkManager écrit directement (via netplan, le pays Wi-Fi se perd et NetworkManager
# ajoute SAE/FT, que la puce du Zero W gère mal).
set -euo pipefail

SUDO=${SUDO-sudo} # vide dans les tests
PI_HOSTNAME=${PI_HOSTNAME:-eink}
PI_USER=${PI_USER:-eink}
WIFI_COUNTRY=${WIFI_COUNTRY:-FR}
TIMEZONE=${TIMEZONE:-Europe/Paris}

die() { echo "Erreur : $*" >&2; exit 1; }

# put <mode> <fichier> : écrit l'entrée standard dans le fichier (dossiers créés au besoin).
put() {
  $SUDO mkdir -p "$(dirname "$2")"
  $SUDO tee "$2" >/dev/null
  $SUDO chmod "$1" "$2"
}

part() { case "$1" in *[0-9]) echo "${1}p$2" ;; *) echo "${1}$2" ;; esac; }

unmount_all() {
  local p
  for p in $(lsblk -lnpo NAME "$1" | tail -n +2); do
    if findmnt -rn "$p" >/dev/null; then
      udisksctl unmount -b "$p" >/dev/null 2>&1 || $SUDO umount "$p" || true
    fi
  done
  if lsblk -lnpo MOUNTPOINTS "$1" | grep -q .; then die "$1 est encore monté (fermer le gestionnaire de fichiers ?)"; fi
}

check_device() {
  local dev=$1 name
  [ -b "$dev" ] || die "$dev n'est pas un périphérique bloc"
  name=$(basename "$dev")
  [ -e "/sys/block/$name" ] || die "donner le disque entier (ex. /dev/sda), pas une partition"
  [ "$(cat "/sys/block/$name/removable")" = 1 ] || die "$dev n'est pas amovible : refus"
  if lsblk -lnpo MOUNTPOINTS "$dev" | grep -qE '^/(boot.*)?$'; then die "$dev porte le système de cette machine : refus"; fi
  local bytes
  bytes=$(lsblk -bdno SIZE "$dev")
  if [ "$bytes" -gt 256000000000 ] && [ "${ALLOW_LARGE:-}" != 1 ]; then die "$dev fait plus de 256 Go (ALLOW_LARGE=1 pour confirmer)"; fi
}

fetch_image() {
  if [ -n "${IMAGE:-}" ]; then [ -f "$IMAGE" ] || die "image introuvable : $IMAGE"; echo "$IMAGE"; return; fi
  local cache=${XDG_CACHE_HOME:-$HOME/.cache}/eink-pi base=https://downloads.raspberrypi.com/raspios_lite_armhf/images dir file
  mkdir -p "$cache"
  dir=$(curl -fsS "$base/" | grep -o 'raspios_lite_armhf-[0-9-]*' | sort -u | tail -1)
  file=$(curl -fsS "$base/$dir/" | grep -o '[0-9-]*-raspios-[a-z]*-armhf-lite\.img\.xz' | sort -u | tail -1)
  [ -n "$file" ] || die "image introuvable dans $base/$dir"
  (
    cd "$cache"
    [ -f "$file" ] || curl -fL -o "$file" "$base/$dir/$file"
    curl -fsS -o "$file.sha256" "$base/$dir/$file.sha256"
    sha256sum -c "$file.sha256" >&2
  )
  echo "$cache/$file"
}

configure_boot() {
  local boot=$1 hash
  hash=$(openssl passwd -6 -stdin <<<"$PI_PASSWORD")
  # SPI actif (le Pi n'a qu'un [all] en fin de config.txt : un ajout en fin de fichier l'y place)
  if grep -q '^#dtparam=spi=on' "$boot/config.txt"; then
    $SUDO sed -i 's/^#dtparam=spi=on/dtparam=spi=on/' "$boot/config.txt"
  elif ! grep -q '^dtparam=spi=on' "$boot/config.txt"; then
    echo 'dtparam=spi=on' | $SUDO tee -a "$boot/config.txt" >/dev/null
  fi
  # Pays Wi-Fi dès le noyau (sans lui, le domaine « monde » masque les canaux 12-13)
  if ! grep -q 'cfg80211.ieee80211_regdom=' "$boot/cmdline.txt"; then
    $SUDO sed -i -E "s/[[:space:]]*\$/ cfg80211.ieee80211_regdom=$WIFI_COUNTRY/" "$boot/cmdline.txt"
  fi
  put 644 "$boot/user-data" <<EOF
#cloud-config
hostname: $PI_HOSTNAME
manage_etc_hosts: true
timezone: $TIMEZONE
keyboard:
  layout: fr
ssh_pwauth: true
users:
- name: $PI_USER
  gecos: Ecran e-ink
  groups: [sudo, adm, dialout, cdrom, audio, video, plugdev, users, input, netdev, gpio, i2c, spi]
  shell: /bin/bash
  lock_passwd: false
  passwd: $hash
  sudo: ALL=(ALL) ALL
  ssh_authorized_keys:
  - $(cat "$SSH_PUBKEY")
runcmd:
- [ systemctl, enable, --now, ssh ]
EOF
}

configure_root() {
  local root=$1
  put 600 "$root/etc/NetworkManager/system-connections/wifi.nmconnection" <<EOF
[connection]
id=$WIFI_SSID
uuid=$(cat /proc/sys/kernel/random/uuid)
type=wifi
interface-name=wlan0
autoconnect=true
autoconnect-priority=10

[wifi]
mode=infrastructure
ssid=$WIFI_SSID

[wifi-security]
key-mgmt=wpa-psk
psk=$WIFI_PSK

[ipv4]
method=auto

[ipv6]
method=auto
EOF
  # Journal sur la carte (sans cela, rien à relire après un plantage) ; écriture fréquente pour ne pas perdre la fin.
  put 644 "$root/etc/systemd/journald.conf.d/persistent.conf" <<'EOF'
[Journal]
Storage=persistent
SyncIntervalSec=30s
EOF
  put 755 "$root/usr/local/sbin/eink-diag" <<'EOF'
#!/bin/sh
# Instantané réseau/système dans la partition de démarrage (FAT) : lisible depuis un PC, même sans réseau.
# Écrit à 90 s puis à 5 min de démarrage ; ne contient aucun secret.
OUT=/boot/firmware/diag.txt
dump() {
  {
    echo "== $(date -u '+%F %T') UTC, $(uptime)"
    echo "== alimentation (0x0 = rien à signaler)"; vcgencmd get_throttled 2>&1
    echo "== adresses"; ip -br addr
    echo "== Wi-Fi"; iw dev wlan0 link 2>&1
    echo "== NetworkManager"; nmcli -t -f DEVICE,TYPE,STATE,CONNECTION device 2>&1
    echo "== réseaux vus"; nmcli -f SSID,BSSID,CHAN,SIGNAL dev wifi list 2>&1 | head -20
    echo "== NetworkManager / wpa_supplicant (fin)"; journalctl -b -u NetworkManager -u wpa_supplicant --no-pager 2>&1 | tail -80
    echo "== avertissements du démarrage"; journalctl -b -p warning --no-pager 2>&1 | tail -60
    echo "== noyau (fin)"; dmesg | tail -40
  } > "$OUT.tmp" 2>&1 && mv "$OUT.tmp" "$OUT"
  sync
}
sleep 90; dump
sleep 210; dump
EOF
  put 644 "$root/etc/systemd/system/eink-diag.service" <<'EOF'
[Unit]
Description=Instantané de diagnostic dans la partition de démarrage
After=multi-user.target

[Service]
Type=simple
ExecStart=/usr/local/sbin/eink-diag

[Install]
WantedBy=multi-user.target
EOF
  $SUDO mkdir -p "$root/etc/systemd/system/multi-user.target.wants"
  $SUDO ln -sf /etc/systemd/system/eink-diag.service "$root/etc/systemd/system/multi-user.target.wants/eink-diag.service"
}

main() {
  local dev=${1:-}
  [ -n "$dev" ] || die "usage : WIFI_SSID=… WIFI_PSK=… PI_PASSWORD=… SSH_PUBKEY=… $0 /dev/sdX"
  : "${WIFI_SSID:?WIFI_SSID manquant}" "${WIFI_PSK:?WIFI_PSK manquant}" "${PI_PASSWORD:?PI_PASSWORD manquant}" "${SSH_PUBKEY:?SSH_PUBKEY manquant}"
  [ -f "$SSH_PUBKEY" ] || die "clé publique introuvable : $SSH_PUBKEY"
  case "$WIFI_SSID$WIFI_PSK" in *$'\n'*) die "retour à la ligne interdit dans le SSID ou le mot de passe Wi-Fi" ;; esac
  [ "${#WIFI_PSK}" -ge 8 ] && [ "${#WIFI_PSK}" -le 63 ] || die "le mot de passe Wi-Fi (WPA2) fait 8 à 63 caractères"

  check_device "$dev"
  echo "Disque : $dev, $(lsblk -dno SIZE,MODEL "$dev") : TOUT SERA EFFACÉ."
  if [ "${ASSUME_YES:-}" != 1 ]; then
    read -rp "Taper « $(basename "$dev") » pour continuer : " answer
    [ "$answer" = "$(basename "$dev")" ] || die "annulé"
  fi
  unmount_all "$dev"
  local img
  img=$(fetch_image)

  echo "Écriture de $(basename "$img") sur $dev…"
  xzcat "$img" | $SUDO dd of="$dev" bs=4M conv=fsync status=none
  $SUDO partprobe "$dev"
  sleep 2
  unmount_all "$dev" # le bureau remonte la carte dès que les partitions apparaissent

  local tmp
  tmp=$(mktemp -d)
  trap '$SUDO umount "$tmp/boot" "$tmp/root" 2>/dev/null || true; rmdir "$tmp/boot" "$tmp/root" "$tmp" 2>/dev/null || true' EXIT
  mkdir "$tmp/boot" "$tmp/root"
  $SUDO mount "$(part "$dev" 1)" "$tmp/boot"
  $SUDO mount "$(part "$dev" 2)" "$tmp/root"
  configure_boot "$tmp/boot"
  configure_root "$tmp/root"
  sync
  $SUDO umount "$tmp/boot" "$tmp/root"
  unmount_all "$dev"
  echo "Carte prête (hostname $PI_HOSTNAME, utilisateur $PI_USER). Premier démarrage : 3 à 5 minutes sur un Zero W."
  echo "Après le démarrage, la partition de démarrage contient diag.txt (voir pi/card-journal.sh)."
}

if [ "${FLASH_LIB:-}" != 1 ]; then main "$@"; fi
