"""Requisiten für die Minispiele. Jedes Objekt steht im Ursprung; das Spiel verteilt Kopien davon.

Vorn ist -Y. `spieler` wird im Spiel in der Spieler- oder Teamfarbe getönt.
"""
import math
import random

from mathutils import Vector

from baeume import busch, kugelbaum, tanne
from form import SYMBOLE, TAU, Teil, aufmalen, dreh, kiste, kugel, leer, mix, objekt, oval, platte, ring, rohr, schlauch


# ── Tennis ──
def pfanne():
    """Bratpfanne: Griff im Ursprung, Pfanne zeigt nach oben, Boden nach vorn."""
    t = [dreh([(0, 0), (.2, 0), (.235, .012), (.265, .07), (.272, .072), (.25, .012), (.215, -.018), (0, -.02)], '#3b3340', 34, 3, mat='metall').rot(rx=90).move(0, 0, .62)]
    t.append(rohr([(0, 0, .37), (0, .01, .2), (0, 0, -.06)], lambda q: .022 + .012 * q, 'weiss', 10, 4, mat='spieler'))
    return t + [kugel(.036, color='messing', seg=10, mat='metall').move(z=-.07)]


def netzpfosten():
    return [dreh([(0, 0), (.16, 0), (.16, .05), (.06, .09), (.05, .95), (.07, 1.0), (.07, 1.05), (0, 1.12)], 'tomate', 16, 3)]


# ── Tomatenschlacht ──
def tomate():
    t = [kugel(.13, .13, .11, 'tomate', 18).warp(lambda p: (p.x * (1 + .06 * math.cos(5 * math.atan2(p.y, p.x))), p.y * (1 + .06 * math.cos(5 * math.atan2(p.y, p.x))), p.z - .03 * max(0, 1 - 9 * math.hypot(p.x, p.y)) * (1 if p.z > 0 else 0)))]
    for i in range(5):
        a = TAU * i / 5
        t.append(rohr([(0, 0, .085), (.05 * math.cos(a), .05 * math.sin(a), .098), (.1 * math.cos(a), .1 * math.sin(a), .07)], lambda q: .014 * (1 - q * .8), 'grasdunkel', 6, 3))
    return t + [rohr([(0, 0, .08), (.01, 0, .14)], .011, 'grasdunkel', 6, 0)]


def melone():
    k = kugel(.3, .3, .3, 'laub', 30)
    return [k.paint(lambda p, c: mix('#2f7d3a', '#a6d65a', 1 if math.sin(math.atan2(p.y, p.x) * 9 + math.sin(p.z * 14) * .5) > .25 else 0)), rohr([(0, 0, .29), (.02, 0, .36), (.07, 0, .38)], .014, 'grasdunkel', 6, 3)]


def kanone():
    """Gemüsekanone: Rohr nach vorn, Griff im Ursprung."""
    t = [dreh([(.06, -.18), (.1, -.14), (.105, .1), (.085, .16), (.085, .42), (.115, .47), (.12, .56), (.1, .56), (.08, .44)], 'weiss', 22, 3, mat='spieler').rot(rx=90).move(z=.12)]
    t += [ring(.107, .016, 'messing', 24, 8, mat='metall').rot(rx=90).move(y=y, z=.12) for y in (-.08, .1)]
    t += [kiste(.05, .08, .2, .02, 'holzdunkel').rot(rx=14).move(y=.06, z=-.02), dreh([(.05, 0), (.09, .05), (.15, .2), (.16, .2), (.1, .04)], 'holz', 18, 2).move(y=.04, z=.21)]
    for x, y in ((.04, .03), (-.05, .06), (0, .0)):
        t.append(kugel(.06, color='tomate', seg=10).move(x, y + .02, .37))
    return t


def holzkiste():
    t = []
    for z in (.1, .33, .56, .79):
        for r in range(4):
            t.append(kiste(.92, .05, .2, .02, ('holz', 'holzhell')[(r + int(z * 5)) % 2], cuts=4).maserung(.2, 'x', z + r).move(0, -.45, z + .02).rot(rz=90 * r))
    for a in range(4):
        t += [kiste(.12, .12, .92, .025, 'holzdunkel').maserung(.15).move(-.44, -.44, .46).rot(rz=90 * a)]
    return t + [kiste(.9, .9, .05, .02, 'holzhell', cuts=4).maserung(.2, 'x').move(z=.88)]


