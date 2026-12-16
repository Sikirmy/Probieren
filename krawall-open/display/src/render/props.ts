// Hindernisse im Spielzeug-Look: Findlinge, Steinmauern, Holzbalken-Zäune, Plankenbrücken und runde Klötze.
// Die Kollision bleibt die einfache Form aus den Lochdaten (Quader bzw. Zylinder); gezeichnet wird eine
// runde, freundliche Version, die dieselbe Fläche ausfüllt.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2, valueNoise2D } from '@krawall/shared';
import type { PropDef } from '@krawall/shared';
import type { BiomeTheme } from './biome';
import { toy } from './toon';

/** Weiche, unregelmässige Kugel (Kiesel/Findling) mit glatten Normalen. */
export function pebbleGeometry(seed: number, detail = 3, bump = 0.12): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = valueNoise2D(v.x * 1.3 + seed, v.z * 1.3 + v.y * 0.7, seed) * bump + valueNoise2D(v.x * 3 + v.y, v.z * 3, seed + 3) * bump * 0.3;
    v.multiplyScalar(1 + n);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Findling auf einer Zylinder-Kollision (Radius r, Höhe h): unten breit, oben rund; Füsse auf y = 0. */
function boulder(r: number, h: number, seed: number): THREE.BufferGeometry {
  const g = pebbleGeometry(seed, 3, 0.1);
  // Unterseite abflachen, damit er auf dem Boden steht.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < -0.5) p.setY(i, -0.5 + (y + 0.5) * 0.2);
  }
  g.computeBoundingBox();
  const box = g.boundingBox as THREE.Box3;
  const radius = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  g.translate(0, -box.min.y, 0);
  g.scale((r * 1.06) / radius, (h * 1.04) / (box.max.y - box.min.y), (r * 1.06) / radius);
  g.translate(0, -0.06, 0);
  g.computeVertexNormals();
  return g;
}

/** Kappe (Moos, Schnee) oben auf einem Findling: dieselbe Form, nur die obere Hälfte, etwas grösser. */
function capOf(geometry: THREE.BufferGeometry, from: number, grow: number): THREE.BufferGeometry {
  const g = geometry.clone();
  g.computeBoundingBox();
  const box = g.boundingBox as THREE.Box3;
  const cut = box.min.y + (box.max.y - box.min.y) * from;
  const p = g.attributes.position;
  const center = new THREE.Vector3();
  box.getCenter(center);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const x = p.getX(i);
    const z = p.getZ(i);
    if (y < cut) {
      p.setXYZ(i, center.x + (x - center.x) * 0.5, cut, center.z + (z - center.z) * 0.5);
    } else {
      p.setXYZ(i, center.x + (x - center.x) * grow, center.y + (y - center.y) * grow + 0.02, center.z + (z - center.z) * grow);
    }
  }
  g.computeVertexNormals();
  return g;
}

const shade = (hex: number, l: number) => new THREE.Color(hex).offsetHSL(0, 0, l);

/** Farbe der Kappe auf Steinen (Moos, Schnee) oder null. */
const capColor = (theme: BiomeTheme): number | null => theme.propCap;

/** Steinmauer aus abgerundeten Blöcken, oben mit Moos- bzw. Schneekante. */
function stoneWall(w: number, h: number, d: number, color: THREE.Color, theme: BiomeTheme, seed: number): THREE.Group {
  const group = new THREE.Group();
  const count = Math.max(2, Math.round(w / 1.25));
  const len = w / count;
  const rows = h > 0.9 ? 2 : 1;
  const rowH = h / rows;
  const geos: THREE.BufferGeometry[] = [];
  const colors: number[] = [];
  for (let row = 0; row < rows; row++) {
    const offset = row % 2 === 1 ? len / 2 : 0;
    for (let i = -1; i <= count; i++) {
      let x0 = -w / 2 + i * len + offset;
      let x1 = x0 + len;
      x0 = Math.max(x0, -w / 2);
      x1 = Math.min(x1, w / 2);
      if (x1 - x0 < 0.2) continue;
      const g = new RoundedBoxGeometry(x1 - x0 - 0.05, rowH - 0.04, d - 0.04 * hash2(i, row, seed), 2, Math.min(0.14, rowH * 0.3));
      g.deleteAttribute('uv');
      g.translate((x0 + x1) / 2, -h / 2 + rowH * (row + 0.5), (hash2(i, row, seed + 1) - 0.5) * 0.06);
      const c = color.clone().offsetHSL(0, 0, (hash2(i, row, seed + 2) - 0.5) * 0.12);
      const vc = new Float32Array(g.attributes.position.count * 3);
      for (let k = 0; k < vc.length; k += 3) vc.set([c.r, c.g, c.b], k);
      g.setAttribute('color', new THREE.BufferAttribute(vc, 3));
      geos.push(g);
      colors.push(c.getHex());
    }
  }
  const wall = new THREE.Mesh(mergeGeometries(geos), toy(0xffffff, { vertexColors: true, rim: 0.2 }));
  group.add(wall);
  const cap = capColor(theme);
  if (cap !== null) {
    const top = new THREE.Mesh(new RoundedBoxGeometry(w + 0.12, 0.18, d + 0.14, 2, 0.08), toy(cap, { rim: 0.2 }));
    top.position.y = h / 2 + 0.02;
    group.add(top);
  }
  return group;
}

