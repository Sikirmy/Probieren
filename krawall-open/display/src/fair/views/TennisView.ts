// Pfannen-Tennis: eine Kachel pro Platzhälfte. Ein Ring um den Ball zeigt, wann man schlagen muss.

import * as THREE from 'three';
import type { FairFx } from '@krawall/shared';
import { COURT } from '../games/tennis';
import type { TennisState } from '../games/tennis';
import { box, horizon, island, painted, ring } from '../stage/build';
import type { Tile } from '../stage/Stage';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

export class TennisView extends View<TennisState> {
  private readonly cams = [new THREE.PerspectiveCamera(46, 1, 0.1, 400), new THREE.PerspectiveCamera(46, 1, 0.1, 400)];
  private readonly ball: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshStandardMaterial>;
  private readonly shade = ring(0, 0.3, '#33232e', 0.45);
  private readonly spot = ring(0.42, 0.58, '#fff6e4', 0.9);
  private readonly timing = ring(0.92, 1.06, '#ffb928', 1);
  private readonly pans = new Map<string, THREE.Object3D>();
  private readonly trail: { x: number; y: number; z: number }[] = [];
  private sides: number[] = [0];
  private readonly points = node('div', 'f-stand', this.hud);
  private readonly banner = node('div', 'f-ruf', this.hud);
  private banned = 0;
  private built = false;
  private readonly fans: THREE.Object3D[] = [];
  private lastBall = new THREE.Vector3();
  private lit = false;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood();
    this.stage.shadowArea(14);
    this.group.add(island(17, 19, '#86bd57', '#b9825a', 9, 8), horizon(this.stage, 60, -4));
    this.ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.MeshStandardMaterial({ color: '#fff0c4', roughness: 0.75, emissive: '#ff5a1f', emissiveIntensity: 0 }));
    this.ball.castShadow = true;
    this.ball.userData.own = true;
    this.shade.position.y = 0.05;
    this.spot.position.y = 0.06;
    this.group.add(this.ball, this.shade, this.spot, this.timing);
    this.timing.rotation.set(0, 0, 0);
    this.timing.material.depthTest = false;
    this.timing.renderOrder = 12;
  }

  private build(s: TennisState): void {
    this.built = true;
    const { hw } = s;
    const hl = COURT.hl;
    this.group.add(box(hw * 2 + 4.4, 0.03, hl * 2 + 5, '#d98b5c', 0, 0.0, 0), box(hw * 2, 0.03, hl * 2, '#dd6f4b', 0, 0.018, 0));
    const line = (w: number, d: number, x: number, z: number) => this.group.add(box(w, 0.02, d, '#fff6e4', x, 0.036, z));
    for (const q of [-1, 1]) {
      line(0.1, hl * 2, q * hw, 0);
      line(hw * 2 + 0.1, 0.1, 0, q * hl);
      line(hw * 2, 0.08, 0, q * 4.6);
      const post = this.stage.prop('netzpfosten');
      post.position.set(q * (hw + 0.45), 0, 0);
      this.group.add(post);
    }
    line(0.08, 9.2, 0, 0);
    // Netz: echte Maschen als Linien.
    const w = hw + 0.42;
    const pts: number[] = [];
    for (let x = -w; x <= w + 0.01; x += 0.17) pts.push(x, 0.08, 0, x, 0.96, 0);
    for (let y = 0.08; y < 0.97; y += 0.145) pts.push(-w, y, 0, w, y, 0);
    const net = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), new THREE.LineBasicMaterial({ color: '#fff6e4', transparent: true, opacity: 0.75 }));
    net.userData.own = true;
    this.group.add(net, box(w * 2, 0.09, 0.05, '#fff6e4', 0, 0.98, 0));
    // Wimpelketten und Publikum
    const colors = ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c', '#f2649b'];
    for (const q of [-1, 1]) {
      const x = q * (hw + 3.4);
      for (const z of [-8, 0, 8]) this.group.add(this.pole(x, z));
      for (let i = 0; i < 26; i++) {
        const z = -8 + (i / 25) * 16;
        const sag = 2.9 - Math.sin(((z + 8) % 8) / 8 * Math.PI) * 0.45;
        const flag = painted(new THREE.ConeGeometry(0.17, 0.36, 3), colors[i % 5]);
        flag.position.set(x, sag, z);
        flag.rotation.x = Math.PI;
        flag.scale.z = 0.25;
        flag.rotation.y = Math.PI / 2;
        this.group.add(flag);
      }
      for (let i = 0; i < 7; i++) {
        const fan = this.stage.prop(['schaf', 'huhn', 'gans'][(i + (q > 0 ? 1 : 0)) % 3]);
        fan.position.set(q * (hw + 4.6 + (i % 2) * 0.9), 0, -6 + i * 2);
        fan.rotation.y = -q * Math.PI / 2;
        fan.scale.setScalar(1.25);
        this.fans.push(fan);
        this.group.add(fan);
      }
    }
    this.group.add(
      this.stage.many('baum', [{ x: -13, z: -9, s: 1.5 }, { x: 13, z: -11, s: 1.7, r: 1 }, { x: -13, z: 10, s: 1.6, r: 2 }, { x: 13, z: 9, s: 1.5, r: 3 }]),
      this.stage.many('baum_rosa', [{ x: -9, z: -15, s: 1.6 }, { x: 8, z: -15.5, s: 1.5, r: 1 }, { x: 9, z: 15.2, s: 1.5, r: 1 }, { x: -8, z: 15.4, s: 1.6, r: 4 }]),
      this.stage.many('busch', [...Array(12)].map((_, i) => ({ x: -11 + i * 2, z: i % 2 ? -13.4 : 13.4, r: i, s: 1.1 }))),
    );
    for (const p of s.p) {
      const f = this.figure(p.id, 1.28);
      f.tag();
      const pan = this.stage.prop('pfanne', this.hex(p.id));
      pan.scale.setScalar(1.25);
      this.pans.set(p.id, pan);
      this.group.add(pan);
    }
    const mine = new Set(s.p.filter((p) => this.local.includes(p.id)).map((p) => p.side));
    this.sides = mine.size === 0 ? [0] : [...mine].sort();
  }

  private pole(x: number, z: number): THREE.Mesh {
    const m = painted(new THREE.CylinderGeometry(0.06, 0.08, 3.1, 10), '#9a6542');
    m.position.set(x, 1.55, z);
    return m;
  }

  update(s: TennisState, fx: FairFx[], dt: number, time: number): void {
    if (!this.built) this.build(s);
    const b = s.ball;
    for (const p of s.p) {
      const f = this.figures.get(p.id)!;
      f.root.position.set(p.x, 0, p.z);
      f.root.rotation.y = p.a;
      const over = s.phase === 'punkt';
      const won = over && s.text !== '' && this.lastPoint === p.side;
      f.walk(p.v, over ? (won ? 'jubel' : 'stand') : !p.on ? 'winken' : 'stand');
      f.update(dt);
      const pan = this.pans.get(p.id)!;
      // Ausholen, durchziehen, zurück.
      const k = p.sw < 0.34 ? p.sw / 0.34 : 1;
      const mine = s.next === p.id && s.due < 0.9;
      const swing = p.sw < 0.34;
      const wind = swing ? 0 : mine ? 1 : 0.0;
      const a = swing ? -1.9 + k * 3.1 : wind ? -1.75 : -0.55;
      // a = Winkel um die Hochachse; 0 = nach vorn, negativ = rechts vom Spieler
      const dir: [number, number, number] = [Math.sin(a), swing ? 0.05 + Math.sin(k * Math.PI) * 0.25 : wind ? 0.15 : -0.55, Math.cos(a)];
      f.arm('R', dir, won || (!p.on && !over) ? 0 : 1);
      if (swing) f.mouth(true);
      f.hand('R', pan.position);
      const aim = new THREE.Vector3(...dir).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.a).normalize();
      if (!swing && !wind) aim.set(aim.x, 0.5, aim.z).normalize();
      pan.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), aim);
    }

    const r = b.big ? 0.38 : 0.19;
    this.ball.scale.setScalar(damp(this.ball.scale.x, r, 14, dt));
    this.ball.position.set(b.x, b.y, b.z);
    this.ball.rotation.x += dt * 9;
    this.ball.rotation.z += dt * 5;
    this.ball.material.emissiveIntensity = b.hot ? 1.1 : 0;
    this.ball.material.color.set(b.hot ? '#ff9a4a' : b.spin ? '#b7e0ff' : '#fff0c4');
    this.shade.position.set(b.x, 0.055, b.z);
    this.shade.scale.setScalar(r * 3.4 * Math.max(0.4, 1 - b.y * 0.12));
    if (b.hot || b.big || b.spin) {
      if (Math.random() < dt * 45) this.stage.fx.burst(b, b.hot ? ['#ff7a2a', '#ffb928'] : b.spin ? ['#b7e0ff'] : ['#fff0c4'], { n: 1, speed: 0.4, up: 0.4, g: 0, size: r * 0.6, life: 0.4 });
    } else if (this.lastBall.distanceTo(this.ball.position) > 0.05 && Math.random() < dt * 30) {
      this.stage.fx.burst(b, ['#fff6e4'], { n: 1, speed: 0.1, up: 0, g: 0, size: 0.08, life: 0.3 });
    }
    this.lastBall.copy(this.ball.position);

    this.spot.visible = s.land !== null;
    if (s.land) this.spot.position.set(s.land.x, 0.06, s.land.z);
    // Der Taktring schrumpft auf den Ball: Deckt er sich mit ihm, ist der Moment da.
    const closing = s.phase === 'spiel' && s.next !== null && s.due < 1 && s.due > -0.3;
    this.timing.visible = closing;
    if (closing) {
      this.timing.position.copy(this.ball.position);
      this.timing.scale.setScalar(0.42 + Math.max(0, s.due) * 2.6);
      const now = Math.abs(s.due) < 0.16;
      if (now !== this.lit) this.timing.material.color.set(now ? '#6fdc4b' : '#ffb928');
      this.lit = now;
      const near = this.players.get(s.next!) && s.p.find((p) => p.id === s.next)!.side;
      this.timing.quaternion.copy(this.cams[near ? 1 : 0].quaternion);
    }
    for (const e of fx) this.event(e);
    this.fans.forEach((q, i) => (q.position.y = Math.abs(Math.sin(time * 5 + i)) * (s.phase === 'punkt' ? 0.4 : 0.06)));

    setText(this.points, `${s.score[0]} : ${s.score[1]}`);
    this.points.style.setProperty('--a', this.hex(s.p.find((p) => p.side === 0)?.id));
    this.points.style.setProperty('--b', this.hex(s.p.find((p) => p.side === 1)?.id));
    const { text } = s;
    this.banned -= dt;
    if (text && text !== this.banner.textContent) {
      setText(this.banner, text);
      this.banned = s.phase === 'punkt' ? 2 : 0.9;
    }
    if (!text) setText(this.banner, '');
    this.banner.classList.toggle('an', this.banned > 0 && text !== '');

    this.cams.forEach((c, side) => {
      const q = side === 0 ? 1 : -1;
      const narrow = Math.max(1, 1.25 / c.aspect);
      const mates = s.p.filter((p) => p.side === side && p.on);
      const mid = mates.reduce((v, p) => v + p.x, 0) / (mates.length || 1);
      c.position.set(damp(c.position.x, mid * 0.35, 2.5, dt), 5.6 * narrow, q * (COURT.hl + 6.2 * narrow));
      c.lookAt(c.position.x * 0.6, 0.4, q * -1.5);
    });
    if (this.sides.length > 1) {
      this.tileHud(2).forEach((t, i) => {
        if (t.childElementCount === 0) node('div', 'f-wer', t, s.p.filter((p) => p.side === this.sides[i]).map((p) => this.name(p.id)).join(' & '));
      });
    }
  }

  private lastPoint = -1;

  private event(e: FairFx): void {
    const at = { x: e.x ?? 0, y: e.y ?? 0, z: e.z ?? 0 };
    const { fx } = this.stage;
    if (e.k === 'pfanne') fx.word('PLONK!', { ...at, y: at.y + 0.7 }, '#ffffff', 0.05, 0.6);
    else if (e.k === 'perfekt') {
      fx.word('PERFEKT!', { ...at, y: at.y + 0.8 }, '#6fdc4b', 0.062, 0.8);
      fx.burst(at, ['#6fdc4b', '#fff6e4'], { n: 12, speed: 3 });
    } else if (e.k === 'feuer') {
      fx.word('FEUERBALL!', { ...at, y: at.y + 0.9 }, '#ff8a2a', 0.08, 1);
      fx.burst(at, ['#ff7a2a', '#ffb928', '#e5402f'], { n: 30, speed: 5 });
      this.stage.rumble(0.5);
    } else if (e.k === 'tock') fx.puff({ ...at, y: 0.1 }, 4, 0.14, '#f3c49a');
    else if (e.k === 'luft') fx.word('Husch …', { ...at, y: 2.1 }, '#d8ecf2', 0.045, 0.7);
    else if (e.k === 'punkt') {
      this.lastPoint = e.v ?? -1;
      fx.burst({ x: 0, y: 2.5, z: e.v === 0 ? 6 : -6 }, ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c'], { n: 40, speed: 5, up: 5, g: 6, life: 1.6, spread: 3 });
    }
  }

  tiles(): Tile[] {
    return this.sides.map((side) => ({ cam: this.cams[side] }));
  }
}
