// Wahrzeichen: ein grosses, eigenes Bauwerk pro Loch, am Rand hinter dem Grün. Nur Grafik. Alles aus runden
// Spielzeug-Formen; einige Teile bewegen sich (Windmühlenflügel, Gondel, Fahnen).
// Ursprung = Fuss des Bauwerks, Vorderseite schaut nach -Z (zum Abschlag).

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { LandmarkKind } from '@krawall/shared';
import { toy } from './toon';

export interface Landmark {
  root: THREE.Group;
  update(dt: number, time: number): void;
}

type Part = THREE.Mesh;

function part(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): Part {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
}

/** Drehkörper aus (Radius, Höhe)-Paaren. */
function lathe(points: [number, number][], segments = 24): THREE.LatheGeometry {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y)), segments);
}

const box = (w: number, h: number, d: number, r = 0.3) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));
const ball = (r: number) => new THREE.SphereGeometry(r, 24, 16);

/** Rundes Fenster bzw. Tür: dunkle Scheibe mit hellem Rahmen, nach -Z schauend. */
function windowAt(group: THREE.Group, x: number, y: number, z: number, r: number, frame: THREE.Material, glass: THREE.Material, arch = false): void {
  const ring = part(new THREE.TorusGeometry(r, r * 0.18, 8, 24), frame, x, y, z);
  const pane = part(new THREE.CircleGeometry(r, 24), glass, x, y, z + 0.02);
  pane.rotation.y = Math.PI;
  ring.rotation.y = Math.PI;
  if (arch) {
    // Tür: unten gerade verlängert
    const lower = part(new THREE.PlaneGeometry(r * 2, r), glass, x, y - r / 2, z + 0.02);
    lower.rotation.y = Math.PI;
    group.add(lower);
  }
  group.add(ring, pane);
}

/** Fahne an einer Stange; weht über `update`. */
function flag(color: number): { group: THREE.Group; cloth: THREE.Mesh } {
  const group = new THREE.Group();
  group.add(part(new THREE.CapsuleGeometry(0.12, 4, 3, 8), toy(0xf4f4f4), 0, 2, 0));
  const cloth = part(new THREE.PlaneGeometry(2.4, 1.4).translate(1.2, 0, 0), toy(color, { side: THREE.DoubleSide, rim: 0 }), 0, 3.4, 0);
  group.add(cloth);
  return { group, cloth };
}

function windmuehle(): Landmark {
  const root = new THREE.Group();
  const wall = toy(0xfff3dc);
  const roof = toy(0xe8473c, { rim: 0.35 });
  const wood = toy(0x9a6232);
  const glass = new THREE.MeshBasicMaterial({ color: 0x2c3550 });
  root.add(part(lathe([[13, 0], [12.5, 1.5], [10, 2.5], [0, 2.8]]), toy(0x6fc24a), 0, 0, 0));
  root.add(part(lathe([[8, 0], [7.6, 6], [6.4, 18], [5.8, 24], [0, 24.2]]), wall, 0, 2, 0));
  root.add(part(lathe([[6.8, 0], [6.6, 1.2], [5.2, 4.5], [2.5, 8], [0.6, 9.5], [0, 9.6]]), roof, 0, 25.5, 0));
  root.add(part(new THREE.TorusGeometry(6.6, 0.5, 8, 30).rotateX(Math.PI / 2), wood, 0, 25.8, 0));
  windowAt(root, 0, 5.5, -7.85, 1.6, wood, glass, true);
  windowAt(root, -2.5, 13, -7.0, 1.0, wood, glass);
  windowAt(root, 2.6, 18, -6.5, 0.9, wood, glass);
  // Flügel: Nabe vorn oben, vier Arme mit Segeltuch.
  const hub = new THREE.Group();
  hub.position.set(0, 24, -7.2);
  hub.add(part(ball(1.3), roof));
  const sail = toy(0xfffaf0, { side: THREE.DoubleSide, rim: 0 });
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    arm.add(part(box(0.7, 15, 0.5, 0.2), wood, 0, 8, 0));
    arm.add(part(box(3.6, 11, 0.15, 0.1), sail, 1.9, 9.5, 0.2));
    hub.add(arm);
  }
  root.add(hub);
  return { root, update: (dt) => (hub.rotation.z += dt * 0.6) };
}

