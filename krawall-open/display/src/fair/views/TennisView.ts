// Pfannen-Tennis: eine Kachel pro Platzhälfte. Ein Ring um den Ball zeigt, wann man schlagen muss.

import * as THREE from 'three';
import type { FairFx } from '@krawall/shared';
import { COURT, ZUTATEN } from '../games/tennis';
import type { TennisState, Zutat } from '../games/tennis';
import { bake, box, horizon, island, painted, ring } from '../stage/build';
import { bunting, cheer, crowd, placeTribune, tribune } from '../stage/crowd';
import { meadow } from '../stage/nature';
import type { Spot, Tile } from '../stage/Stage';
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
  private readonly gifts = new Map<Zutat, THREE.Object3D>();
  private readonly hoop = new THREE.Group();
  private readonly puddles: THREE.Mesh[] = [];

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood();
    this.stage.shadowArea(14);
    this.group.add(island(18, 20, '#86bd57', '#b9825a', 9, 8), horizon(this.stage, 60, -4));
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
    // Tribünen an beiden Seiten, Schiedsrichterstuhl, Bänke, Ballkörbe, Anzeigetafel
    const wood = new THREE.Group();
    const people: Spot[] = [];
    for (const q of [-1, 1]) {
      for (const z of [-5.4, 5.4]) people.push(...placeTribune(wood, tribune(8.6, 4, z + q * 3 + 20), q * (hw + 4.1), 0, z, (-q * Math.PI) / 2));
      for (const z of [-10.5, 0, 10.5]) wood.add(this.pole(q * (hw + 3.3), z));
      for (const z of [-10.5, 0]) wood.add(bunting(new THREE.Vector3(q * (hw + 3.3), 4.1, z), new THREE.Vector3(q * (hw + 3.3), 4.1, z + 10.5), 0.7));
      // Hecken hinter den Grundlinien, davor Werbebretter
      for (let i = 0; i < 5; i++) {
        const board = box(2.5, 0.7, 0.12, ['#2b78d8', '#ffb928', '#e5402f', '#3f9b3c', '#f2649b'][(i + (q > 0 ? 2 : 0)) % 5], -5.6 + i * 2.8, 0.42, q * 12.4);
        wood.add(board, box(2.62, 0.09, 0.18, '#fff6e4', -5.6 + i * 2.8, 0.8, q * 12.4), box(1.5, 0.12, 0.14, '#fff6e4', -5.6 + i * 2.8, 0.5, q * 12.39), box(0.9, 0.09, 0.14, '#fff6e4', -5.6 + i * 2.8, 0.31, q * 12.39));
      }
      const basket = painted(new THREE.CylinderGeometry(0.34, 0.26, 0.55, 14), '#c98a55');
      basket.position.set(q * (hw + 1.4), 0.28, q * 8.5);
      wood.add(basket);
      for (let i = 0; i < 7; i++) {
        const ball = painted(new THREE.SphereGeometry(0.11, 10, 8), '#fff0c4');
        ball.position.set(q * (hw + 1.4) + Math.cos(i * 1.05) * 0.16 * Math.min(1, i), 0.58 + (i ? 0 : 0.08), q * 8.5 + Math.sin(i * 1.05) * 0.16 * Math.min(1, i));
        wood.add(ball);
      }
    }
    // Schiedsrichterstuhl am Netz
    const sx = -(hw + 1.6);
    for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) wood.add(box(0.09, 1.7, 0.09, '#fff6e4', sx + x, 0.85, z));
    wood.add(box(0.8, 0.1, 0.8, '#e5402f', sx, 1.72, 0), box(0.1, 0.8, 0.8, '#e5402f', sx - 0.38, 2.1, 0));
    for (let i = 0; i < 4; i++) wood.add(box(0.07, 0.07, 0.62, '#fff6e4', sx + 0.33, 0.3 + i * 0.38, 0));
    people.push({ x: sx, y: 1.78, z: 0, r: Math.PI / 2, s: 1.25 });
    // Gestreifter Sandplatz: abgezogene Bahnen
    for (let i = 0; i < 9; i++) if (i % 2) wood.add(box(hw * 2 + 4.4, 0.004, 2.55, '#d18251', 0, 0.0165, -10.2 + i * 2.55));
    this.group.add(bake(wood), crowd(people));
    const far = (x: number, z: number) => Math.abs(x) > hw + 2.4 || Math.abs(z) > hl + 2.6;
    const inside = (x: number, z: number) => (x / 16) ** 2 + (z / 18) ** 2 < 1;
    this.group.add(meadow(2600, -15, -17, 15, 17, (x, z) => far(x, z) && inside(x, z) && !(Math.abs(x) > hw + 3.6 && Math.abs(x) < hw + 7 && Math.abs(z) < 10), '#79b246'));
    for (let i = 0; i < 5; i++) {
      const fan = this.stage.prop(['schaf', 'huhn', 'gans'][i % 3]);
      fan.position.set((i % 2 ? 1 : -1) * (hw + 2.9), 0, -1.6 + i * 0.8 + (i % 2) * 10);
      fan.rotation.y = i % 2 ? -Math.PI / 2 : Math.PI / 2;
      fan.scale.setScalar(1.25);
      this.fans.push(fan);
      this.group.add(fan);
    }
    this.group.add(
      this.stage.many('baum', [{ x: -11, z: -14.5, s: 1.5 }, { x: 12, z: -13.5, s: 1.7, r: 1 }, { x: -12, z: 13.4, s: 1.6, r: 2 }, { x: 11, z: 14.4, s: 1.5, r: 3 }, { x: -3.5, z: -17, s: 1.4, r: 2 }]),
      this.stage.many('baum_rosa', [{ x: -7.6, z: -15.8, s: 1.6 }, { x: 6.5, z: -16.2, s: 1.5, r: 1 }, { x: 7, z: 16, s: 1.5, r: 1 }, { x: -7, z: 16.2, s: 1.6, r: 4 }]),
      this.stage.many('busch', [...Array(14)].map((_, i) => ({ x: -9.6 + Math.floor(i / 2) * 3.1, z: i % 2 ? -13.7 : 13.7, r: i, s: 1.15 }))),
    );
    for (const p of s.p) {
      const f = this.figure(p.id, 1.28);
      f.tag();
      const pan = this.stage.prop('pfanne', this.hex(p.id));
      pan.scale.setScalar(1.25);
      this.pans.set(p.id, pan);
      this.group.add(pan);
    }
    // Zutaten schweben in einem Ring über dem Netz.
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.075, 10, 40), new THREE.MeshStandardMaterial({ color: '#ffd35a', emissive: '#ffb928', emissiveIntensity: 0.7, roughness: 0.4 }));
    hoop.userData.own = true;
    this.hoop.add(hoop);
    for (const k of Object.keys(ZUTATEN) as Zutat[]) {
      const o = zutat(k);
      this.gifts.set(k, o);
      this.hoop.add(o);
    }
    this.hoop.position.y = 1.95;
    this.group.add(this.hoop);
    for (let i = 0; i < 6; i++) {
      const q = painted(new THREE.CircleGeometry(1.35, 26), '#f0a51e', { shadow: false, finish: 'metall' });
      q.rotation.x = -Math.PI / 2;
      this.puddles.push(q);
      this.group.add(q);
    }
    const mine = new Set(s.p.filter((p) => this.local.includes(p.id)).map((p) => p.side));
    this.sides = mine.size === 0 ? [0] : [...mine].sort();
  }

  private pole(x: number, z: number): THREE.Mesh {
    const m = painted(new THREE.CylinderGeometry(0.06, 0.08, 4.1, 10), '#9a6542');
    m.position.set(x, 2.05, z);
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
      const mine = p.wait || (s.next === p.id && s.due < 0.9);
      pan.scale.setScalar(damp(pan.scale.x, p.huge > 0 ? 2.9 : 1.25, 9, dt));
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
    this.hoop.visible = s.gift !== null;
    if (s.gift) {
      this.hoop.position.set(s.gift.x, 1.95 + Math.sin(time * 2.4) * 0.12, 0);
      this.gifts.forEach((o, k) => {
        o.visible = k === s.gift!.k;
        o.rotation.y = time * 1.8;
      });
    }
    this.puddles.forEach((q, i) => {
      const d = s.puddles[i];
      q.visible = d !== undefined;
      if (d) {
        q.position.set(d.x, 0.045 + i * 0.002, d.z);
        q.scale.setScalar(Math.min(1, d.left) * (1 + Math.sin(i * 3) * 0.12));
      }
    });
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
      const narrow = Math.max(1, 1.32 / c.aspect) * (s.hw > 5 ? 1.12 : 1);
      const mates = s.p.filter((p) => p.side === side && p.on);
      const mid = mates.reduce((v, p) => v + p.x, 0) / (mates.length || 1);
      c.position.set(damp(c.position.x, mid * 0.62, 3, dt), 5.6 * narrow, q * (COURT.hl + 6.2 * narrow));
      c.lookAt(c.position.x * 0.72, 0.4, q * -1.5);
    });
    this.tileHud(this.sides.length).forEach((t, i) => {
      if (t.childElementCount === 0) {
        node('div', 'f-traenen', t);
        if (this.sides.length > 1) node('div', 'f-wer', t, s.p.filter((p) => p.side === this.sides[i]).map((p) => this.name(p.id)).join(' & '));
        node('div', 'f-schlag', t);
      }
      const team = s.p.filter((p) => p.side === this.sides[i] && p.on);
      t.querySelector('.f-traenen')!.classList.toggle('an', team.some((p) => p.onion > 0));
      const hit = t.querySelector('.f-schlag') as HTMLElement;
      const me = team.find((p) => p.id === s.next && this.local.includes(p.id));
      setText(hit, me ? (me.wait ? 'Gemerkt!' : Math.abs(s.due) < 0.2 ? 'JETZT!' : s.due < 1 ? 'Gleich …' : '') : '');
      hit.classList.toggle('jetzt', me !== undefined && !me.wait && Math.abs(s.due) < 0.2);
    });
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
    else if (e.k === 'schmetter') {
      fx.word('ZACK!', { ...at, y: at.y + 0.9 }, '#ffd35a', 0.08, 0.9);
      fx.burst(at, ['#ffd35a', '#ffffff'], { n: 22, speed: 6 });
      this.stage.rumble(0.45);
    } else if (e.k === 'zutat') {
      const k = (['chili', 'honig', 'riese', 'zwiebel'] as const)[e.v ?? 0];
      fx.word(ZUTATEN[k], { ...at, y: 3 }, '#ffd35a', 0.055, 1.3);
      fx.burst(at, k === 'chili' ? ['#e5402f', '#ff8a2a'] : k === 'zwiebel' ? ['#f3dbe8', '#c98ab8'] : ['#ffb928', '#ffe39a'], { n: 26, speed: 4 });
    } else if (e.k === 'punkt') {
      this.lastPoint = e.v ?? -1;
      cheer.value = 1;
      fx.burst({ x: 0, y: 2.5, z: e.v === 0 ? 6 : -6 }, ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c'], { n: 40, speed: 5, up: 5, g: 6, life: 1.6, spread: 3 });
    }
  }

  tiles(): Tile[] {
    return this.sides.map((side) => ({ cam: this.cams[side] }));
  }
}