def gemuesekiste(frucht, seed):
    z = random.Random(seed)
    t = [kiste(.8, .05, .22, .015, 'holzhell', cuts=3).maserung(.2, 'x').move(0, s * .28, .13) for s in (1, -1)] + [kiste(.05, .56, .22, .015, 'holzhell').move(s * .39, 0, .13) for s in (1, -1)] + [kiste(.8, .56, .04, .015, 'holz').move(z=.03)]
    for i in range(16):
        x, y = -.29 + .19 * (i % 4), -.19 + .13 * (i // 4)
        if frucht == 'karotte':
            t.append(dreh([(0, 0), (.02, .02), (.045, .2), (0, .24)], '#ff8a2a', 8, 2).rot(rx=80 + z.uniform(-8, 8)).move(x, y + .1, .24 + z.uniform(0, .04)))
        else:
            t.append(kugel(.085, .085, .075, frucht, 10).move(x, y, .24 + z.uniform(0, .05)))
    return t


def marktstand():
    """Marktstand 2,4 × 1,2 m. Markise in Teamfarbe des Stands (spieler)."""
    t = [kiste(2.4, 1.0, .1, .03, 'holzhell', cuts=5).maserung(.2, 'x').move(z=.86)]
    for i in range(8):
        t.append(kiste(.3, .06, .8, .02, ('holz', 'holzhell')[i % 2], cuts=2).maserung(.15, 'z', i).move(-1.05 + .3 * i, -.44, .42))
    for x in (-1.12, 1.12):
        t += [rohr([(x, -.44, 0), (x, -.44, 2.0)], .045, 'holzdunkel', 10, 0), rohr([(x, .46, 0), (x, .46, 2.35)], .045, 'holzdunkel', 10, 0)]
    n = 9
    w = 2.8 / n
    for i in range(n):
        m = ('spieler', 'bemalt')[i % 2]
        x = -1.4 + w * (i + .5)
        t.append(kiste(w * .99, 1.5, .05, .02, 'weiss', cuts=5, mat=m).warp(lambda p: (p.x, p.y, p.z - .12 * (p.y / .75) ** 2 + .1)).rot(rx=15).move(x, -.03, 2.2))
        t.append(platte([(w / 2 * math.cos(a), .11 * math.sin(a) - (.0 if math.sin(a) < 0 else .07 * math.sin(a))) for a in [TAU * k / 16 for k in range(16)]], .045, 'weiss', mat=m).move(x, -.76, 1.96))
    for x, f in ((-.78, 'tomate'), (0.02, 'karotte'), (.8, 'laubhell')):
        t += [p.rot(rx=8).move(x, -.02, .9) for p in gemuesekiste(f, x)]
    return t


def brunnen():
    t = [dreh([(1.35, 0), (1.42, .05), (1.4, .5), (1.46, .55), (1.46, .64), (1.2, .64), (1.18, .3), (0, .3)], 'stein', 40, 2).knete(.02, .4, 2)]
    t += [dreh([(0, .36), (1.19, .36)], 'himmel', 36, 0, mat='auge'), dreh([(.3, .3), (.2, .5), (.16, 1.1), (.5, 1.35), (.56, 1.42), (.1, 1.42), (.1, 1.7), (.0, 1.75)], 'stein', 24, 3)]
    return t + [kugel(.2, color='tomate', seg=18).move(z=1.85), kugel(.05, .05, .1, 'grasdunkel', 8).move(z=2.05)]


def fass():
    t = [dreh([(0, 0), (.3, 0), (.36, .25), (.38, .45), (.36, .65), (.3, .9), (.27, .9), (.27, .86), (0, .86)], 'holz', 28, 3).maserung(.3)]
    return t + [ring(r, .022, 'stahl', 30, 8, mat='metall').move(z=z) for r, z in ((.345, .18), (.385, .36), (.385, .54), (.345, .72))]


# ── Rennen ──
def heuballen():
    t = [kiste(1.1, .7, .62, .08, '#e8c25a', 3, 6).knete(.03, .18, 1).paint(lambda p, c: mix('#d9a93f', '#f7dc85', .5 + .5 * math.sin(p.x * 60 + math.sin(p.z * 40) * 2))).move(z=.32)]
    return t + [kiste(.05, .73, .65, .02, 'tomate').move(x, 0, .32) for x in (-.28, .28)]


def paket():
    """Item-Kiste: Geschenk mit Schleife."""
    t = [kiste(.8, .8, .74, .08, 'senf', 3).move(z=.4), kiste(.86, .86, .16, .05, 'tomate', 3).move(z=.8), kiste(.16, .88, .8, .02, 'creme').move(z=.44), kiste(.88, .16, .8, .02, 'creme').move(z=.44)]
    for s in (1, -1):
        t.append(rohr([(0, 0, .88), (.16 * s, 0, 1.08), (.3 * s, 0, 1.0), (.2 * s, 0, .88), (0, 0, .88)], .045, 'creme', 8, 4))
    return t


def gans():
    t = [kugel(.24, .36, .22, 'weiss', 20).move(z=.42), rohr([(0, -.25, .5), (0, -.38, .72), (0, -.36, .95)], .075, 'weiss', 12, 4), kugel(.105, .13, .1, 'weiss', 14).move(0, -.4, .99)]
    t += [dreh([(.05, 0), (.045, .06), (0, .16)], '#ff8a2a', 10, 2).rot(rx=95).move(0, -.5, .97), rohr([(0, .28, .48), (0, .42, .6)], lambda q: .1 * (1 - q * .8), 'weiss', 8, 2)]
    for s in (1, -1):
        t += [kugel(.02, color='dunkel', seg=8, mat='auge').move(.075 * s, -.46, 1.03), kugel(.07, .26, .14, '#e9e4ee', 12).move(.22 * s, .03, .46), rohr([(.08 * s, 0, .25), (.08 * s, 0, .03)], .02, '#ff8a2a', 6, 0),
              kugel(.06, .09, .015, '#ff8a2a', 8).move(.08 * s, -.04, .02), rohr([(.03 * s, -.5, 1.09), (.1 * s, -.46, 1.075)], .012, 'dunkel', 5, 0)]
    return t


def seife():
    return [kiste(.5, .34, .18, .07, '#ff9fc4', 4).move(z=.1), platte(SYMBOLE['stern'], .02, '#ffd3e4').scale(.2).rot(rx=-90).move(z=.2)] + [kugel(r, color='#eafaff', seg=10, mat='auge').move(x, y, z) for x, y, z, r in ((.24, .1, .2, .06), (-.2, .14, .23, .08), (.1, -.16, .22, .05), (-.26, -.06, .12, .05))]


def luftpumpe():
    return [dreh([(.09, 0), (.1, .02), (.1, .5), (.05, .54), (.0, .54)], 'petrol', 16, 2), rohr([(0, 0, .5), (0, 0, .8)], .02, 'stahl', 8, 0, mat='metall'), rohr([(-.16, 0, .8), (.16, 0, .8)], .035, 'holz', 10, 0), rohr([(0, -.08, .06), (0, -.25, .05), (.1, -.32, .15)], .025, 'dunkel', 8, 4)]


def schirm():
    t = []
    for i in range(8):
        a0, a1 = TAU * i / 8, TAU * (i + 1) / 8
        v, f = [], []
        for j in range(6):
            q = j / 5
            r, h = 1.15 * math.sin(q * 1.35), 1.75 + .75 * math.cos(q * 1.35) - .2
            for k in range(5):
                a = a0 + (a1 - a0) * k / 4
                rr = r * (1 - .06 * q * math.sin(k / 4 * math.pi))
                v.append((rr * math.cos(a), rr * math.sin(a), h))
        for j in range(5):
            for k in range(4):
                b = j * 5 + k
                f += [(b, b + 5, b + 6, b + 1), (b, b + 1, b + 6, b + 5)]
        t.append(Teil(v, [x for x in f[::2]], 'weiss', mat='spieler' if i % 2 else 'stoff'))
        w = Teil([(p[0], p[1], p[2] - .02) for p in v], [tuple(reversed(x)) for x in f[::2]], 'creme')
        t.append(w)
    return t + [rohr([(0, 0, .3), (0, 0, 2.38)], .025, 'holzdunkel', 8, 0), kugel(.05, color='senf', seg=10).move(z=2.38)]


def schaf():
    z = random.Random(3)
    t = [kugel(.34, .46, .3, 'weiss', 18).move(z=.62)]
    for i in range(26):
        a, h = z.random() * TAU, z.uniform(-.5, 1)
        q = math.sqrt(1 - h * h)
        t.append(kugel(.13, color='#fff6e6', seg=10).move(.3 * q * math.cos(a), .42 * q * math.sin(a), .62 + .26 * h))
    t += [kugel(.13, .19, .15, '#4b3a42', 14).move(0, -.55, .74), kugel(.13, .1, .09, '#fff6e6', 10).move(0, -.5, .9)]
    for s in (1, -1):
        t += [kugel(.09, .03, .05, '#4b3a42', 8).move(.17 * s, -.48, .8), kugel(.045, color='weiss', seg=10, mat='auge').move(.07 * s, -.68, .81), kugel(.02, color='dunkel', seg=6, mat='auge').move(.07 * s, -.72, .81)]
        t += [rohr([(.17 * s, y, .4), (.17 * s, y, 0)], .05, '#4b3a42', 8, 0) for y in (-.25, .25)]
    return t


def torbogen():
    """Start- und Zielbogen, 11 m breit."""
    t = []
    for s in (1, -1):
        t += [dreh([(0, 0), (.42, 0), (.42, .12), (.26, .24), (.24, 3.8), (.36, 3.9), (.36, 4.1), (0, 4.4)], 'creme', 18, 2).paint(lambda p, c: 'tomate' if math.sin(math.atan2(p.y, p.x) * 1 + p.z * 5) > .3 and .3 < p.z < 3.7 else c).move(5.7 * s)]
    b = kiste(11.4, .3, 1.1, .1, 'petrol', cuts=16).warp(lambda p: (p.x, p.y, p.z + .5 * (1 - (p.x / 5.7) ** 2))).move(z=3.9)
    t.append(b)
    for i in range(22):
        x = -5.25 + .5 * i
        for j in range(2):
            t.append(kiste(.25, .06, .25, .01, 'weiss' if (i + j) % 2 else 'dunkel').move(x + (.0 if j else .25), -.17, 3.78 + .5 * (1 - (x / 5.7) ** 2) + .25 * j))
    return t + [kugel(.09, color='#ffe7a3', seg=10, mat='licht').move(x, -.12, 4.42 + .5 * (1 - (x / 5.7) ** 2)) for x in [-5.2 + .8 * i for i in range(14)]]


def wegweiser():
    """Kurvenschild: Pfeil nach links (im Spiel spiegeln)."""
    t = [rohr([(x, 0, 0), (x, 0, 1.2)], .05, 'holzdunkel', 8, 0) for x in (-.7, .7)] + [kiste(1.9, .1, .8, .04, 'tomate', cuts=3).move(z=1.1)]
    for x in (-.55, 0, .55):
        t.append(platte([(-.2, 0), (.05, .28), (.2, .28), (-.02, 0), (.2, -.28), (.05, -.28)], .04, 'creme').move(x, -.07, 1.1))
    return t


# ── Duell ──
def kaktus():
    c = lambda p, q: mix('#3c8f55', '#79c26a', .5 + .5 * math.sin(math.atan2(p.y, p.x) * 10))
    t = [dreh([(0, 0), (.22, 0), (.26, .5), (.26, 1.5), (.2, 1.85), (0, 2.0)], 'laub', 30, 4).paint(c)]
    for s, z in ((1, .8), (-1, 1.05)):
        t.append(rohr([(.18 * s, 0, z), (.55 * s, 0, z + .05), (.62 * s, 0, z + .3), (.6 * s, 0, z + .75)], .13, '#58aa5f', 14, 4))
        t.append(kugel(.13, color='#58aa5f', seg=12).move(.6 * s, 0, z + .75))
    return t + [kugel(.09, .09, .07, 'rosa', 10).move(.05, 0, 2.02), kugel(.07, .07, .05, 'rosa', 10).move(.62, 0, 1.66)]


def _haus(w, h, farbe, hell, form, fenster=True):
    """Kulissenhaus mit falscher Fassade."""
    t = []
    n = int(w / .3)
    for i in range(n):
        x = -w / 2 + .3 * (i + .5)
        t.append(kiste(.295, .14, form(x / (w / 2)) * h, .02, farbe if i % 2 else hell, cuts=3).maserung(.12, 'z', i).move(x, 0, form(x / (w / 2)) * h / 2))
    t.append(kiste(w - .3, 2.4, h * .62, .05, farbe).move(0, 1.25, h * .31))
    # Vordach und Veranda
    t += [kiste(w + .3, 1.5, .09, .03, 'holzdunkel', cuts=5).maserung(.2, 'x').rot(rx=10).move(0, -.75, 2.35), kiste(w + .1, 1.4, .16, .03, 'holz', cuts=5).maserung(.2, 'x').move(0, -.75, .08)]
    for x in (-w / 2 + .1, -w / 6, w / 6, w / 2 - .1):
        t.append(rohr([(x, -1.35, .1), (x, -1.35, 2.2)], .06, 'creme', 8, 0))
    # Schwingtür
    t += [kiste(1.1, .06, 2.0, .02, 'dunkel').move(0, -.08, 1.1)] + [kiste(.46, .06, 1.0, .03, 'senf').move(s * .25, -.14, 1.1) for s in (1, -1)]
    if fenster:
        for s in (1, -1):
            t += [kiste(.9, .06, .9, .03, 'creme').move(s * w * .32, -.08, 1.35), kiste(.74, .06, .74, .02, '#ffe7a3', mat='licht').move(s * w * .32, -.1, 1.35), kiste(.04, .04, .8, .01, 'creme').move(s * w * .32, -.14, 1.35), kiste(.8, .04, .04, .01, 'creme').move(s * w * .32, -.14, 1.35)]
    return t


def saloon():
    t = _haus(5.4, 4.6, '#c9604a', '#d9785a', lambda q: 1 if abs(q) < .55 else .84)
    schild = kiste(2.9, .12, .8, .06, 'creme', cuts=4).move(0, -.14, 3.75)
    return t + [schild, *[platte(SYMBOLE['stern'], .06, 'senf').scale(.55).move(x, -.24, 3.75) for x in (-1, 0, 1)]]


def bank():
    return _haus(4.2, 4.0, '#5c8f9e', '#74a7b2', lambda q: .86 + .14 * (1 - abs(q))) + [platte(oval(.9, .42, 30), .1, 'creme').move(0, -.16, 3.2), *[kugel(.16, .05, .16, 'messing', 14, mat='metall').move(x, -.25, 3.2) for x in (-.36, 0, .36)]]


def laden():
    return _haus(3.9, 3.7, '#d6a24a', '#e6b865', lambda q: 1 if abs(q) > .7 or abs(q) < .3 else .92) + [platte([(-1.1, -.28), (1.1, -.28), (1.25, 0), (1.1, .28), (-1.1, .28), (-1.25, 0)], .1, 'petrol').move(0, -.16, 3.0), rohr([(-.5, -.25, 3.0), (-.2, -.25, 3.12), (.1, -.25, 2.94), (.5, -.25, 3.04)], .05, 'creme', 8, 4)]


def uhrturm():
    """Turm mit Uhr; die Zeiger dreht das Spiel (Mitte bei 5,1 m, 1,02 m vor der Achse)."""
    t = [kiste(1.8, 1.8, 4.2, .06, '#b9704a', cuts=5).maserung(.18, 'x').move(z=2.1), kiste(2.1, 2.1, .2, .05, 'holzdunkel', cuts=3).move(z=4.2), kiste(1.9, 1.9, 1.8, .06, 'creme', cuts=3).move(z=5.1), kiste(2.2, 2.2, .18, .05, 'holzdunkel', cuts=3).move(z=6.05)]
    t += [dreh([(1.5, 0), (1.45, .06), (.1, 1.4), (0, 1.45)], 'tomate', 4, 0).rot(rz=45).move(z=6.12), kugel(.12, color='messing', seg=12, mat='metall').move(z=7.6)]
    t += [dreh([(0, 0), (.78, 0), (.78, .06), (0, .06)], 'weiss', 36, 0).rot(rx=90).move(0, -.94, 5.1), ring(.78, .06, 'messing', 40, 10, mat='metall').rot(rx=90).move(0, -.99, 5.1)]
    for i in range(12):
        a = TAU * i / 12
        t.append(kiste(.05, .03, .16 if i % 3 == 0 else .09, .01, 'dunkel').move(z=.62).rot(ry=math.degrees(a)).move(0, -1.01, 5.1))
    return t


def wasserpistole():
    """Griff im Ursprung, Lauf nach vorn."""
    return [kiste(.09, .34, .11, .035, 'weiss', 3, mat='spieler').move(0, -.14, .1), rohr([(0, -.3, .12), (0, -.42, .12)], .028, 'senf', 10, 0), kiste(.07, .1, .2, .03, 'weiss', 3, mat='spieler').rot(rx=12).move(0, .0, .0),
            kugel(.075, .11, .075, '#9be4f2', 14, mat='auge').move(0, -.08, .21), ring(.04, .01, 'senf', 14, 6).rot(ry=90).move(0, -.1, .02)]


def huhn():
    t = [kugel(.17, .22, .17, 'weiss', 16).move(z=.3), kugel(.095, color='weiss', seg=12).move(0, -.18, .5), dreh([(.03, 0), (0, .08)], 'senf', 8, 0).rot(rx=95).move(0, -.26, .49), kugel(.03, .06, .05, 'tomate', 8).move(0, -.17, .6), kugel(.025, .02, .04, 'tomate', 8).move(0, -.25, .43)]
    for s in (1, -1):
        t += [kugel(.016, color='dunkel', seg=6, mat='auge').move(.07 * s, -.23, .53), kugel(.04, .13, .09, '#efe6da', 10).move(.16 * s, .02, .32), rohr([(.06 * s, 0, .16), (.06 * s, 0, .0)], .013, 'senf', 5, 0)]
    return t + [rohr([(0, .18, .36), (0, .3, .52)], lambda q: .07 * (1 - q * .7), 'weiss', 8, 2)]


# ── Kellner ──
def tablett():
    return [dreh([(0, 0), (.36, 0), (.42, .035), (.44, .035), (.37, -.018), (0, -.018)], 'stahl', 32, 2, mat='metall')]


def teller(speise):
    t = [dreh([(0, .0), (.14, 0), (.23, .035), (.24, .04), (.15, -.008), (0, -.008)], 'weiss', 24, 2)]
    if speise == 'kloesse':
        t += [kugel(.055, color='#ffe2a0', seg=10).move(x, y, .05) for x, y in ((.05, .03), (-.05, .03), (0, -.05))]
    elif speise == 'torte':
        t += [Teil([(0, -.12, .01), (.12, .08, .01), (-.12, .08, .01), (0, -.12, .11), (.12, .08, .11), (-.12, .08, .11)], [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)], 'rosa'), kugel(.03, color='tomate', seg=8).move(0, .02, .13)]
    else:
        t += [kugel(.1, .08, .06, '#c9803a', 12).move(z=.045), kugel(.05, .04, .03, 'laubhell', 8).move(.1, -.06, .03)]
    return t