function pilzhaus(): Landmark {
  const root = new THREE.Group();
  const stem = toy(0xfff1d6);
  const cap = toy(0xff4f7b, { rim: 0.4 });
  const white = toy(0xffffff, { rim: 0.2 });
  const wood = toy(0x9a6232);
  const glass = new THREE.MeshBasicMaterial({ color: 0x3a2a40 });
  root.add(part(lathe([[9, 0], [8.4, 1.2], [6, 2], [0, 2.2]]), toy(0x6fc24a), 0, 0, 0));
  root.add(part(lathe([[7, 0], [7.6, 3], [7, 9], [6, 15], [5.6, 18], [0, 18.2]]), stem, 0, 1, 0));
  const capGeo = new THREE.SphereGeometry(15, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 0.72, 1);
  root.add(part(capGeo, cap, 0, 16, 0));
  root.add(part(lathe([[0, -1.6], [4, -1.6], [10, -1.2], [14.6, 0]]), stem, 0, 16.8, 0));
  // Punkte auf dem Hut
  const spot = new THREE.SphereGeometry(2, 16, 10).scale(1, 0.35, 1);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const tilt = i % 3 === 0 ? 0.35 : 0.75;
    const p = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt) * 0.72, Math.sin(a) * Math.sin(tilt)).multiplyScalar(15);
    const m = part(spot, white, p.x, 16 + p.y, p.z);
    m.lookAt(p.x * 2, 16 + p.y * 2.6, p.z * 2);
    m.rotateX(Math.PI / 2);
    root.add(m);
  }
  root.add(part(ball(1.8), white, 0, 27.2, 0));
  windowAt(root, 0, 4.5, -7.35, 2.0, wood, glass, true);
  windowAt(root, -3.4, 11, -6.0, 1.2, wood, glass);
  windowAt(root, 3.2, 12.5, -5.7, 1.1, wood, glass);
  // Schornstein mit Rauch-Kugeln
  root.add(part(box(1.8, 5, 1.8, 0.4), toy(0xb04a3a), 7, 24, 3));
  const smoke = new THREE.Group();
  const puff = toy(0xf4f4f4, { transparent: true, opacity: 0.85, rim: 0 });
  for (let i = 0; i < 4; i++) smoke.add(part(ball(1 + i * 0.35), puff, 7, 28 + i * 2.4, 3));
  root.add(smoke);
  return {
    root,
    update: (_dt, time) => {
      smoke.children.forEach((s, i) => {
        s.position.y = 28 + (((time * 1.2 + i * 2.4) % 9.6) + 0);
        s.position.x = 7 + Math.sin(time + i) * 0.6;
        const f = 1 - ((time * 1.2 + i * 2.4) % 9.6) / 9.6;
        s.scale.setScalar(0.4 + (1 - f) * 0.9);
      });
    },
  };
}

function baumriese(): Landmark {
  const root = new THREE.Group();
  const bark = toy(0x8a5530, { rim: 0.2 });
  const leaf = toy(0x4fb43c, { rim: 0.3 });
  const leaf2 = toy(0x6ccb45, { rim: 0.3 });
  const plank = toy(0xc28a4f);
  const roof = toy(0x3a7ad8, { rim: 0.35 });
  root.add(part(lathe([[8.5, 0], [5, 1.2], [3.6, 6], [3, 14], [2.6, 22], [0, 22.2]]), bark, 0, 0, 0));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const r = part(new THREE.CapsuleGeometry(1, 5, 4, 8), bark, Math.cos(a) * 4, 0.6, Math.sin(a) * 4);
    r.rotation.set(0, -a, Math.PI / 2 - 0.35);
    r.lookAt(Math.cos(a) * 9, -1, Math.sin(a) * 9);
    r.rotateX(Math.PI / 2);
    root.add(r);
  }
  const crown: [number, number, number, number, THREE.Material][] = [
    [11, 0, 30, 0, leaf],
    [8, 8, 26, 3, leaf2],
    [8, -8, 27, -2, leaf2],
    [7, 2, 36, -3, leaf2],
    [7.5, -3, 25, 7, leaf],
    [7, 4, 26, -8, leaf],
  ];
  for (const [r, x, y, z, m] of crown) root.add(part(ball(r), m, x, y, z));
  // Baumhaus auf einer Plattform am Stamm
  root.add(part(new THREE.CylinderGeometry(6, 6, 0.6, 24), plank, 0, 15, 0));
  root.add(part(box(5, 4, 4, 0.5), plank, 0, 17.3, -3.4));
  root.add(part(lathe([[4.2, 0], [3.4, 1.4], [0.4, 3.2], [0, 3.3]], 4).rotateY(Math.PI / 4), roof, 0, 19.2, -3.4));
  windowAt(root, 0, 17.4, -5.45, 0.9, toy(0xffffff), new THREE.MeshBasicMaterial({ color: 0x2c3550 }));
  // Strickleiter
  const rope = toy(0xe6c48a);
  for (const x of [-0.8, 0.8]) root.add(part(new THREE.CapsuleGeometry(0.08, 14, 3, 6), rope, x, 8, -6));
  for (let i = 0; i < 10; i++) root.add(part(box(1.8, 0.2, 0.3, 0.08), plank, 0, 2 + i * 1.3, -6));
  return { root, update: () => undefined };
}

