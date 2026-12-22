"""Die Spielfiguren: vier lustige Leute mit eigenem Körperbau, eigener Frisur und eigenem Outfit.

Jede Figur hat dasselbe Skelett und dieselben Bewegungen, nur die Masse sind anders. Zur Laufzeit getönt wird
nur `spieler` (Oberteil in der Spielerfarbe). Umschaltbar: symbol_* (Aufdruck), mund_froh / mund_oh.
Bewegungen: stand, lauf, jubel, winken, tanz, treffer, fahren.
"""
import math
import random

import bpy
from mathutils import Vector, noise
from mathutils.kdtree import KDTree

from form import SYMBOLE, TAU, aufmalen, auflegen, kugel, mix, objekt, oval, ring, rohr, schlauch, verschmelzen

LEUTE = {
    # bein, rumpf: Längen; breit: Schultern; bauch: Umfang; kopf: Grösse
    'lotte': dict(bein=.43, rumpf=.35, breit=.118, bauch=.122, tief=.1, arm=.74, kopf=1.42, haut='#ffd0ab', haar='#e8602c', auge='#3fa35c', nase=.022, backe='#ff8577', schuh='#ffc928'),
    'bruno': dict(bein=.29, rumpf=.44, breit=.17, bauch=.235, tief=.225, arm=.74, kopf=1.4, haut='#f3b88c', haar='#5a3524', auge='#6b4226', nase=.052, backe='#f0785f', schuh='#8a5a38'),
    'kofi': dict(bein=.52, rumpf=.38, breit=.128, bauch=.122, tief=.102, arm=.86, kopf=1.36, haut='#8f5636', haar='#2a1d20', auge='#4a2a1a', nase=.03, backe='#c9604a', schuh='#fffaf0'),
    'gerda': dict(bein=.28, rumpf=.36, breit=.125, bauch=.17, tief=.15, arm=.68, kopf=1.46, haut='#ffd3b5', haar='#e6e4f2', auge='#4a93d6', nase=.027, backe='#ff8c90', schuh='#ff5fa2'),
}
ARM = Vector((.62, -.04, -.78)).normalized()


def gelenke(P):
    hz = P['bein']
    sch = hz + P['rumpf'] * .87
    hals = hz + P['rumpf'] - .01
    kopf = hals + .178 * P['kopf']
    hx = max(.07, P['bauch'] * .5)
    G = {'huefte': ((0, 0, hz), None), 'bauch': ((0, 0, hz + P['rumpf'] * .22), 'huefte'), 'brust': ((0, 0, hz + P['rumpf'] * .58), 'bauch'),
         'kopf': ((0, .01, hals), 'brust'), 'brauen': ((0, -.2, kopf + .1), 'kopf')}
    for s, n in ((1, 'L'), (-1, 'R')):
        a = Vector((P['breit'] * s, .01, sch))
        d = Vector((ARM.x * s, ARM.y, ARM.z))
        l1, l2 = .235 * P['arm'], .215 * P['arm']
        G |= {f'arm{n}': (tuple(a), 'brust'), f'unterarm{n}': (tuple(a + d * l1), f'arm{n}'), f'hand{n}': (tuple(a + d * (l1 + l2)), f'unterarm{n}'),
              f'bein{n}': ((hx * s, 0, hz - .03), 'huefte'), f'unterbein{n}': ((hx * 1.02 * s, -.01, hz * .53), f'bein{n}'), f'fuss{n}': ((hx * 1.05 * s, .015, .085), f'unterbein{n}'),
              f'lid{n}': ((.078 * P['kopf'] * s, 0, 0), 'kopf')}
    return G, kopf


