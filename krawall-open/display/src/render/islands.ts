// Schwebende Inseln und bewegliche Plattformen: Grasdeckel mit rundem Rand, darunter ein felsiger Zapfen mit
// Erdschicht (und im Wald hängenden Ranken); dazu Flösse, Eisschollen und Sandsteinplatten.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { hash2 } from '@krawall/shared';
import type { MoverDef, SurfaceType } from '@krawall/shared';
import type { BiomeTheme } from './biome';
import { pebbleGeometry } from './props';
import { toy } from './toon';

/** Erdschicht und Fels unter Inseln je Landschaft. */
function islandColors(theme: BiomeTheme): { soil: number; rock: number } {
  return theme.island;
}

/** Felsiger Zapfen unter einer Insel: oben breit, unten spitz, unregelmässig. */
function underside(radius: number, depth: number, seed: number): THREE.BufferGeometry {
  const g = pebbleGeometry(seed, 3, 0.14);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let y = p.getY(i);
    // Obere Halbkugel flach drücken (liegt unter dem Deckel), untere zu einem Zapfen ziehen.
    if (y > 0) y *= 0.04;
    else y = -Math.pow(-y, 1.6);
    const taper = y < 0 ? 1 + y * 0.55 : 1;
    p.setXYZ(i, p.getX(i) * taper, y, p.getZ(i) * taper);
  }
  g.computeVertexNormals();
  g.scale(radius, depth, radius);
  return g;
}

/**
 * Schwebende Insel. Ursprung = Mitte der Kollisionsform (Zylinder mit Radius `radius` und Höhe `thickness`);
 * die Grasfläche liegt bündig mit der Oberkante.
 */
export function buildIsland(radius: number, thickness: number, theme: BiomeTheme, surface: SurfaceType, seed: number): THREE.Group {
  const group = new THREE.Group();
  const top = thickness / 2;
  const { soil, rock } = islandColors(theme);
  // Deckel: flacher Drehkörper mit gewölbtem Rand (Profil von unten nach oben, damit die Flächen nach aussen zeigen).
  const lid = new THREE.LatheGeometry(
    [
      new THREE.Vector2(radius * 0.9, top - 0.6),
      new THREE.Vector2(radius * 1.0, top - 0.55),
      new THREE.Vector2(radius * 1.05, top - 0.35),
      new THREE.Vector2(radius * 1.02, top - 0.12),
      new THREE.Vector2(radius * 0.92, top),
      new THREE.Vector2(0.001, top),
    ],
    28,
  );
  group.add(new THREE.Mesh(lid, toy(theme.surfaces[surface], { rim: 0.25 })));
  // Erdschicht direkt darunter
  const band = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.93, radius * 0.86, 0.7, 24, 1, true), toy(soil, { rim: 0.15 }));
  band.position.y = top - 0.85;
  group.add(band);
  const cone = new THREE.Mesh(underside(radius * 0.9, Math.max(thickness, radius * 1.3), seed), toy(rock, { rim: 0.2 }));
  cone.position.y = top - 1.1;
  group.add(cone);
  // Ranken (Wald) bzw. Eiszapfen (Schnee) hängen am Rand.
  const vines = theme.island.hangingKind === 'vine';
  const hanging =
    theme.island.hanging === null
      ? null
      : theme.water.lava
        ? new THREE.MeshBasicMaterial({ color: theme.island.hanging })
        : toy(theme.island.hanging, { rim: vines ? 0.2 : 0.4 });
  if (hanging) {
    const count = Math.round(radius * 1.6);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + hash2(i, seed, 3);
      const len = 0.6 + hash2(i, seed, 4) * 1.6;
      const geo = vines ? new THREE.CapsuleGeometry(0.08, len, 3, 6) : new THREE.ConeGeometry(0.18, len, 7).rotateX(Math.PI);
      const vine = new THREE.Mesh(geo, hanging);
      vine.position.set(Math.cos(a) * radius * 0.95, top - 0.55 - len / 2, Math.sin(a) * radius * 0.95);
      group.add(vine);
    }
  }
  group.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return group;
}

