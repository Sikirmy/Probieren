// Kleinzeug und Leben pro Landschaft: Pilze und Baumstümpfe im Wald, Krüge und Steppenläufer in der Wüste,
// Schneewehen und Eiskristalle im Schnee, Muscheln, Seesterne und Sonnenschirme am Strand, Kristalle und
// dampfende Schlote am Vulkan. Dazu Schmetterlinge, Möwen, Schneefall, Glut in der Luft, rollende
// Steppenläufer, Zuschauer am Grün und eine Bank mit Schild am Abschlag. Alles nur Grafik, keine Kollision;
// jede Sorte ist ein instanziertes Mesh.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEG2RAD, hash2 } from '@krawall/shared';
import type { HoleDef, SurfaceType, Terrain } from '@krawall/shared';
import type { BiomeTheme } from './biome';
import type { KeepClear } from './vegetation';
import { toy } from './toon';

// ───────────────────────── Geometrie-Helfer ─────────────────────────

/** Färbt eine Geometrie einfarbig ein (Vertex-Farben), ohne UVs – so lassen sich Teile frei mischen. */
function paint(geometry: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts) as THREE.BufferGeometry;

/** Kegel mit Streifen in zwei Farben (Sonnenschirm). */
function stripedCone(r: number, h: number, a: number, b: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, 10, 1, true).toNonIndexed();
  g.deleteAttribute('uv');
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = Math.floor(i / 3) % 2 === 0 ? ca : cb;
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Seestern: flacher Stern mit fünf runden Armen. */
function starfish(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.42 : 0.16;
    const x = Math.sin(a) * r;
    const y = Math.cos(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.05, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2);
  return g;
}

interface DecorKind {
  geometry: () => THREE.BufferGeometry;
  /** Leuchtet selbst (Glut, Kristalle). */
  glow?: boolean;
  surfaces: SurfaceType[];
  /** Stück pro 1000 m² Platzfläche. */
  density: number;
  max: number;
  scale: [number, number];
  /** Nur nahe der Spielbahn (Fairway/Grün im Umkreis von 14 m). */
  nearPlay?: boolean;
  /** In Grüppchen (Rauschen entscheidet). */
  clumps?: boolean;
}