class Figur:
    def __init__(self, name):
        self.name, self.P = name, LEUTE[name]
        self.G, self.kz = gelenke(self.P)
        self.teile, self.schalter = [], {}
        self.z = random.Random(name)

    def J(self, n):
        return Vector(self.G[n][0])

    def gewicht(self, *knochen, kraft=5):
        """Weiche Gewichte nach Abstand zu den Knochen."""
        enden = {'arm': 'unterarm', 'unterarm': 'hand', 'bein': 'unterbein', 'unterbein': 'fuss', 'huefte': 'bauch', 'bauch': 'brust', 'brust': 'kopf'}
        seg = []
        for k in knochen:
            stamm, seite = (k[:-1], k[-1]) if k[-1] in 'LR' else (k, '')
            a = self.J(k)
            b = self.J(enden[stamm] + seite) if stamm in enden else a + Vector((0, 0, -.05))
            seg.append((k, a, b))

        def f(p):
            w = {}
            for k, a, b in seg:
                t = min(1, max(0, (p - a).dot(b - a) / (b - a).length_squared))
                w[k] = 1 / max(.012, (p - a.lerp(b, t)).length) ** kraft
            top = sorted(w.items(), key=lambda e: -e[1])[:4]
            s = sum(x for _, x in top)
            return {k: x / s for k, x in top if x / s > .01}
        return f

    def dazu(self, *t, bone=None):
        for p in t:
            if bone:
                p.bone = bone
            self.teile.append(p)
        return t[0]

    # ── Kopf ──
    def kopf(self):
        P, k = self.P, self.P['kopf']
        o = Vector((0, -.01, self.kz))
        haut = P['haut']
        E = lambda x, y, z, rx, ry, rz, seg=24: kugel(rx, ry, rz, haut, seg).move(x, y, z)
        rund = {'bruno': 1.1, 'gerda': 1.04, 'kofi': .97}.get(self.name, 1.0)
        n = P['nase']
        formen = [E(0, .005, .035, .2, .19, .178, 36), E(0, -.02, -.072, .176 * rund, .16, .112, 32), E(0, -.176 - n * .55, -.052, n * 1.08, n, n * .9, 18)]
        for s in (1, -1):
            formen += [E(.112 * s * rund, -.092, -.088, .062, .056, .052, 18), E(.2 * s, .015, -.02, .026, .042, .052, 16)]
        kopf = verschmelzen(formen, .0115, 5, .75, haut, 'haut', 'kopf')

        def rot(p, c):
            q = 0
            for s in (1, -1):
                q = max(q, 1 - (Vector((p.x - .13 * s, (p.y + .13) * .5, (p.z + .085) * 1.25))).length / .06)
                q = max(q, .8 * (1 - (p - Vector((.215 * s, .01, -.02))).length / .05))
            q = max(q, .9 * (1 - (p - Vector((0, -.19 - n, -.05))).length / (n * 1.6)))
            return mix(c, P['backe'], min(1, max(0, q * 1.25)) * .85)
        kopf.paint(rot)
        self.kopfform = kopf
        t = [kopf]
        er = {'gerda': .076, 'bruno': .062}.get(self.name, .07)
        for s, nm in ((1, 'L'), (-1, 'R')):
            ex, ez = {'bruno': .07}.get(self.name, .081) * s, -.004
            ey = auflegen(kopf, [(ex, ez)])[0].y + er * .6
            auge = kugel(er, color='#fffdf7', seg=24, mat='auge', bone='kopf').move(ex, ey, ez)
            blick, g = ex - .008 * s, er / .07
            t += [auge, aufmalen(auge, oval(n=26), blick, ez - .002, .102 * g, mix(P['auge'], '#1a1018', .45), .0012, 4, mat='auge', bone='kopf'), aufmalen(auge, oval(n=26), blick, ez - .004, .09 * g, P['auge'], .0022, 4, mat='auge', bone='kopf'),
                  aufmalen(auge, oval(n=24), blick, ez, .06 * g, '#17101a', .0032, 3, mat='auge', bone='kopf'), aufmalen(auge, oval(n=16), blick - .018 * g, ez + .022 * g, .031 * g, '#ffffff', .0044, 2, mat='auge', bone='kopf'),
                  aufmalen(auge, oval(n=12), blick + .02 * g, ez - .022 * g, .014 * g, '#ffffff', .0044, 2, mat='auge', bone='kopf')]
            for oben in (True, False):
                lid = kugel(er * 1.075, color=mix(haut, P['backe'], .22), seg=24, mat='haut', bone=f'lid{nm}' if oben else 'kopf')
                keep = [f for f in lid.f if all((lid.v[i].z >= -1e-6) == oben or abs(lid.v[i].z) < 1e-6 for i in f)]
                lid.f = keep
                auf = {'bruno': -36, 'gerda': -44}.get(self.name, -52)
                t.append(lid.rot(rx=auf if oben else 52).move(ex, ey, ez))
            self.G[f'lid{nm}'] = (tuple(Vector((ex, ey, ez)) * k + o), 'kopf')
            # Wimpern
            if self.name in ('lotte', 'gerda'):
                a = math.radians(-52 if self.name == 'lotte' else -44)
                rr = er * 1.1
                pts = [Vector((ex + rr * math.sin(q), ey - rr * math.cos(q) * math.cos(a), ez - rr * math.cos(q) * math.sin(a))) for q in [math.radians(x) for x in range(-62, 63, 14)]]
                t.append(rohr(pts, .0045, '#2a1a20', 6, 3, mat='haar', bone=f'lid{nm}'))
                aussen = pts[-1 if s > 0 else 0]
                t.append(rohr([aussen, aussen + Vector((.012 * s, -.002, .006)), aussen + Vector((.02 * s, 0, .016))], lambda q: .0045 * (1 - q * .8), '#2a1a20', 5, 3, mat='haar', bone=f'lid{nm}'))
            # Brauen
            dick = {'bruno': .017, 'kofi': .012, 'lotte': .0095, 'gerda': .008}[self.name]
            hoch = {'bruno': .085, 'gerda': .112}.get(self.name, .094)
            bg = [(ex - .03 * s, hoch + .008), (ex - .008 * s, hoch + .019), (ex + .016 * s, hoch + .014), (ex + .036 * s, hoch - .006)]
            t.append(rohr(auflegen(kopf, bg, .004), lambda q, d=dick: d * (1 - .62 * q), P['haar'] if self.name != 'gerda' else '#b9b9c8', 8, 4, mat='haar', bone='brauen'))
        # Mund: froh (offen, mit Zähnen) und erschrocken
        mz = {'bruno': -.152}.get(self.name, -.118)
        b = {'bruno': .115, 'kofi': .125, 'lotte': .115}.get(self.name, .1)
        froh = [(-.5, .19), (-.26, .1), (0, .075), (.26, .1), (.5, .19), (.45, -.03), (.29, -.24), (0, -.33), (-.29, -.24), (-.45, -.03)]
        zahn = [(-.41, .125), (-.22, .068), (0, .045), (.22, .068), (.41, .125), (.37, .02), (.2, -.045), (0, -.065), (-.2, -.045), (-.37, .02)]
        m = [aufmalen(kopf, froh, 0, mz, b, '#6b1f2c', .0015, 4, bone='kopf'), aufmalen(kopf, zahn, 0, mz, b, '#fffdf5', .0032, 3, mat='auge', bone='kopf'), aufmalen(kopf, oval(.24, .1, 18), 0, mz - .027, b, '#ee7b86', .0032, 2, bone='kopf')]
        if self.name in ('kofi', 'lotte'):
            m.append(aufmalen(kopf, oval(.04, .062, 10), 0, mz - .002, b, '#6b1f2c', .005, 2, bone='kopf'))
        for s in (1, -1):
            m.append(rohr(auflegen(kopf, [(b * .5 * s, mz + b * .23), (b * .54 * s, mz + b * .18), (b * .535 * s, mz + b * .1)], .001), .003, mix(haut, P['backe'], .8), 6, 3, mat='haut', bone='kopf'))
        oh = [aufmalen(kopf, oval(.2, .27, 22), 0, mz - .008, .12, '#6b1f2c', .0015, 4, bone='kopf'), aufmalen(kopf, oval(.12, .08, 16), 0, mz - .028, .12, '#ee7b86', .0032, 2, bone='kopf')]
        self.schalter = {'mund_froh': m, 'mund_oh': oh}
        t += getattr(self, 'haar_' + self.name)(kopf)
        for p in [*t, *m, *oh]:
            p.scale(k).move(*o)
            p.bone = p.bone or 'kopf'
        self.dazu(*t)
        # Hals
        h = self.J('kopf')
        hr = {'bruno': .08, 'kofi': .052, 'lotte': .046, 'gerda': .052}[self.name]
        self.dazu(rohr([h + Vector((0, .02, -.07)), h + Vector((0, .012, 0)), h + Vector((0, .005, .09))], hr, haut, 16, 3, mat='haut', bone=lambda p: {'kopf': min(1, max(0, (p.z - h.z + .03) / .08)), 'brust': 1 - min(1, max(0, (p.z - h.z + .03) / .08))}))

    def haar_lotte(self, kopf):
        z, c = self.z, self.P['haar']
        ku = []
        while len(ku) < 150:
            a, h = z.random() * TAU, z.uniform(-.75, 1)
            q = math.sqrt(1 - h * h)
            p = Vector((q * math.cos(a), q * math.sin(a), h))
            if p.y < -.12 and p.z < .6 or p.z < .12 and p.y < -.02:
                continue
            weit = 1.16 + .16 * (1 - p.z)
            r = z.uniform(.046, .07)
            ku.append(kugel(r, color=c, seg=12).move(p.x * .2 * weit, p.y * .2 * weit + .03, p.z * .185 * weit + .045))
        haar = verschmelzen(ku + [kugel(.188, .195, .175, c, 20).move(0, .03, .068)], .0125, 2, .55, c, 'haar', 'kopf').knete(.012, .035, 3)
        haar.paint(lambda p, c: mix('#b8421f', '#f0803f', .5 + .9 * noise.noise(p * 19) + p.z * .8))
        band = rohr([(.2 * math.cos(a), .02 - .03 * math.sin(a), .075 + .187 * math.sin(a)) for a in [math.pi * (.13 + .74 * i / 16) for i in range(17)]], .017, '#2aa39a', 8, 0, mat='stoff', bone='kopf').scale(1.22, 1, 1.24).move(y=-.035, z=-.02)
        spr = [aufmalen(kopf, oval(n=8), x, y, .011, '#d9814f', .0008, 1, mat='haut', bone='kopf') for x, y in ((.045, -.077), (.068, -.086), (.088, -.092), (.086, -.074), (-.045, -.079), (-.068, -.085), (-.089, -.091), (-.087, -.073), (.016, -.033), (-.013, -.031))]
        ohr = [kugel(.013, color='senf', seg=10, mat='metall', bone='kopf').move(.218 * s, -.02, -.078) for s in (1, -1)]
        return [haar, band, *spr, *ohr]

    def haar_bruno(self, kopf):
        c, z = self.P['haar'], self.z
        ku = []
        for i in range(34):
            a = math.radians(-18 + 216 * i / 33)
            for h in (-.075, -.03, .02):
                if h < 0 and abs(math.cos(a)) > .93:
                    continue
                ku.append(kugel(.036, color=c, seg=10).move(.198 * math.cos(a), .192 * math.sin(a) * .98 + .01, h + z.uniform(-.008, .008)))
        haar = verschmelzen(ku, .012, 3, .55, c, 'haar', 'kopf').knete(.008, .03, 5)
        # Drei tapfere Haare oben drauf
        tolle = [rohr([(x, -.02, .2), (x * 1.8, -.04, .27), (x * 4 + .01, -.09, .29), (x * 5 + .012, -.13, .255)], lambda q: .009 * (1 - q * .7), c, 6, 5, mat='haar', bone='kopf') for x in (-.018, .002, .022)]
        bart = []
        for s in (1, -1):
            for j in range(5):
                y0 = .004 * j
                bart.append(rohr([(.004 * s, -.2 + y0 * .3, -.088 - y0), (.05 * s, -.212 + y0, -.082 - .011 * j), (.115 * s, -.178 + y0, -.1 - .01 * j), (.172 * s, -.14, -.06 - .004 * j), (.185 * s, -.135, -.02 - .002 * j)], lambda q: .023 * (1 - q) ** .6 + .004, c, 8, 4))
        return [haar, *tolle, verschmelzen(bart, .007, 2, .55, c, 'haar', 'kopf').knete(.004, .02, 2)]

    def haar_kofi(self, kopf):
        c, z = self.P['haar'], self.z
        ku = []
        while len(ku) < 300:
            x, y, h = z.uniform(-.21, .21), z.uniform(-.2, .23), z.uniform(.05, .47)
            breit = 1.08 + (h - .1) * .42
            if (x / .18) ** 4 + ((y - .02) / .172) ** 4 > breit ** 4 or y < -.1 and h < .14:
                continue
            ku.append(kugel(.036, color=c, seg=8).move(x, y, h))
        for i in range(40):
            a = math.radians(-12 + 204 * i / 39)
            for h in (-.06, -.02, .02, .06, .1):
                if h < .02 and abs(math.cos(a)) > .95:
                    continue
                ku.append(kugel(.026, color=c, seg=8).move(.196 * math.cos(a), .186 * math.sin(a) + .012, h))
        haar = verschmelzen(ku, .012, 3, .5, c, 'haar', 'kopf').knete(.016, .016, 3)
        haar.paint(lambda p, c: mix(c, '#57443f', max(0, noise.noise(p * 60)) * .8))
        return [haar]

    def haar_gerda(self, kopf):
        c = self.P['haar']
        straehnen = []
        for i in range(30):
            a = math.radians(-200 + 220 * i / 29)
            u = Vector((.205 * math.cos(a), .02 + .2 * math.sin(a), -.02 if math.sin(a) > -.2 else .115))
            if math.sin(a) < -.2:
                u = Vector((.2 * math.cos(a), -.148 + .06 * abs(math.cos(a)) ** 2, .128 - .1 * abs(math.cos(a))))
            o = Vector((.05 * math.cos(a), .07 + .04 * math.sin(a), .245))
            m = (u + o) / 2 + (Vector(((u + o).x, (u + o).y, .16))).normalized() * .055
            straehnen.append(rohr([u, m, o], lambda q: .031 * (1 - .35 * q), c, 8, 5))
        dutt = [kugel(.1, .098, .09, c, 20).move(0, .075, .3)]
        for i in range(7):
            a = TAU * i / 7
            dutt.append(rohr([(.03 * math.cos(a), .075 + .03 * math.sin(a), .378), (.085 * math.cos(a + .6), .075 + .083 * math.sin(a + .6), .32), (.055 * math.cos(a + 1.2), .075 + .053 * math.sin(a + 1.2), .238)], .022, c, 8, 4))
        haar = verschmelzen(straehnen + [kugel(.196, .188, .172, c, 24).move(0, .032, .05)] + dutt, .0085, 1, .4, c, 'haar', 'kopf')
        haar.paint(lambda p, c: mix('#b9b7cc', '#f4f3fa', .55 + .8 * noise.noise(Vector((p.x * 30, p.y * 30, p.z * 7)))))
        t = [haar, *[q for m in (1, -1) for q in (rohr([(-.17 * m, .09, .41), (.15 * m, .06, .23)], .0075, 'senf', 8, 0, bone='kopf'), kugel(.02, color='tomate', seg=12, bone='kopf').move(-.172 * m, .09, .412))]]
        # Grosse runde Brille
        for s in (1, -1):
            x = .078 * s
            t += [ring(.09, .0095, '#e0397c', 38, 8, bone='kopf').rot(rx=90, rz=14 * s).move(x * 1.09, -.228, -.004),
                  rohr([(.17 * s, -.2, .012), (.212 * s, -.1, .012), (.214 * s, .02, .02)], .007, '#e0397c', 6, 3, bone='kopf'), kugel(.014, color='#fff6e6', seg=10, mat='auge', bone='kopf').move(.218 * s, -.01, -.076)]
        t.append(rohr([(-.012, -.245, .012), (0, -.25, .017), (.012, -.245, .012)], .009, '#e0397c', 6, 2, bone='kopf'))
        # Lachfältchen
        for s in (1, -1):
            t.append(rohr(auflegen(kopf, [(.07 * s, -.095), (.078 * s, -.115), (.074 * s, -.135)], .0005), .0028, mix(self.P['haut'], self.P['backe'], .7), 5, 3, mat='haut', bone='kopf'))
        return t

    # ── Arme und Hände ──
    def arme(self, bis=0.0):
        """Haut vom Ärmel bis zu den Fingerspitzen."""
        P = self.P
        for s, n in ((1, 'L'), (-1, 'R')):
            a, e, h = self.J(f'arm{n}'), self.J(f'unterarm{n}'), self.J(f'hand{n}')
            d = (h - e).normalized()
            vorn = Vector((0, -1, 0))
            vorn = (vorn - d * vorn.dot(d)).normalized()
            quer = d.cross(vorn).normalized() * s  # Richtung Handrücken → aussen
            dick = {'bruno': 1.2, 'gerda': 1.0, 'kofi': .9}.get(self.name, .9)
            t = [rohr([a, a.lerp(e, .5), e, e.lerp(h, .4), h, h + d * .02], lambda q: (.045 - .016 * q + .006 * math.sin(q * 6)) * dick, P['haut'], 12, 4)]
            # Handfläche und Finger; Daumen vorn
            t.append(kugel(.026, .042, .046, P['haut'], 16))
            basis = lambda p: h + (d * -p.z + vorn * -p.y + quer * p.x) * 1.22
            t[-1].warp(lambda p: basis(p - Vector((0, 0, .048))))
            for i in range(4):
                y = -.030 + .020 * i
                l = (.034, .04, .037, .029)[i]
                t.append(rohr([basis(Vector((0, y, -.075))), basis(Vector((-.004, y * 1.08, -.082 - l * .5))), basis(Vector((-.022, y * 1.1, -.08 - l)))], lambda q: .0165 * (1 - .15 * q), P['haut'], 8, 3))
            t.append(rohr([basis(Vector((-.002, -.03, -.03))), basis(Vector((-.012, -.058, -.055))), basis(Vector((-.02, -.066, -.088)))], lambda q: .019 * (1 - .15 * q), P['haut'], 8, 3))
            w = self.gewicht(f'arm{n}', f'unterarm{n}', kraft=7)

            def gew(p, h=h, d=d, w=w, n=n):
                k = min(1, max(0, ((p - h).dot(d) + .02) / .035))
                return {**{b: x * (1 - k) for b, x in w(p).items()}, f'hand{n}': k}
            arm = verschmelzen(t, .0078, 3, .5, P['haut'], 'haut', gew)
            if bis:
                # Was unter dem Ärmel steckt, weglassen.
                keep = lambda f: any((arm.v[i] - a).dot(d) > bis for i in f)
                arm.f = [f for f in arm.f if keep(f)]
                nutz = sorted({i for f in arm.f for i in f})
                neu = {i: j for j, i in enumerate(nutz)}
                arm.v, arm.c, arm.f = [arm.v[i] for i in nutz], [arm.c[i] for i in nutz], [tuple(neu[i] for i in f) for f in arm.f]
            self.dazu(arm)

    # ── Kleidung ──
    def rumpf(self, aermel, mat='spieler', color='#ffffff', weit=1.0, saum=.0, farbe=None):
        P, G = self.P, self.J
        hz, r, b, bb, tt = P['bein'], P['rumpf'], P['breit'], P['bauch'], P['tief']
        rund = self.name == 'bruno'
        q = [(hz - .045 - saum, bb * 1.09, tt * 1.06, -.0), (hz + r * .1, bb * 1.07, tt * 1.03, -.02 if rund else 0), (hz + r * .36, bb * (1.03 if rund else .9), tt * (1.12 if rund else .93), -.035 if rund else 0),
             (hz + r * .62, max(bb * .95, b * .84), tt * (1.0 if rund else 1.04), -.014), (hz + r * .82, b * .94, max(.095, tt * .8), .0), (hz + r * .93, b * .68, max(.08, tt * .6), .008), (hz + r * 1.0, .075, .07, .012)]
        q = [(z, x * weit, y * weit, o) for z, x, y, o in q]
        t = [schlauch(q, color, 32, 4)]
        enden = []
        for s, n in ((1, 'L'), (-1, 'R')):
            a, e, h = G(f'arm{n}'), G(f'unterarm{n}'), G(f'hand{n}')
            d = (h - a).normalized()
            ende = a + d * ((h - a).length * aermel)
            dick = {'bruno': .07, 'gerda': .055, 'kofi': .053}.get(self.name, .049) * weit
            innen = a - Vector((.045 * s, 0, .03))
            t.append(rohr([innen, a, a.lerp(ende, .5), ende], lambda k: dick * (1.08 - .2 * k if aermel > .6 else 1.0 + .06 * k), color, 14, 4))
            enden.append((s, n, ende, d, dick * (.88 if aermel > .6 else 1.06)))
        # Gewichte getrennt für Rumpf und Ärmel, sonst zieht ein gehobener Arm die ganze Flanke mit.
        rumpf_w = self.gewicht('huefte', 'bauch', 'brust', kraft=5)
        naehe = []
        for i, n in ((1, 'L'), (2, 'R')):
            kd = KDTree(len(t[i].v))
            for j, p in enumerate(t[i].v):
                kd.insert(p, j)
            kd.balance()
            naehe.append((n, kd, G(f'arm{n}'), (G(f'hand{n}') - G(f'arm{n}')).normalized(), self.gewicht(f'arm{n}', f'unterarm{n}', kraft=7) if aermel > .55 else (lambda p, n=n: {f'arm{n}': 1})))
        kr = KDTree(len(t[0].v))
        for j, p in enumerate(t[0].v):
            kr.insert(p, j)
        kr.balance()

        def gew(p):
            dr = kr.find(p)[2]
            w = rumpf_w(p)
            for n, kd, a, d, arm_w in naehe:
                da = kd.find(p)[2]
                stufe = lambda x: (lambda q: q * q * (3 - 2 * q))(min(1, max(0, x)))
                k = stufe((dr / (dr + da + 1e-6) - .42) / .3) * stufe(((p - a).dot(d) + .03) / .09)
                if k > .01:
                    w = {b: x * (1 - k) for b, x in w.items()}
                    for b, x in arm_w(p).items():
                        w[b] = w.get(b, 0) + x * k
            return w
        hemd = verschmelzen(t, .0135, 7, .7, color, mat, gew)
        if farbe:
            hemd.paint(farbe)
        self.dazu(hemd)
        self.hemd, self.enden = hemd, enden
        return hemd

    def buendchen(self, color, dick=.014, mat='stoff'):
        for s, n, p, d, r in self.enden:
            quat = d.to_track_quat('Z', 'Y')
            t = ring(r * .93, dick, color, 20, 8, mat=mat, bone=self.gewicht(f'arm{n}', f'unterarm{n}', kraft=7))
            t.v = [quat @ q + p for q in t.v]
            self.dazu(t)

    def hose(self, bis, color, weite=1.0, dehnung=1.0, falten=True):
        """bis: 0 = Hüfte, 1 = Knöchel."""
        P, G = self.P, self.J
        hz = P['bein']
        t = [kugel(P['bauch'] * .95, P['tief'] * .93, .1, color, 28).move(0, .0, hz + .005)]
        self.beinenden = []
        for s, n in ((1, 'L'), (-1, 'R')):
            a, k, f = G(f'bein{n}'), G(f'unterbein{n}'), G(f'fuss{n}')
            weg = [a + Vector((0, 0, .03)), a.lerp(k, .5), k, k.lerp(f, .5), f + Vector((0, -.005, .0))]
            pts = weg if bis >= 1 else [weg[0], a.lerp(k, .5 * bis * 2), a.lerp(k, bis * 2) if bis <= .5 else k.lerp(f, bis * 2 - 1)]
            r0 = max(.076, P['bauch'] * .5) * weite
            t.append(rohr(pts, lambda q: r0 * min(1, .74 + q * 1.6) * (1 - (.34 if bis >= 1 else .06) * q + (.07 * math.sin(max(0, q - .5) * 6.28) if bis >= 1 else 0)) * dehnung, color, 16, 5))
            self.beinenden.append((n, pts[-1], r0 * (.68 if bis >= 1 else .92) * dehnung))
        hose = verschmelzen(t, .0135, 6, .7, color, 'stoff', self.gewicht('huefte', 'beinL', 'beinR', *(['unterbeinL', 'unterbeinR'] if bis > .4 else []), kraft=6))
        if falten:
            hose.knete(.008, .07, 2)
        self.dazu(hose)
        return hose

    def beinhaut(self, ab):
        for s, n in ((1, 'L'), (-1, 'R')):
            a, k, f = self.J(f'bein{n}'), self.J(f'unterbein{n}'), self.J(f'fuss{n}')
            self.dazu(rohr([a.lerp(k, ab), k, k.lerp(f, .35) + Vector((0, .01, 0)), f], lambda q: .062 - .024 * q + .008 * math.sin(q * 5), self.P['haut'], 14, 5, mat='haut', bone=self.gewicht(f'bein{n}', f'unterbein{n}', kraft=7)))

    def schuhe(self, art):
        c = self.P['schuh']
        for s, n in ((1, 'L'), (-1, 'R')):
            f = self.J(f'fuss{n}')
            x = f.x
            b = f'fuss{n}'
            g = {'kofi': 1.42, 'bruno': 1.15}.get(self.name, 1.18)
            L = lambda p: Vector((x + p[0] * g + p[1] * -.12 * s, f.y + p[1] * g, p[2] * g))
            if art == 'sandale':
                fuss = verschmelzen([kugel(.047, .1, .035, '#fffaf0', 18).move(0, -.05, .045), kugel(.04, .05, .045, '#fffaf0', 14).move(0, .015, .06), rohr([(0, .012, .05), (0, .012, .17)], .042, '#fffaf0', 14, 0)], .011, 4, .6, '#fffaf0', 'stoff', b)
                sohle = [schlauch([(0, .05, .118), (.02, .055, .122), (.026, .05, .118)], '#5a3a28', 24, 1).move(0, -.045)]
                riemen = [rohr([(-.056, y, .02), (-.05, y, .055), (0, y - .004, h), (.05, y, .055), (.056, y, .02)], .011, c, 8, 4) for y, h in ((-.095, .078), (-.045, .092))]
                ringel = [ring(.043, .006, k, 18, 6, mat='stoff').move(0, .012, z) for k, z in (('tomate', .135), ('#2f7de1', .15))]
                teile = [fuss, *sohle, *riemen, *ringel]
            else:
                ober = verschmelzen([kugel(.05, .078, .042, c, 20).move(0, -.075, .05), kugel(.046, .062, .06, c, 18).move(0, .0, .065), rohr([(0, .012, .06), (0, .014, .11)], .043, c, 14, 0)], .0115, 5, .6, c, 'stoff', b)
                ober.paint(lambda p, q: '#fffaf0' if p.y < -.118 else q)
                teile = [ober, schlauch([(0, .05, .112), (.008, .057, .12), (.03, .057, .12), (.036, .052, .113)], '#fffaf0', 26, 2).move(0, -.042), ring(.041, .009, mix(c, '#33232e', .25), 18, 8, mat='stoff').move(0, .014, .112)]
                for i in range(3):
                    y, z = -.04 - .026 * i, .098 - .009 * i
                    teile.append(rohr([(-.026, y, z - .006), (0, y - .002, z + .002), (.026, y, z - .006)], .0055, '#fffaf0' if c != '#fffaf0' else 'petrol', 6, 3))
                teile.append(aufmalen(ober, [(-.5, -.1), (.5, .3), (.5, .5), (-.5, .1)], 0, .06, .01, c, .001, 1))
            for t in teile:
                t.warp(L)
                t.bone = b
            self.dazu(*teile)

    # ── Die vier Outfits ──
    def outfit_lotte(self):
        P = self.P
        self.arme(.1)
        hz, r = P['bein'], P['rumpf']
        self.rumpf(.36)
        self.buendchen('#fff4e2', .011)
        self.dazu(ring(.064, .013, '#fff4e2', 22, 8, mat='stoff', bone='brust').rot(rx=10).move(0, .008, self.J('kopf').z - .02))
        # Latzhose
        self.hose(1.0, '#3d6f9e', 1.05)
        for n, p, w in self.beinenden:
            self.dazu(ring(w * .95, .017, '#7fb0d8', 20, 8, mat='stoff', bone=f'unterbein{n}').move(p.x, p.y, p.z + .035))
        latz = aufmalen(self.hemd, [(-.5, -.62), (-.42, .3), (-.34, .42), (.34, .42), (.42, .3), (.5, -.62)], 0, hz + r * .37, .225, '#3d6f9e', .012, 6, mat='stoff', bone=self.gewicht('huefte', 'bauch', 'brust'))
        ruecken = aufmalen(self.hemd, [(-.5, -.62), (-.3, .3), (.3, .3), (.5, -.62)], 0, hz + r * .3, .24, '#3d6f9e', .012, 6, back=True, mat='stoff', bone=self.gewicht('huefte', 'bauch', 'brust'))
        self.dazu(latz, ruecken, *[aufmalen(self.hemd, oval(n=14), .066 * s, hz + r * .53, .026, 'senf', .02, 2, mat='metall', bone='brust') for s in (1, -1)])
        for s in (1, -1):
            v = auflegen(self.hemd, [(.066 * s, hz + r * .53), (.078 * s, hz + r * .72), (.088 * s, hz + r * .86)], .011)
            o = Vector((.095 * s, .01, hz + r * .985))
            h = Vector((.06 * s, P['tief'] * 1.05, hz + r * .45))
            m = Vector((.088 * s, P['tief'] * .84, hz + r * .78))
            self.dazu(rohr([*v, o, m, h], .0135, '#3d6f9e', 8, 4, mat='stoff', bone=self.gewicht('bauch', 'brust')))
        self.schuhe('turnschuh')
        self.symbol(hz + r * .3, .1, .017)

    def outfit_bruno(self):
        P = self.P
        hz, r = P['bein'], P['rumpf']
        self.arme(.12)
        self.beinhaut(.75)
        self.hose(.46, '#c9a36b', 1.0, 1.05)
        self.rumpf(.42, weit=1.03, saum=.035)
        w = self.gewicht('huefte', 'bauch', 'brust')
        z = self.z
        # Hawaiihemd: Blüten rundum
        for i in range(26):
            x, h, back = z.uniform(-.21, .21), z.uniform(hz + .0, hz + r * .85), i % 2 == 0
            if not back and (abs(x) < .035 or math.hypot(x, h - hz - r * .36) < .115):
                continue
            for j in range(5):
                a = TAU * j / 5 + i
                self.dazu(aufmalen(self.hemd, oval(.5, .36, 10), x + .021 * math.cos(a), h + .021 * math.sin(a), .034, ('#fff4d6', '#ffd25e')[i % 3 == 0], .004, 2, math.degrees(a), back, mat='stoff', bone=w))
            self.dazu(aufmalen(self.hemd, oval(n=8), x, h, .014, '#e8662f', .0065, 1, back=back, mat='stoff', bone=w))
        self.dazu(rohr(auflegen(self.hemd, [(0, hz + r * k) for k in (.02, .2, .4, .6, .78)], .003), .004, '#fff4d6', 6, 3, mat='stoff', bone=w))
        k = self.J('kopf')
        self.dazu(ring(.1, .02, '#fff4d6', 26, 8, mat='stoff', bone='brust').rot(rx=14).move(0, .0, k.z - .035))
        self.schuhe('sandale')
        self.symbol(hz + r * .36, .15, .012, platte='#fff4d6')

    def outfit_kofi(self):
        P = self.P
        hz, r = P['bein'], P['rumpf']
        self.arme(.38)
        self.hose(1.0, '#3a4256', 1.08)
        for n, p, w in self.beinenden:
            self.dazu(ring(w * .82, .02, '#3a4256', 20, 8, mat='stoff', bone=f'unterbein{n}').move(p.x, p.y, p.z + .03))
        self.rumpf(.93, weit=1.12, saum=.02)
        self.hemd.knete(.01, .07, 4)
        self.buendchen('#fff4e2', .013)
        k = self.J('kopf')
        w = self.gewicht('huefte', 'bauch', 'brust')
        # Kapuze, Kordeln, Bauchtasche
        kap = verschmelzen([ring(.108, .036, '#ffffff', 30, 10).scale(1.08, 1, 1).rot(rx=16).move(0, .022, k.z - .012), kugel(.098, .058, .082, '#ffffff', 20).move(0, .118, k.z - .035)], .0125, 5, .7, '#ffffff', 'spieler', 'brust')
        self.dazu(kap)
        for s in (1, -1):
            v = auflegen(self.hemd, [(.036 * s, k.z - .075), (.04 * s, k.z - .13), (.038 * s, k.z - .19)], .007)
            self.dazu(rohr(v, .0055, '#fff4e2', 6, 4, mat='stoff', bone='brust'), kugel(.009, color='#fff4e2', seg=8, bone='brust').move(*v[-1]))
        self.dazu(aufmalen(self.hemd, [(-.5, -.3), (-.5, .0), (-.33, .32), (.33, .32), (.5, .0), (.5, -.3)], 0, hz + r * .14, .165, '#e2e2e2', .009, 6, mat='spieler', bone=w))
        # Kopfhörer um den Hals
        self.dazu(rohr([(.13 * math.cos(a), .03 + .125 * math.sin(a), k.z + .022) for a in [math.radians(x) for x in range(-25, 206, 21)]], .012, '#fffaf0', 8, 2, bone='brust'))
        for s in (1, -1):
            self.dazu(kugel(.045, .026, .045, '#fffaf0', 18, bone='brust').rot(rz=-38 * s).move(.112 * s, -.082, k.z - .008), kugel(.037, .02, .037, 'tomate', 16, bone='brust').rot(rz=-38 * s).move(.122 * s, -.1, k.z - .008))
        self.schuhe('turnschuh')
        self.symbol(hz + r * .52, .125, .008)

    def outfit_gerda(self):
        P = self.P
        hz, r = P['bein'], P['rumpf']
        self.arme(.33)
        hose = self.hose(1.0, '#4b3a63', 1.0)
        hose.paint(lambda p, c: '#fff4e2' if abs(p.x) > self.J('beinL').x + .035 and abs(p.y) < .017 and p.z < hz - .04 else c)
        self.rumpf(.92, weit=1.05, saum=.02)
        self.buendchen('#fff4e2', .012)
        w = self.gewicht('huefte', 'bauch', 'brust')
        # Reissverschluss, Stehkragen, Bund
        self.dazu(rohr(auflegen(self.hemd, [(0, hz + r * k) for k in (-.02, .15, .35, .55, .75, .9)], .002), .0055, '#fff4e2', 6, 3, mat='stoff', bone=w))
        k = self.J('kopf')
        self.dazu(schlauch([(-.045, .088, .08), (0, .08, .072), (.028, .084, .076), (.03, .076, .068), (0, .07, .06)], '#fff4e2', 26, 2, mat='stoff', bone='brust').move(0, .012, k.z - .005))
        self.dazu(kugel(.011, color='senf', seg=10, mat='metall', bone='brust').move(0, auflegen(self.hemd, [(0, hz + r * .86)])[0].y - .01, hz + r * .86))
        # Goldkette
        self.dazu(rohr(auflegen(self.hemd, [(x, hz + r * (.77 + 2.1 * abs(x) ** 1.35)) for x in (-.085, -.06, -.03, 0, .03, .06, .085)], .007), .006, 'messing', 6, 3, mat='metall', bone='brust'))
        self.schuhe('turnschuh')
        self.symbol(hz + r * .47, .085, .008, x=.085)

    def symbol(self, z, size, lift, x=0, platte=None):
        w = self.gewicht('huefte', 'bauch', 'brust')
        if platte:
            self.dazu(aufmalen(self.hemd, oval(n=30), x, z, size * 1.4, platte, lift, 5, mat='stoff', bone=w))
        for s, form in SYMBOLE.items():
            self.schalter[f'symbol_{s}'] = [aufmalen(self.hemd, form, x, z, size, '#33232e' if platte else '#fff8ea', lift + .003, 5, mat='stoff', bone=w)]

    # ── Zusammenbau ──
    def bauen(self):
        self.kopf()
        getattr(self, 'outfit_' + self.name)()
        ob = skelett(self.G)
        for name, parts in [('Koerper', self.teile), *self.schalter.items()]:
            m = objekt(name, parts, ao=.62 if name == 'Koerper' else 0, dist=.16)
            gruppen = {b: m.vertex_groups.new(name=b) for b in self.G}
            i = 0
            for p in parts:
                for v in p.v:
                    for b, g in (p.bone(v) if callable(p.bone) else {p.bone: 1}).items():
                        if g > 0:
                            gruppen[b].add([i], g, 'REPLACE')
                    i += 1
            m.parent = ob
            m.modifiers.new('Skelett', 'ARMATURE').object = ob
        bewegungen(ob, self.P)


