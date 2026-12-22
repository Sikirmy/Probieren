"""Der Schauplatz: ein kleiner Rummelplatz auf einer schwebenden Insel.

Eigene Objekte (im Spiel bewegt): rad, gondel_0…7, ballons, insel_1…3.
"""
import math
import random
import sys

from mathutils import Vector, noise

from baeume import busch, kugelbaum, tanne
from form import SYMBOLE, TAU, Teil, aufmalen, beweglich, dreh, kiste, kugel, leer, mix, objekt, oval, platte, ring, rohr, schrift

R = 9.0
WEG = [(0.6, -9.5), (0.2, -6), (0, -2.5), (0, 1), (0, 4), (-.4, 6.5)]
SEITE = [(0, -.6), (2, -.3), (3.6, .4)]
GRUEN = Vector((-4.7, -2.6))


def _abstand(x, y, linie):
    p, best = Vector((x, y)), 9e9
    for a, b in zip(linie, linie[1:]):
        a, b = Vector(a), Vector(b)
        k = min(1, max(0, (p - a).dot(b - a) / (b - a).length_squared))
        best = min(best, (p - a - (b - a) * k).length)
    return best


def _stufe(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def hoehe(x, y):
    z = .16 * noise.noise(Vector((x * .35, y * .35, 2))) * _stufe(1.2, 3, _abstand(x, y, WEG))
    z += .75 * (1 - _stufe(1.2, 3.1, (Vector((x, y)) - GRUEN).length))
    return z


def rand(a):
    return R * (1 + .05 * math.sin(3 * a + 1) + .035 * math.sin(7 * a))


def boden():
    seg, ringe = 120, 50
    v, f = [(0, 0, hoehe(0, 0))], []
    for k in range(1, ringe + 1):
        for i in range(seg):
            a = TAU * i / seg
            r = rand(a) * k / ringe
            x, y = r * math.cos(a), r * math.sin(a)
            v.append((x, y, hoehe(x, y) - .35 * max(0, k / ringe - .93) ** 1.5 / .0185 * .35))
    for i in range(seg):
        f.append((0, 1 + i, 1 + (i + 1) % seg))
    for k in range(ringe - 1):
        for i in range(seg):
            a, b = 1 + k * seg + i, 1 + k * seg + (i + 1) % seg
            f.append((a, a + seg, b + seg, b))
    t = Teil(v, f, 'gras')

    def farbe(p, c):
        n = noise.noise(Vector((p.x * .5, p.y * .5, 0)))
        g = mix('gras', 'grashell', .45 + .55 * n)
        d = (Vector((p.x, p.y)) - GRUEN).length
        if d < 1.95:
            return mix('#a8e063', '#bdec7a', .5 + .5 * math.copysign(1, math.sin(p.x * 5.2)))
        w = min(_abstand(p.x, p.y, WEG) - .95, _abstand(p.x, p.y, SEITE) - .7) + .16 * noise.noise(Vector((p.x * 1.6, p.y * 1.6, 5)))
        return mix(mix('weg', '#ffe6b0', .5 + n), g, _stufe(-.06, .1, w))
    t.paint(farbe)
    # Grasnarbe und Erde darunter
    pr = [(1.0, -.08), (1.035, -.22), (1.02, -.42), (.95, -.5), (.93, -.8), (.86, -1.5), (.7, -2.4), (.5, -3.2), (.3, -4.1), (.12, -4.8), (0, -5.0)]
    unten = dreh(list(reversed(pr)), 'erde', 132, 4)

    def form(p):
        a = math.atan2(p.y, p.x)
        q = math.hypot(p.x, p.y)
        rr = q * rand(a)
        tief = max(0, -p.z - .5)
        rr *= 1 + min(1, tief) * .16 * noise.noise(Vector((math.cos(a) * 2.6, math.sin(a) * 2.6, p.z * .8)))
        z = p.z
        if -.5 < p.z < -.3:
            z -= .22 * max(0, math.sin(a * 23) * .6 + math.sin(a * 9) * .5)
        return (rr * math.cos(a), rr * math.sin(a), z)
    unten.warp(form)
    unten.paint(lambda p, c: 'grasdunkel' if p.z > -.62 and math.hypot(p.x, p.y) > rand(math.atan2(p.y, p.x)) * .965 else mix('erde', 'erdedunkel', .5 + .5 * math.sin(p.z * 5 + 2 * noise.noise(Vector((p.x * .4, p.y * .4, 0))))))
    return [t, unten]


def stell(teile, x, y, rz=0, z=None):
    h = hoehe(x, y) if z is None else z
    return [p.rot(rz=rz).move(x, y, h) for p in teile]


def pfosten(h, color='holz', knauf='tomate', r=.1):
    return [dreh([(0, -.2), (r * 1.7, -.2), (r * 1.7, .12), (r * 1.1, .2), (r, .4), (r * .85, h * .5), (r, h * .8), (r * 1.35, h * .84), (r * 1.35, h * .9), (r * .9, h * .94), (r * .9, h)], color, 18, 3).maserung(.16),
            kugel(r * 1.7, color=knauf, seg=18).move(z=h + r * 1.3)]


def tor():
    t = []
    for s in (1, -1):
        t += [pfosten(2.8, 'creme', 'senf', .17)[0].move(2.05 * s), kugel(.2, color='senf', seg=18).move(2.62 * s, .05, 3.62)]
        t.append(rohr([(2.05 * s + .185 * math.cos(i * .83), .185 * math.sin(i * .83), .55 + i * .058) for i in range(34)], .045, 'tomate', 7, 0))
    bogen = lambda x: .62 * (1 - (x / 2.55) ** 2)
    for c, h, d, y in (('petrol', 1.02, .16, 0), ('tomate', 1.24, .1, .07)):
        t.append(kiste(5.1 if h < 1.1 else 5.32, d, h, .05, c, cuts=26).warp(lambda p: (p.x, p.y + y, p.z + bogen(p.x) + 3.05)))
    # Buchstaben einzeln, jeder ein bisschen schief
    z = random.Random(4)
    zeile = []
    x = 0
    for ch in 'WOBBLE FAIR':
        if ch == ' ':
            x += .26
            continue
        b = schrift(ch, .66, .09, 'creme')
        lo, hi = min(p.x for p in b.v), max(p.x for p in b.v)
        zeile.append((b.move(-(lo + hi) / 2), x + (hi - lo) / 2))
        x += hi - lo + .035
    k = min(1.15, 4.5 / x)
    for i, (b, bx) in enumerate(zeile):
        px = (bx - x / 2) * k
        steig = math.degrees(math.atan(-1.24 * px / 2.55 ** 2))
        t.append(b.scale(k, 1, k * 1.12).rot(ry=-steig + z.uniform(-6, 6)).move(px, -.11, 3.05 + bogen(px) + z.uniform(-.035, .035)))
    for i in range(21):
        px = -2.5 + 5.0 * i / 20
        for dz in (.57, -.57):
            t.append(kugel(.052, color='#ffe08a', seg=10, mat='licht').move(px, -.02, 3.05 + bogen(px) + dz))
    return t


def bude():
    """Wurfbude mit Markise und Plüschbären als Preisen."""
    t = [kiste(3.2, 1.7, .14, .04, 'holzdunkel', cuts=6).move(z=.07).maserung(.2, 'x')]
    for i in range(9):
        t.append(kiste(.335, .1, .86, .03, ('tomate', 'creme')[i % 2]).move(-1.36 + .34 * i, -.72, .57))
        t.append(kiste(.335, .08, 2.3, .03, ('petrol', '#2aa7a8')[i % 2], cuts=3).move(-1.36 + .34 * i, .75, 1.28))
    t.append(kiste(3.36, .46, .11, .045, 'holzhell', cuts=6).move(y=-.74, z=1.06).maserung(.2, 'x'))
    for x in (-1.52, 1.52):
        t += [p.move(x, -.72, .1) for p in pfosten(2.2, 'creme', 'creme', .07)[:1]] + [p.move(x, .72, .1) for p in pfosten(2.75, 'creme', 'creme', .07)[:1]]
    # Markise: Stoffstreifen mit rundem Saum
    n = 11
    w = 3.7 / n
    for i in range(n):
        c = ('tomate', 'creme')[i % 2]
        x = -1.85 + w * (i + .5)
        t.append(kiste(w * .995, 2.3, .07, .03, c, cuts=6).warp(lambda p: (p.x, p.y, p.z - .1 * (p.y / 1.15) ** 2 + .1)).rot(rx=16).move(x, -.05, 2.62))
        t.append(platte([(w / 2 * math.cos(a), .16 * math.sin(a) - (.0 if math.sin(a) < 0 else .1 * math.sin(a))) for a in [TAU * k / 20 for k in range(20)]], .06, c).move(x, -1.17, 2.24))
    t += [rohr([(-1.9, 1.02, 3.0), (1.9, 1.02, 3.0)], .05, 'senf', 10, 0), kugel(.09, color='senf', seg=12).move(-1.92, 1.02, 3.0), kugel(.09, color='senf', seg=12).move(1.92, 1.02, 3.0)]
    for z in (1.35, 1.95):
        t.append(kiste(2.9, .34, .06, .025, 'holzhell', cuts=5).move(y=.55, z=z).maserung(.2, 'x'))
    for j, z in enumerate((1.38, 1.98)):
        for i in range(6):
            x = -1.2 + .48 * i
            c = ('senf', 'himmel', 'rosa', 'tomate', 'laubhell', 'pflaume')[(i + j * 2) % 6]
            # Plüschbären als Preise
            t += [kugel(.11, .09, .12, c, 14).move(x, .5, z + .12), kugel(.095, .085, .088, c, 14).move(x, .48, z + .29), kugel(.045, .035, .035, 'creme', 10).move(x, .4, z + .27), kugel(.014, color='dunkel', seg=6).move(x, .366, z + .285)]
            for s in (1, -1):
                t += [kugel(.034, .02, .034, c, 8).move(x + .07 * s, .49, z + .365), kugel(.012, color='dunkel', seg=6).move(x + .036 * s, .402, z + .315), kugel(.036, .036, .07, c, 8).rot(ry=-40 * s).move(x + .11 * s, .46, z + .14), kugel(.045, .06, .04, c, 8).move(x + .065 * s, .43, z + .04)]
    for i, x in enumerate((-1.1, -.95, -1.03, .7, .95, 1.2)):
        t.append(kugel(.085, color=('creme', 'senf', 'tomate')[i % 3], seg=14).move(x, -.78 + .05 * (i % 2), 1.2 + (.13 if i == 2 else 0)))
    schild = platte(oval(.62, .34, 30), .1, 'pflaume').move(0, -1.32, 2.5)
    t += [schild, aufmalen(schild, SYMBOLE['stern'], 0, 2.5, .4, 'senf', .02)]
    return t


def riesenrad(nabe):
    x, y, z = nabe
    r = 2.7
    fest = []
    for dy in (-.62, .62):
        for s in (1, -1):
            fest.append(rohr([(x + 1.75 * s, y + dy * 1.25, -.2), (x, y + dy, z)], .11, 'petrol', 12, 0))
        fest += [kugel(.26, .12, .26, 'senf', 20).move(x, y + dy, z), rohr([(x - 1.05, y + dy * 1.15, z * .39), (x + 1.05, y + dy * 1.15, z * .39)], .07, 'petrol', 10, 0)]
    rad = []
    for dy in (-.36, .36):
        rad += [ring(r, .075, 'tomate', 72, 10).rot(rx=90).move(x, y + dy, z), ring(r * .55, .05, 'senf', 48, 8).rot(rx=90).move(x, y + dy, z)]
        for i in range(8):
            a = TAU * i / 8
            rad.append(rohr([(x, y + dy, z), (x + r * math.cos(a), y + dy, z + r * math.sin(a))], .05, 'creme', 8, 0))
        for i in range(24):
            a = TAU * (i + .5) / 24
            rad.append(kugel(.06, color='#ffe08a', seg=8, mat='licht').move(x + r * math.cos(a), y + dy * 1.25, z + r * math.sin(a)))
    rad.append(rohr([(x, y - .66, z), (x, y + .66, z)], .13, 'dunkel', 14, 0))
    gondeln = []
    for i in range(8):
        a = TAU * i / 8
        gx, gz = x + r * math.cos(a), z + r * math.sin(a)
        c = ('senf', 'himmel', 'rosa', 'laubhell')[i % 4]
        g = [dreh([(0, -1.02), (.25, -1.0), (.36, -.86), (.4, -.62), (.43, -.6), (.4, -.58), (.36, -.62), (.3, -.85), (0, -.88)], c, 22, 2),
             dreh([(0, -.02), (.12, -.06), (.36, -.2), (.42, -.26), (.36, -.25), (0, -.14)], 'creme', 22, 2), rohr([(0, -.42, 0), (0, .42, 0)], .035, 'dunkel', 8, 0)]
        for k in range(4):
            q = TAU * (k + .5) / 4
            g.append(rohr([(.35 * math.cos(q), .35 * math.sin(q), -.6), (.33 * math.cos(q), .33 * math.sin(q), -.2)], .018, 'creme', 6, 0))
        gondeln.append(((gx, y, gz), [p.move(gx, y, gz) for p in g]))
    return fest, rad, gondeln


def wimpel(a, b, durchhang=.6, n=9):
    a, b = Vector(a), Vector(b)
    kurve = lambda k: a.lerp(b, k) - Vector((0, 0, durchhang * 4 * k * (1 - k)))
    t = [rohr([kurve(i / 16) for i in range(17)], .016, 'creme', 6, 0)]
    richt = math.degrees(math.atan2(b.y - a.y, b.x - a.x))
    for i in range(n):
        p = kurve((i + .5) / n)
        t.append(platte([(-.14, 0), (.14, 0), (.07, -.17), (0, -.33), (-.07, -.17)], .02, ('tomate', 'senf', 'petrol', 'rosa')[i % 4]).rot(rz=richt).move(*p))
    return t


def laterne():
    return [dreh([(0, -.1), (.13, -.1), (.13, .06), (.05, .14), (.04, 1.0), (.045, 1.75), (.12, 1.8), (.12, 1.84)], 'dunkel', 14, 3), kugel(.17, .17, .19, '#ffe7a3', 18, mat='licht').move(z=2.0),
            dreh([(.18, 0), (.19, .02), (.05, .12), (0, .17)], 'dunkel', 14, 2).move(z=2.13)]


def blume(c, s=1.0):
    t = [kugel(.035 * s, .035 * s, .025 * s, 'senf', 6).move(z=.17 * s), rohr([(0, 0, 0), (0, 0, .16 * s)], .012 * s, 'grasdunkel', 5, 0)]
    for i in range(5):
        a = TAU * i / 5
        t.append(kugel(.042 * s, .042 * s, .016 * s, c, 6).move(.055 * s * math.cos(a), .055 * s * math.sin(a), .165 * s))
    return t


def halm(z):
    t = []
    for _ in range(4):
        a, h = z.random() * TAU, z.uniform(.12, .24)
        t.append(rohr([(0, 0, -.02), (.02 * math.cos(a), .02 * math.sin(a), h * .6), (.08 * math.cos(a), .08 * math.sin(a), h)], lambda k: .02 * (1 - k) + .002, 'grashell', 3, 0).move(.05 * math.cos(a), .05 * math.sin(a)))
    return t


def stein(seed, r):
    return [kugel(r, r * .85, r * .62, 'stein', 16).knete(r * .3, r * .8, seed).move(z=r * .25)]


def bauen():
    z = random.Random(11)
    grund = boden()
    k = []
    k += stell(tor(), 0, 1.6)
    k += stell(bude(), 5.0, 1.0, -28)
    fest, rad, gondeln = riesenrad((-4.4, 4.2, 3.95))
    k += fest
    # Golf-Ecke
    gx, gy = GRUEN
    gz = hoehe(gx, gy)
    k += [rohr([(gx, gy, gz - .1), (gx, gy, gz + 1.75)], .03, 'creme', 8, 0), kugel(.055, color='senf', seg=10).move(gx, gy, gz + 1.78),
          platte([(0, .2), (.35, .1), (.62, 0), (.35, -.1), (0, -.2)], .03, 'tomate').warp(lambda p: (p.x, p.y + .06 * math.sin(p.x * 8), p.z)).move(gx + .02, gy, gz + 1.5),
          dreh([(0, .012), (.15, .012), (.17, .004)], 'dunkel', 20, 0).move(gx, gy, gz), ring(.165, .018, 'creme', 22, 6).move(gx, gy, gz + .008),
          kugel(.085, color='weiss', seg=16).move(gx + .75, gy - .55, hoehe(gx + .75, gy - .55) + .08)]
    # Bäume und Büsche
    for x, y, t in ((-7.2, .3, kugelbaum(3, 2.7, frucht='tomate')), (7.1, 3.6, tanne(5, 3.6)), (5.7, 5.2, tanne(9, 2.8)), (2.6, 5.9, kugelbaum(8, 2.4, '#d4577a', '#ffb0b4')), (-7.0, 3.1, tanne(2, 3.0)),
                    (7.4, -2.0, kugelbaum(12, 2.2, '#d4577a', '#ffb0b4')), (-1.6, 7.3, tanne(6, 3.3)), (3.9, 7.1, kugelbaum(21, 2.9)), (-7.2, -4.0, kugelbaum(14, 1.9)),
                    (-2.6, 2.2, busch(4, .5, bluete='rosa')), (2.8, 2.6, busch(6, .55, bluete='senf')), (6.6, -4.4, busch(7, .5)), (-3.0, -5.9, busch(9, .5, bluete='weiss')), (4.6, 3.7, busch(2, .6)), (-6.4, -5.2, busch(15, .4, bluete='rosa'))):
        k += stell(t, x, y, z.uniform(0, 360))
    for x, y in ((-3.4, -6.5), (4.5, -5.6), (2.5, .9), (-2.5, .4)):
        k += stell(laterne(), x, y)
    # Zaun am Rand
    n = 46
    for i in range(n):
        a = TAU * i / n
        if math.radians(236) < a < math.radians(306):
            continue
        r = rand(a) * .925
        x, y = r * math.cos(a), r * math.sin(a)
        k += stell([kiste(.13, .08, .62, .03, ('creme', 'weiss')[i % 2]).warp(lambda p: (p.x * (1 - max(0, p.z - .22) * 1.6), p.y, p.z)).move(z=.28).rot(z.uniform(-3, 3), z.uniform(-4, 4))], x, y, math.degrees(a) + 90)
        b = TAU * (i + 1) / n
        if not math.radians(236) < b < math.radians(306):
            q = rand(b) * .925
            X, Y = q * math.cos(b), q * math.sin(b)
            k.append(rohr([(x, y, hoehe(x, y) + .36), (X, Y, hoehe(X, Y) + .36)], .035, 'holzhell', 8, 0))
    # Wimpelketten
    k += wimpel((2.05, 1.55, 3.35), (3.5, .2, 2.75), .3, 5) + wimpel((-2.05, 1.55, 3.35), (-2.5, .4, 2.15), .12, 3) + wimpel((-2.5, .4, 2.15), (-7.0, .5, 2.0), .5, 9)
    # Kisten, Steine, Blumen, Gras
    k += stell([kiste(.6, .6, .55, .05, 'holz', cuts=3).maserung(.2, 'x').move(z=.27), kiste(.45, .45, .42, .05, 'holzhell', cuts=3).maserung(.2, 'x').rot(rz=24).move(.05, .02, .76)], 4.3, -2.9, 14)
    for i, (x, y) in enumerate(((3.6, -5.6), (-5.9, -1.0), (6.6, .2), (-3.4, -4.6), (1.9, 4.2))):
        k += stell(stein(i, z.uniform(.22, .4)), x, y)
    n = 0
    while n < 260:
        a, r = z.random() * TAU, R * .88 * math.sqrt(z.random())
        x, y = r * math.cos(a), r * math.sin(a)
        if min(_abstand(x, y, WEG) - .4, _abstand(x, y, SEITE) - .3, (Vector((x, y)) - GRUEN).length - 1.4, (Vector((x, y)) - Vector((5, 1))).length - 1.7) < .75:
            continue
        k += stell(blume(z.choice(('weiss', 'rosa', 'himmel', 'weiss')), z.uniform(.9, 1.5)) if n % 3 == 0 else halm(z), x, y)
        n += 1
    if '--zaehlen' in sys.argv:
        gruppen = {}
        for q in k:
            gruppen[len(q.f)] = gruppen.get(len(q.f), 0) + len(q.f)
        print(sorted(gruppen.items(), key=lambda e: -e[1])[:12], sum(gruppen.values()))
    ganz = leer('Insel')
    objekt('Boden', grund, parent=ganz, ao=.95, dist=1.6, umgebung=k)
    objekt('Kulisse', k, parent=ganz, ao=.8, dist=.7, umgebung=grund)
    nabe = (-4.4, 4.2, 3.95)
    o = beweglich('rad', rad, nabe, ganz, ao=.4, dist=.3)
    for i, (p, g) in enumerate(gondeln):
        beweglich(f'gondel_{i}', g, p, o, ao=.7, dist=.4)
    # Ballons an der Bude
    fuss = Vector((6.7, -.75, hoehe(6.7, -.75) + 1.3))
    b = []
    for i, c in enumerate(('tomate', 'senf', 'himmel', 'rosa', 'petrol')):
        a = TAU * i / 5
        p = fuss + Vector((.34 * math.cos(a), .34 * math.sin(a), 1.35 + .28 * (i % 3)))
        b += [kugel(.25, .25, .31, c, 20).warp(lambda q: (q.x * (1 + q.z * .5), q.y * (1 + q.z * .5), q.z)).move(*p), dreh([(.045, 0), (.0, .05)], c, 8, 0).move(p.x, p.y, p.z - .34), rohr([p - Vector((0, 0, .32)), fuss + (p - fuss) * .3 + Vector((0, 0, .1)), fuss], .007, 'creme', 5, 5)]
    beweglich('ballons', b, tuple(fuss), ganz, ao=.35, dist=.3)
    # Kleine Nachbarinseln
    for i, (x, y, h, r, t) in enumerate(((-13.5, 5, 1.2, 1.6, tanne(31, 2.4)), (13.2, 7.5, 2.6, 1.9, kugelbaum(32, 2.3, '#d4577a', '#ffb0b4')), (12.2, -3.5, -2.2, 1.3, busch(33, .7, bluete='senf')))):
        gr = dreh([(0, -r * 1.25), (r * .22, -r * 1.1), (r * .55, -r * .65), (r * .92, -.28), (r * 1.04, -.16), (r, -.02), (r * .8, .06), (0, .1)], 'erde', 40, 5)
        gr.warp(lambda p: (p.x * (1 + .1 * noise.noise(Vector((p.x, p.y, i)))), p.y * (1 + .1 * noise.noise(Vector((p.y, p.x, i)))), p.z)).paint(lambda p, c: 'gras' if p.z > -.24 else mix('erde', 'erdedunkel', .5 + .5 * math.sin(p.z * 6)))
        beweglich(f'insel_{i + 1}', [q.move(x, y, h) for q in [gr] + t], (x, y, h), ganz, ao=.8, dist=.6)