const DECOR: Partial<Record<BiomeTheme['id'], DecorKind[]>> = {
  wald: [
    {
      // Fliegenpilz-artiger Spielzeugpilz: weisser Stiel, roter Hut mit hellen Punkten.
      geometry: () =>
        merge([
          paint(new THREE.CylinderGeometry(0.08, 0.11, 0.3, 8).translate(0, 0.15, 0), 0xfff4e0),
          paint(new THREE.SphereGeometry(0.24, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1).translate(0, 0.28, 0), 0xe8473c),
          paint(new THREE.SphereGeometry(0.045, 6, 4).translate(0.1, 0.4, 0.05), 0xffffff),
          paint(new THREE.SphereGeometry(0.04, 6, 4).translate(-0.08, 0.41, -0.06), 0xffffff),
          paint(new THREE.SphereGeometry(0.035, 6, 4).translate(0.0, 0.45, -0.1), 0xffffff),
        ]),
      surfaces: ['rough'],
      density: 1.4,
      max: 160,
      scale: [0.7, 1.6],
      clumps: true,
    },
    {
      // Baumstumpf mit hellen Jahresringen.
      geometry: () =>
        merge([
          paint(new THREE.CylinderGeometry(0.42, 0.55, 0.6, 12).translate(0, 0.3, 0), 0x8a5530),
          paint(new THREE.CylinderGeometry(0.4, 0.4, 0.03, 12).translate(0, 0.61, 0), 0xe8c48a),
          paint(new THREE.TorusGeometry(0.22, 0.025, 4, 14).rotateX(Math.PI / 2).translate(0, 0.63, 0), 0xb88a52),
        ]),
      surfaces: ['rough'],
      density: 0.35,
      max: 40,
      scale: [0.8, 1.3],
      nearPlay: true,
    },
    {
      // Liegender Stamm mit Moos.
      geometry: () =>
        merge([
          paint(new THREE.CapsuleGeometry(0.28, 2.2, 4, 10).rotateZ(Math.PI / 2).translate(0, 0.26, 0), 0x9a6232),
          paint(new THREE.SphereGeometry(0.22, 8, 6).scale(1.6, 0.5, 1).translate(0.4, 0.52, 0), 0x6fc24a),
        ]),
      surfaces: ['rough'],
      density: 0.2,
      max: 24,
      scale: [0.8, 1.3],
    },
  ],
  wueste: [
    {
      // Tonkrug
      geometry: () =>
        paint(
          new THREE.LatheGeometry(
            [
              [0.01, 0],
              [0.22, 0.02],
              [0.34, 0.25],
              [0.3, 0.5],
              [0.15, 0.62],
              [0.17, 0.72],
              [0.01, 0.72],
            ].map(([r, y]) => new THREE.Vector2(r, y)),
            12,
          ),
          0xd2783e,
        ),
      surfaces: ['rough', 'sand'],
      density: 0.3,
      max: 40,
      scale: [0.8, 1.6],
      nearPlay: true,
      clumps: true,
    },
    {
      // Steppenläufer (liegend)
      geometry: () => paint(new THREE.IcosahedronGeometry(0.45, 1), 0xc8a060),
      surfaces: ['rough', 'sand'],
      density: 0.5,
      max: 60,
      scale: [0.6, 1.3],
    },
    {
      // Blühender Mini-Kaktus
      geometry: () =>
        merge([
          paint(new THREE.SphereGeometry(0.28, 10, 8).scale(1, 1.2, 1).translate(0, 0.3, 0), 0x4caf50),
          paint(new THREE.SphereGeometry(0.1, 8, 6).translate(0, 0.66, 0), 0xff6ab0),
        ]),
      surfaces: ['rough'],
      density: 0.9,
      max: 110,
      scale: [0.7, 1.4],
      clumps: true,
    },
  ],
  schnee: [
    {
      // Schneewehe
      geometry: () => paint(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.6, 0.45, 0.9), 0xf8fcff),
      surfaces: ['rough'],
      density: 0.6,
      max: 70,
      scale: [0.7, 1.6],
    },
    {
      // Eiskristalle
      geometry: () =>
        merge([
          paint(new THREE.OctahedronGeometry(0.3).scale(0.6, 1.8, 0.6).translate(0, 0.45, 0), 0xa9e2fb),
          paint(new THREE.OctahedronGeometry(0.22).scale(0.6, 1.6, 0.6).rotateZ(0.5).translate(0.25, 0.3, 0.05), 0xd2f2ff),
          paint(new THREE.OctahedronGeometry(0.18).scale(0.6, 1.5, 0.6).rotateZ(-0.6).translate(-0.22, 0.25, -0.05), 0x8fd0f4),
        ]),
      surfaces: ['rough', 'ice'],
      density: 0.6,
      max: 70,
      scale: [0.8, 1.8],
      clumps: true,
    },
    {
      // Mini-Schneemann
      geometry: () =>
        merge([
          paint(new THREE.SphereGeometry(0.38, 12, 8).translate(0, 0.34, 0), 0xf8fcff),
          paint(new THREE.SphereGeometry(0.27, 12, 8).translate(0, 0.86, 0), 0xf8fcff),
          paint(new THREE.ConeGeometry(0.05, 0.22, 6).rotateX(-Math.PI / 2).translate(0, 0.88, -0.32), 0xff8a1f),
          paint(new THREE.CylinderGeometry(0.17, 0.19, 0.22, 10).translate(0, 1.18, 0), 0x2a2d33),
        ]),
      surfaces: ['rough'],
      density: 0.12,
      max: 14,
      scale: [0.9, 1.4],
      nearPlay: true,
    },
  ],
  strand: [
    {
      // Seestern
      geometry: () => paint(starfish(), 0xff7a4a),
      surfaces: ['sand', 'rough'],
      density: 1.2,
      max: 130,
      scale: [0.7, 1.5],
      clumps: true,
    },
    {
      // Muschel
      geometry: () =>
        merge([
          paint(new THREE.SphereGeometry(0.22, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1.1), 0xffd0dc),
          paint(new THREE.TorusGeometry(0.16, 0.025, 4, 10, Math.PI).rotateX(Math.PI / 2).translate(0, 0.03, 0), 0xffa8c0),
        ]),
      surfaces: ['sand'],
      density: 1.6,
      max: 160,
      scale: [0.7, 1.6],
      clumps: true,
    },
    {
      // Sonnenschirm mit Handtuch
      geometry: () =>
        merge([
          paint(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6).translate(0, 1.2, 0), 0xf4f4f4),
          stripedCone(1.4, 0.6, 0xff4f7b, 0xffffff).translate(0, 2.5, 0),
          paint(new THREE.BoxGeometry(0.9, 0.03, 1.8).translate(0.9, 0.02, 0.2), 0x4fd1ff),
        ]),
      surfaces: ['sand', 'rough'],
      density: 0.18,
      max: 22,
      scale: [0.9, 1.1],
      nearPlay: true,
    },
    {
      // Kleine Sandburg
      geometry: () =>
        merge([
          paint(new THREE.CylinderGeometry(0.4, 0.5, 0.5, 10).translate(0, 0.25, 0), 0xf2d28e),
          paint(new THREE.CylinderGeometry(0.2, 0.26, 0.45, 8).translate(0.35, 0.5, 0.2), 0xf2d28e),
          paint(new THREE.CylinderGeometry(0.2, 0.26, 0.45, 8).translate(-0.3, 0.5, -0.25), 0xf2d28e),
          paint(new THREE.ConeGeometry(0.03, 0.4, 4).translate(0.35, 0.95, 0.2), 0xff4f7b),
        ]),
      surfaces: ['sand'],
      density: 0.12,
      max: 14,
      scale: [0.9, 1.5],
    },
  ],
  vulkan: [
    {
      // Leuchtende Kristalle
      geometry: () =>
        merge([
          paint(new THREE.OctahedronGeometry(0.3).scale(0.6, 2, 0.6).translate(0, 0.5, 0), 0xc27aff),
          paint(new THREE.OctahedronGeometry(0.22).scale(0.6, 1.8, 0.6).rotateZ(0.5).translate(0.25, 0.32, 0.05), 0xff8a3a),
          paint(new THREE.OctahedronGeometry(0.2).scale(0.6, 1.6, 0.6).rotateZ(-0.6).translate(-0.24, 0.28, -0.05), 0xa060ff),
        ]),
      glow: true,
      surfaces: ['rough', 'sand', 'rock'],
      density: 0.7,
      max: 80,
      scale: [0.8, 1.9],
      clumps: true,
    },
    {
      // Dampfender Schlot: dunkler Kegel mit Glut oben
      geometry: () =>
        merge([
          paint(new THREE.CylinderGeometry(0.35, 0.9, 0.8, 10).translate(0, 0.4, 0), 0x3a3240),
          paint(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 10).translate(0, 0.81, 0), 0xff7a2a),
        ]),
      surfaces: ['rough', 'sand'],
      density: 0.15,
      max: 16,
      scale: [0.9, 1.5],
      nearPlay: true,
    },
    {
      // Obsidian-Splitter
      geometry: () =>
        merge([
          paint(new THREE.TetrahedronGeometry(0.4).scale(0.8, 1.6, 0.8).translate(0, 0.3, 0), 0x241e2c),
          paint(new THREE.TetrahedronGeometry(0.25).scale(0.8, 1.4, 0.8).rotateZ(0.6).translate(0.3, 0.16, 0.1), 0x3a3048),
        ]),
      surfaces: ['rough', 'sand'],
      density: 0.8,
      max: 90,
      scale: [0.7, 1.8],
    },
  ],
};