def tisch():
    t = [dreh([(0, .8), (.78, .8), (.8, .77), (.8, .745), (.0, .74)], 'holzhell', 36, 1), dreh([(.82, .81), (.84, .8), (.86, .55), (.83, .55), (.8, .8)], 'weiss', 40, 1).warp(lambda p: Vector((p.x, p.y, p.z)) * (1 if p.z > .7 else 1) + Vector((math.cos(math.atan2(p.y, p.x)), math.sin(math.atan2(p.y, p.x)), 0)) * .03 * math.sin(math.atan2(p.y, p.x) * 12) * (1 if p.z < .7 else 0)), dreh([(0, .812), (.83, .812)], 'weiss', 36, 0)]
    return t + [dreh([(0, 0), (.4, 0), (.4, .05), (.08, .12), (.07, .75)], 'holzdunkel', 18, 2)]


def stuhl():
    t = [kiste(.5, .5, .09, .04, 'tomate', 3).move(z=.48)] + [rohr([(x, y, 0), (x * .92, y * .92, .46)], .03, 'holzdunkel', 8, 0) for x in (-.2, .2) for y in (-.2, .2)]
    return t + [rohr([(x, .22, .45), (x, .28, 1.0)], .03, 'holzdunkel', 8, 0) for x in (-.2, .2)] + [kiste(.5, .06, .24, .04, 'holz', 3).move(0, .28, .92)]


