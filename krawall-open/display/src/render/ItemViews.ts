// Sichtbare Teile des Item-Systems: Koffer an den Spawnpunkten, fliegende Suchdackel und die
// Schusslinie des Korkenknallers. Platzhalter-Grafik aus Primitives.

import * as THREE from 'three';
import type { Vec3 } from '@krawall/shared';
import type { ItemSystem } from '../sim/ItemSystem';
import { disposeObject } from './dispose';
import type { Particles } from './Particles';

const UP = new THREE.Vector3(0, 1, 0);
const TRACER_LIFE = 0.22;

interface Tracer {
  mesh: THREE.Mesh;
  left: number;
}

export class ItemViews {
  readonly root = new THREE.Group();
  private readonly crates: THREE.Group[] = [];
  private readonly crateScale: number[] = [];
  private readonly rockets = new Map<number, THREE.Group>();
  private readonly tracers: Tracer[] = [];
  private readonly dir = new THREE.Vector3();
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
    disposeObject(this.root);
    this.root.clear();
    this.rockets.clear();
    this.tracers.length = 0;
  }
}