/** Kleine Zutaten zum Hindurchspielen. */
function zutat(k: Zutat): THREE.Object3D {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0) => {
    const m = painted(geo, color);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  if (k === 'chili') {
    const path = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.1, 0.35, 0), new THREE.Vector3(0.08, 0.1, 0), new THREE.Vector3(0.06, -0.2, 0), new THREE.Vector3(-0.16, -0.45, 0)]);
    const geo = new THREE.TubeGeometry(path, 20, 0.15, 12);
    const pos = geo.getAttribute('position');
    // Zur Spitze hin dünner
    for (let i = 0; i < pos.count; i++) {
      const u = Math.floor(i / 13) / 20;
      const c = path.getPointAt(Math.min(1, u));
      const f = Math.sqrt(Math.max(0.02, 1 - u));
      pos.setXYZ(i, c.x + (pos.getX(i) - c.x) * f, c.y + (pos.getY(i) - c.y) * f, pos.getZ(i) * f);
    }
    geo.computeVertexNormals();
    add(geo, '#e02f22');
    add(new THREE.ConeGeometry(0.17, 0.14, 12), '#4b9a3a', -0.1, 0.4);
    add(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 8), '#3d7f31', -0.13, 0.52);
  } else if (k === 'honig') {
    add(new THREE.CylinderGeometry(0.33, 0.29, 0.5, 20), '#f2a51f', 0, -0.05);
    add(new THREE.CylinderGeometry(0.36, 0.36, 0.13, 20), '#c4552f', 0, 0.27);
    add(new THREE.CylinderGeometry(0.335, 0.31, 0.2, 20), '#fff3d2', 0, -0.06);
  } else if (k === 'riese') {
    add(new THREE.CylinderGeometry(0.36, 0.3, 0.12, 24), '#4a4450', 0, 0.12).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 10), '#e5402f', 0, -0.42);
    add(new THREE.BoxGeometry(0.12, 0.36, 0.08), '#ffd35a', 0, 0.12, 0.09);
    add(new THREE.BoxGeometry(0.36, 0.12, 0.08), '#ffd35a', 0, 0.12, 0.09);
  } else {
    const o = add(new THREE.SphereGeometry(0.36, 20, 14), '#c77fae', 0, -0.05);
    o.scale.y = 0.88;
    add(new THREE.ConeGeometry(0.13, 0.3, 12), '#e7c08f', 0, 0.36);
    add(new THREE.CylinderGeometry(0.1, 0.03, 0.08, 10), '#e7c08f', 0, -0.38);
  }
  return g;
}