// ───────────────────────── Leben in der Luft ─────────────────────────

/** Schneefall bzw. aufsteigende Glut: Punkte, deren Höhe der Shader aus der Zeit berechnet. */
function drift(t: Terrain, count: number, opts: { color: number; size: number; speed: number; height: number; additive: boolean; sway: number }): THREE.Points {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = t.minX - 20 + hash2(i, 1, 91) * (t.maxX - t.minX + 40);
    const z = t.minZ - 20 + hash2(i, 2, 91) * (t.maxZ - t.minZ + 40);
    const ground = t.heightAt(Math.min(t.maxX, Math.max(t.minX, x)), Math.min(t.maxZ, Math.max(t.minZ, z)));
    pos.set([x, ground, z], i * 3);
    seed[i] = hash2(i, 3, 91);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(opts.color) },
      uSize: { value: opts.size },
      uSpeed: { value: opts.speed },
      uHeight: { value: opts.height },
      uSway: { value: opts.sway },
    },
    vertexShader: /* glsl */ `
      attribute float seed;
      uniform float uTime, uSize, uSpeed, uHeight, uSway;
      varying float vFade;
      void main() {
        float f = fract(seed * 7.13 + uTime * uSpeed / uHeight);
        // Schnee fällt (uSpeed < 0), Glut steigt (uSpeed > 0).
        vec3 p = position;
        p.y += f * uHeight;
        p.x += sin(uTime * 0.7 + seed * 40.0) * uSway;
        p.z += cos(uTime * 0.6 + seed * 31.0) * uSway;
        vFade = smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.8, 1.0, f));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize * (0.6 + seed) * 300.0 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(uColor, vFade * smoothstep(0.5, 0.2, d));
      }`,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  points.name = 'fine';
  return points;
}

