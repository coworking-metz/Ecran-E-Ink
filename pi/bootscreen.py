"""Écran de démarrage : récapitulatif de la situation du Pi (réseau, système, dalle), dessiné avec Pillow.

Deux étapes séparées pour rester testables sans matériel :
  collect(...) interroge le système et l'API et renvoie un rapport (rien n'est dessiné) ;
  render(...)  dessine ce rapport en image aux dimensions de la dalle.
Un relevé qui échoue ne casse jamais l'écran : la ligne indique « inconnu » ou l'erreur, c'est justement ce qu'on cherche.
Le jeton de l'écran n'apparaît jamais dans le rapport.
"""
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image, ImageDraw, ImageFont

OK, WARN, BAD = 'ok', 'warn', 'bad'
FONT_DIRS = ('/usr/share/fonts/truetype/dejavu', '/usr/share/fonts/dejavu', '/usr/share/fonts/TTF')


# ---------- lecture du système ----------

def run(cmd, timeout=3):
    """Sortie standard d'une commande, ou '' si elle manque, échoue ou dépasse le délai."""
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ''


def read(path):
    try:
        with open(path) as f:
            return f.read().strip().replace('\0', '')
    except OSError:
        return ''


def fmt_duration(seconds):
    s = int(seconds)
    if s < 60:
        return f'{s} s'
    if s < 3600:
        return f'{s // 60} min'
    if s < 86400:
        return f'{s // 3600} h {s % 3600 // 60:02d}'
    return f'{s // 86400} j {s % 86400 // 3600} h'


def fmt_bytes(n):
    for unit, size in (('Go', 1 << 30), ('Mo', 1 << 20)):
        if n >= size:
            v = n / size
            return (f'{v:.1f}' if v < 10 else f'{v:.0f}').replace('.', ',') + f' {unit}'
    return f'{n // 1024} Ko'


def parse_wifi(text):
    """Sortie de `nmcli -t -f ACTIVE,SSID,CHAN,SIGNAL,FREQ device wifi` : (ssid, canal, signal %, MHz) du réseau actif."""
    for line in text.splitlines():
        parts = re.split(r'(?<!\\):', line)
        if len(parts) >= 5 and parts[0] == 'yes':
            ssid = parts[1].replace('\\:', ':').replace('\\\\', '\\')
            freq = re.match(r'\d+', parts[4])
            return ssid, parts[2], int(parts[3] or 0), int(freq.group()) if freq else 0
    return None


def parse_ip(text):
    """Sortie de `ip -4 -o addr show scope global` : [(interface, adresse)]."""
    found = []
    for line in text.splitlines():
        m = re.match(r'^\d+:\s+(\S+)\s+inet\s+([\d.]+)', line)
        if m and m.group(1) != 'lo':
            found.append((m.group(1), m.group(2)))
    return found


def parse_route(text):
    """Sortie de `ip -4 route show default` : (passerelle, interface) de la route par défaut."""
    m = re.search(r'default via (\S+) dev (\S+)', text)
    return (m.group(1), m.group(2)) if m else None


def decode_throttled(value):
    """Registre `vcgencmd get_throttled` : (texte, niveau). Bits 0-3 : en cours ; bits 16-19 : survenu depuis le démarrage."""
    now = [name for bit, name in ((0, 'sous-tension'), (1, 'fréquence limitée'), (2, 'bridé'), (3, 'limite de température')) if value >> bit & 1]
    since = [name for bit, name in ((16, 'sous-tension'), (17, 'fréquence limitée'), (18, 'bridé'), (19, 'limite de température')) if value >> bit & 1]
    if now:
        return 'en cours : ' + ', '.join(now), BAD
    if since:
        return 'déjà vu : ' + ', '.join(since), WARN
    return 'normale', OK


