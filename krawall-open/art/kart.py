"""Kart: knuffiger kleiner Flitzer mit dicken Reifen, runder Nase, Auspuffrohren und Heckflügel.

`spieler` ist die Farbe der Person. Räder und Lenkrad sind eigene Objekte und drehen sich im Spiel.
Sitz und Griffweite passen zu den vier Figuren.
"""
import math

from form import SYMBOLE, TAU, aufmalen, beweglich, dreh, kiste, kugel, leer, objekt, oval, platte, ring, rohr, schlauch, stern


def reifen(r, b):
    """Dicker Reifen mit Profil, Achse entlang X. `b` = halbe Breite."""
    wulst = dreh([(r * .52, -b * .8), (r * .8, -b), (r * .96, -b * .82), (r, -b * .3), (r, b * .3), (r * .96, b * .82), (r * .8, b), (r * .52, b * .8)], 'dunkel', 40, 3)
    # Stollen: außen abwechselnd eingedrückt
    def stollen(p):
        a = math.atan2(p.y, p.x)
        d = math.hypot(p.x, p.y)
        if d < r * .93:
            return p
        k = 1 - .045 * (math.sin(a * 16 + (1.2 if p.z > 0 else -1.2)) > .35)
        return (p.x * k, p.y * k, p.z)
    wulst.warp(stollen)
    t = [wulst]
    for s in (1, -1):
        t += [ring(r * .72, r * .035, 'creme', 36, 6).move(z=s * b * .99),
              dreh([(0, .0), (r * .3, .01), (r * .5, -.02), (r * .56, -.05)], 'senf', 26, 3, mat='metall').scale(1, 1, s).move(z=s * b * .86)]
        st = platte(stern(r * .34, .5), .03, 'creme').rot(rx=90).move(z=s * (b * .9 + .012))
        t.append(st)
        t.append(kugel(r * .1, r * .1, .03, 'tomate', 12).move(z=s * (b * .92 + .02)))
    return [p.rot(ry=90) for p in t]