def theke():
    """Küchentheke 3 m mit Tellerstapeln und Klingel."""
    t = [kiste(3, .9, .1, .03, 'holzhell', cuts=5).maserung(.2, 'x').move(z=1.0)] + [kiste(.36, .8, .95, .03, ('petrol', '#2aa7a8')[i % 2]).move(-1.31 + .375 * i, 0, .48) for i in range(8)]
    for x in (-1.1, -.55):
        for i in range(7):
            t += [p.move(x, .1, 1.07 + .035 * i) for p in teller('')[:1]]
    t += [dreh([(.0, .0), (.12, 0), (.12, .03), (.1, .1), (0, .14)], 'messing', 16, 3, mat='metall').move(1.2, -.2, 1.05), kugel(.02, color='dunkel', seg=6).move(1.2, -.2, 1.2)]
    topf = [dreh([(0, 0), (.24, 0), (.26, .05), (.26, .32), (.28, .33), (.23, .33), (.23, .28), (0, .28)], 'tomate', 22, 1), dreh([(0, .27), (.23, .27)], '#ffb347', 18, 0)]
    return t + [p.move(.45, .05, 1.05) for p in topf]


def pflanze():
    t = [dreh([(0, 0), (.22, 0), (.3, .4), (.33, .42), (.33, .5), (.26, .5), (.25, .42), (0, .42)], 'tomate', 20, 1)]
    for i in range(11):
        a = TAU * i / 11 + .3 * (i % 2)
        h = 1.25 + .25 * (i % 3)
        t.append(rohr([(0, 0, .4), (.18 * math.cos(a), .18 * math.sin(a), h * .75), (.5 * math.cos(a), .5 * math.sin(a), h * .85)], lambda q: .07 * math.sin(math.pi * min(1, q * .92 + .08)) + .006, ('laub', 'laubhell')[i % 2], 6, 4))
    return t


