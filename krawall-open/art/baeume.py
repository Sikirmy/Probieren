"""Bäume und Büsche mit echten Blättern. Jeder Same ergibt einen anderen Baum."""
import math
import random

from mathutils import Vector

from form import TAU, blaetter, dreh, kugel, leer, mix, objekt, rohr


def _laub(t, unten, oben, z0, z1):
    return t.paint(lambda p, c: mix(unten, oben, min(1, max(0, (p.z - z0) / (z1 - z0)))))


def stamm(h, r, seed):
    b = (random.Random(seed).random() - .5) * .25
    return rohr([(0, 0, -.1), (b * .2, 0, h * .3), (b, 0, h * .7), (b * .8, 0, h)], lambda k: r * (1 + 1.1 * max(0, .3 - k) ** 1.3 * 3) * (1 - .3 * k), '#8a5a40', 18, 8).knete(r * .5, r * 1.1, seed).maserung(.55, 'z', seed)


def kugelbaum(seed=1, h=2.6, unten='laub', oben='laubhell', frucht=None):
    z = random.Random(seed)
    r = h * .29
    t = [stamm(h * .62, h * .055, seed)]
    ballen = [(0, 0, h * .68, r * 1.05), (0, 0, h * .68 + r * .75, r * .72)]
    for i in range(5):
        a = TAU * (i + z.random() * .5) / 5
        ballen.append((math.cos(a) * r * .72, math.sin(a) * r * .72, h * (.6 + z.random() * .1), r * (.62 + z.random() * .16)))
    for i, (x, y, q, b) in enumerate(ballen):
        t.append(_laub(kugel(b, b, b * .9, seg=26).knete(b * .2, b * .75, seed + i).move(x, y, q), unten, oben, h * .42, h * 1.02))
    t.append(blaetter(t[1:], 150, h * .062, unten, oben, h * .42, h * 1.02, seed))
    for q in t[1:-1]:
        q.paint(lambda p, c: mix(c, '#1f4a2a' if unten == 'laub' else '#8a3350', .45))
    if frucht:
        for i in range(9):
            a, q = z.random() * TAU, .15 + z.random() * .75
            x, y, w, b = ballen[z.randrange(len(ballen))]
            n = Vector((math.cos(a) * math.cos(q), math.sin(a) * math.cos(q), math.sin(q) * .9))
            t.append(kugel(h * .032, color=frucht, seg=12).move(x + n.x * b, y + n.y * b, w + n.z * b))
    return t


def tanne(seed=1, h=3.2, unten='#14705b', oben='#3fb58b'):
    z = random.Random(seed)
    t = [stamm(h * .3, h * .05, seed)]
    for i in range(4):
        k = i / 4
        r, base = h * .27 * (1 - k * .72), h * (.2 + k * .55)
        hh = h * .34 * (1 - k * .25)
        rock = dreh([(0, hh * .1), (r * .7, hh * .03), (r, -.02 * h), (r * 1.02, hh * .1), (r * .62, hh * .42), (r * .26, hh * .76), (0, hh * .92)], unten, 32, 4)
        zacken, ph = 7 - i, z.random() * TAU

        def saum(p, r=r, zacken=zacken, ph=ph):
            q = math.hypot(p.x, p.y)
            a = math.atan2(p.y, p.x)
            e = (q / r) ** 2
            return (p.x * (1 + .06 * e * math.cos(zacken * a + ph)), p.y * (1 + .06 * e * math.cos(zacken * a + ph)), p.z - .05 * h * e * (.5 + .5 * math.cos(zacken * a + ph)) * (1 - k * .5))
        rock = _laub(rock.warp(saum).rot(z.uniform(-5, 5), z.uniform(-5, 5)).move(z=base), unten, oben, base - hh * .1, base + hh * .9)
        t.append(rock)
        t.append(blaetter([rock], int(330 * (1 - k * .6)), h * .062, unten, oben, base - hh * .1, base + hh * .9, seed + i, .75, .26))
        rock.paint(lambda p, c: mix(c, '#0c3b34', .35))
    return t


def busch(seed=1, r=.5, unten='laub', oben='laubhell', bluete=None):
    z = random.Random(seed)
    t = []
    for i in range(4):
        a = TAU * i / 4 + z.random()
        b = r * z.uniform(.55, .75)
        d = 0 if i == 0 else r * .5
        t.append(_laub(kugel(b, b, b * .85, seg=20).knete(b * .2, b * .8, seed + i).move(math.cos(a) * d, math.sin(a) * d, b * .55), unten, oben, 0, r * 1.1))
    t.append(blaetter(t[:4], 90, r * .24, unten, oben, 0, r * 1.1, seed))
    for q in t[:4]:
        q.paint(lambda p, c: mix(c, '#1f4a2a', .4))
    if bluete:
        for i in range(8):
            q = t[i % 4]
            p = max(q.v, key=lambda v, a=TAU * i / 8: v.x * math.cos(a) + v.y * math.sin(a) + v.z * (.6 + .5 * (i % 3)))
            t.append(kugel(r * .1, color=bluete, seg=10).move(*p))
    return t


def bauen():
    wald = leer('Baeume')
    for name, x, t in (('kugelbaum', -2.1, kugelbaum(3, 2.7, frucht='tomate')), ('tanne', 0, tanne(5, 3.4)), ('rosenbaum', 2.1, kugelbaum(8, 2.3, '#d4577a', '#ffb0b4')),
                       ('busch', 3.7, busch(4, .55, bluete='senf'))):
        objekt(name, [p.move(x) for p in t], (x, 0, 0), wald, ao=.8, dist=.8)