def resolve(host, timeout=4):
    """(adresse, erreur) : la résolution DNS ne se coupe pas par délai, on l'attend dans un fil."""
    if re.fullmatch(r'[\d.]+|[\da-f:]+', host):
        return host, None
    out = {}

    def work():
        try:
            out['ip'] = socket.gethostbyname(host)
        except OSError as e:
            out['err'] = e.strerror or str(e)
    t = threading.Thread(target=work, daemon=True)
    t.start()
    t.join(timeout)
    return out.get('ip'), out.get('err') or ('délai dépassé' if t.is_alive() else None)


def probe_api(cfg, timeout=8):
    """Une requête sur l'API avec le jeton de l'écran : joignable ? jeton accepté ? combien de slides actifs ?"""
    req = urllib.request.Request(cfg['api_url'].rstrip('/') + '/api/device/current',
                                 headers={'Authorization': f"Bearer {cfg['token']}", 'User-Agent': 'eink-pi/1'})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = json.loads(r.read())
        return {'ok': True, 'ms': int((time.time() - t0) * 1000), 'data': data}
    except urllib.error.HTTPError as e:
        return {'ok': False, 'http': e.code}
    except Exception as e:
        return {'ok': False, 'error': type(e).__name__}


def tcp_ok(host, port, timeout=3):
    try:
        socket.create_connection((host, port), timeout).close()
        return True
    except OSError:
        return False


def wait_for_network(seconds):
    """Attend (au plus `seconds`) une route par défaut : au démarrage, le Wi-Fi arrive quelques secondes après le service."""
    end = time.time() + seconds
    while time.time() < end:
        if parse_route(run(['ip', '-4', 'route', 'show', 'default'])):
            return True
        time.sleep(1)
    return False


# ---------- rapport ----------

