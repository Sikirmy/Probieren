"""Seifenkiste: Bretter, ein halbes Fass, vier ungleiche Räder, ein Ersatzreifen am Heck.

`spieler` ist die Teamfarbe. Räder und Lenkrad sind eigene Objekte und drehen sich im Spiel.
"""
import math

from form import SYMBOLE, TAU, aufmalen, beweglich, dreh, kiste, kugel, leer, objekt, oval, platte, ring, rohr


def rad(r, breit, seed=0):
    """Speichenrad, Achse entlang X."""
    t = [ring(r - .055, .072, 'dunkel', 40, 12), ring(r - .125, .035, 'holzhell', 36, 8)]
    for i in range(6):
        a = TAU * i / 6
        t.append(rohr([(0, 0, 0), ((r - .12) * math.cos(a), (r - .12) * math.sin(a), 0)], .032, 'holzhell', 8, 0))
    t += [dreh([(0, -breit), (.075, -breit), (.095, -breit * .5), (.095, breit * .5), (.075, breit), (0, breit)], 'senf', 18, 2, mat='metall')]
    return [p.rot(ry=90) for p in t]


def karosserie(symbol=None):
    t = [kiste(.86, 1.75, .09, .03, 'holzdunkel', cuts=6).move(y=.2, z=.36).maserung(.2, 'y')]
    # Seitenbretter, von Hand schief genagelt
    for s in (1, -1):
        for i, (z, c, w) in enumerate(((.47, 'holz', 1.5), (.645, 'holzhell', 1.42), (.81, 'holz', 1.2))):
            b = kiste(.07, w, .165, .028, c, cuts=8).maserung(.16, 'y', i + s).rot(rx=(1.4, -1.1, 2.2)[i] * s)
            t.append(b.move(.45 * s, .27 + .04 * i, z))
            for y in (-w / 2 + .1, w / 2 - .1):
                t.append(kugel(.02, color='stahl', seg=8, mat='metall').move(.487 * s, .27 + .04 * i + y, z))
        t.append(kiste(.09, .1, .56, .03, 'holzdunkel').move(.45 * s, 1.0, .62))
    # Rückwand in Teamfarbe
    form = [(-.5, -.3)] + [(-.5 + .1 * (1 - math.cos(a)), .18 + .22 * math.sin(a)) for a in (0, .5, 1, 1.5)] + [(-.2, .45), (0, .47), (.2, .45)] + [(.5 - .1 * (1 - math.cos(a)), .18 + .22 * math.sin(a)) for a in (1.5, 1, .5, 0)] + [(.5, -.3)]
    t.append(platte(form, .09, 'weiss', mat='spieler').rot(rx=8).move(y=1.03, z=.74))
    # Nase: ein halbes Fass
    fass = dreh([(.36, 0), (.42, .22), (.43, .42), (.38, .68), (.28, .86), (.16, .93), (0, .95)], 'weiss', 32, 4, mat='spieler')
    fass.paint(lambda p, c: tuple(x * (.8 if int((math.atan2(p.y, p.x) / TAU + 1) * 16) % 2 else 1) for x in c)).rot(rx=90).move(y=-.42, z=.6)
    t.append(fass)
    for y, r in ((-.62, .425), (-1.06, .395)):
        t.append(ring(r, .028, 'messing', 40, 8, mat='metall').rot(rx=90).move(y=y, z=.6))
    t.append(aufmalen(fass, oval(), 0, .62, .42, 'creme', .012))
    for s in (1, -1):
        # Laternen als Scheinwerfer
        t += [rohr([(.3 * s, -.92, .72), (.4 * s, -.98, .84)], .025, 'dunkel', 8, 0),
              dreh([(0, 0), (.07, .01), (.115, .1), (.12, .15), (.1, .16)], 'messing', 18, 3, mat='metall').rot(rx=90).move(.41 * s, -.95, .9),
              kugel(.092, .05, .092, '#ffe7a3', 16, mat='licht').move(.41 * s, -1.1, .9)]
    # Achsen, Seil-Stossfänger, Sitz
    t += [rohr([(-.66, -.72, .3), (.66, -.72, .3)], .04, 'holzdunkel', 10, 0), rohr([(-.68, .82, .39), (.68, .82, .39)], .045, 'holzdunkel', 10, 0),
          kiste(.12, .5, .1, .03, 'holzdunkel').move(y=-.62, z=.3),
          kiste(.7, .5, .16, .07, 'tomate', 3).move(y=.42, z=.44), kiste(.68, .14, .42, .065, 'tomate', 3).rot(rx=-10).move(y=.82, z=.72)]
    for x in (-.17, .17):
        for z in (.62, .8):
            t.append(kugel(.026, .02, .026, 'senf', 10).move(x, .735 + (z - .72) * .17, z))
    t += [rohr([(-.36, -1.12, .3), (-.42, -1.34, .33), (0, -1.5, .34), (.42, -1.34, .33), (.36, -1.12, .3)], .05, 'creme', 10, 6).paint(lambda p, c: 'senf' if math.sin(p.x * 46) > .4 else 'creme')]
    # Armaturenbrett, Hupe, Wimpelstange
    t += [kiste(.8, .07, .2, .03, 'holzhell', cuts=4).maserung(.15, 'x').rot(rx=-14).move(y=-.38, z=.88), rohr([(0, -.4, .84), (0, -.2, .97)], .03, 'dunkel', 8, 0)]
    t += [dreh([(.02, 0), (.028, .12), (.055, .2), (.115, .25), (.1, .25)], 'messing', 16, 3, mat='metall').rot(rx=90).move(-.53, -.2, .93), kugel(.06, color='dunkel', seg=12).move(-.53, -.14, .93)]
    t += [rohr([(.4, 1.0, .5), (.41, 1.03, 1.2), (.4, 1.08, 1.95)], .02, 'holzhell', 8, 4), kugel(.045, color='senf', seg=12).move(.4, 1.085, 1.98)]
    fahne = [(0, -.13), (0, .13), (.18, .085), (.36, .05), (.52, 0), (.36, -.05), (.18, -.085)]
    t.append(platte(fahne, .025, 'weiss', mat='spieler').warp(lambda p: (p.x, p.y + .05 * math.sin(p.x * 11), p.z)).rot(rz=62).move(.41, 1.09, 1.8))
    return t


