"""Formen-Baukasten für Wobble Fair: Grundformen als reine Python-Geometrie, zum Verschmelzen hilft Blender.

Blender-Koordinaten: Z zeigt nach oben, die Vorderseite nach -Y (im Spiel: Y oben, vorn = +Z).
Farben stecken in den Eckpunkten. Dazu wird beim Bauen weiches Licht (Ambient Occlusion) eingerechnet,
deshalb brauchen die Modelle keine Texturen und bleiben klein.
"""
import math
import random

import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

TAU = math.tau

# ── Palette: diese Farben und keine anderen, dann passt alles zusammen ──
F = {
    'creme': '#fff0d2', 'weiss': '#fffaf0', 'tomate': '#ee4b36', 'senf': '#ffb928', 'petrol': '#168f93',
    'himmel': '#5cc3d6', 'pflaume': '#70407f', 'rosa': '#ff8fa0', 'holz': '#d9995a', 'holzhell': '#edbd7f',
    'holzdunkel': '#9a5b34', 'gras': '#8fc63f', 'grashell': '#b4dc55', 'grasdunkel': '#5a9e3a', 'laub': '#4fa347',
    'laubhell': '#86c64a', 'tanne': '#1f8a6d', 'erde': '#b5714a', 'erdedunkel': '#7d4a3a', 'weg': '#f6d596',
    'messing': '#f2b233', 'stahl': '#aab7bd', 'dunkel': '#33232e', 'stein': '#b9aaa5',
}


def lin(color):
    """Hex oder Palettenname → lineare Farbe."""
    if not isinstance(color, str):
        return tuple(color)[:3]
    h = F.get(color, color).lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def mix(a, b, t):
    a, b = lin(a), lin(b)
    return tuple(x + (y - x) * t for x, y in zip(a, b))


class Teil:
    """Ein Stück Geometrie mit Eckpunktfarben. `mat`: siehe MATS."""

    def __init__(self, verts, faces, color='creme', mat='bemalt', bone=None):
        self.v = [Vector(p) for p in verts]
        self.f = [tuple(f) for f in faces]
        c = lin(color)
        self.c = [c] * len(self.v)
        self.mat = mat
        self.bone = bone  # Knochenname oder Funktion(Punkt) → {Knochen: Gewicht}
        self.n = None  # eigene Normalen (z. B. Blätter, die wie eine runde Krone beleuchtet werden)

    def move(self, x=0, y=0, z=0):
        d = Vector((x, y, z))
        self.v = [p + d for p in self.v]
        return self

    def rot(self, rx=0, ry=0, rz=0, around=(0, 0, 0)):
        """Drehen in Grad (X, dann Y, dann Z)."""
        m = Matrix.Rotation(math.radians(rz), 3, 'Z') @ Matrix.Rotation(math.radians(ry), 3, 'Y') @ Matrix.Rotation(math.radians(rx), 3, 'X')
        a = Vector(around)
        self.v = [m @ (p - a) + a for p in self.v]
        if self.n:
            self.n = [m @ q for q in self.n]
        return self

    def scale(self, x, y=None, z=None):
        y = x if y is None else y
        z = x if z is None else z
        self.v = [Vector((p.x * x, p.y * y, p.z * z)) for p in self.v]
        if x * y * z < 0:
            self.f = [tuple(reversed(f)) for f in self.f]
        return self

    def warp(self, fn):
        self.v = [Vector(fn(p)) for p in self.v]
        return self

    def paint(self, fn):
        self.c = [lin(fn(p, c)) for p, c in zip(self.v, self.c)]
        return self

    def knete(self, amount=0.02, size=1.0, seed=0.0):
        """Unregelmässig wie von Hand geknetet."""
        o = Vector((seed * 7.3, seed * 3.1, seed * 5.7))
        n = self.normals()
        self.v = [p + q * noise.noise(p / size + o) * amount for p, q in zip(self.v, n)]
        return self

    def maserung(self, strength=0.12, axis='z', seed=0.0):
        """Leichte Holzstreifen in der Farbe."""
        def f(p, c):
            q = {'x': Vector((p.x * 1.2, p.y * 14, p.z * 14)), 'y': Vector((p.x * 14, p.y * 1.2, p.z * 14)), 'z': Vector((p.x * 14, p.y * 14, p.z * 1.2))}[axis]
            k = 1 + strength * noise.noise(q + Vector((seed * 9, seed, 0)))
            return tuple(min(1, x * k) for x in c)
        return self.paint(f)

    def normals(self):
        if self.n:
            return self.n
        n = [Vector() for _ in self.v]
        for f in self.f:
            a, b, c = self.v[f[0]], self.v[f[1]], self.v[f[2]]
            q = (b - a).cross(c - a)
            for i in f:
                n[i] += q
        return [q.normalized() if q.length > 1e-12 else Vector((0, 0, 1)) for q in n]

    def copy(self):
        t = Teil([], [], mat=self.mat, bone=self.bone)
        t.v, t.f, t.c = [p.copy() for p in self.v], list(self.f), list(self.c)
        t.n = self.n and [q.copy() for q in self.n]
        return t


