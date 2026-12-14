// Sichtbare Teile des Item-Systems: Koffer an den Spawnpunkten, fliegende Suchdackel, die
// Schusslinie des Korkenknallers und die Ziel-Vorschau, solange jemand die Item-Karte hält.
// Platzhalter-Grafik aus Primitives.

import * as THREE from 'three';
import { ITEMS_BY_ID, ITEM_CATEGORIES } from '@krawall/shared';
import type { Vec3 } from '@krawall/shared';
import type { ItemPreview, ItemSystem } from '../sim/ItemSystem';
import type { PlayerSim } from '../sim/PlayerSim';
import { disposeObject } from './dispose';
import type { Particles } from './Particles';

const UP = new THREE.Vector3(0, 1, 0);
const TRACER_LIFE = 0.22;

interface Tracer {
  mesh: THREE.Mesh;
  left: number;
}

/** Feinheit der Vorschau-Flächen: Schritte entlang (U) und quer (V). */
const PATCH_U = 24;
const PATCH_V = 10;
/** So hoch schwebt die Vorschau über dem Boden. */
const PATCH_LIFT = 0.14;
const TARGET_COLOR = 0xff2d3a;

/**
 * Eine Fläche auf dem Gelände, die jedes Bild neu geformt wird: Kegel, Schusslinie, Ringe.
 * `shape(u, v)` liefert für u, v in 0..1 einen Punkt (x, z); die Höhe folgt dem Boden.
 */
class GroundPatch {
  readonly mesh: THREE.Mesh;
  private readonly positions: Float32Array;
  private readonly material: THREE.MeshBasicMaterial;