/** Flatternde Tiere (Schmetterlinge, Möwen): zwei Flügel als Instanzen, die Bewegung rechnet die CPU. */
interface Flyer {
  update(time: number): void;
  root: THREE.Object3D;
}

function flyers(
  count: number,
  wing: THREE.BufferGeometry,
  colors: number[],
  place: (i: number, time: number, out: THREE.Vector3) => number,
  flap: number,
): Flyer {
  const material = toy(0xffffff, { rim: 0.2, side: THREE.DoubleSide });
  const left = new THREE.InstancedMesh(wing, material, count);
  const right = new THREE.InstancedMesh(wing, material, count);
  for (let i = 0; i < count; i++) {
    const c = new THREE.Color(colors[i % colors.length]);
    left.setColorAt(i, c);
    right.setColorAt(i, c);
  }
  left.frustumCulled = right.frustumCulled = false;
  const root = new THREE.Group();
  root.add(left, right);
  root.name = 'fine';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);
  return {
    root,
    update(time: number) {
      for (let i = 0; i < count; i++) {
        const heading = place(i, time, p);
        const beat = Math.sin(time * flap + i * 1.7) * 0.9;
        e.set(0, heading, beat, 'YXZ');
        m.compose(p, q.setFromEuler(e), s);
        left.setMatrixAt(i, m);
        e.set(0, heading + Math.PI, beat, 'YXZ');
        m.compose(p, q.setFromEuler(e), s);
        right.setMatrixAt(i, m);
      }
      left.instanceMatrix.needsUpdate = true;
      right.instanceMatrix.needsUpdate = true;
    },
  };
}

// ───────────────────────── Aufbau ─────────────────────────

export interface Decor {
  root: THREE.Group;
  update(time: number): void;
}

export interface DecorInput {
  terrain: Terrain;
  hole: HoleDef;
  holePos: { x: number; z: number };
  tee: { x: number; z: number; yaw: number };
  keepClear: readonly KeepClear[];
  theme: BiomeTheme;
  waterLevel: number | null;
}

