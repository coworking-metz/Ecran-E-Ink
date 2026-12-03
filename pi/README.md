# Pi : client et outils de carte SD

| Fichier | Rôle |
|---|---|
| `client.py` | Client de l'écran (long-polling, pilote IT8951), voir le CLAUDE.md du dépôt |
| `bootscreen.py` | Écran de situation (réseau, système, dalle) au démarrage et à la demande ; `client.py --status` en texte |
| `install.sh`, `install-service.sh` | Installation sur le Pi (venv, pilote, service systemd `eink-client`) |
| `flash-sd.sh` | Écrit Raspberry Pi OS Lite 32 bits sur une carte et configure le premier démarrage |
| `card-journal.sh` | Lit les traces d'un Pi sur sa carte, dans le lecteur du PC (lecture seule) |
| `test_display.py` | Vérifie le SPI, l'IT8951, la dalle et le VCOM |

## Préparer une carte

```bash
WIFI_SSID=… WIFI_PSK=… PI_PASSWORD=… SSH_PUBKEY=~/.ssh/<clé>.pub pi/flash-sd.sh /dev/sdX
```

Variables facultatives : `PI_HOSTNAME`, `PI_USER`, `WIFI_COUNTRY` (FR), `TIMEZONE`, `IMAGE` (un `.img.xz` local), `ASSUME_YES=1`.
Le script refuse un disque non amovible, celui du système ou plus gros que 256 Go, démonte la carte (et s'arrête si le démontage échoue), vérifie le SHA256 de l'image et demande de retaper le nom du disque. Les secrets ne viennent que de l'environnement.

## Quand le Pi ne répond pas

1. Éteindre le Pi, mettre la carte dans le PC, lancer `pi/card-journal.sh`.
2. Lire d'abord `diag.txt` (écrit par le Pi à 90 s puis à 5 min de démarrage, sur la partition de démarrage) : alimentation (`get_throttled`), Wi-Fi, réseaux vus et leur signal, fin des journaux.
3. Le journal complet est conservé sur la carte (`Storage=persistent`, synchronisé toutes les 30 s).

## Pièges connus

- **Wi-Fi par netplan/cloud-init** : le pays Wi-Fi se perd et NetworkManager ajoute `SAE`/`FT`. `flash-sd.sh` écrit un profil NetworkManager direct (WPA2-PSK) et le pays dans `cmdline.txt`.
- **`grep` sur `config.txt`** : la ligne `dtoverlay=dwc2,dr_mode=host` de la section `[cm5]` existe déjà ; un test naïf croit l'overlay présent pour tous les modèles.
- **Carte montée par le bureau** : un `dd` sur un disque monté finit, mais le noyau garde l'ancienne table de partitions. Démonter avec `udisksctl unmount`.
- **Zero W, USB gadget** (`dwc2` + `g_ether`) : le PC voit bien le Pi, mais `usb0` ne monte pas côté Pi (essais de décembre 2026) et l'adresse MAC change à chaque démarrage. Non retenu ; inutile et risqué sur un Pi 3.
- **Borne WPA2/WPA3 mixte** : ne pas forcer `pmf=1` ni `band` dans le profil NetworkManager. NetworkManager propose alors `SAE` tout en désactivant la protection des trames qu'il exige, et la borne rejette l'association (`ASSOC-REJECT status_code=16`, constaté sur un Pi 4). Le profil minimal de `flash-sd.sh` (`key-mgmt=wpa-psk` + `psk`) se connecte. Voir la borne depuis un PC : `nmcli -f SSID,BSSID,CHAN,SECURITY device wifi list`.
- **Authentification Wi-Fi qui expire** sur le Zero W (`Authentication … timed out`, plusieurs bornes) : cause non établie (alimentation ? signal ?). Regarder `get_throttled` et le signal dans `diag.txt`.
- **Compilation du pilote IT8951** : environ 25 minutes sur un Zero W.