/** Holzzaun: zwei dicke, runde Balken zwischen Pfosten mit runden Köpfen. */
function logFence(w: number, h: number, d: number, color: THREE.Color): THREE.Group {
  const group = new THREE.Group();
  const wood = toy(color, { rim: 0.2 });
  const dark = toy(shade(color.getHex(), -0.12), { rim: 0.15 });
  const logR = Math.min(d * 0.42, h * 0.26);
  for (const y of [-h / 2 + h * 0.3, -h / 2 + h * 0.72]) {
    const log = new THREE.Mesh(new THREE.CapsuleGeometry(logR, w - logR * 2, 4, 12), wood);
    log.rotation.z = Math.PI / 2;
    log.position.y = y;
    group.add(log);
  }
  const posts = Math.max(2, Math.round(w / 2.4) + 1);
  for (let i = 0; i < posts; i++) {
    const x = -w / 2 + 0.2 + ((w - 0.4) * i) / (posts - 1);
    const post = new THREE.Mesh(new THREE.CapsuleGeometry(d * 0.38, h - d * 0.2, 4, 10), dark);
    post.position.set(x, 0.05, 0);
    group.add(post);
  }
  return group;
}

/** Plankenbrücke: quer liegende, abgerundete Planken in leicht wechselnden Holztönen, darunter zwei Träger. */
function plankBridge(w: number, h: number, d: number, color: THREE.Color, seed: number): THREE.Group {
  const group = new THREE.Group();
  const long = d >= w;
  const length = long ? d : w;
  const across = long ? w : d;
  const count = Math.max(1, Math.round(length / 0.62));
  const step = length / count;
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const g = new RoundedBoxGeometry(across + (hash2(i, 1, seed) - 0.5) * 0.18, h * 0.62, step - 0.07, 2, 0.06);
    g.deleteAttribute('uv');
    const c = color.clone().offsetHSL(0, 0, (hash2(i, 2, seed) - 0.5) * 0.14);
    const vc = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < vc.length; k += 3) vc.set([c.r, c.g, c.b], k);
    g.setAttribute('color', new THREE.BufferAttribute(vc, 3));
    g.translate(0, h * 0.19, -length / 2 + step * (i + 0.5));
    if (!long) g.rotateY(Math.PI / 2);
    geos.push(g);
  }
  group.add(new THREE.Mesh(mergeGeometries(geos), toy(0xffffff, { vertexColors: true, rim: 0.15 })));
  const beamMat = toy(shade(color.getHex(), -0.16), { rim: 0.1 });
  for (const side of [-1, 1]) {
    const beam = new THREE.Mesh(new THREE.CapsuleGeometry(h * 0.3, length - h * 0.6, 3, 8), beamMat);
    beam.rotation.x = Math.PI / 2;
    beam.position.set(side * across * 0.32, -h * 0.25, 0);
    if (!long) {
      beam.rotation.set(0, 0, Math.PI / 2);
      beam.position.set(0, -h * 0.25, side * across * 0.32);
    }
    group.add(beam);
  }
  return group;
}

/** Ein Hindernis aus den Lochdaten (ohne Sprungpilz). Ursprung = Mitte der Kollisionsform. */
export function buildProp(prop: PropDef, index: number, theme: BiomeTheme): THREE.Object3D {
  const color = new THREE.Color(prop.color ?? theme.surfaces[prop.surface]);
  let object: THREE.Object3D;
  if (prop.type === 'cylinder') {
    const [r, h] = prop.size;
    const geo = boulder(r, h, index * 13 + 5);
    geo.translate(0, -h / 2, 0);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, toy(color.offsetHSL(0, 0.04, (hash2(index, 5, 2) - 0.5) * 0.08), { rim: 0.22 })));
    const cap = capColor(theme);
    if (cap !== null) group.add(new THREE.Mesh(capOf(geo, 0.72, 1.03), toy(cap, { rim: 0.2 })));
    object = group;
  } else {
    const [w, h, d] = prop.size;
    if (prop.surface === 'wood' && h <= 0.6) object = plankBridge(w, h, d, color, index);
    else if (prop.surface === 'wood') object = logFence(w, h, d, color);
    else if (prop.surface === 'rock') object = stoneWall(w, h, d, color, theme, index);
    else object = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(0.25, Math.min(w, h, d) * 0.25)), toy(color));
  }
  object.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return object;
}