export function buildDecor(input: DecorInput): Decor {
  const { terrain: t, theme, keepClear } = input;
  const root = new THREE.Group();
  root.name = 'decor';
  const updates: ((time: number) => void)[] = [];
  const seed = input.hole.id.length * 13 + input.hole.id.charCodeAt(input.hole.id.length - 1);
  const area = (t.maxX - t.minX) * (t.maxZ - t.minZ);
  const free = (x: number, z: number, r = 0) => keepClear.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + r);
  const nearPlay = (x: number, z: number) => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const s = t.surfaceAt(x + Math.cos(a) * 12, z + Math.sin(a) * 12);
      if (s === 'fairway' || s === 'green') return true;
    }
    return false;
  };
  const dryGround = (x: number, z: number) => input.waterLevel === null || t.heightAt(x, z) > input.waterLevel + 0.15;

  // Kleinzeug pro Landschaft
  const solid = toy(0xffffff, { rim: 0.25, vertexColors: true });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const spots: { kind: number; x: number; y: number; z: number }[] = [];
  (DECOR[theme.id] ?? []).forEach((kind, ki) => {
    const wanted = Math.min(kind.max, Math.round((area / 1000) * kind.density));
    const list: { x: number; y: number; z: number; r: number; s: number }[] = [];
    for (let k = 0; list.length < wanted && k < wanted * 12; k++) {
      const x = t.minX + 3 + hash2(k, ki * 7 + 1, seed) * (t.maxX - t.minX - 6);
      const z = t.minZ + 3 + hash2(k, ki * 7 + 2, seed) * (t.maxZ - t.minZ - 6);
      if (!kind.surfaces.includes(t.surfaceAt(x, z)) || !free(x, z, 1) || !dryGround(x, z)) continue;
      if (kind.clumps && hash2(Math.floor(x / 14), Math.floor(z / 14), seed + ki) > 0.4) continue;
      if (kind.nearPlay && !nearPlay(x, z)) continue;
      const s = kind.scale[0] + hash2(k, ki * 7 + 3, seed) * (kind.scale[1] - kind.scale[0]);
      list.push({ x, y: t.heightAt(x, z), z, r: hash2(k, ki * 7 + 4, seed) * Math.PI * 2, s });
    }
    if (list.length === 0) return;
    const mesh = new THREE.InstancedMesh(kind.geometry(), kind.glow ? glow : solid, list.length);
    list.forEach((p, i) => {
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.r);
      matrix.compose(pos.set(p.x, p.y - 0.04, p.z), quat, scale.setScalar(p.s));
      mesh.setMatrixAt(i, matrix);
      spots.push({ kind: ki, x: p.x, y: p.y + 0.8 * p.s, z: p.z });
    });
    mesh.castShadow = !kind.glow;
    mesh.receiveShadow = true;
    root.add(mesh);
  });

  // Leben in der Luft
  const cx = (t.minX + t.maxX) / 2;
  const cz = (t.minZ + t.maxZ) / 2;
  const span = Math.max(t.maxX - t.minX, t.maxZ - t.minZ);
  if (theme.id === 'wald' || theme.id === 'strand') {
    // Schmetterlinge flattern in Achten über Wiesen nahe der Bahn.
    const homes: THREE.Vector3[] = [];
    for (let k = 0; homes.length < 18 && k < 400; k++) {
      const x = t.minX + 4 + hash2(k, 51, seed) * (t.maxX - t.minX - 8);
      const z = t.minZ + 4 + hash2(k, 52, seed) * (t.maxZ - t.minZ - 8);
      if (t.surfaceAt(x, z) !== 'rough' || !dryGround(x, z)) continue;
      homes.push(new THREE.Vector3(x, t.heightAt(x, z), z));
    }
    const wing = new THREE.CircleGeometry(0.16, 8).scale(1.2, 1, 1).translate(0.17, 0, 0).rotateX(-Math.PI / 2);
    const fly = flyers(
      homes.length,
      wing,
      [0xffe14a, 0xff7eb6, 0x4fd1ff, 0xffffff, 0xff8a1f],
      (i, time, out) => {
        const h = homes[i];
        const a = time * (0.5 + (i % 3) * 0.12) + i;
        out.set(h.x + Math.sin(a) * 3, h.y + 0.9 + Math.sin(a * 2.3) * 0.35, h.z + Math.sin(a * 2) * 1.6);
        return a + Math.PI / 2;
      },
      16,
    );
    root.add(fly.root);
    updates.push(fly.update);
  }
  if (theme.id === 'strand') {
    // Möwen kreisen hoch über dem Platz.
    const wing = new THREE.PlaneGeometry(1.4, 0.35).translate(0.7, 0, 0).rotateX(-Math.PI / 2);
    const gulls = flyers(
      9,
      wing,
      [0xffffff, 0xf2f6fa],
      (i, time, out) => {
        const r = span * (0.18 + (i % 4) * 0.07);
        const a = time * (0.12 + (i % 3) * 0.03) * (i % 2 ? 1 : -1) + i * 0.8;
        out.set(cx + Math.cos(a) * r, 34 + (i % 5) * 4 + Math.sin(time * 0.5 + i) * 2, cz + Math.sin(a) * r * 1.3);
        return -a + (i % 2 ? 0 : Math.PI);
      },
      3,
    );
    root.add(gulls.root);
    updates.push(gulls.update);
  }
  if (theme.id === 'schnee') {
    const snow = drift(t, 6000, { color: 0xffffff, size: 0.5, speed: -2.2, height: 26, additive: false, sway: 1.2 });
    root.add(snow);
    updates.push((time) => ((snow.material as THREE.ShaderMaterial).uniforms.uTime.value = time));
  }
  if (theme.id === 'vulkan') {
    const embers = drift(t, 2200, { color: 0xffa040, size: 0.22, speed: 1.6, height: 22, additive: true, sway: 1.6 });
    root.add(embers);
    updates.push((time) => ((embers.material as THREE.ShaderMaterial).uniforms.uTime.value = time));
    // Dampf über den Schloten
    const vents = spots.filter((s) => s.kind === 1);
    if (vents.length > 0) {
      const puffsPer = 4;
      const puff = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.5, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xcfc4cc, transparent: true, opacity: 0.35, depthWrite: false }),
        vents.length * puffsPer,
      );
      puff.frustumCulled = false;
      puff.name = 'fine';
      const m = new THREE.Matrix4();
      const p = new THREE.Vector3();
      const sc = new THREE.Vector3();
      const q = new THREE.Quaternion();
      root.add(puff);
      updates.push((time) => {
        vents.forEach((v, i) => {
          for (let k = 0; k < puffsPer; k++) {
            const f = (time * 0.25 + k / puffsPer + i * 0.37) % 1;
            p.set(v.x + Math.sin(time + k) * f * 0.8, v.y + f * 5, v.z + Math.cos(time * 0.8 + k) * f * 0.8);
            m.compose(p, q, sc.setScalar(0.6 + f * 2.2 * (1 - f * 0.5)));
            puff.setMatrixAt(i * puffsPer + k, m);
          }
        });
        puff.instanceMatrix.needsUpdate = true;
      });
    }
  }
  if (theme.id === 'wueste') {
    // Steppenläufer rollen quer über den Platz.
    const weeds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.55, 1), toy(0xc8a060, { rim: 0.2 }), 5);
    weeds.frustumCulled = false;
    weeds.castShadow = true;
    root.add(weeds);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    updates.push((time) => {
      for (let i = 0; i < 5; i++) {
        const f = (time * 0.025 + i * 0.21) % 1;
        const x = t.minX + f * (t.maxX - t.minX);
        const z = t.minZ + ((i * 0.19 + 0.08) % 1) * (t.maxZ - t.minZ) + Math.sin(time * 0.6 + i) * 3;
        const hop = Math.abs(Math.sin(time * 3 + i)) * 0.6;
        p.set(x, Math.max(t.heightAt(x, z), input.waterLevel ?? -Infinity) + 0.5 + hop, z);
        e.set(0, 0, -f * 160);
        m.compose(p, q.setFromEuler(e), one);
        weeds.setMatrixAt(i, m);
      }
      weeds.instanceMatrix.needsUpdate = true;
    });
  }

  // Zuschauer am Grün: runde Figuren, die hüpfen und winken.
  updates.push(buildCrowd(input, root, seed, free));
  // Bank, Ballwäscher und Schild am Abschlag
  root.add(buildTeeArea(input));

  return {
    root,
    update(time: number) {
      for (const u of updates) u(time);
    },
  };
}