# ── Grundformen ──

def glatt(points, n=6):
    """Weiche Kurve (Catmull-Rom) durch die Punkte."""
    pts = [Vector(p) if len(p) == 3 else Vector((p[0], p[1], 0)) for p in points]
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for k in range(n):
            t = k / n
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-1])
    return out


def dreh(profile, color='holz', seg=28, smooth=5, **kw):
    """Gedrechselt: Profil [(Radius, Höhe)] einmal um die Z-Achse, von unten nach oben."""
    pr = [(max(p.x, 0), p.y) for p in glatt(profile, smooth)] if smooth else profile
    v, f, rings = [], [], []
    for r, z in pr:
        if r < 1e-4:
            rings.append([len(v)])
            v.append((0, 0, z))
        else:
            rings.append(list(range(len(v), len(v) + seg)))
            v += [(r * math.cos(TAU * i / seg), r * math.sin(TAU * i / seg), z) for i in range(seg)]
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1:
                f.append((a[0], b[j], b[i]))
            elif len(b) == 1:
                f.append((a[i], a[j], b[0]))
            else:
                f.append((a[i], a[j], b[j], b[i]))
    return Teil(v, f, color, **kw)


def kugel(rx, ry=None, rz=None, color='creme', seg=24, **kw):
    ry, rz = ry or rx, rz or rx
    n = seg // 2
    t = dreh([(math.sin(math.pi * i / n), -math.cos(math.pi * i / n)) for i in range(n + 1)], color, seg, 0, **kw)
    return t.scale(rx, ry, rz)


def kiste(w, d, h, r=0.03, color='holz', s=2, cuts=1, **kw):
    """Quader mit runden Kanten, Mittelpunkt im Ursprung."""
    half = Vector((w / 2, d / 2, h / 2))
    r = min(r, *(x * 0.98 for x in half))
    axis = []
    for x in half:
        i = x - r
        c = [i + r * math.tan(math.pi / 4 * k / s) for k in range(s, -1, -1)]
        mid = [i - 2 * i * k / cuts for k in range(1, cuts)]
        axis.append([-q for q in c] + [-m for m in mid] + list(reversed(c)))
    v, f, idx = [], [], {}

    def add(p):
        key = tuple(round(q, 5) for q in p)
        if key not in idx:
            inner = Vector([max(-(half[k] - r), min(half[k] - r, p[k])) for k in range(3)])
            d_ = Vector(p) - inner
            idx[key] = len(v)
            v.append(inner + d_.normalized() * r)
        return idx[key]

    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        for side in (-1, 1):
            for i in range(len(axis[b]) - 1):
                for j in range(len(axis[c]) - 1):
                    q = []
                    for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        p = [0, 0, 0]
                        p[a], p[b], p[c] = side * half[a], axis[b][i + di], axis[c][j + dj]
                        q.append(add(p))
                    if len(set(q)) == 4:
                        f.append(tuple(q if side > 0 else reversed(q)))
    return Teil(v, f, color, **kw)


