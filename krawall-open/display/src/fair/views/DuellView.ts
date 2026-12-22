// Duell um zwölf: eine Westernstrasse mit Uhrturm. Alle schauen in die Kamera – und warten auf das eine Wort.

import * as THREE from 'three';
import type { FairFx, PlayerId } from '@krawall/shared';
import type { DuelState } from '../games/duell';
import { box, horizon, island, painted } from '../stage/build';
import type { Tile } from '../stage/Stage';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const FAKES: Record<string, string> = { huhn: 'HUHN!', ziege: 'ZIEGE!', ziel: 'ZIEL …', zieh_nicht: 'ZIEHT NICHT!', ding: 'DING!' };

export class DuellView extends View<DuelState> {
  private readonly cam = new THREE.PerspectiveCamera(34, 1, 0.1, 400);
  private readonly guns = new Map<PlayerId, THREE.Object3D>();
  private readonly sign = node('div', 'f-signal', this.hud);
  private readonly info = node('div', 'f-uhr breit', this.hud);
  private readonly minute: THREE.Object3D;
  private readonly chicken: THREE.Object3D;
  private run = 9;
  private readonly drawn = new Map<PlayerId, number>();
  private zoom = 0;
  private round = 0;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ top: '#58a9c9', mid: '#f4d3a2', low: '#ffb877', sun: '#ffd7a0', sunPower: 3.5, sunFrom: [-9, 11, 12], ground: '#d98a4a', fog: ['#f8cf9a', 40, 130] });
    this.stage.shadowArea(15);
    this.group.add(island(24, 20, '#e3b577', '#c07a4e', 10, 21), horizon(this.stage, 62, -4));
    const street = painted(new THREE.PlaneGeometry(9, 34, 6, 20).rotateX(-Math.PI / 2), '#efc88c', { vary: 0.05, shadow: false });
    street.position.set(0, 0.015, -3);
    this.group.add(street);
    const put = (name: string, x: number, z: number, r: number, s = 1) => {
      const o = this.stage.prop(name);
      o.position.set(x, 0, z);
      o.rotation.y = r;
      o.scale.setScalar(s);
      this.group.add(o);
      return o;
    };
    put('saloon', -9.2, -1.4, 1.05, 1.35);
    put('laden', -10.6, -8.6, 0.85, 1.35);
    put('bank', 9.2, -1.4, -1.05, 1.35);
    put('laden', 10.6, -8.6, -0.85, 1.35);
    put('uhrturm', 0, -11.5, 0, 1.15);
    put('fass', -5.6, 0.8, 0, 1.2);
    put('fass', -5.0, 0.1, 0, 1.2);
    put('holzkiste', 5.6, 0.6, 0.3, 1.1);
    put('heuballen', 5.4, -3.6, 0.8, 1.6);
    this.group.add(this.stage.many('kaktus', [{ x: -14, z: 5, s: 1.5 }, { x: 14.4, z: 3, s: 1.7, r: 1 }, { x: -6, z: -14, s: 1.4 }, { x: 6.6, z: -13.4, s: 1.6, r: 2 }, { x: 15, z: -6, s: 1.2 }]));
    // Zeiger der Turmuhr (Mitte 5.1 hoch, 1.02 vor der Achse)
    const hub = new THREE.Group();
    hub.position.set(0, 5.1 * 1.15, -11.5 + 1.05 * 1.15);
    const hour = box(0.1, 0.5, 0.05, '#33232e', 0, 0.22, 0.02);
    this.minute = new THREE.Group();
    this.minute.add(box(0.07, 0.75, 0.05, '#33232e', 0, 0.34, 0.05));
    hub.add(hour, this.minute);
    this.group.add(hub);
    this.chicken = this.stage.prop('huhn');
    this.chicken.scale.setScalar(1.9);
    this.chicken.visible = false;
    this.group.add(this.chicken);

    const ids = [...this.players.keys()];
    const wide = Math.min(1.9, 9.6 / ids.length);
    ids.forEach((id, i) => {
      const f = this.figure(id, 1.3);
      const u = i - (ids.length - 1) / 2;
      f.root.position.set(u * wide, 0, 1.2 - Math.abs(u) * 0.22);
      f.root.rotation.y = -u * 0.07;
      f.tag(true, true, ids.length > 5 ? 0.8 : 1);
      const gun = this.stage.prop('wasserpistole', this.hex(id));
      gun.scale.setScalar(1.7);
      this.guns.set(id, gun);
      this.group.add(gun);
      this.drawn.set(id, 0);
    });
  }

  update(s: DuelState, fx: FairFx[], dt: number, time: number): void {
    if (s.round !== this.round) {
      this.round = s.round;
      for (const f of this.figures.values()) f.root.rotation.x = 0;
    }
    const tense = s.phase === 'warten' ? Math.min(1, s.pt / 3) : 0;
    this.zoom = damp(this.zoom, s.phase === 'warten' ? tense : s.phase === 'zieht' ? 1 : 0.2, 3, dt);
    this.minute.rotation.z = s.phase === 'warten' ? 0.5 * (1 - tense) : 0;
    const n = this.players.size;
    for (const p of s.p) {
      const f = this.figures.get(p.id)!;
      const gun = this.guns.get(p.id)!;
      const up = p.st === 'zieht' || p.st === 'sieger' || p.st === 'frueh' ? 1 : 0;
      const d = damp(this.drawn.get(p.id)!, up, 22, dt);
      this.drawn.set(p.id, d);
      const party = s.phase === 'zeigen' && s.pt > 0.7;
      if (p.st === 'sieger' && party) f.play('jubel');
      else f.play('stand');
      f.update(dt);
      if (p.st === 'bereit' && s.phase === 'warten') f.mouth(false);
      if (p.st === 'frueh') f.mouth(true);
      if (!(p.st === 'sieger' && party)) {
        // Hand am Halfter – die Finger zucken – und dann nach vorn.
        const twitch = Math.sin(time * 23 + p.id.length) * 0.05 * tense;
        f.arm('R', [-0.75 * (1 - d) - 0.05, -0.7 * (1 - d) + 0.02 + twitch, 0.1 + d], 1, [-0.2 * (1 - d), -0.6 * (1 - d) + twitch, 0.5 + d]);
        f.arm('L', [0.8, -0.75, 0.15], 0.8, [0.3, -0.7, 0.3]);
      }
      f.hand('R', gun.position);
      gun.rotation.set((1 - d) * 1.1, f.root.rotation.y, 0, 'YXZ');
      if (p.st === 'nass' && s.phase === 'zeigen') {
        f.root.rotation.x = damp(f.root.rotation.x, -0.12, 5, dt);
        if (Math.random() < dt * 9) this.stage.fx.burst({ x: f.root.position.x, y: 1.9, z: f.root.position.z + 0.3 }, ['#7fd0ee'], { n: 1, speed: 0.5, up: 0.2, size: 0.07, life: 0.7 });
      }
    }
    for (const e of fx) this.event(e, s);
    this.run += dt;
    this.chicken.visible = this.run < 1.5;
    this.chicken.position.set(-7 + this.run * 9.5, Math.abs(Math.sin(time * 16)) * 0.25, 3.2);
    this.chicken.rotation.y = Math.PI / 2;

    const go = s.phase === 'zieht';
    const text = go ? 'ZIEHT!' : s.sign ? FAKES[s.sign] : '';
    setText(this.sign, text);
    this.sign.className = `f-signal${text ? ' an' : ''}${go ? ' los' : ''}`;
    setText(this.info, s.round === s.rounds ? 'Letzte Runde – doppelte Punkte' : `Runde ${s.round} von ${s.rounds}`);
    this.score(s.p.map((p) => ({ id: p.id, text: s.phase === 'zeigen' ? (p.st === 'frueh' ? 'zu früh' : p.ms ? `${p.ms} ms` : 'verpennt') : String(p.pts), off: p.st === 'frueh' })));

    const narrow = Math.max(1, 1.5 / this.cam.aspect) * (n > 5 ? 1.12 : 1);
    this.cam.position.set(Math.sin(time * 0.2) * 0.25, 2.9 - this.zoom * 0.35, 1.2 + (12.6 - this.zoom * 1.5) * narrow);
    this.cam.lookAt(0, 1.75, 0);
  }

  private event(e: FairFx, s: DuelState): void {
    const { fx } = this.stage;
    if (e.k === 'huhn') this.run = 0;
    else if (e.k === 'zieht') this.stage.rumble(0.4);
    else if (e.k === 'frueh' && e.id) {
      const f = this.figures.get(e.id)!.root.position;
      fx.word('ZU FRÜH!', { x: f.x, y: 3, z: f.z }, '#ff6a4a', 0.055, 1.6);
    } else if (e.k === 'spritz') {
      const win = e.id ? this.figures.get(e.id)!.root.position : null;
      for (const p of s.p) {
        const f = this.figures.get(p.id)!;
        if (p.st !== 'nass') continue;
        f.play('treffer', 0.05);
        fx.burst({ x: f.root.position.x, y: 1.4, z: f.root.position.z + 0.5 }, ['#7fd0ee', '#c9eefa', '#4ab0d8'], { n: 26, speed: 3, up: 3, size: 0.1, life: 1 });
      }
      if (win) fx.word('PENG!', { x: win.x, y: 3, z: win.z }, '#ffb928', 0.085, 1.4);
    }
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}