function buildCrowd(input: DecorInput, root: THREE.Group, seed: number, free: (x: number, z: number, r?: number) => boolean): (time: number) => void {
  const t = input.terrain;
  const hole = input.holePos;
  const fans: { x: number; y: number; z: number; yaw: number }[] = [];
  for (let k = 0; fans.length < 14 && k < 600; k++) {
    const a = hash2(k, 61, seed) * Math.PI * 2;
    const r = 17 + hash2(k, 62, seed) * 9;
    const x = hole.x + Math.cos(a) * r;
    const z = hole.z + Math.sin(a) * r;
    if (!t.inBounds(x, z)) continue;
    const s = t.surfaceAt(x, z);
    if (s !== 'rough' && s !== 'sand') continue;
    if (input.waterLevel !== null && t.heightAt(x, z) < input.waterLevel + 0.2) continue;
    if (!free(x, z) || fans.some((f) => Math.hypot(f.x - x, f.z - z) < 2.2)) continue;
    fans.push({ x, y: t.heightAt(x, z), z, yaw: Math.atan2(hole.x - x, hole.z - z) });
  }
  if (fans.length === 0) return () => undefined;
  const body = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.42, 0.5, 4, 12).translate(0, 0.67, 0),
    toy(0xffffff, { rim: 0.3 }),
    fans.length,
  );
  const face = new THREE.InstancedMesh(
    merge([
      paint(new THREE.SphereGeometry(0.11, 8, 6).translate(-0.15, 1.05, 0.36), 0xffffff),
      paint(new THREE.SphereGeometry(0.11, 8, 6).translate(0.15, 1.05, 0.36), 0xffffff),
      paint(new THREE.SphereGeometry(0.06, 6, 4).translate(-0.15, 1.05, 0.45), 0x1d2233),
      paint(new THREE.SphereGeometry(0.06, 6, 4).translate(0.15, 1.05, 0.45), 0x1d2233),
      // Winkende Arme
      paint(new THREE.CapsuleGeometry(0.09, 0.45, 3, 6).rotateZ(0.5).translate(-0.55, 1.05, 0), 0xffffff),
      paint(new THREE.CapsuleGeometry(0.09, 0.45, 3, 6).rotateZ(-0.5).translate(0.55, 1.05, 0), 0xffffff),
    ]),
    toy(0xffffff, { rim: 0.2, vertexColors: true }),
    fans.length,
  );
  const palette = [0xff4f7b, 0x4fd1ff, 0xffe14a, 0x4fdc7b, 0xb58cff, 0xff8a1f];
  fans.forEach((_, i) => body.setColorAt(i, new THREE.Color(palette[i % palette.length])));
  body.castShadow = true;
  body.frustumCulled = face.frustumCulled = false;
  root.add(body, face);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  return (time: number) => {
    fans.forEach((f, i) => {
      const hop = Math.max(0, Math.sin(time * (3.2 + (i % 4) * 0.4) + i * 1.3));
      p.set(f.x, f.y + hop * 0.35, f.z);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f.yaw + Math.sin(time * 0.7 + i) * 0.3);
      s.set(1 + (1 - hop) * 0.08, 1 - (1 - hop) * 0.08 + hop * 0.05, 1 + (1 - hop) * 0.08);
      m.compose(p, q, s);
      body.setMatrixAt(i, m);
      face.setMatrixAt(i, m);
    });
    body.instanceMatrix.needsUpdate = true;
    face.instanceMatrix.needsUpdate = true;
  };
}

