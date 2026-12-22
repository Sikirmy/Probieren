// Der Rummelplatz: Hier stehen alle in der Lobby, bei der Spielwahl und bei der Siegerehrung.

import * as THREE from 'three';
import type { FairPlayer, FairState, PlayerId } from '@krawall/shared';
import { clouds, painted } from '../stage/build';
import { Figure } from '../stage/Figure';
import type { Clip } from '../stage/Figure';
import { paint } from '../stage/Stage';
import type { Stage, Tile } from '../stage/Stage';

const CLIPS: Clip[] = ['winken', 'tanz', 'stand', 'jubel'];

/** Lebt die ganze Zeit; nur sichtbar, wenn kein Minispiel läuft. */
export class PlatzView {
  readonly group = new THREE.Group();
  private readonly cam = new THREE.PerspectiveCamera(34, 1, 0.1, 400);
  private readonly wheel: THREE.Object3D;
  private readonly gondolas: THREE.Object3D[];
  private readonly balloons: THREE.Object3D;
  private readonly people = new Map<PlayerId, { f: Figure; key: string; drop: number; clip: number; next: number }>();
  private readonly podium = new THREE.Group();
  private readonly look = new THREE.Vector3(0, 1.6, 0);
  private height: (x: number, z: number) => number;
  private confetti = 0;

  constructor(private readonly stage: Stage) {
    const world = stage.model('szene').scene;
    paint(world);
    this.group.add(world);
    this.group.add(clouds([[-24, 8, -26, 2.6], [20, 12, -34, 3.4], [3, 5, -42, 3], [-15, -6, -14, 2.2], [15, -7, -8, 2], [-34, 2, -8, 2.6], [34, 4, -14, 2.8], [0, -9, 4, 2.4]]));
    this.wheel = world.getObjectByName('rad')!;
    this.gondolas = [...Array(8)].map((_, i) => world.getObjectByName(`gondel_${i}`)!);
    this.balloons = world.getObjectByName('ballons')!;
    const floor = world.getObjectByName('Boden')!;
    world.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const known = new Map<string, number>();
    this.height = (x, z) => {
      const key = `${x.toFixed(1)}|${z.toFixed(1)}`;
      let y = known.get(key);
      if (y === undefined) {
        ray.set(new THREE.Vector3(x, 8, z), new THREE.Vector3(0, -1, 0));
        y = ray.intersectObject(floor)[0]?.point.y ?? 0;
        known.set(key, y);
      }
      return y;
    };
    [['#ffb928', 1.15, 0], ['#d7dfe6', 0.8, -1.55], ['#c98a5a', 0.5, 1.55]].forEach(([color, h, x]) => {
      const b = painted(new THREE.CylinderGeometry(0.72, 0.8, h as number, 32), color as string);
      b.position.set(x as number, (h as number) / 2, 0);
      this.podium.add(b);
    });
    this.group.add(this.podium);
    stage.scene.add(this.group);
  }

  show(on: boolean): void {
    if (on && !this.group.visible) {
      this.stage.mood();
      this.stage.shadowArea(11.5);
    }
    this.group.visible = on;
  }

  first(): void {
    this.stage.mood();
    this.stage.shadowArea(11.5);
  }