# ── Sumo ──
def knoedel():
    t = [dreh([(0, 0), (.3, 0), (.44, .09), (.46, .1), (.3, -.02), (0, -.02)], 'petrol', 28, 2)]
    return t + [kugel(.17, .17, .16, '#ffe9b8', 16).knete(.012, .08, i).move(x, y, z) for i, (x, y, z) in enumerate(((.15, .06, .16), (-.15, .08, .16), (0, -.15, .16), (0, 0, .38)))] + [kugel(.03, .02, .012, 'laub', 6).move(.02, -.02, .55)]


def trommel():
    t = [dreh([(0, 0), (.62, 0), (.8, .5), (.62, 1.0), (0, 1.0)], 'tomate', 30, 4).rot(rx=90).move(0, .5, 1.1), dreh([(0, 0), (.6, 0), (.6, .03), (0, .03)], 'creme', 30, 0).rot(rx=90).move(0, -.5, 1.1)]
    t += [ring(.62, .045, 'dunkel', 32, 8).rot(rx=90).move(0, y, 1.1) for y in (-.5, .5)]
    return t + [rohr([(s * .55, y, 0), (s * .45, y, .6)], .06, 'holzdunkel', 8, 0) for s in (1, -1) for y in (-.35, .35)] + [kiste(1.2, .1, .1, .03, 'holzdunkel').move(0, y, .4) for y in (-.35, .35)]


