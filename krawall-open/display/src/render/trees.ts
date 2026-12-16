// Baum-Geometrien (Tanne und Laubbaum) und gemeinsame Materialien. Die Kronen wiegen sich im Wind: ein kleiner
// Zusatz im Vertex-Shader, abhängig von Höhe und Standort des Baums – kein Aufwand auf der CPU.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { hash2 } from '@krawall/shared';
import type { BiomeTheme, HslRange, TreeKind } from './biome';
import { toy } from './toon';

const lerpNum = (a: number, b: number, t: number) => a + (b - a) * t;

export interface TreeShape {
  /** Stamm (braun); fehlt beim Kaktus. */
  trunk: THREE.BufferGeometry | null;
  /** Krone bzw. Körper: pro Baum eingefärbt. */
  crown: THREE.BufferGeometry;
  /** Schneehauben (weiss). */
  cap: THREE.BufferGeometry | null;
  /** Wiegt sich die Krone im Wind? */
  sways: boolean;
}

export interface TreeKit {
  shapes: Record<TreeKind, TreeShape>;
  trunkMaterial: THREE.Material;
  crownMaterial: THREE.Material;
  stiffMaterial: THREE.Material;
  capMaterial: THREE.Material;
}

/** Gemeinsame Zeit für das Wiegen aller Pflanzen (Sekunden). */
export const windUniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(0.6, 0.3) } };

