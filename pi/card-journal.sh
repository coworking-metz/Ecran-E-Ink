#!/usr/bin/env bash
# Lit, en lecture seule, les traces laissées par un Pi sur sa carte SD (carte dans le lecteur du PC).
#   pi/card-journal.sh [/dev/sdX]      sans argument : le seul disque amovible détecté
# Affiche diag.txt (partition de démarrage), la liste des démarrages, puis pour le dernier la fin du journal
# et les lignes réseau / USB / alimentation. EXTRACT_LINES=<n> règle la longueur des extraits (80 par défaut).
set -euo pipefail

SUDO=${SUDO-sudo}
N=${EXTRACT_LINES:-80}

dev=${1:-}
if [ -z "$dev" ]; then
  mapfile -t found < <(lsblk -dnpo NAME,RM,TYPE | awk '$2 == 1 && $3 == "disk" {print $1}')
  [ "${#found[@]}" -eq 1 ] || { echo "Disque amovible ambigu (${#found[@]} trouvés) : donner /dev/sdX" >&2; exit 1; }
  dev=${found[0]}
fi
case "$dev" in *[0-9]) p=p ;; *) p= ;; esac

# Le bureau monte la carte dès qu'elle apparaît (en lecture-écriture) : la démonter avant de la remonter en lecture seule.
for part in $(lsblk -lnpo NAME "$dev" | tail -n +2); do
  if findmnt -rn "$part" >/dev/null; then
    udisksctl unmount -b "$part" >/dev/null 2>&1 || $SUDO umount "$part"
  fi
done

tmp=$(mktemp -d)
trap '$SUDO umount "$tmp/boot" "$tmp/root" 2>/dev/null || true; rmdir "$tmp/boot" "$tmp/root" "$tmp" 2>/dev/null || true' EXIT
mkdir "$tmp/boot" "$tmp/root"
$SUDO mount -o ro "${dev}${p}1" "$tmp/boot"
$SUDO mount -o ro,noload "${dev}${p}2" "$tmp/root"

if [ -f "$tmp/boot/diag.txt" ]; then
  echo "######## diag.txt (partition de démarrage)"; cat "$tmp/boot/diag.txt"; echo
else
  echo "######## pas de diag.txt : le Pi n'a pas atteint 90 s de fonctionnement, ou la carte n'est pas faite par flash-sd.sh"
fi

journal() { $SUDO journalctl --directory="$tmp/root/var/log/journal" --no-pager -q "$@"; }
echo "######## démarrages enregistrés"
journal --list-boots 2>&1 || true
echo
echo "######## fin du dernier démarrage"
journal -b 0 2>&1 | tail -n "$N" | cut -c1-220 || true
echo
echo "######## réseau, USB, alimentation (dernier démarrage)"
journal -b 0 2>&1 \
  | grep -E 'NetworkManager\[|wpa_supplicant\[|wlan0:|usb0|dwc2|g_ether|brcmfmac|oltage|throttl|I/O error|EXT4-fs error|panic|Oops' \
  | grep -vE 'Config: added|Loaded|p2p-dev' | cut -c1-220 | tail -n "$N" || true