function riesenkaktus(): Landmark {
  const root = new THREE.Group();
  const green = toy(0x4caf50, { rim: 0.3 });
  const rib = toy(0x3e9444, { rim: 0.2 });
  const flower = toy(0xff6fb5, { rim: 0.4 });
  const yellow = toy(0xffe14a);
  const column = (r: number, h: number) => lathe([[r, 0], [r, h - r * 0.6], [r * 0.7, h - r * 0.15], [0, h]], 20);
  root.add(part(lathe([[10, 0], [9, 1.5], [6, 2.4], [0, 2.6]]), toy(0xe8b46a), 0, 0, 0));
  root.add(part(column(4, 32), green, 0, 1.5, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    root.add(part(new THREE.CapsuleGeometry(0.5, 26, 3, 6), rib, Math.cos(a) * 3.85, 15, Math.sin(a) * 3.85));
  }
  const arm = (side: number, y: number, out: number, up: number) => {
    const h = part(new THREE.CapsuleGeometry(2.4, out, 4, 14), green, side * (out / 2 + 2), y, 0);
    h.rotation.z = Math.PI / 2;
    root.add(h);
    root.add(part(column(2.4, up), green, side * (out + 2.6), y - 1, 0));
  };
  arm(1, 12, 6, 12);
  arm(-1, 18, 5, 9);
  // Blüte oben
  const bloom = new THREE.Group();
  bloom.position.y = 33.3;
  for (let i = 0; i < 7; i++) {
    const petal = part(new THREE.SphereGeometry(1.6, 14, 10).scale(1, 0.4, 2), flower, 0, 0, 0);
    petal.rotation.y = (i / 7) * Math.PI * 2;
    petal.translateZ(1.8);
    petal.rotation.x = -0.4;
    bloom.add(petal);
  }
  bloom.add(part(ball(1.2), yellow));
  root.add(bloom);
  return { root, update: (_dt, t) => (bloom.rotation.y = Math.sin(t * 0.5) * 0.3) };
}

function felsbogen(): Landmark {
  const root = new THREE.Group();
  const tones = [0xd2834e, 0xe89a5c, 0xc0704a];
  // Bogen aus drei Schichten (Torus-Halbringe mit leicht verschiedenen Radien).
  tones.forEach((c, i) => {
    const arc = part(new THREE.TorusGeometry(16 - i * 0.6, 4.2 - i * 0.5, 14, 40, Math.PI), toy(c, { rim: 0.25 }), 0, 0, (i - 1) * 1.6);
    arc.scale.set(1, 1.1, 0.9);
    root.add(arc);
  });
  for (const side of [-1, 1]) {
    root.add(part(lathe([[7, 0], [6.5, 2], [5, 4], [0, 4.5]]), toy(0xc0704a), side * 16, -1, 0));
  }
  // Kleine Kakteen davor
  const cactus = toy(0x4caf50, { rim: 0.3 });
  for (const [x, z] of [[-24, -6], [22, -8], [-6, -10]]) {
    root.add(part(new THREE.CapsuleGeometry(0.9, 4, 4, 10), cactus, x, 2.5, z));
  }
  return { root, update: () => undefined };
}

function sonnentempel(): Landmark {
  const root = new THREE.Group();
  const stone = [0xf2c27e, 0xe8b06a, 0xf2c27e, 0xe8b06a, 0xf2c27e];
  let y = 0;
  stone.forEach((c, i) => {
    const w = 30 - i * 5.5;
    const h = 4;
    root.add(part(box(w, h, w, 0.8), toy(c, { rim: 0.2 }), 0, y + h / 2, 0));
    y += h;
  });
  // Treppe vorn
  const step = toy(0xffd79a);
  for (let i = 0; i < 10; i++) root.add(part(box(6, 1, 2.2, 0.3), step, 0, 0.5 + i * 2, -15 + i * 1.3));
  // Sonnenscheibe oben, dreht sich langsam
  const sun = new THREE.Group();
  sun.position.y = y + 6;
  const gold = toy(0xffc81e, { emissive: 0x5a3a00, rim: 0.5 });
  sun.add(part(new THREE.CylinderGeometry(3.6, 3.6, 0.8, 32).rotateX(Math.PI / 2), gold));
  sun.add(part(new THREE.TorusGeometry(4.4, 0.45, 10, 36), gold));
  for (let i = 0; i < 12; i++) {
    const ray = part(new THREE.ConeGeometry(0.7, 2.4, 10), gold);
    const a = (i / 12) * Math.PI * 2;
    ray.position.set(Math.cos(a) * 6, Math.sin(a) * 6, 0);
    ray.rotation.z = a - Math.PI / 2;
    sun.add(ray);
  }
  root.add(sun);
  root.add(part(box(2, 6, 2, 0.5), toy(0xe8b06a), 0, y + 2.5, 0));
  return { root, update: (_dt, t) => (sun.rotation.z = t * 0.25) };
}

function schneemann(): Landmark {
  const root = new THREE.Group();
  const snow = toy(0xf8fcff, { rim: 0.35 });
  const coal = toy(0x2a2d33);
  root.add(part(ball(10), snow, 0, 8, 0));
  root.add(part(ball(7.5), snow, 0, 20, 0));
  root.add(part(ball(5.5), snow, 0, 29.5, 0));
  for (const x of [-1.9, 1.9]) root.add(part(ball(0.8), coal, x, 31, -4.9));
  const nose = part(new THREE.ConeGeometry(0.9, 4.5, 14).rotateX(-Math.PI / 2), toy(0xff8a1f, { rim: 0.3 }), 0, 29.6, -7.2);
  root.add(nose);
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + i * 0.45;
    root.add(part(ball(0.45), coal, Math.sin(a) * 3.4, 27.2 - Math.cos(a) * 1.2 + 1.2, -4.6 - Math.cos(a) * 0.6));
  }
  for (let i = 0; i < 3; i++) root.add(part(ball(0.7), coal, 0, 23 - i * 3, -7.3 + i * 0.25));
  // Schal und Bommelmütze in Rot-Weiss
  const red = toy(0xe8473c, { rim: 0.3 });
  root.add(part(new THREE.TorusGeometry(5.6, 1.2, 12, 30).rotateX(Math.PI / 2), red, 0, 25.5, 0));
  const tail = part(box(2.4, 7, 0.9, 0.4), red, 3.5, 21.5, -5.8);
  tail.rotation.z = 0.2;
  root.add(tail);
  root.add(part(lathe([[5.4, 0], [5.2, 2], [4, 4.5], [1.6, 6.5], [0, 7]]), red, 0, 32.5, 0));
  root.add(part(new THREE.TorusGeometry(5.3, 0.9, 10, 30).rotateX(Math.PI / 2), toy(0xffffff), 0, 33, 0));
  root.add(part(ball(1.6), toy(0xffffff), 0, 39.6, 0));
  // Zweig-Arme
  const twig = toy(0x7a4a26);
  for (const side of [-1, 1]) {
    const arm = part(new THREE.CapsuleGeometry(0.45, 10, 3, 8), twig, side * 11, 23, 0);
    arm.rotation.z = side * (Math.PI / 2 - 0.5);
    root.add(arm);
  }
  return { root, update: () => undefined };
}