/** Material mit Wind-Wiegen: `sway` = wie stark (m pro m Höhe). */
export function swayMaterial<M extends THREE.Material>(material: M, sway: number): M {
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWind = windUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec2 uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 origin = vec3(0.0);
          #ifdef USE_INSTANCING
            origin = instanceMatrix[3].xyz;
          #endif
          float phase = origin.x * 0.21 + origin.z * 0.17;
          float bend = max(transformed.y - 1.0, 0.0) * ${sway.toFixed(4)};
          float w = sin(uTime * 1.7 + phase) * 0.7 + sin(uTime * 2.9 + phase * 1.7) * 0.3;
          transformed.xz += (uWind * 0.6 + vec2(0.35, 0.2)) * w * bend;
        }`,
      );
  };
  material.customProgramCacheKey = () => `${previousKey()}|sway${sway}`;
  return material;
}

/** Zwei Detailstufen: nah (Platz) und fern (Wald am Horizont). */
export type TreeDetail = 'near' | 'far';
const kits: Partial<Record<TreeDetail, TreeKit>> = {};

/** Lagen der Tanne: Radius, Höhe, Mitte. */
function pineLayers(): [number, number, number][] {
  return [
    [1.9, 3.2, 3.6],
    [1.45, 2.8, 5.3],
    [0.95, 2.2, 6.8],
  ];
}

/** Einmal pro Detailstufe gebaut und gemeinsam benutzt (nie entsorgt). */
export function treeGeometries(detail: TreeDetail = 'near'): TreeKit {
  const cached = kits[detail];
  if (cached) return cached;
  const far = detail === 'far';
  // Rundungen: genug Segmente, damit die Toon-Schattierung glatt wirkt – in der Ferne deutlich weniger.
  const latheSegments = far ? 6 : 10;
  const ballSegments: [number, number] = far ? [7, 5] : [11, 8];
  // Tannenlage als Drehkörper: Spitze oben, unten ein runder, leicht eingerollter Rand – wie ein Spielzeugbaum.
  const tier = (r: number, h: number, y: number) => {
    const top = y + h / 2;
    const bottom = y - h / 2;
    const pts = far
      ? [
          new THREE.Vector2(0.001, top),
          new THREE.Vector2(r * 0.62, top - h * 0.55),
          new THREE.Vector2(r * 1.0, bottom + h * 0.04),
          new THREE.Vector2(0.001, bottom + h * 0.12),
        ]
      : [
          new THREE.Vector2(0.001, top),
          new THREE.Vector2(r * 0.3, top - h * 0.2),
          new THREE.Vector2(r * 0.62, top - h * 0.55),
          new THREE.Vector2(r * 0.9, bottom + h * 0.2),
          new THREE.Vector2(r * 1.02, bottom + h * 0.06),
          new THREE.Vector2(r * 0.96, bottom - h * 0.02),
          new THREE.Vector2(r * 0.7, bottom + h * 0.02),
          new THREE.Vector2(0.001, bottom + h * 0.12),
        ];
    return new THREE.LatheGeometry(pts, latheSegments);
  };
  const trunk = (r0: number, r1: number, h: number) => {
    const pts: THREE.Vector2[] = [];
    const rings = far ? 2 : 6;
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      pts.push(new THREE.Vector2(lerpNum(r0, r1, t) + 0.18 * (1 - t) ** 4, t * h));
    }
    return new THREE.LatheGeometry(pts, far ? 6 : 8);
  };
  const pineTrunk = trunk(0.32, 0.2, 2.8);
  const pineCrown = mergeGeometries(pineLayers().map(([r, h, y]) => tier(r, h, y)));
  // Haube: ein kleinerer Kegel, dessen Spitze auf der Spitze der Lage sitzt und unten etwas herausschaut.
  const snowCap = mergeGeometries(pineLayers().map(([r, h, y]) => tier(r * 0.7, h * 0.56, y + h / 2 - (h * 0.56) / 2 + 0.06)));
  const roundTrunk = trunk(0.36, 0.22, 3.4);
  // Laubbaum: Krone aus runden, glatten Kugeln.
  const ball = (r: number, x: number, y: number, z: number) => new THREE.SphereGeometry(r, ...ballSegments).translate(x, y, z);
  const roundCrown = mergeGeometries([
    ball(1.9, 0, 4.4, 0),
    ball(1.35, 1.15, 3.85, 0.5),
    ball(1.3, -1.05, 4.0, -0.6),
    ball(1.15, 0.2, 5.6, -0.3),
    ball(1.0, -0.4, 3.7, 1.1),
  ]);

  // Kaktus: Säule mit zwei Armen (abgerundete Enden).
  const column = (r: number, h: number) =>
    mergeGeometries([
      new THREE.CylinderGeometry(r, r, h, 14, 1, true).translate(0, h / 2, 0),
      new THREE.SphereGeometry(r, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h, 0),
    ]);
  const arm = (side: number, y: number, out: number, up: number) =>
    mergeGeometries([
      new THREE.CylinderGeometry(0.24, 0.24, out, 12, 1, true).rotateZ(Math.PI / 2).translate((side * out) / 2, y, 0),
      column(0.24, up).translate(side * out, y, 0),
    ]);
  const cactusBody = mergeGeometries([column(0.42, 3.6), arm(1, 1.5, 0.95, 1.3), arm(-1, 2.2, 0.8, 1.0)]);

  // Palme: leicht gebogener Stamm aus Segmenten, oben ein Schopf hängender Wedel.
  const segments: THREE.BufferGeometry[] = [];
  const bend = (y: number) => 0.06 * y * y * 0.18;
  for (let i = 0; i < 5; i++) {
    const y0 = i * 1.1;
    const seg = new THREE.CylinderGeometry(0.2 - i * 0.015, 0.26 - i * 0.015, 1.15, 6);
    seg.rotateZ(-Math.atan(0.06 * 0.36 * (y0 + 0.55)));
    seg.translate(bend(y0 + 0.55), y0 + 0.55, 0);
    segments.push(seg);
  }
  const palmTrunk = mergeGeometries(segments);
  const top = new THREE.Vector3(bend(5.5), 5.5, 0);
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const frond = new THREE.ConeGeometry(0.42, 3.2, 4);
    frond.scale(1, 1, 0.25);
    frond.translate(0, 1.6, 0); // Ansatz im Ursprung
    frond.rotateZ(-Math.PI / 2 - 0.3 + (i % 2) * 0.4); // nach aussen, leicht hängend
    frond.rotateY((i / 7) * Math.PI * 2 + 0.3);
    frond.translate(top.x, top.y, top.z);
    fronds.push(frond);
  }
  fronds.push(new THREE.SphereGeometry(0.38, 10, 8).translate(top.x, top.y - 0.15, top.z));
  const palmCrown = mergeGeometries(fronds.map((g) => (g.index ? g.toNonIndexed() : g)));

  // Toter Baum (Vulkan): verkohlter Stamm mit krummen, nackten Ästen – ein einziges, pro Baum eingefärbtes Stück.
  const limb = (r0: number, r1: number, len: number, tilt: number, turn: number, x: number, y: number, z: number) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, far ? 5 : 7, 1);
    g.translate(0, len / 2, 0);
    g.rotateZ(tilt);
    g.rotateY(turn);
    g.translate(x, y, z);
    return g;
  };
  const deadBody = mergeGeometries([
    limb(0.36, 0.22, 3.2, 0.06, 0, 0, 0, 0),
    limb(0.22, 0.12, 2.6, 0.18, 0, 0.19, 3.1, 0),
    limb(0.16, 0.06, 2.2, 0.85, 0.3, 0.12, 2.4, 0),
    limb(0.15, 0.05, 2.0, 0.95, 2.6, 0.05, 2.0, 0),
    limb(0.13, 0.05, 1.7, 0.7, 4.4, 0.3, 4.2, 0),
    limb(0.1, 0.04, 1.2, 1.1, 1.4, 0.35, 5.2, 0),
    new THREE.SphereGeometry(0.42, ...ballSegments).scale(1, 0.5, 1),
  ]);

  const kit: TreeKit = {
    shapes: {
      pine: { trunk: pineTrunk, crown: pineCrown, cap: null, sways: true },
      snowpine: { trunk: pineTrunk, crown: pineCrown, cap: snowCap, sways: true },
      round: { trunk: roundTrunk, crown: roundCrown, cap: null, sways: true },
      cactus: { trunk: null, crown: cactusBody, cap: null, sways: false },
      palm: { trunk: palmTrunk, crown: palmCrown, cap: null, sways: true },
      deadtree: { trunk: null, crown: deadBody, cap: null, sways: false },
    },
    trunkMaterial: toy(0x8a5530, { rim: 0.15 }),
    crownMaterial: swayMaterial(toy(0xffffff, { rim: 0.28 }), 0.035),
    stiffMaterial: toy(0xffffff, { rim: 0.28 }),
    capMaterial: swayMaterial(toy(0xf6fbff, { rim: 0.2 }), 0.035),
  };
  kits[detail] = kit;
  return kit;
}

export interface TreeSpot {
  x: number;
  y: number;
  z: number;
  /** Grösse */
  s: number;
  /** Drehung (rad) */
  r: number;
}

const tint = new THREE.Color();
function hsl(range: HslRange, a: number, b: number): THREE.Color {
  return tint.setHSL(range[0] + (range[1] - range[0]) * a, range[2], range[3] + (range[4] - range[3]) * b);
}

/**
 * Pflanzt Bäume der zwei Arten des Bioms (instanziert, mit gemeinsamen Geometrien). Welche Art ein Baum
 * bekommt, hängt nur von seinem Standort ab.
 */
export function plantTrees(spots: readonly TreeSpot[], theme: BiomeTheme, sink: number, detail: TreeDetail = 'near'): THREE.InstancedMesh[] {
  const k = treeGeometries(detail);
  const out: THREE.InstancedMesh[] = [];
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  for (const index of [0, 1] as const) {
    const list = spots.filter((s) => (hash2(Math.round(s.x * 10), Math.round(s.z * 10), 31) < theme.trees.mix ? 0 : 1) === index);
    if (list.length === 0) continue;
    const shape = k.shapes[theme.trees.kinds[index]];
    const crowns = new THREE.InstancedMesh(shape.crown, shape.sways ? k.crownMaterial : k.stiffMaterial, list.length);
    const trunks = shape.trunk ? new THREE.InstancedMesh(shape.trunk, k.trunkMaterial, list.length) : null;
    const caps = shape.cap ? new THREE.InstancedMesh(shape.cap, k.capMaterial, list.length) : null;
    list.forEach((s, i) => {
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.r);
      matrix.compose(pos.set(s.x, s.y - sink, s.z), quat, scale.set(s.s, s.s, s.s));
      crowns.setMatrixAt(i, matrix);
      trunks?.setMatrixAt(i, matrix);
      caps?.setMatrixAt(i, matrix);
      crowns.setColorAt(i, hsl(theme.trees.crowns[index], hash2(i, 2, 5), hash2(i, 9, 1)));
    });
    for (const mesh of [trunks, crowns, caps]) {
      if (!mesh) continue;
      mesh.castShadow = true;
      mesh.userData.shared = true;
      out.push(mesh);
    }
  }
  return out;
}