def skelett(G):
    arm = bpy.data.armatures.new('Skelett')
    ob = bpy.data.objects.new('Figur', arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (pos, parent) in G.items():
        b = arm.edit_bones.new(name)
        # Alle Knochen zeigen nach oben: Lokal ist X = links/rechts, Y = oben, Z = vorn. Das macht das Animieren einfach.
        b.head, b.tail, b.roll = pos, Vector(pos) + Vector((0, 0, .06)), 0
        if parent:
            b.parent = arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in ob.pose.bones:
        pb.rotation_mode = 'XYZ'
    return ob


def bewegung(ob, name, frames, kurven):
    """kurven: {Knochen: {'r'|'l'|'s': [(Bild, (x, y, z)), …]}} – r in Grad, l in Metern.

    Vorzeichen: Bein/Arm nach vorn = -x, Knie beugen = +x, Ellbogen beugen = -x, Rumpf/Kopf nach vorn = +x,
    linken Arm heben = +z, rechten Arm heben = -z.
    """
    ob.animation_data_create()
    act = bpy.data.actions.new(name)
    ob.animation_data.action = act
    pfad = {'r': 'rotation_euler', 'l': 'location', 's': 'scale'}
    ruhe = {'r': (0, 0, 0), 'l': (0, 0, 0), 's': (1, 1, 1)}
    for pb in ob.pose.bones:
        for art in 'rls':
            keys = kurven.get(pb.name, {}).get(art) or ([(0, ruhe[art])] if art == 'r' or pb.name in ('huefte', 'brust') else [])
            for f, val in keys:
                setattr(pb, pfad[art], [math.radians(x) for x in val] if art == 'r' else val)
                pb.keyframe_insert(pfad[art], frame=f)
    track = ob.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, act)
    strip.action_frame_start, strip.action_frame_end = 0, frames
    ob.animation_data.action = None
    for pb in ob.pose.bones:
        pb.rotation_euler, pb.location, pb.scale = (0, 0, 0), (0, 0, 0), (1, 1, 1)