function eisschloss(): Landmark {
  const root = new THREE.Group();
  const ice = toy(0xbfeaff, { rim: 0.5 });
  const iceDark = toy(0x9fd8f8, { rim: 0.5 });
  const roof = toy(0x5a7ee8, { rim: 0.4 });
  const glass = new THREE.MeshBasicMaterial({ color: 0x2a4a7a });
  root.add(part(box(30, 10, 14, 1.2), ice, 0, 5, 0));
  for (let i = 0; i < 7; i++) root.add(part(box(3, 2.2, 3, 0.6), iceDark, -13.5 + i * 4.5, 11, -5.5));
  root.add(part(box(14, 18, 12, 1.2), iceDark, 0, 9, 3));
  const flags: THREE.Mesh[] = [];
  const tower = (x: number, z: number, r: number, h: number, color: number) => {
    root.add(part(lathe([[r, 0], [r * 0.95, h], [r * 1.18, h + 0.4], [r * 1.18, h + 1.6], [0, h + 1.7]]), ice, x, 0, z));
    root.add(part(lathe([[r * 1.25, 0], [r * 0.8, r * 1.2], [0.2, r * 2.6], [0, r * 2.7]]), roof, x, h + 1.6, z));
    windowAt(root, x, h * 0.7, z - r - 0.05, r * 0.32, toy(0xffffff), glass);
    const f = flag(color);
    f.group.position.set(x, h + 1.4 + r * 2.5, z);
    root.add(f.group);
    flags.push(f.cloth);
  };
  tower(-15, -6, 3, 16, 0xff4f7b);
  tower(15, -6, 3, 16, 0xffe14a);
  tower(0, 4, 4, 24, 0x4fdc7b);
  windowAt(root, 0, 4, -7.05, 3, toy(0xffffff), glass, true);
  return {
    root,
    update: (_dt, t) => flags.forEach((f, i) => (f.rotation.y = Math.sin(t * 3 + i) * 0.35)),
  };
}