def rohr(points, radius=0.03, color='holz', seg=10, smooth=5, closed=False, **kw):
    """Rohr entlang einer Kurve. `radius`: Zahl oder Funktion(0..1)."""
    pts = [Vector(p) for p in points] if not smooth else glatt(points, smooth)
    rad = radius if callable(radius) else (lambda _t: radius)
    v, f = [], []
    n = len(pts)
    tan = [(pts[(i + 1) % n if closed else min(i + 1, n - 1)] - pts[i - 1 if closed else max(i - 1, 0)]).normalized() for i in range(n)]
    up = Vector((0, 0, 1)) if abs(tan[0].z) < 0.9 else Vector((1, 0, 0))
    side = tan[0].cross(up).normalized()
    for i in range(n):
        side = (side - tan[i] * side.dot(tan[i])).normalized()
        up = side.cross(tan[i])
        q = rad(i / max(1, n - 1))
        v += [pts[i] + (side * math.cos(TAU * k / seg) + up * math.sin(TAU * k / seg)) * q for k in range(seg)]
    for i in range(n if closed else n - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            c, d = ((i + 1) % n) * seg + (k + 1) % seg, ((i + 1) % n) * seg + k
            f.append((a, d, c, b))
    if not closed:
        for ring, end, sign in ((0, pts[0], -1), (n - 1, pts[-1], 1)):
            q = rad(0 if ring == 0 else 1)
            i = len(v)
            v.append(end + tan[ring] * sign * q * 0.6)
            for k in range(seg):
                a, b = ring * seg + k, ring * seg + (k + 1) % seg
                f.append((a, b, i) if sign < 0 else (b, a, i))
    t = Teil(v, f, color, **kw)
    # Umlaufsinn prüfen: Flächen sollen nach aussen zeigen.
    nrm = t.normals()
    if (t.v[0] - pts[0]).dot(nrm[0]) < 0:
        t.f = [tuple(reversed(x)) for x in t.f]
    return t


def ring(radius, dick, color='holz', seg=36, side=10, **kw):
    """Reifen in der XY-Ebene."""
    return rohr([(radius * math.cos(TAU * i / seg), radius * math.sin(TAU * i / seg), 0) for i in range(seg)], dick, color, side, 0, True, **kw)


def platte(shape, dick, color='creme', rund=0.3, **kw):
    """Flache Form (Umriss in XZ, Mitte im Ursprung) mit Dicke in Y und weicher Kante."""
    n = len(shape)
    r = dick * rund
    v, f = [], []
    c = sum((Vector(p) for p in shape), Vector((0, 0))) / n
    layers = [(-r, -dick / 2), (0, -dick / 2 + r), (0, dick / 2 - r), (-r, dick / 2)]
    for off, y in layers:
        for p in shape:
            d = Vector(p) - c
            q = c + d * (1 + off / max(d.length, 1e-6))
            v.append((q.x, y, q.y))
    for l in range(3):
        for i in range(n):
            j = (i + 1) % n
            f.append((l * n + i, l * n + j, (l + 1) * n + j, (l + 1) * n + i))
    a = len(v)
    v += [(c.x, -dick / 2, c.y), (c.x, dick / 2, c.y)]
    for i in range(n):
        j = (i + 1) % n
        f.append((a, j, i))
        f.append((a + 1, 3 * n + i, 3 * n + j))
    t = Teil(v, f, color, **kw)
    if t.normals()[a].y > 0:
        t.f = [tuple(reversed(x)) for x in t.f]
    return t


def schlauch(ringe, color='creme', seg=28, smooth=4, eck=2.3, **kw):
    """Körper aus ovalen Querschnitten [(z, Breite, Tiefe, Versatz y)], von unten nach oben."""
    pts = glatt([(q[0], q[1], q[2]) for q in ringe], smooth)
    off = [p.x for p in glatt([(q[3] if len(q) > 3 else 0, 0) for q in ringe], smooth)]
    v, f = [], []
    for p, y in zip(pts, off):
        for i in range(seg):
            a = TAU * i / seg
            c, s = math.cos(a), math.sin(a)
            k = (abs(c) ** eck + abs(s) ** eck) ** (-1 / eck)
            v.append((p.y * c * k, p.z * s * k + y, p.x))
    n = len(pts)
    for j in range(n - 1):
        for i in range(seg):
            k = (i + 1) % seg
            f.append((j * seg + i, j * seg + k, (j + 1) * seg + k, (j + 1) * seg + i))
    f.append(tuple(reversed(range(seg))))
    f.append(tuple(range((n - 1) * seg, n * seg)))
    return Teil(v, f, color, **kw)


def verschmelzen(teile, voxel=0.014, glaetten=6, behalten=0.6, color=None, mat=None, bone=None):
    """Teile zu einer glatten, geschlossenen Haut vereinen (Voxel-Remesh). Farben kommen vom nächsten Ursprungsteil."""
    v, f, c = [], [], []
    for p in teile:
        k = len(v)
        v += p.v
        c += p.c
        f += [tuple(i + k for i in q) for q in p.f]
    me = bpy.data.meshes.new('v')
    me.from_pydata(v, [], f)
    ob = bpy.data.objects.new('v', me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('r', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', voxel
    if glaetten:
        m = ob.modifiers.new('s', 'SMOOTH')
        m.factor, m.iterations = 0.5, glaetten
    if behalten < 1:
        m = ob.modifiers.new('d', 'DECIMATE')
        m.ratio = behalten
    bpy.context.view_layer.update()
    neu_ = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    t = Teil([p.co for p in neu_.vertices], [tuple(p.vertices) for p in neu_.polygons], color or 'creme', mat=mat or teile[0].mat, bone=bone or teile[0].bone)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(neu_)
    if color is None:
        kd = KDTree(len(v))
        for i, p in enumerate(v):
            kd.insert(p, i)
        kd.balance()
        t.c = [c[kd.find(p)[1]] for p in t.v]
    return t


def auflegen(ziel, punkte, lift=0.0):
    """Punkte (x, z) von vorn auf eine Oberfläche legen."""
    tree = BVHTree.FromPolygons(ziel.v, ziel.f)
    out = []
    for x, z in punkte:
        hit, nrm, _, _ = tree.ray_cast(Vector((x, -9, z)), Vector((0, 1, 0)))
        if hit is None:
            hit, nrm, _, _ = tree.find_nearest(Vector((x, -.3, z)))
        out.append(hit + nrm * lift)
    return out


def blaetter(flaechen, anzahl, gross, unten, oben, z0, z1, seed=0, haengen=0.35, schmal=0.5):
    """Laub: Blätter auf den Oberflächen verteilt, beleuchtet wie eine runde Krone. Verdeckte Stellen bleiben frei."""
    z = random.Random(seed)
    v, f, n, c = [], [], [], []
    for t in flaechen:
        nrm = t.normals()
        for i in z.sample(range(len(t.v)), min(anzahl, len(t.v))):
            p, q = t.v[i], nrm[i]
            if any(o is not t and (p - sum(o.v, Vector()) / len(o.v)).length < .8 * (o.v[0] - sum(o.v, Vector()) / len(o.v)).length for o in flaechen):
                continue
            quer = q.cross(Vector((z.gauss(0, 1), z.gauss(0, 1), z.gauss(0, 1)))).normalized()
            lang = quer.cross(q).normalized()
            if lang.z > 0:
                lang, quer = -lang, -quer
            lang = (lang + q * z.uniform(.15, .75) - Vector((0, 0, haengen))).normalized()
            quer = (quer - lang * quer.dot(lang)).normalized()
            l = gross * z.uniform(.75, 1.25)
            m, k = p - q * gross * .1, len(v)
            hoch = lang.cross(quer)
            hoch = hoch if hoch.dot(q) > 0 else -hoch
            pts = [m, m + lang * l * .5 + quer * l * schmal * .5 - hoch * l * .06, m + lang * l - hoch * l * .1, m + lang * l * .5 - quer * l * schmal * .5 - hoch * l * .06, m + lang * l * .5 + hoch * l * .05]
            v += pts
            tri = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)]
            if (pts[1] - pts[0]).cross(pts[4] - pts[0]).dot(q) < 0:
                tri = [tuple(reversed(x)) for x in tri]
            f += [tuple(k + x for x in y) for y in tri]
            n += [(q * .85 + hoch * .3 + Vector((0, 0, .12))).normalized()] * 5
            hell = min(1, max(0, (p.z - z0) / (z1 - z0))) + z.uniform(-.22, .22)
            c += [mix(mix(unten, oben, min(1, max(0, hell))), '#ffffff' if j == 2 else '#000000', .05) for j in range(5)]
    t = Teil(v, f, 'laub', 'laub')
    t.c, t.n = c, n
    return t


# ── Umrisse der Spieler-Symbole (Grösse ~1) ──

def oval(a=0.5, b=0.5, n=24):
    return [(a * math.cos(TAU * i / n), b * math.sin(TAU * i / n)) for i in range(n)]


def stern(r=0.55, inner=0.55, n=5):
    pts = []
    for i in range(n * 2):
        q = r if i % 2 == 0 else r * inner
        a = TAU * i / (n * 2) + math.pi / 2
        pts.append((q * math.cos(a), q * math.sin(a)))
    return pts


def herz(s=0.55, n=32):
    pts = []
    for i in range(n):
        t = TAU * i / n
        pts.append((-s * math.sin(t) ** 3, s * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 16 + s * 0.12))
    return pts


def blitz(s=0.6):
    return [(x * s, y * s) for x, y in ((0.30, 1.0), (-0.62, -0.12), (-0.08, -0.12), (-0.34, -1.0), (0.62, 0.22), (0.08, 0.22))]


def tropfen(s=0.55, n=28):
    pts = []
    for i in range(n):
        a = TAU * i / n
        k = max(0.0, math.sin(a))
        pts.append((s * 0.78 * math.cos(a) * (1 - 0.75 * k ** 1.6), s * (0.78 * math.sin(a) + 0.42 * k ** 3 - 0.2)))
    return pts


def mond(s=0.55, n=20):
    aussen = [(s * math.cos(a), s * math.sin(a)) for a in [math.radians(50 + 260 * i / n) for i in range(n + 1)]]
    innen = [(s * (.36 + .72 * math.cos(a)), s * .78 * math.sin(a)) for a in [math.radians(285 - 210 * i / n) for i in range(1, n)]]
    return aussen + innen


def krone(s=0.55):
    return [(x * s, y * s) for x, y in ((-.95, .62), (-.48, .1), (0, .85), (.48, .1), (.95, .62), (.78, -.7), (-.78, -.7))]


def klee(s=0.55, n=60):
    return [(s * (.45 + .55 * abs(math.sin(2 * a))) * math.cos(a), s * (.45 + .55 * abs(math.sin(2 * a))) * math.sin(a)) for a in [TAU * i / n for i in range(n)]]


def fisch(s=0.55, n=22):
    pts = [(s * (.62 * math.cos(a) - .25), s * .52 * math.sin(a)) for a in [math.radians(24 + 312 * i / n) for i in range(n + 1)]]
    return pts + [(s * .95, -s * .55), (s * .72, 0), (s * .95, s * .55)]


SYMBOLE = {'stern': stern(), 'herz': herz(), 'blitz': blitz(), 'tropfen': tropfen(), 'mond': mond(), 'krone': krone(), 'klee': klee(), 'fisch': fisch()}


def aufmalen(ziel, shape, x, z, size=1.0, color='creme', lift=0.006, rings=4, dreh_=0, back=False, **kw):
    """Form von vorn (-Y) auf eine Oberfläche projizieren, wie aufgemalt."""
    tree = BVHTree.FromPolygons(ziel.v, ziel.f)
    # Umriss verfeinern, damit er sich der Rundung anlegt.
    outline = []
    for i, p in enumerate(shape):
        q = shape[(i + 1) % len(shape)]
        n = max(1, round(math.dist(p, q) * size / 0.05))
        outline += [(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n) for k in range(n)]
    ca, sa = math.cos(math.radians(dreh_)), math.sin(math.radians(dreh_))
    v, f = [], []
    n = len(outline)
    sign = 1 if back else -1

    def drop(px, pz):
        px, pz = x + (px * ca - pz * sa) * size, z + (px * sa + pz * ca) * size
        hit, nrm, _, _ = tree.ray_cast(Vector((px, sign * 9, pz)), Vector((0, -sign, 0)))
        if hit is None:
            hit, nrm, _, _ = tree.find_nearest(Vector((px, sign * 0.5, pz)))
        return hit + nrm * lift * (1 if nrm.y * sign > 0 else -1)

    for k in range(rings, 0, -1):
        v += [drop(px * k / rings, pz * k / rings) for px, pz in outline]
    v.append(drop(0, 0))
    for k in range(rings - 1):
        for i in range(n):
            j = (i + 1) % n
            f.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
    for i in range(n):
        f.append(((rings - 1) * n + i, (rings - 1) * n + (i + 1) % n, len(v) - 1))
    t = Teil(v, f, color, **kw)
    if t.normals()[-1].y * sign < 0:
        t.f = [tuple(reversed(q)) for q in t.f]
    return t


_font = None


def schrift(text, size, dick, color='creme', **kw):
    """Runde Buchstaben, Vorderseite nach -Y, Mitte im Ursprung."""
    global _font
    if _font is None:
        import os
        _font = bpy.data.fonts.load(os.path.join(os.path.dirname(__file__), 'fonts', 'Chango-Regular.ttf'))
    cu = bpy.data.curves.new('t', 'FONT')
    cu.body, cu.font, cu.size, cu.extrude, cu.bevel_depth, cu.bevel_resolution = text, _font, size, dick / 2, dick * 0.25, 2
    cu.align_x, cu.align_y, cu.resolution_u = 'CENTER', 'CENTER', 5
    ob = bpy.data.objects.new('t', cu)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    t = Teil([p.co for p in me.vertices], [tuple(p.vertices) for p in me.polygons], color, **kw)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return t.rot(90)


# ── Vom Teil zum Blender-Objekt ──

MATS = {
    # Name: (Grundfarbe, Rauheit, Metall, Leuchten)
    'bemalt': ((1, 1, 1), 0.8, 0.0, 0), 'spieler': ((1, 1, 1), 0.9, 0.0, 0), 'stoff': ((1, 1, 1), 0.9, 0.0, 0), 'haut': ((1, 1, 1), 0.55, 0.0, 0),
    'haar': ((1, 1, 1), 0.6, 0.0, 0), 'laub': ((1, 1, 1), 0.85, 0.0, 0), 'auge': ((1, 1, 1), 0.12, 0.0, 0), 'metall': ((1, 1, 1), 0.35, 0.75, 0), 'licht': ((1, 1, 1), 0.5, 0.0, 1.0),
}


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    base, rough, metal, glow = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*base, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if glow:
        b.inputs['Emission Color'].default_value = (1, 0.72, 0.3, 1)
        b.inputs['Emission Strength'].default_value = glow
    return m


_rays = None


def schatten(points, normals, tree, dist, strength):
    """Weiche Eigenschatten: pro Punkt ein paar Strahlen in die Halbkugel."""
    global _rays
    if _rays is None:
        g = math.pi * (3 - math.sqrt(5))
        _rays = [Vector((math.sqrt(u) * math.cos(g * i), math.sqrt(u) * math.sin(g * i), math.sqrt(1 - u))) for i, u in ((i, (i + 0.5) / 28) for i in range(28))]
    out = []
    for p, n in zip(points, normals):
        rot = n.to_track_quat('Z', 'Y')
        o = p + n * 0.012
        hit = 0.0
        for r in _rays:
            h = tree.ray_cast(o, rot @ r, dist)
            if h[0] is not None:
                hit += 1 - h[3] / dist
        out.append(1 - strength * hit / len(_rays))
    return out


def beweglich(name, parts, origin, parent, **kw):
    """Wie objekt(), aber an einem leeren Halter `name`. Den dreht das Spiel; das Netz darunter darf beim Packen eigene Masse bekommen."""
    halter = leer(name, origin, parent)
    objekt(name + '_netz', parts, origin, halter, **kw)
    return halter


def objekt(name, parts, origin=(0, 0, 0), parent=None, ao=0.75, dist=0.6, umgebung=()):
    """Teile zu einem Objekt verbinden. `umgebung`: weitere Teile, die nur Schatten werfen."""
    parts = [p for p in parts if p.v]
    o = Vector(origin)
    v, f, c, mats, mi = [], [], [], [], []
    for p in parts:
        k = len(v)
        v += p.v
        c += p.c
        f += [tuple(i + k for i in q) for q in p.f]
        if p.mat not in mats:
            mats.append(p.mat)
        mi += [mats.index(p.mat)] * len(p.f)
    all_v, all_f = list(v), list(f)
    for p in umgebung:
        k = len(all_v)
        all_v += p.v
        all_f += [tuple(i + k for i in q) for q in p.f]
    if ao:
        n = [q for p in parts for q in p.normals()]
        shade = schatten(v, n, BVHTree.FromPolygons(all_v, all_f), dist, ao)
        # Schatten leicht warm einfärben statt nur grau.
        c = [(q[0] * (1 - (1 - s) * 0.85), q[1] * (1 - (1 - s) * 1.0), q[2] * (1 - (1 - s) * 0.95)) for q, s in zip(c, shade)]
    me = bpy.data.meshes.new(name)
    me.from_pydata([p - o for p in v], [], f)
    for m in mats:
        me.materials.append(material(m))
    me.polygons.foreach_set('material_index', mi)
    me.polygons.foreach_set('use_smooth', [True] * len(f))
    attr = me.color_attributes.new('Farbe', 'FLOAT_COLOR', 'POINT')
    attr.data.foreach_set('color', [x for q in c for x in (*q, 1.0)])
    me.color_attributes.active_color = attr
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = o
    if parent:
        ob.parent = parent
        ob.location = o - Vector(parent.get('welt', (0, 0, 0)))
    ob['welt'] = list(o)
    # Nach Fläche gewichtete Normalen: Kisten wirken flach mit weichen Kanten, Rundes bleibt rund.
    me.normals_split_custom_set_from_vertices([q for p in parts for q in p.normals()])
    return ob


def leer(name, origin=(0, 0, 0), parent=None):
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = Vector(origin) - Vector(parent.get('welt', (0, 0, 0)) if parent else (0, 0, 0))
    ob.parent = parent
    ob['welt'] = list(origin)
    return ob


def neu():
    global _font
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _font = None
    random.seed(7)


def speichern(path, anim=False):
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_apply=not anim, export_yup=True, export_texcoords=False,
        export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=anim,
        **({'export_animation_mode': 'NLA_TRACKS', 'export_force_sampling': True, 'export_optimize_animation_size': True} if anim else {}),
    )