def collect(cfg, state=None, display=None, probes=True, client_path=None):
    """Rapport : {'hostname', 'generated', 'sections': {clé: (titre, [(libellé, valeur, niveau)])}}."""
    state = state or {}
    now = time.time()
    host = urllib.parse.urlparse(cfg.get('api_url', '')).hostname or ''

    # Réseau
    net = []
    wifi = parse_wifi(run(['nmcli', '-t', '-f', 'ACTIVE,SSID,CHAN,SIGNAL,FREQ', 'device', 'wifi']))
    if wifi:
        ssid, chan, sig, freq = wifi
        band = '5 GHz' if freq >= 4900 else '2,4 GHz'
        net.append(('Wi-Fi', f'{ssid} · {band} · {sig} %', OK if sig >= 40 else WARN))
    else:
        net.append(('Wi-Fi', 'non connecté', WARN))
    ips = parse_ip(run(['ip', '-4', '-o', 'addr', 'show', 'scope', 'global']))
    if ips:
        for iface, addr in ips:
            net.append((f'IP {iface}', addr, OK))
    else:
        net.append(('Adresse IP', 'aucune', BAD))
    route = parse_route(run(['ip', '-4', 'route', 'show', 'default']))
    net.append(('Passerelle', f'{route[0]} ({route[1]})' if route else 'aucune', OK if route else BAD))
    api_ok = None
    if probes and host:
        ip, err = resolve(host)
        net.append(('DNS', f'{host} → {ip}' if ip else f'{host} : {err}', OK if ip else BAD))
        api = probe_api(cfg) if ip else {'ok': False, 'error': 'DNS'}
        api_ok = api['ok']
        if api['ok']:
            net.append(('Serveur', f"joignable, {api['ms']} ms", OK))
            data = api['data']
            net.append(('Slides actifs', str(data.get('slide_count', '?')), OK if data.get('slide_count') else WARN))
            net.append(('Image à venir', (data.get('hash') or 'aucune')[:8], OK if data.get('hash') else WARN))
        elif api.get('http') == 401:
            net.append(('Serveur', 'jeton refusé (401)', BAD))
        elif api.get('http'):
            net.append(('Serveur', f"erreur HTTP {api['http']}", BAD))
        else:
            net.append(('Serveur', f"injoignable ({api.get('error')})", BAD))
            net.append(('Internet', 'oui' if tcp_ok('1.1.1.1', 443) else 'non', OK if tcp_ok('1.1.1.1', 443) else BAD))

    # Écran
    scr = []
    if display is not None:
        scr.append(('Contrôleur', f"IT8951 {display.width}×{display.height}, VCOM {str(cfg.get('vcom', -1.81)).replace('.', ',')} V", OK))
    else:
        scr.append(('Contrôleur', 'non initialisé', BAD))
    scr.append(('SPI', '/dev/spidev0.0 présent' if os.path.exists('/dev/spidev0.0') else 'absent : SPI désactivé ?',
                OK if os.path.exists('/dev/spidev0.0') else BAD))
    if state.get('hash') and state.get('shown_at'):
        scr.append(('Dernière image', f"{state['hash'][:8]}, il y a {fmt_duration(now - state['shown_at'])}", None))
    else:
        scr.append(('Dernière image', 'aucune', None))

    # Système
    sysrows = []
    model = read('/proc/device-tree/model')
    sysrows.append(('Modèle', model or platform.machine(), None))
    osname = ''
    for line in read('/etc/os-release').splitlines():
        if line.startswith('PRETTY_NAME='):
            osname = line.split('=', 1)[1].strip('"')
    sysrows.append(('Système', f'{osname or platform.system()} · {platform.machine()}', None))
    sysrows.append(('Noyau', platform.release(), None))
    synced = run(['timedatectl', 'show', '-p', 'NTPSynchronized', '--value'])
    sysrows.append(('Heure', time.strftime('%d/%m/%Y %H:%M:%S', time.localtime(now)) + (' (NTP ok)' if synced == 'yes' else ' (NTP non)' if synced == 'no' else ''),
                    OK if synced == 'yes' else WARN if synced == 'no' else None))
    up = read('/proc/uptime').split()
    if up:
        sysrows.append(('Allumé depuis', fmt_duration(float(up[0])), None))
    temp = read('/sys/class/thermal/thermal_zone0/temp')
    if temp.isdigit():
        t = int(temp) / 1000
        sysrows.append(('Température', f'{t:.1f} °C'.replace('.', ','), BAD if t >= 80 else WARN if t >= 70 else OK))
    try:
        sysrows.append(('Charge', f'{os.getloadavg()[0]:.2f} ({os.cpu_count()} cœurs)'.replace('.', ','), None))
    except OSError:
        pass
    mem = {k: int(v.split()[0]) * 1024 for k, v in (l.split(':', 1) for l in read('/proc/meminfo').splitlines() if ':' in l)}
    if mem.get('MemTotal'):
        free = mem.get('MemAvailable', 0)
        sysrows.append(('Mémoire', f"{fmt_bytes(free)} libres / {fmt_bytes(mem['MemTotal'])}", WARN if free < 64 << 20 else OK))
    du = shutil.disk_usage('/')
    pct = round(du.used / du.total * 100)
    sysrows.append(('Disque', f'{fmt_bytes(du.used)} / {fmt_bytes(du.total)} ({pct} %)', BAD if pct >= 95 else WARN if pct >= 85 else OK))
    thr = re.search(r'0x([0-9a-fA-F]+)', run(['vcgencmd', 'get_throttled']))
    if thr:
        text, level = decode_throttled(int(thr.group(1), 16))
        sysrows.append(('Alimentation', text, level))
    if client_path and os.path.exists(client_path):
        sysrows.append(('Client', 'client.py du ' + time.strftime('%d/%m %H:%M', time.localtime(os.path.getmtime(client_path))), None))

    return {
        'hostname': socket.gethostname(),
        'generated': now,
        'sections': {'reseau': ('Réseau', net), 'ecran': ('Écran', scr), 'systeme': ('Système', sysrows)},
    }