function seilbahn(): Landmark {
  const root = new THREE.Group();
  const steel = toy(0xe8473c, { rim: 0.3 });
  const wall = toy(0xfff3dc);
  const roof = toy(0x3a6ad8, { rim: 0.35 });
  // Talstation
  root.add(part(box(12, 8, 10, 1), wall, 0, 4, 0));
  root.add(part(lathe([[9, 0], [6, 3], [0, 4]], 4).rotateY(Math.PI / 4), roof, 0, 8, 0));
  // Stützen und Seil zur Bergstation (weit hinten, hoch oben)
  const top = new THREE.Vector3(0, 70, 160);
  const start = new THREE.Vector3(0, 10, 0);
  root.add(part(box(8, 6, 8, 1), wall, top.x, top.y - 5, top.z));
  for (const f of [0.33, 0.66]) {
    const p = start.clone().lerp(top, f);
    root.add(part(new THREE.CapsuleGeometry(0.8, p.y + 20, 4, 10), steel, p.x, (p.y - 20) / 2 + 2, p.z));
  }
  const dir = top.clone().sub(start);
  const cable = part(new THREE.CylinderGeometry(0.15, 0.15, dir.length(), 6), toy(0x2a2d33), 0, 0, 0);
  cable.position.copy(start).addScaledVector(dir, 0.5);
  cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  root.add(cable);
  // Gondel
  const gondola = new THREE.Group();
  gondola.add(part(new THREE.CapsuleGeometry(0.15, 2.5, 3, 6), toy(0x2a2d33), 0, -1.3, 0));
  gondola.add(part(box(4, 3.2, 3, 0.8), steel, 0, -4, 0));
  gondola.add(part(box(4.1, 1.1, 3.1, 0.4), toy(0xbfeaff, { rim: 0.5 }), 0, -3.6, 0));
  root.add(gondola);
  return {
    root,
    update: (_dt, t) => {
      const f = 0.5 - 0.5 * Math.cos(t * 0.12);
      gondola.position.copy(start).lerp(top, 0.08 + f * 0.84);
      gondola.rotation.z = Math.sin(t * 1.3) * 0.04;
    },
  };
}

const BUILDERS: Record<LandmarkKind, () => Landmark> = {
  windmuehle,
  pilzhaus,
  baumriese,
  riesenkaktus,
  felsbogen,
  sonnentempel,
  schneemann,
  eisschloss,
  seilbahn,
};

export function buildLandmark(kind: LandmarkKind): Landmark {
  const landmark = BUILDERS[kind]();
  landmark.root.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
  return landmark;
}