def karosserie():
    t = []
    # Wanne und Unterboden
    t.append(kiste(.92, 1.95, .13, .06, 'dunkel', 2, 6).move(y=.02, z=.24))
    # Nase: rund, vorn wie eine Knolle
    nase = schlauch([(.28, .40, .17, 0), (.45, .43, .20, .01), (.75, .42, .205, .0), (1.0, .36, .185, -.03), (1.2, .27, .15, -.055), (1.32, .15, .1, -.07), (1.36, .05, .05, -.075)], 'weiss', 40, 4, 2.6, mat='spieler').rot(rx=90).move(z=.45)
    t.append(nase)
    streif = lambda p, c: 'creme' if abs(p.x) < .075 or .105 < abs(p.x) < .13 else c  # noqa: E731
    nase.paint(lambda p, c: streif(p, c) if p.z > .47 else c)
    # Kühlergrill: ein freches Lächeln
    for i in range(5):
        t.append(rohr([(-.17 + i * .085, -1.285 + .02 * abs(i - 2), .40), (-.165 + i * .0825, -1.33 + .025 * abs(i - 2), .335)], .017, 'stahl', 8, 0, mat='metall'))
    # Stoßstange vorn
    t += [rohr([(-.52, -1.02, .3), (-.47, -1.3, .26), (-.2, -1.47, .25), (.2, -1.47, .25), (.47, -1.3, .26), (.52, -1.02, .3)], .052, 'stahl', 12, 6, mat='metall')]
    for s in (1, -1):
        t.append(rohr([(.2 * s, -1.45, .25), (.16 * s, -1.2, .33)], .03, 'stahl', 8, 0, mat='metall'))
        # Seitenkästen
        k = schlauch([(-.62, .05, .06, 0), (-.55, .15, .12, 0), (-.2, .2, .155, 0), (.25, .2, .15, 0), (.5, .16, .12, 0), (.62, .06, .06, 0)], 'weiss', 28, 4, 2.8, mat='spieler').rot(rx=90).move(.56 * s, .06, .36)
        k.paint(lambda p, c: 'creme' if .335 < p.z < .385 else c)
        t.append(k)
        # Lufteinlass
        t.append(kugel(.1, .05, .075, 'dunkel', 16).move(.56 * s, -.5, .37))
        # Kotflügel vorn: kleine Bögen über den Rädern
        bogen = [(.66 * s, -.72 + .37 * math.sin(a), .3 + .37 * math.cos(a)) for a in (-1.0, -.5, 0, .5, 1.0)]
        t.append(rohr(bogen, .055, 'weiss', 12, 5, mat='spieler').warp(lambda p, s=s: (.66 * s + (p.x - .66 * s) * 2.2, p.y, p.z)))
        t.append(rohr([(.4 * s, -.7, .42), (.66 * s, -.72, .64)], .025, 'stahl', 8, 0, mat='metall'))
        # Scheinwerfer: große runde Augen
        t += [dreh([(0, 0), (.09, .02), (.125, .1), (.125, .17), (.105, .185)], 'weiss', 24, 3, mat='spieler').rot(rx=90).move(.27 * s, -.98, .665),
              ring(.112, .018, 'stahl', 28, 8, mat='metall').rot(rx=90).move(.27 * s, -1.165, .665),
              kugel(.1, .045, .1, '#fff1b8', 20, mat='licht').move(.27 * s, -1.15, .665)]
        # Auspuff: dicke Rohre, hinten hochgezogen
        t += [rohr([(.2 * s, .78, .42), (.27 * s, .98, .44), (.3 * s, 1.16, .56), (.32 * s, 1.27, .74)], lambda u: .052 + .03 * u * u, 'stahl', 16, 6, mat='metall'),
              ring(.088, .02, 'messing', 22, 8, mat='metall').rot(rx=38).move(.322 * s, 1.285, .765), kugel(.07, .07, .02, 'dunkel', 16).rot(rx=38).move(.322 * s, 1.285, .77)]
        # Stützen des Heckflügels
        t.append(rohr([(.3 * s, .9, .5), (.33 * s, 1.03, .85), (.33 * s, 1.1, 1.05)], .028, 'dunkel', 8, 4))
    # Motor hinter dem Sitz
    t += [kiste(.52, .36, .3, .05, 'stahl', 2, mat='metall').move(y=.95, z=.46), kiste(.4, .28, .12, .04, 'tomate').move(y=.95, z=.66)]
    for i in range(5):
        t.append(kiste(.56, .025, .24, .01, 'dunkel').move(y=.82 + i * .065, z=.46))
    t.append(dreh([(.07, 0), (.07, .06), (.09, .07), (.09, .11), (0, .12)], 'messing', 20, 0, mat='metall').move(.1, .92, .71))
    # Heckflügel, leicht geschwungen
    fl = kiste(1.25, .34, .06, .028, 'weiss', 3, 12, mat='spieler').warp(lambda p: (p.x, p.y, p.z + .09 * (p.x / .62) ** 2 + .25 * p.y * .35)).move(y=1.12, z=1.08)
    fl.paint(lambda p, c: 'creme' if .4 < abs(p.x) < .47 else c)
    t.append(fl)
    for s in (1, -1):
        t.append(kiste(.05, .42, .24, .024, 'senf').move(.64 * s, 1.12, 1.16))
    # Sitz: gepolsterte Schale
    t += [kiste(.62, .52, .15, .07, 'tomate', 3).move(y=.4, z=.4), schlauch([(0, .33, .07, 0), (.25, .34, .085, .02), (.42, .28, .075, .04), (.5, .14, .04, .05)], 'tomate', 26, 4, 2.6).rot(rx=-9).move(y=.72, z=.42)]
    for s in (1, -1):
        t.append(kiste(.09, .46, .2, .043, 'creme', 3).move(.31 * s, .42, .46))
    for x in (-.13, 0, .13):
        t.append(rohr([(x, .655, .52), (x, .66, .86)], .009, 'creme', 6, 0))
    # Cockpit: Armaturen, Rahmen
    t += [kiste(.7, .1, .2, .045, 'dunkel', 2).rot(rx=-18).move(y=-.36, z=.62), rohr([(0, -.4, .66), (0, -.2, .88)], .028, 'dunkel', 8, 0)]
    for x in (-.17, .17):
        t += [ring(.062, .012, 'messing', 20, 6, mat='metall').rot(rx=72).move(x, -.31, .66), kugel(.055, .055, .012, 'creme', 14).rot(rx=72).move(x, -.31, .66)]
    # Fähnchen
    t += [rohr([(.42, .88, .5), (.44, .95, 1.2), (.47, 1.06, 1.72)], .014, 'stahl', 6, 4), kugel(.035, color='senf', seg=10).move(.47, 1.065, 1.74)]
    fahne = [(0, -.1), (0, .1), (.3, 0)]
    t.append(platte(fahne, .02, 'weiss', mat='spieler').rot(rz=70).move(.47, 1.06, 1.62))
    # Achsen
    t += [rohr([(-.62, -.72, .27), (.62, -.72, .27)], .04, 'stahl', 10, 0, mat='metall'), rohr([(-.62, .78, .33), (.62, .78, .33)], .05, 'stahl', 10, 0, mat='metall')]
    return t, nase


def bauen():
    k = leer('Kart')
    t, nase = karosserie()
    # Startnummernfeld auf der Nase
    t.append(aufmalen(nase, oval(), 0, .52, .3, 'creme', .012))
    objekt('Karosserie', t, parent=k, ao=.85, dist=.45)
    for s, form in SYMBOLE.items():
        objekt(f'symbol_{s}', [aufmalen(nase, form, 0, .52, .22, 'dunkel', .02)], parent=k, ao=0)
    for name, x, y, r, b in (('rad_vl', .66, -.72, .27, .13), ('rad_vr', -.66, -.72, .27, .13), ('rad_hl', .68, .78, .335, .17), ('rad_hr', -.68, .78, .335, .17)):
        beweglich(name, [p.move(x, y, r) for p in reifen(r, b)], (x, y, r), k, ao=.7, dist=.2)
    beweglich('lenkrad', [p.rot(rx=58).move(0, -.18, .9) for p in [ring(.17, .03, 'dunkel', 28, 10), kugel(.055, .055, .03, 'senf', 14), rohr([(-.16, 0, 0), (.16, 0, 0)], .02, 'stahl', 8, 0, mat='metall'), rohr([(0, 0, 0), (0, -.16, 0)], .02, 'stahl', 8, 0, mat='metall')]], (0, -.18, .9), k, ao=.4, dist=.2)