def report_text(report):
    """Le même rapport en texte (client.py --status), sans toucher à la dalle."""
    lines = [f"{report['hostname']} · {time.strftime('%d/%m/%Y %H:%M:%S', time.localtime(report['generated']))}"]
    for title, rows in report['sections'].values():
        lines.append('')
        lines.append(title.upper())
        mark = {OK: 'OK   ', WARN: 'ATTN ', BAD: 'ÉCHEC', None: '     '}
        lines += [f'  {mark.get(level, "     ")} {label:<15} {value}' for label, value, level in rows]
    return '\n'.join(lines)


# ---------- dessin ----------

def font(bold, size):
    name = 'DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf'
    for d in FONT_DIRS:
        try:
            return ImageFont.truetype(os.path.join(d, name), size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size)
    except TypeError:  # Pillow ancien : police bitmap, sans réglage de taille
        return ImageFont.load_default()


def headline(seconds, until):
    return f"Les slides s'affichent dans {seconds} s", time.strftime('vers %H:%M:%S', time.localtime(until))


def _text(d, x, y_center, s, f, fill, right=False):
    box = f.getbbox(s)
    top = y_center - (box[3] - box[1]) // 2 - box[1]
    d.text((x - d.textlength(s, font=f) if right else x, top), s, font=f, fill=fill)


def _fit(d, s, bold, size, maxw, min_size=15):
    """Réduit la police jusqu'à ce que le texte tienne, puis tronque avec « … » en dernier recours."""
    for px in range(size, min_size - 1, -1):
        f = font(bold, px)
        if d.textlength(s, font=f) <= maxw:
            return s, f
    f = font(bold, min_size)
    while len(s) > 1 and d.textlength(s + '…', font=f) > maxw:
        s = s[:-1]
    return s + '…', f


def _section(d, x, y, width, title, rows, rowh=38):
    _text(d, x, y + 12, title.upper(), font(True, 22), 0)
    y += 30
    d.line([x, y, x + width, y], fill=0, width=2)
    y += 8
    marks = {OK: '✔', WARN: '▲', BAD: '✘'}
    for label, value, level in rows:
        bad = level == BAD
        if bad:
            d.rectangle([x, y, x + width, y + rowh - 2], fill=0)
        mid = y + rowh // 2 - 1
        _text(d, x + 8, mid, marks.get(level, ''), font(False, 18), 255 if bad else 0)
        _text(d, x + 34, mid, label, font(False, 20), 255 if bad else 90)
        s, f = _fit(d, str(value), True, 21, width - 34 - 176 - 6)
        _text(d, x + 34 + 176, mid, s, f, 255 if bad else 0)
        y += rowh
    return y + 20


def render(report, size=(1200, 825), seconds=None, until=None, padding=70):
    """Image 'L' aux dimensions de la dalle. `seconds` : délai avant les slides, annoncé en grand ; sans lui, simple « situation »."""
    w, h = size
    img = Image.new('L', size, 255)
    d = ImageDraw.Draw(img)
    p = padding
    d.rectangle([p, p, w - p, p + 74], fill=0)
    _text(d, p + 22, p + 37, 'ÉCRAN E-INK  ·  ' + ('DÉMARRAGE' if seconds else 'SITUATION'), font(True, 34), 255)
    _text(d, w - p - 22, p + 37, report['hostname'], font(False, 28), 255, right=True)
    y = p + 74 + 22
    if seconds:
        big, small = headline(seconds, until or (report['generated'] + seconds))
        _text(d, p, y + 24, big, font(True, 40), 0)
        _text(d, w - p, y + 24, small, font(False, 26), 90, right=True)
        y += 62
    y += 8
    gap = 30
    colw = (w - 2 * p - gap) // 2
    for col, keys in enumerate((('reseau', 'ecran'), ('systeme',))):
        x, cy = p + col * (colw + gap), y
        for key in keys:
            title, rows = report['sections'][key]
            cy = _section(d, x, cy, colw, title, rows)
    return img