def bauen():
    k = leer('Seifenkiste')
    t = karosserie()
    # Ersatzreifen am Heck
    t += [p.rot(rz=90, rx=0).move(0, 1.13, .72) for p in rad(.27, .05)]
    objekt('Karosserie', t, parent=k, ao=.8, dist=.5)
    fass = next(p for p in t if p.mat == 'spieler' and len(p.v) > 400)
    for s, form in SYMBOLE.items():
        objekt(f'symbol_{s}', [aufmalen(fass, form, 0, .62, .3, 'dunkel', .02)], parent=k, ao=0)
    for name, x, y, r in (('rad_vl', .72, -.72, .3), ('rad_vr', -.72, -.72, .3), ('rad_hl', .74, .82, .39), ('rad_hr', -.74, .82, .39)):
        beweglich(name, [p.move(x, y, r) for p in rad(r, .09)], (x, y, r), k, ao=.7, dist=.2)
    beweglich('lenkrad', [p.rot(rx=58).move(0, -.18, .985) for p in [ring(.17, .026, 'dunkel', 26, 8), kugel(.05, .05, .03, 'messing', 12, mat='metall'), rohr([(-.16, 0, 0), (.16, 0, 0)], .018, 'messing', 8, 0, mat='metall'), rohr([(0, 0, 0), (0, -.16, 0)], .018, 'messing', 8, 0, mat='metall')]], (0, -.18, .985), k, ao=.4, dist=.2)