/** Bewegliche Plattform. Ursprung = Mitte des Kollisionsquaders. */
export function buildMover(def: MoverDef, theme: BiomeTheme, seed: number): THREE.Group {
  const [w, h, d] = def.size;
  const group = new THREE.Group();
  switch (def.look) {
    case 'floss': {
      // Stämme quer zur Fahrtrichtung, darunter zwei Querbalken.
      const along = Math.abs(def.path[0]) > Math.abs(def.path[2]) ? 'x' : 'z';
      const length = along === 'z' ? w : d;
      const span = along === 'z' ? d : w;
      const count = Math.max(3, Math.round(span / 0.75));
      const logR = Math.min(h * 0.55, span / count / 2);
      const wood = toy(0xb57a42, { rim: 0.2 });
      const dark = toy(0x8c5a2e, { rim: 0.15 });
      for (let i = 0; i < count; i++) {
        const log = new THREE.Mesh(new THREE.CapsuleGeometry(logR, length - logR * 2 + hash2(i, seed, 1) * 0.3, 4, 10), i % 2 ? dark : wood);
        const o = -span / 2 + (span / count) * (i + 0.5);
        if (along === 'z') {
          log.rotation.z = Math.PI / 2;
          log.position.set(0, h / 2 - logR, o);
        } else {
          log.rotation.x = Math.PI / 2;
          log.position.set(o, h / 2 - logR, 0);
        }
        group.add(log);
      }
      for (const side of [-1, 1]) {
        const beam = new THREE.Mesh(new RoundedBoxGeometry(along === 'z' ? 0.4 : span, 0.3, along === 'z' ? span : 0.4, 2, 0.1), dark);
        beam.position.set(along === 'z' ? side * length * 0.32 : 0, -h / 2 + 0.1, along === 'z' ? 0 : side * length * 0.32);
        group.add(beam);
      }
      break;
    }
    case 'scholle': {
      const ice = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(0.4, h * 0.4)), toy(0xc6efff, { rim: 0.5 }));
      const snow = new THREE.Mesh(new RoundedBoxGeometry(w * 0.82, 0.12, d * 0.78, 2, 0.05), toy(0xf8fcff, { rim: 0.3 }));
      snow.position.y = h / 2;
      group.add(ice, snow);
      break;
    }
    case 'platte': {
      // Sandsteinplatte in zwei Schichten, darunter ein kleiner Felszapfen.
      const upper = new THREE.Mesh(new RoundedBoxGeometry(w, h * 0.55, d, 3, 0.18), toy(0xf0b070, { rim: 0.25 }));
      upper.position.y = h * 0.225;
      const lower = new THREE.Mesh(new RoundedBoxGeometry(w * 0.94, h * 0.5, d * 0.94, 3, 0.18), toy(0xd2834e, { rim: 0.2 }));
      lower.position.y = -h * 0.22;
      const cone = new THREE.Mesh(underside(Math.min(w, d) * 0.4, Math.min(w, d) * 0.5, seed), toy(0xc0704a, { rim: 0.2 }));
      cone.position.y = -h / 2;
      group.add(upper, lower, cone);
      break;
    }
    case 'basalt': {
      // Basaltplatte: dunkle Sechseck-Säulen, dazwischen glühende Ritzen.
      const top = new THREE.Mesh(new RoundedBoxGeometry(w, h * 0.6, d, 3, 0.2), toy(0x4a4252, { rim: 0.3 }));
      top.position.y = h * 0.2;
      const glow = new THREE.Mesh(new RoundedBoxGeometry(w * 0.97, h * 0.18, d * 0.97, 2, 0.06), new THREE.MeshBasicMaterial({ color: 0xff7a2a }));
      glow.position.y = -h * 0.15;
      const lower = new THREE.Mesh(new RoundedBoxGeometry(w * 0.9, h * 0.35, d * 0.9, 3, 0.15), toy(0x352e3c, { rim: 0.2 }));
      lower.position.y = -h * 0.32;
      const cone = new THREE.Mesh(underside(Math.min(w, d) * 0.4, Math.min(w, d) * 0.55, seed), toy(0x2e2834, { rim: 0.2 }));
      cone.position.y = -h / 2;
      // Sechseck-Kappen auf der Oberseite (nur Grafik).
      const hex = new THREE.CylinderGeometry(0.55, 0.6, 0.12, 6);
      const hexMat = toy(0x5a5064, { rim: 0.3 });
      for (let i = 0; i < Math.round((w * d) / 3); i++) {
        const cap = new THREE.Mesh(hex, hexMat);
        cap.position.set((hash2(i, seed, 1) - 0.5) * (w - 1.2), h / 2 + 0.02, (hash2(i, seed, 2) - 0.5) * (d - 1.2));
        cap.rotation.y = hash2(i, seed, 3) * Math.PI;
        group.add(cap);
      }
      group.add(top, glow, lower, cone);
      break;
    }
    default: {
      // Kleine schwebende Grasinsel in Quaderform.
      const { soil, rock } = islandColors(theme);
      const grass = new THREE.Mesh(new RoundedBoxGeometry(w, 0.5, d, 3, 0.22), toy(theme.surfaces[def.surface], { rim: 0.25 }));
      grass.position.y = h / 2 - 0.25;
      const earth = new THREE.Mesh(new RoundedBoxGeometry(w * 0.94, h - 0.3, d * 0.94, 3, 0.25), toy(soil, { rim: 0.15 }));
      earth.position.y = -0.15;
      const cone = new THREE.Mesh(underside(Math.min(w, d) * 0.42, Math.min(w, d) * 0.6, seed), toy(rock, { rim: 0.2 }));
      cone.position.y = -h / 2 + 0.1;
      group.add(grass, earth, cone);
      break;
    }
  }
  group.rotation.y = ((def.rot ?? 0) * Math.PI) / 180;
  group.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return group;
}