  constructor() {
    const verts = (PATCH_U + 1) * (PATCH_V + 1);
    this.positions = new Float32Array(verts * 3);
    const index: number[] = [];
    for (let u = 0; u < PATCH_U; u++) {
      for (let v = 0; v < PATCH_V; v++) {
        const a = u * (PATCH_V + 1) + v;
        const b = a + PATCH_V + 1;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setIndex(index);
    this.material = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  set(shape: (u: number, v: number) => [number, number], height: (x: number, z: number) => number, color: number, opacity: number): void {
    const pos = this.positions;
    let i = 0;
    for (let u = 0; u <= PATCH_U; u++) {
      for (let v = 0; v <= PATCH_V; v++) {
        const [x, z] = shape(u / PATCH_U, v / PATCH_V);
        pos[i++] = x;
        pos[i++] = height(x, z) + PATCH_LIFT;
        pos[i++] = z;
      }
    }
    const attribute = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    attribute.needsUpdate = true;
    this.material.color.setHex(color);
    this.material.opacity = opacity;
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

export class ItemViews {
  readonly root = new THREE.Group();
  private readonly crates: THREE.Group[] = [];
  private readonly crateScale: number[] = [];
  private readonly rockets = new Map<number, THREE.Group>();
  private readonly tracers: Tracer[] = [];
  private readonly dir = new THREE.Vector3();
  private readonly patches: GroundPatch[] = [];
  private patchCount = 0;
  private time = 0;

  constructor(private readonly items: ItemSystem) {
    const body = new THREE.MeshLambertMaterial({ color: 0xffc533 });
    const band = new THREE.MeshLambertMaterial({ color: 0x7a3df0 });
    const handle = new THREE.MeshLambertMaterial({ color: 0x40454f });
    for (const crate of items.crates) {
      const group = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.45), body);
      box.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.47), band);
      const grip = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 5, 10, Math.PI), handle);
      grip.position.y = 0.36;
      group.add(box, stripe, grip);
      group.position.set(crate.pos.x, crate.pos.y, crate.pos.z);
      this.root.add(group);
      this.crates.push(group);
      this.crateScale.push(1);
    }
  }

  /** Schusslinie zeigen; sie verblasst von selbst. */
  addTracer(from: Vec3, to: Vec3, hit: boolean): void {
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (length < 0.01) return;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, length, 5),
      new THREE.MeshBasicMaterial({ color: hit ? 0xfff2a8 : 0xffffff, transparent: true, opacity: 0.95, fog: false }),
    );
    mesh.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    this.dir.set(to.x - from.x, to.y - from.y, to.z - from.z).normalize();
    mesh.quaternion.setFromUnitVectors(UP, this.dir);
    this.root.add(mesh);
    this.tracers.push({ mesh, left: TRACER_LIFE });
  }

  /**
   * Ziel-Vorschau für alle, die gerade ihre Item-Karte halten: Reichweite in der Farbe der Item-Kategorie,
   * rote Fadenkreuze unter allen, die es treffen würde. Liegt in der gemeinsamen Szene – das Ziel sieht also
   * auch in seiner eigenen Kachel, dass jemand auf es anlegt.
   */
  updatePreviews(players: readonly PlayerSim[]): void {
    this.patchCount = 0;
    for (const player of players) {
      if (!player.aimingItem) continue;
      const preview = this.items.preview(player);
      if (preview) this.drawPreview(player, preview);
    }
    for (let i = this.patchCount; i < this.patches.length; i++) this.patches[i].mesh.visible = false;
  }

  private patch(): GroundPatch {
    if (this.patchCount === this.patches.length) {
      const patch = new GroundPatch();
      this.patches.push(patch);
      this.root.add(patch.mesh);
    }
    return this.patches[this.patchCount++];
  }

  private drawPreview(player: PlayerSim, preview: ItemPreview): void {
    const sim = this.items.sim;
    const water = sim.hole.waterLevel;
    const height = (x: number, z: number) => Math.max(sim.terrain.heightAt(x, z), water ?? -Infinity);
    const def = ITEMS_BY_ID.get(preview.itemId);
    const color = def ? ITEM_CATEGORIES[def.category].color : 0xffffff;
    const px = player.pos.x;
    const pz = player.pos.z;
    const yaw = preview.yaw;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 8);
    /** Ring um (cx, cz) von Radius r0 bis r1. */
    const ring = (cx: number, cz: number, r0: number, r1: number) => (u: number, v: number): [number, number] => {
      const a = u * Math.PI * 2;
      const r = r0 + (r1 - r0) * v;
      return [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
    };
    /** Band in Blickrichtung von `from` bis `to` Meter, `width` breit. */
    const band = (from: number, to: number, width: number) => (u: number, v: number): [number, number] => {
      const d = from + (to - from) * u;
      const side = (v - 0.5) * width;
      return [px + sin * d + cos * side, pz + cos * d - sin * side];
    };

    switch (preview.shape) {
      case 'line':
        this.patch().set(band(0.8, preview.reach, 0.45), height, color, 0.55);
        // Endpunkt: wo der Schuss ankommt (oder an der Deckung hängen bleibt).
        if (preview.reach < preview.range - 0.5) {
          this.patch().set(band(preview.reach, preview.range, 0.2), height, 0xffffff, 0.18);
        }
        break;
      case 'cone': {
        const half = ((preview.coneDeg * Math.PI) / 180) / 2;
        this.patch().set((u, v) => {
          const a = yaw - half + 2 * half * v;
          const r = 0.8 + (preview.range - 0.8) * u;
          return [px + Math.sin(a) * r, pz + Math.cos(a) * r];
        }, height, color, 0.32);
        break;
      }
      case 'lock':
        // Reichweite als Ring um den Spieler; das Ziel bekommt zusätzlich eine Linie.
        this.patch().set(ring(px, pz, preview.range - 0.5, preview.range), height, color, 0.5);
        for (const id of preview.targets) {
          const target = sim.getPlayer(id);
          if (!target) continue;
          const dx = target.pos.x - px;
          const dz = target.pos.z - pz;
          this.patch().set((u, v) => {
            const side = (v - 0.5) * 0.3;
            const length = Math.hypot(dx, dz) || 1;
            return [px + dx * u + (dz / length) * side, pz + dz * u - (dx / length) * side];
          }, height, TARGET_COLOR, 0.45);
        }
        break;
      case 'jump': {
        // Flugweg und Landepunkt.
        this.patch().set(band(0.8, preview.range, 0.3), height, color, 0.35);
        const lx = px + sin * preview.range;
        const lz = pz + cos * preview.range;
        this.patch().set(ring(lx, lz, 0, 1.6), height, color, 0.3 + 0.25 * pulse);
        this.patch().set(ring(lx, lz, 1.6, 2.0), height, 0xffffff, 0.7);
        break;
      }
      case 'self':
        this.patch().set(ring(px, pz, 1.0, 1.4 + 0.3 * pulse), height, color, 0.55);
        break;
    }
    // Fadenkreuz unter jedem, den es treffen würde.
    for (const id of preview.targets) {
      const target = sim.getPlayer(id);
      if (!target) continue;
      this.patch().set(ring(target.pos.x, target.pos.z, 1.1, 1.5 + 0.2 * pulse), height, TARGET_COLOR, 0.85);
    }
  }

  update(dt: number, particles: Particles): void {
    this.time += dt;

    // Koffer: drehen sich, wippen und wachsen nach dem Wiedererscheinen wieder heran.
    const active = this.items.enabled.length > 0;
    this.items.crates.forEach((crate, i) => {
      const group = this.crates[i];
      const target = active && crate.respawnLeft === 0 ? 1 : 0;
      this.crateScale[i] += (target - this.crateScale[i]) * Math.min(1, dt * 8);
      const scale = this.crateScale[i];
      group.visible = scale > 0.02;
      group.scale.setScalar(scale);
      group.rotation.y = this.time * 1.4 + i;
      group.position.y = crate.pos.y + Math.sin(this.time * 2.4 + i) * 0.15;
    });

    // Suchdackel: Körper in Flugrichtung, dahinter eine Rauchspur.
    const seen = new Set<number>();
    for (const rocket of this.items.rockets) {
      seen.add(rocket.id);
      let group = this.rockets.get(rocket.id);
      if (!group) {
        group = this.buildRocket();
        this.rockets.set(rocket.id, group);
        this.root.add(group);
      }
      group.position.set(rocket.pos.x, rocket.pos.y, rocket.pos.z);
      this.dir.set(rocket.dir.x, rocket.dir.y, rocket.dir.z);
      group.quaternion.setFromUnitVectors(UP, this.dir);
      particles.burst(rocket.pos.x - rocket.dir.x * 0.6, rocket.pos.y - rocket.dir.y * 0.6, rocket.pos.z - rocket.dir.z * 0.6, {
        count: 2,
        colors: [0xffffff, 0xffd9a0, 0xff9a3c],
        speed: 0.8,
        up: 0.6,
        life: 0.45,
        gravity: -1,
      });
    }
    for (const [id, group] of this.rockets) {
      if (seen.has(id)) continue;
      this.root.remove(group);
      disposeObject(group);
      this.rockets.delete(id);
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tracer = this.tracers[i];
      tracer.left -= dt;
      (tracer.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, tracer.left / TRACER_LIFE);
      if (tracer.left <= 0) {
        this.root.remove(tracer.mesh);
        disposeObject(tracer.mesh);
        this.tracers.splice(i, 1);
      }
    }
  }

  /** Der Suchdackel: ein braunes Würstchen mit Kopf, Ohren und rotem Halsband – fliegt mit der Nase voran (+Y). */
  private buildRocket(): THREE.Group {
    const group = new THREE.Group();
    const fur = new THREE.MeshLambertMaterial({ color: 0x9a5a2c });
    const dark = new THREE.MeshLambertMaterial({ color: 0x5e3416 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.8, 3, 8), fur);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), fur);
    head.position.y = 0.68;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), new THREE.MeshBasicMaterial({ color: 0x1a1a1a }));
    nose.position.y = 0.9;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 5, 10), new THREE.MeshLambertMaterial({ color: 0xff4b4b }));
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.46;
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.16), dark);
      ear.position.set(side * 0.22, 0.6, 0);
      ear.rotation.z = side * 0.5;
      group.add(ear);
    }
    group.add(body, head, nose, collar);
    return group;
  }

  dispose(): void {
    for (const patch of this.patches) patch.dispose();
    this.patches.length = 0;
    disposeObject(this.root);
    this.root.clear();
    this.rockets.clear();
    this.tracers.length = 0;
  }
}