def welle(n, amp, phase=0.0, schritte=8, mal=1, basis=(0, 0, 0)):
    return [(n * i / schritte, tuple(b + a * math.sin(TAU * (mal * i / schritte + phase)) for a, b in zip(amp, basis))) for i in range(schritte + 1)]


def bewegungen(ob, P):
    L = P['bein']
    dick = P['bauch'] > .22
    an = -20 if dick else -30  # Arme neben dem Körper
    blinzeln = lambda n, *t: [(0, (0, 0, 0))] + [k for f in t for k in ((f - 2, (0, 0, 0)), (f, (96, 0, 0)), (f + 3, (0, 0, 0)))] + [(n, (0, 0, 0))]
    lider = lambda n, *t: {'lidL': {'r': blinzeln(n, *t)}, 'lidR': {'r': blinzeln(n, *t)}}
    # Stehen: Gewicht verlagern, atmen, umschauen
    n = 96
    bewegung(ob, 'stand', n, {
        'huefte': {'l': welle(n, (.012, .0, 0), 0, 12), 'r': welle(n, (0, 3, 2), 0, 12)},
        'bauch': {'r': welle(n, (0, 0, -2.4), 0, 12)}, 'brust': {'s': welle(n, (.014, .008, .022), 0, 12, 3, (1, 1, 1)), 'r': welle(n, (1, 0, -1), .1, 12)},
        'kopf': {'r': [(0, (0, 0, 0)), (20, (-2, 0, 3)), (34, (2, 16, 2)), (50, (2, 16, 2)), (62, (0, -12, -4)), (80, (-3, -10, -3)), (96, (0, 0, 0))]},
        'beinL': {'r': welle(n, (0, 0, -2.4), 0, 12)}, 'beinR': {'r': welle(n, (0, 0, -2.4), 0, 12)},
        'armL': {'r': welle(n, (3, 0, 2), .1, 12, 3, (2, 0, an))}, 'armR': {'r': welle(n, (3, 0, -2), .1, 12, 3, (2, 0, -an))},
        'unterarmL': {'r': welle(n, (3, 0, 0), .3, 12, 3, (-16, 0, 0))}, 'unterarmR': {'r': welle(n, (3, 0, 0), .3, 12, 3, (-16, 0, 0))}, **lider(n, 14, 52, 58),
    })
    # Rennen
    n = 16
    bein = [(0, -48), (2, -36), (4, -12), (8, 34), (10, 26), (12, -14), (14, -46), (16, -48)]
    knie = [(0, 34), (2, 22), (4, 26), (8, 30), (10, 82), (12, 108), (14, 70), (16, 34)]
    fuss = [(0, -8), (3, -4), (8, 34), (11, 22), (16, -8)]
    hopp = lambda f: .055 * L * abs(math.sin(TAU * (f + 1.5) / n)) - .02
    armk = lambda ph: [(f, (46 * math.sin(TAU * f / n + ph), 0, 0)) for f in range(n + 1)]
    mitz = lambda k, z: [(f, (x, y, z)) for f, (x, y, _) in k]
    bewegung(ob, 'lauf', n, {
        'huefte': {'l': [(f, (0, hopp(f), 0)) for f in range(n + 1)], 'r': [(f, (6, 9 * math.cos(TAU * f / n), 3 * math.sin(TAU * f / n))) for f in range(n + 1)]},
        'bauch': {'r': [(f, (5, -8 * math.cos(TAU * f / n), 0)) for f in range(n + 1)]}, 'brust': {'r': [(f, (4, -9 * math.cos(TAU * f / n), 0)) for f in range(n + 1)]},
        'kopf': {'r': [(f, (-9 + 4 * math.sin(2 * TAU * f / n), 8 * math.cos(TAU * f / n), 4 * math.sin(TAU * f / n))) for f in range(n + 1)]},
        'beinL': {'r': [(f, _probe(bein, f)) for f in range(n + 1)]}, 'beinR': {'r': [(f, _probe(bein, (f + 8) % n)) for f in range(n + 1)]},
        'unterbeinL': {'r': [(f, _probe(knie, f)) for f in range(n + 1)]}, 'unterbeinR': {'r': [(f, _probe(knie, (f + 8) % n)) for f in range(n + 1)]},
        'fussL': {'r': [(f, _probe(fuss, f)) for f in range(n + 1)]}, 'fussR': {'r': [(f, _probe(fuss, (f + 8) % n)) for f in range(n + 1)]},
        'armL': {'r': mitz(armk(math.pi / 2), an + 4)}, 'armR': {'r': mitz(armk(-math.pi / 2), -an - 4)},
        'unterarmL': {'r': [(f, (-78 + 18 * math.sin(TAU * f / n), 0, 0)) for f in range(n + 1)]}, 'unterarmR': {'r': [(f, (-78 - 18 * math.sin(TAU * f / n), 0, 0)) for f in range(n + 1)]},
        'brauen': {'l': [(0, (0, .006, 0))]},
    })
    # Jubeln: in die Knie, hochspringen, Fäuste in die Luft
    n = 28
    hoch = lambda f: -.11 * L if f in (5, 22) else max(0, math.sin(math.pi * min(1, max(0, (f - 7) / 12)))) * .4
    hock = [(0, -10), (5, -52), (9, 4), (14, -26), (20, -4), (22, -50), (28, -10)]
    beuge = lambda k: [(f, (-1.95 * v if v < 0 else 0, 0, 0)) for f, v in k]
    arme = lambda s: [(0, (-20, 0, 78 * s)), (5, (35, 0, 6 * s)), (9, (-14, 0, 128 * s)), (15, (6, 0, 112 * s)), (20, (-10, 0, 122 * s)), (28, (-20, 0, 78 * s))]
    bewegung(ob, 'jubel', n, {
        'huefte': {'l': [(f, (0, hoch(f), 0)) for f in (0, 5, 7, 9, 11, 13, 15, 17, 19, 22, 28)]},
        'bauch': {'r': [(0, (0, 0, 0)), (5, (22, 0, 0)), (11, (-12, 0, 0)), (22, (18, 0, 0)), (28, (0, 0, 0))]},
        'kopf': {'r': [(0, (-6, 0, 0)), (5, (-10, 0, 0)), (11, (-22, 0, 7)), (18, (-14, 0, -7)), (22, (-8, 0, 0)), (28, (-6, 0, 0))]},
        'armL': {'r': arme(1)}, 'armR': {'r': arme(-1)}, 'unterarmL': {'r': [(0, (-50, 0, 0)), (5, (-60, 0, 0)), (10, (-14, 0, 0)), (28, (-50, 0, 0))]}, 'unterarmR': {'r': [(0, (-50, 0, 0)), (5, (-60, 0, 0)), (10, (-14, 0, 0)), (28, (-50, 0, 0))]},
        'beinL': {'r': [(f, (v, 0, 5)) for f, v in hock]}, 'beinR': {'r': [(f, (v if f != 14 else 22, 0, -5)) for f, v in hock]}, 'unterbeinL': {'r': beuge(hock)}, 'unterbeinR': {'r': [(f, (x if f != 14 else 70, 0, 0)) for f, (x, _, _) in beuge(hock)]},
        'fussL': {'r': [(0, (-9, 0, 0)), (5, (-48, 0, 0)), (11, (30, 0, 0)), (20, (10, 0, 0)), (22, (-46, 0, 0)), (28, (-9, 0, 0))]}, 'fussR': {'r': [(0, (-9, 0, 0)), (5, (-48, 0, 0)), (11, (30, 0, 0)), (20, (10, 0, 0)), (22, (-46, 0, 0)), (28, (-9, 0, 0))]},
        'brauen': {'l': [(0, (0, .014, 0))]},
    })
    # Winken
    n = 40
    bewegung(ob, 'winken', n, {
        'huefte': {'l': welle(n, (.016, 0, 0), 0, 8), 'r': welle(n, (0, 0, 2), 0, 8)}, 'bauch': {'r': welle(n, (0, 0, 3), .1, 8, 1, (0, 0, 3))}, 'kopf': {'r': welle(n, (3, 4, 5), .2, 8, 1, (-3, 0, -5))},
        'armL': {'r': welle(n, (4, 0, 4), 0, 16, 2, (-8, 0, 88))}, 'unterarmL': {'r': welle(n, (0, 0, 26), .1, 24, 3, (-10, 0, 42))}, 'handL': {'r': welle(n, (0, 0, 14), 0, 24, 3)},
        'armR': {'r': welle(n, (4, 0, 0), .2, 8, 1, (0, 0, -an))}, 'unterarmR': {'r': [(0, (-22, 0, 0))]}, 'brauen': {'l': welle(n, (0, .006, 0), 0, 8, 2, (0, .008, 0))}, **lider(n, 24),
    })
    # Tanzen: Hüftschwung mit abwechselnden Armen
    n = 32
    hk = [(f, (0, -.03 * L - .028 * L * math.cos(2 * TAU * f / n * 2), 0)) for f in range(0, n + 1, 2)]
    bewegung(ob, 'tanz', n, {
        'huefte': {'l': [(f, (.055 * math.sin(TAU * f / n * 2), y, 0)) for f, (_, y, _) in hk], 'r': [(f, (0, 14 * math.sin(TAU * f / n), 11 * math.sin(TAU * f / n * 2))) for f in range(0, n + 1, 2)]},
        'bauch': {'r': [(f, (4, -10 * math.sin(TAU * f / n), -13 * math.sin(TAU * f / n * 2))) for f in range(0, n + 1, 2)]}, 'brust': {'r': [(f, (0, 8 * math.sin(TAU * f / n * 2), -6 * math.sin(TAU * f / n * 2))) for f in range(0, n + 1, 2)]},
        'kopf': {'r': [(f, (6 * math.cos(TAU * f / n * 4), 0, 12 * math.sin(TAU * f / n * 2))) for f in range(n + 1)]},
        'armL': {'r': [(f, (-30, 0, 40 + 62 * math.sin(TAU * f / n))) for f in range(0, n + 1, 2)]}, 'armR': {'r': [(f, (-30, 0, -40 + 62 * math.sin(TAU * f / n))) for f in range(0, n + 1, 2)]},
        'unterarmL': {'r': [(f, (-72 + 25 * math.sin(TAU * f / n * 2), 0, 0)) for f in range(0, n + 1, 2)]}, 'unterarmR': {'r': [(f, (-72 - 25 * math.sin(TAU * f / n * 2), 0, 0)) for f in range(0, n + 1, 2)]},
        'beinL': {'r': [(f, (-20 - 12 * math.sin(TAU * f / n * 2), 0, 4 - 9 * math.sin(TAU * f / n * 2))) for f in range(0, n + 1, 2)]}, 'beinR': {'r': [(f, (-20 + 12 * math.sin(TAU * f / n * 2), 0, -4 - 9 * math.sin(TAU * f / n * 2))) for f in range(0, n + 1, 2)]},
        'unterbeinL': {'r': [(f, (38 + 22 * math.sin(TAU * f / n * 2), 0, 0)) for f in range(0, n + 1, 2)]}, 'unterbeinR': {'r': [(f, (38 - 22 * math.sin(TAU * f / n * 2), 0, 0)) for f in range(0, n + 1, 2)]},
        'fussL': {'r': [(0, (-18, 0, 0))]}, 'fussR': {'r': [(0, (-18, 0, 0))]}, 'brauen': {'l': welle(n, (0, .008, 0), 0, 8, 2, (0, .006, 0))}, **lider(n, 12),
    })
    # Treffer: rudernde Arme, nach hinten taumeln, wieder fangen
    n = 44
    aus = lambda f: math.exp(-f / 16) * min(1, f / 3) * min(1, (n - f) / 10)
    ru = lambda s, ph: [(f, ((-70 * math.cos(TAU * f / 11 + ph)) * aus(f) ** .5, 0, s * (an + (100 + 45 * math.sin(TAU * f / 11 + ph)) * aus(f) ** .5))) for f in range(0, n + 1, 2)]
    bewegung(ob, 'treffer', n, {
        'huefte': {'l': [(0, (0, 0, 0)), (4, (0, -.03, -.14)), (10, (.03, -.05, -.2)), (20, (-.03, -.03, -.1)), (32, (0, -.01, -.02)), (n, (0, 0, 0))], 'r': [(f, (-34 * aus(f) * math.cos(f * .2), 0, 26 * aus(f) * math.sin(f * .42))) for f in range(0, n + 1, 2)]},
        'bauch': {'r': [(f, (-26 * aus(f) * math.cos(f * .3), 0, 20 * aus(f) * math.sin(f * .42 + .6))) for f in range(0, n + 1, 2)]},
        'kopf': {'r': [(f, (34 * aus(f) * math.cos(f * .34 + .7), 20 * aus(f) * math.sin(f * .5), 30 * aus(f) * math.sin(f * .42 + 2))) for f in range(0, n + 1, 2)]},
        'armL': {'r': ru(1, 0)}, 'armR': {'r': ru(-1, 2.2)}, 'unterarmL': {'r': [(0, (-16, 0, 0)), (8, (-46, 0, 0)), (n, (-16, 0, 0))]}, 'unterarmR': {'r': [(0, (-16, 0, 0)), (8, (-46, 0, 0)), (n, (-16, 0, 0))]},
        'beinL': {'r': [(0, (0, 0, 0)), (5, (-58, 0, 6)), (11, (24, 0, 4)), (18, (-26, 0, 0)), (28, (4, 0, 0)), (n, (0, 0, 0))]}, 'unterbeinL': {'r': [(0, (0, 0, 0)), (5, (48, 0, 0)), (11, (10, 0, 0)), (18, (40, 0, 0)), (n, (0, 0, 0))]},
        'beinR': {'r': [(0, (0, 0, 0)), (5, (22, 0, -4)), (11, (-48, 0, -6)), (18, (18, 0, 0)), (28, (-6, 0, 0)), (n, (0, 0, 0))]}, 'unterbeinR': {'r': [(0, (0, 0, 0)), (5, (12, 0, 0)), (11, (58, 0, 0)), (18, (12, 0, 0)), (n, (0, 0, 0))]},
        'brauen': {'l': [(0, (0, .02, 0)), (30, (0, .016, 0)), (n, (0, 0, 0))]}, 'lidL': {'r': [(0, (-14, 0, 0)), (26, (-14, 0, 0)), (30, (92, 0, 0)), (33, (0, 0, 0)), (n, (0, 0, 0))]}, 'lidR': {'r': [(0, (-14, 0, 0)), (26, (-14, 0, 0)), (30, (92, 0, 0)), (33, (0, 0, 0)), (n, (0, 0, 0))]},
    })
    # Am Steuer
    n = 48
    bewegung(ob, 'fahren', n, {
        'huefte': {'l': welle(n, (0, .008, 0), 0, 24, 6), 'r': [(0, (-8, 0, 0))]}, 'bauch': {'r': welle(n, (0, 0, 4), 0, 12, 1, (6, 0, 0))}, 'kopf': {'r': welle(n, (3, 6, -6), .15, 12, 1, (2, 0, 0))},
        'beinL': {'r': [(0, (-74, 0, 6))]}, 'beinR': {'r': [(0, (-74, 0, -6))]}, 'unterbeinL': {'r': [(0, (22, 0, 0))]}, 'unterbeinR': {'r': [(0, (22, 0, 0))]},
        'armL': {'r': welle(n, (9, 0, 0), 0, 12, 1, (-44, 0, an - 6))}, 'armR': {'r': welle(n, (9, 0, 0), .5, 12, 1, (-44, 0, -an + 6))}, 'unterarmL': {'r': [(0, (-52, 0, -8))]}, 'unterarmR': {'r': [(0, (-52, 0, 8))]}, **lider(n, 30),
    })


def _probe(k, f):
    """Linear zwischen Schlüsselbildern lesen."""
    for (a, x), (b, y) in zip(k, k[1:]):
        if a <= f <= b:
            return (x + (y - x) * (f - a) / (b - a), 0, 0)
    return (k[-1][1], 0, 0)


def bauen(name):
    Figur(name).bauen()
