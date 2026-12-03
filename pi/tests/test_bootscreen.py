import os
import sys
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import bootscreen as b  # noqa: E402


class Parsers(unittest.TestCase):
    def test_wifi_actif(self):
        out = 'no:Autre:1:80:2412 MHz\nyes:Wifi\\:du-Poulailler:36:72:5180 MHz'
        self.assertEqual(b.parse_wifi(out), ('Wifi:du-Poulailler', '36', 72, 5180))
        self.assertIsNone(b.parse_wifi('no:X:1:50:2412 MHz'))

    def test_ip_et_route(self):
        out = '1: lo    inet 127.0.0.1/8 scope host lo\n3: wlan0    inet 192.168.20.74/24 brd x scope global wlan0'
        self.assertEqual(b.parse_ip(out), [('wlan0', '192.168.20.74')])
        self.assertEqual(b.parse_route('default via 192.168.20.1 dev wlan0 proto dhcp'), ('192.168.20.1', 'wlan0'))
        self.assertIsNone(b.parse_route(''))

    def test_alimentation(self):
        self.assertEqual(b.decode_throttled(0)[1], b.OK)
        self.assertEqual(b.decode_throttled(0x50000)[1], b.WARN)
        text, level = b.decode_throttled(0x1)
        self.assertEqual(level, b.BAD)
        self.assertIn('sous-tension', text)

    def test_formats(self):
        self.assertEqual(b.fmt_duration(45), '45 s')
        self.assertEqual(b.fmt_duration(3700), '1 h 01')
        self.assertEqual(b.fmt_bytes(3 << 30), '3,0 Go')


class Rendu(unittest.TestCase):
    cfg = {'api_url': 'http://127.0.0.1:9', 'token': 'SECRET-TOKEN', 'vcom': -1.81}

    def test_rapport_sans_jeton_et_rendu_a_la_taille_de_la_dalle(self):
        r = b.collect(self.cfg, {}, None, probes=False)
        self.assertNotIn('SECRET-TOKEN', b.report_text(r))
        img = b.render(r, (1200, 825), seconds=30)
        self.assertEqual(img.size, (1200, 825))
        self.assertEqual(img.mode, 'L')
        self.assertIn('30 s', b.headline(30, time.time())[0])
        # l'image n'est pas vide : il y a du texte noir
        self.assertLess(img.getextrema()[0], 50)

    def test_serveur_injoignable_ne_leve_pas(self):
        r = b.collect(self.cfg, {}, None)
        text = b.report_text(r)
        self.assertIn('Serveur', text)


if __name__ == '__main__':
    unittest.main()