  update(s: FairState, dt: number, time: number): void {
    const final = s.phase === 'final';
    const order = [...s.players].sort((a, b) => b.points - a.points);
    this.podium.visible = final;
    const baseZ = 3.3;
    const y0 = this.height(0, baseZ);
    this.podium.position.set(0, y0, baseZ);
    const seen = new Set<PlayerId>();
    s.players.forEach((p, i) => {
      seen.add(p.id);
      const q = this.person(p);
      let x: number;
      let z = baseZ;
      let y: number;
      if (final) {
        const rank = order.indexOf(p);
        if (rank < 3) {
          x = [0, -1.55, 1.55][rank];
          y = y0 + [1.15, 0.8, 0.5][rank];
        } else {
          // Links neben dem Podest, zu acht auch davor in den Lücken.
          x = [-2.7, -0.78, 0.78, -2.1, 2.3][rank - 3] ?? 2.7;
          if (rank > 3) z = baseZ + 1.25;
          y = this.height(x, z);
        }
        q.f.play(rank === 0 ? 'jubel' : rank < 3 ? 'tanz' : 'winken');
      } else {
        const n = s.players.length;
        const row = n > 4 ? i % 2 : 0;
        x = (i - (n - 1) / 2) * (n > 4 ? 0.95 : 1.35);
        z = baseZ + 0.2 - row * 0.9 + (n <= 4 ? Math.abs(i - (n - 1) / 2) * -0.12 : 0);
        y = this.height(x, z);
        q.next -= dt;
        if (q.next <= 0) {
          q.next = 3 + Math.random() * 4;
          q.clip = Math.floor(Math.random() * CLIPS.length);
        }
        q.f.play(p.away ? 'stand' : CLIPS[q.clip]);
      }
      // Neue fallen vom Himmel und landen mit einer Staubwolke.
      if (q.drop > 0) {
        q.drop -= dt * 1.5;
        if (q.drop <= 0) this.stage.fx.puff({ x, y: y + 0.1, z }, 10, 0.28);
      }
      const k = Math.max(0, q.drop);
      q.f.root.position.set(x, y + k * k * 9, z);
      q.f.root.rotation.y = -x * 0.09;
      q.f.update(dt);
      q.f.mouth(k > 0);
    });
    for (const [id, q] of this.people) {
      if (seen.has(id)) continue;
      this.stage.fx.puff({ ...q.f.root.position, y: q.f.root.position.y + 0.7 }, 10, 0.25);
      q.f.dispose();
      this.people.delete(id);
    }
    this.wheel.rotation.z = time * 0.16;
    this.gondolas.forEach((g, i) => (g.rotation.z = -time * 0.16 + 0.07 * Math.sin(time * 1.3 + i)));
    this.balloons.rotation.z = 0.06 * Math.sin(time * 0.9);
    if (final) {
      this.confetti -= dt;
      if (this.confetti <= 0) {
        this.confetti = 0.35;
        this.stage.fx.burst({ x: (Math.random() - 0.5) * 7, y: y0 + 5.5, z: baseZ + 0.6 }, ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c', '#f2649b'], { n: 14, speed: 2, up: 0.5, g: 1.6, size: 0.07, life: 3, floor: y0 });
      }
    }
    const wide = Math.max(1, 1.5 / this.cam.aspect);
    const near = s.phase === 'lobby' ? 1 : final ? (s.players.length > 4 ? 0.95 : 0.8) : 1.25;
    const to = new THREE.Vector3(Math.sin(time * 0.12) * 1.1, 3.1 + near * 0.9, baseZ + 9.8 * near * wide);
    if (this.cam.position.lengthSq() < 0.01) this.cam.position.copy(to);
    this.cam.position.lerp(to, 1 - Math.exp(-2.5 * dt));
    this.look.set(0, final ? 1.75 : 1.7, 0.5);
    // Rechts steht bei der Siegerehrung die Tabelle: Das Podest rückt nach links.
    if (final && this.cam.aspect > 1.3) this.cam.setViewOffset(100, 100, 13, 0, 100, 100);
    else if (this.cam.view?.enabled) this.cam.clearViewOffset();
    this.cam.lookAt(this.look);
  }

  private person(p: FairPlayer): { f: Figure; key: string; drop: number; clip: number; next: number } {
    const key = `${p.person}|${p.color}|${p.name}`;
    let q = this.people.get(p.id);
    if (q && q.key === key) return q;
    const old = q;
    old?.f.dispose();
    const f = new Figure(this.stage, p, 1.22);
    f.tag();
    this.group.add(f.root);
    q = { f, key, drop: old ? 0 : 1, clip: 0, next: 2 };
    this.people.set(p.id, q);
    return q;
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}