/** Schild mit Lochname und Par, Bank und Ballwäscher neben dem Abschlag. */
function buildTeeArea(input: DecorInput): THREE.Group {
  const t = input.terrain;
  const group = new THREE.Group();
  group.name = 'tee-area';
  const yaw = input.tee.yaw * DEG2RAD;
  // Rechts neben dem Abschlag (aus Sicht des Spielers) und etwas nach hinten.
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = -fz;
  const rz = fx;
  const at = (side: number, back: number) => {
    const x = input.tee.x + rx * side - fx * back;
    const z = input.tee.z + rz * side - fz * back;
    return new THREE.Vector3(x, t.heightAt(Math.min(t.maxX, Math.max(t.minX, x)), Math.min(t.maxZ, Math.max(t.minZ, z))), z);
  };
  const wood = toy(0xb57a42, { rim: 0.2 });
  const dark = toy(0x6e4424, { rim: 0.15 });

  // Schild: Holztafel auf zwei Pfosten, Text aus einer Canvas-Textur.
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fff4dc';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#8a5530';
    ctx.lineWidth = 16;
    ctx.strokeRect(8, 8, 496, 240);
    ctx.fillStyle = '#3a2a1a';
    ctx.textAlign = 'center';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillText(input.hole.name, 256, 112, 470);
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.fillStyle = '#e8473c';
    ctx.fillText(`PAR ${input.hole.par}`, 256, 196);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.3, 0.12), [wood, wood, wood, wood, new THREE.MeshBasicMaterial({ map: texture }), wood]);
  board.position.y = 1.7;
  sign.add(board);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.8, 6), dark);
    post.position.set(side * 1.05, 0.9, -0.05);
    sign.add(post);
  }
  sign.position.copy(at(-12, 1));
  // Schaut zu den Spielern (Rückseite Richtung Loch)
  sign.rotation.y = yaw + Math.PI + 0.5;
  group.add(sign);

  // Bank
  const bench = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2, 0.12, 0.5), wood);
  seat.position.y = 0.5;
  const back = new THREE.Mesh(new THREE.BoxGeometry(2, 0.45, 0.1), wood);
  back.position.set(0, 0.85, -0.24);
  bench.add(seat, back);
  for (const side of [-0.85, 0.85]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.45), dark);
    leg.position.set(side, 0.25, 0);
    bench.add(leg);
  }
  bench.position.copy(at(12, 1.5));
  bench.rotation.y = yaw - 0.4;
  group.add(bench);

  // Ballwäscher: Pfosten mit rundem Kasten
  const washer = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 6), toy(0x2a6a3a));
  pole.position.y = 0.5;
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.4, 12).rotateZ(Math.PI / 2), toy(0x3a8a4a, { rim: 0.3 }));
  tank.position.y = 1.1;
  washer.add(pole, tank);
  washer.position.copy(at(13.8, 0.2));
  group.add(washer);
  group.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return group;
}