TEILE = {
    'pfanne': pfanne, 'netzpfosten': netzpfosten, 'tomate': tomate, 'melone': melone, 'kanone': kanone, 'holzkiste': holzkiste, 'marktstand': marktstand, 'brunnen': brunnen, 'fass': fass,
    'heuballen': heuballen, 'paket': paket, 'gans': gans, 'seife': seife, 'luftpumpe': luftpumpe, 'schirm': schirm, 'schaf': schaf, 'torbogen': torbogen, 'wegweiser': wegweiser,
    'kaktus': kaktus, 'saloon': saloon, 'bank': bank, 'laden': laden, 'uhrturm': uhrturm, 'wasserpistole': wasserpistole, 'huhn': huhn,
    'tablett': tablett, 'teller_kloesse': lambda: teller('kloesse'), 'teller_torte': lambda: teller('torte'), 'teller_braten': lambda: teller('braten'), 'tisch': tisch, 'stuhl': stuhl, 'theke': theke, 'pflanze': pflanze,
    'knoedel': knoedel, 'trommel': trommel,
    'baum': lambda: kugelbaum(3, 3.0, frucht='tomate'), 'baum_rosa': lambda: kugelbaum(8, 2.6, '#d4577a', '#ffb0b4'), 'tanne': lambda: tanne(5, 3.8), 'busch': lambda: busch(4, .6, bluete='senf'),
}


def bauen():
    alle = leer('Requisiten')
    for name, fn in TEILE.items():
        objekt(name, fn(), (0, 0, 0), alle, ao=.7, dist=.5)
