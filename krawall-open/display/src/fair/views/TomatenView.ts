// Tomatenschlacht: Marktplatz, eine Kachel pro Person vor diesem Bildschirm, Kamera über der Schulter.

import * as THREE from 'three';
import type { FairFx, PlayerId } from '@krawall/shared';
import { AMMO, BLOCKS, MARKET, STAND_HP, shoulderCam } from '../games/tomaten';
import type { ShooterPlayer, ShooterState } from '../games/tomaten';
import { bake, horizon, house, island, painted, tint } from '../stage/build';
import type { Tile } from '../stage/Stage';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const TEAMS = ['#e5402f', '#2b78d8'];
const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
const SPLAT = 'M50 8c9 0 9 14 17 14 7 0 13-9 19-3s-3 12-1 19 12 6 12 14-13 6-15 14 9 13 3 19-13-3-20 0-4 13-13 13-7-12-14-14-14 9-20 2 6-12 3-19S5 58 5 49s13-5 16-12-8-13-2-19 12 5 18 2 4-12 13-12z';

interface TileParts {
  id: PlayerId;
  hp: HTMLElement;
  ammo: HTMLElement;
  note: HTMLElement;
  cross: HTMLElement;
  mess: HTMLElement;
  melon: HTMLElement;
  hurt: number;
}

export class TomatenView extends View<ShooterState> {
  private readonly cams = new Map<PlayerId, THREE.PerspectiveCamera>();
  private readonly guns = new Map<PlayerId, THREE.Object3D>();
  private readonly shots: THREE.Object3D[] = [];
  private readonly melons: THREE.Object3D[] = [];
  private readonly pickup: THREE.Object3D;
  private readonly stands: { obj: THREE.Object3D; i: number; hp: number; tip: number }[] = [];
  private seats: PlayerId[] = [];
  private parts: TileParts[] = [];
  private readonly score2 = node('div', 'f-stand', this.hud);
  private readonly clock = node('div', 'f-uhr', this.hud);
  private built = false;
  private readonly recoil = new Map<PlayerId, number>();

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ low: '#ffe0b0' });
    this.stage.shadowArea(19);
    this.group.add(island(25, 21, '#8fc25a', '#b9825a', 10, 12), horizon(this.stage, 70, -4));

    // Pflaster mit hellen Bahnen
    const ground = new THREE.PlaneGeometry(MARKET.w * 2 + 1, MARKET.d * 2 + 1, 58, 46).toNonIndexed();
    ground.rotateX(-Math.PI / 2);
    const pos = ground.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const tones = ['#e8c999', '#dfbb87', '#edd3a9', '#e3c18f'];
    for (let i = 0; i < pos.count; i += 6) {
      const x = Math.round((pos.getX(i) + 20) * 2);
      const z = Math.round((pos.getZ(i) + 20) * 2);
      const r = Math.hypot(pos.getX(i) + 0.25, pos.getZ(i) + 0.25);
      c.set(r > 3 && r < 3.6 ? '#c9744d' : tones[(x * 7 + z * 13 + ((x * z) % 5)) % 4]);
      for (let k = 0; k < 6; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
    }
    ground.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const floor = painted(ground, '#ffffff');
    ground.setAttribute('color', new THREE.BufferAttribute(col, 3));
    floor.position.y = 0.015;
    floor.castShadow = false;
    this.group.add(floor);

    // Häuser rund um den Markt
    const walls = ['#fbe9c6', '#f6cf8f', '#f3b8a0', '#cfe3cf', '#f8dca8'];
    const roofs = ['#c9573a', '#b5492f', '#d3694a'];
    const fixed = new THREE.Group();
    let n = 0;
    const row = (x: number, z: number, r: number, w: number) => {
      const h = house(w, 4 + (n % 3) * 0.7, 3.6, walls[n % 5], roofs[n % 3]);
      n++;
      h.position.set(x, 0, z);
      h.rotation.y = r;
      fixed.add(h);
    };
    for (const x of [-11.4, -6.6, -1.6, 3.4, 8.2, 12.6]) row(x, -MARKET.d - 2.6, 0, 4.6);
    for (const x of [-12.4, -7.8, -3, 1.8, 6.8, 11.6]) row(x, MARKET.d + 2.6, Math.PI, 4.6);
    for (const z of [-7.6, -2.6, 2.4, 7.4]) {
      row(-MARKET.w - 2.6, z, Math.PI / 2, 4.7);
      row(MARKET.w + 2.6, z, -Math.PI / 2, 4.7);
    }
    this.group.add(this.stage.many('busch', [[-13.6, -10.6], [13.6, 10.6], [13.6, -10.6], [-13.6, 10.6]].map(([x, z], i) => ({ x, z, r: i, s: 1.1 }))));

    const kisten: { x: number; y: number; z: number; r: number; s: number }[] = [];
    const faesser: { x: number; z: number }[] = [];
    BLOCKS.forEach((b, i) => {
      if (b.k === 'kiste') kisten.push({ x: b.x, y: b.y ?? 0, z: b.z, r: ((i * 7) % 5) * 0.03, s: 1 });
      else if (b.k === 'fass') faesser.push({ x: b.x, z: b.z });
      else if (b.k === 'brunnen') {
        const p = this.stage.prop('brunnen');
        this.group.add(p);
      } else {
        const p = this.stage.prop('marktstand', ['#e5402f', '#2b78d8', '#3f9b3c', '#f7a90f'][i % 4]);
        p.position.set(b.x, 0, b.z);
        p.rotation.y = (b.r * Math.PI) / 2;
        this.stands.push({ obj: p, i, hp: STAND_HP, tip: 0 });
        this.group.add(p);
      }
    });
    this.group.add(this.stage.many('holzkiste', kisten), this.stage.many('fass', faesser));

    this.pickup = this.stage.prop('melone');
    this.pickup.scale.setScalar(1.3);
    this.group.add(this.pickup);
    const colors = ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c', '#f2649b'];
    const flag = new THREE.ConeGeometry(0.2, 0.42, 3);
    flag.scale(1, 1, 0.2);
    flag.rotateX(Math.PI);
    for (const [x0, z0, x1, z1] of [[-13, -9, 13, 9], [-13, 9, 13, -9]]) {
      for (let i = 1; i < 34; i++) {
        const t = i / 34;
        const f = flag.clone();
        tint(f, () => colors[i % 5]);
        const m = painted(f, colors[i % 5], { shadow: false });
        m.position.set(x0 + (x1 - x0) * t, 6.6 - Math.sin(t * Math.PI) * 1.6, z0 + (z1 - z0) * t);
        m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
        fixed.add(m);
      }
    }
    this.group.add(bake(fixed));
  }

  private build(s: ShooterState): void {
    this.built = true;
    for (const p of s.p) {
      const f = this.figure(p.id, 1.12);
      f.tag(true, false, 0.95);
      const gun = this.stage.prop('kanone', s.duo ? TEAMS[p.team] : this.hex(p.id));
      gun.scale.setScalar(1.25);
      this.guns.set(p.id, gun);
      this.group.add(gun);
      if (s.duo) {
        const band = painted(new THREE.TorusGeometry(0.46, 0.05, 8, 28), TEAMS[p.team]);
        band.rotation.x = Math.PI / 2;
        band.position.y = 0.05;
        f.root.add(band);
      }
    }
    this.seats = this.owners(s.p[0].id);
    for (const id of this.seats) this.cams.set(id, new THREE.PerspectiveCamera(62, 1, 0.08, 400));
    this.parts = this.tileHud(Math.max(this.seats.length, this.seats.length === 3 ? 4 : 1)).map((t, i): TileParts | null => {
      const id = this.seats[i];
      if (!id) return null;
      t.style.setProperty('--c', this.hex(id));
      if (this.seats.length > 1) node('div', 'f-wer', t, this.name(id));
      const cross = node('div', 'f-kreuz', t);
      const mess = node('div', 'f-matsch', t);
      mess.innerHTML = [0, 1, 2].map((k) => `<svg viewBox="0 0 100 100" style="--k:${k}"><path d="${SPLAT}"/></svg>`).join('');
      const low = node('div', 'f-unten', t);
      return { id, cross, mess, hp: node('div', 'f-herzen', low), ammo: node('div', 'f-ammo', low), melon: node('div', 'f-item', low), note: node('div', 'f-ruf klein', t), hurt: 0 };
    }).filter((q): q is TileParts => q !== null);
  }

  update(s: ShooterState, fx: FairFx[], dt: number, time: number): void {
    if (!this.built) this.build(s);
    for (const p of s.p) this.person(p, dt);
    for (const st of this.stands) {
      const hp = s.stands[st.i];
      if (hp < st.hp && hp > 0) st.tip = 0.09;
      st.hp = hp;
      if (hp <= 0) {
        // Zusammengeklappt: flach und schief.
        st.obj.scale.y = damp(st.obj.scale.y, 0.16, 7, dt);
        st.obj.rotation.z = damp(st.obj.rotation.z, 0.12, 7, dt);
      } else {
        st.tip *= Math.exp(-6 * dt);
        st.obj.scale.y = 1;
        st.obj.rotation.z = Math.sin(time * 50) * st.tip * 0.5;
      }
    }
    // Geschosse
    const normal = s.shots.filter((q) => !q.big);
    const big = s.shots.filter((q) => q.big);
    this.place(this.shots, normal, 'tomate', 1.25, time);
    this.place(this.melons, big, 'melone', 1.1, time);
    this.pickup.visible = s.melon !== null;
    if (s.melon) {
      this.pickup.position.set(s.melon.x, 0.8 + Math.sin(time * 3) * 0.12, s.melon.z);
      this.pickup.rotation.y = time * 1.6;
      if (Math.random() < dt * 8) this.stage.fx.burst(this.pickup.position, ['#ffe36b'], { n: 1, speed: 0.8, up: 1.2, g: 0, size: 0.05 });
    }
    for (const e of fx) this.event(e);

    if (s.duo) {
      setText(this.score2, `${s.score[0]} : ${s.score[1]}`);
      this.score2.style.setProperty('--a', TEAMS[0]);
      this.score2.style.setProperty('--b', TEAMS[1]);
    } else {
      this.score2.hidden = true;
      this.score(s.p.map((p) => ({ id: p.id, text: String(s.score[p.team]) })));
    }
    setText(this.clock, `${Math.floor(Math.ceil(s.left) / 60)}:${String(Math.ceil(s.left) % 60).padStart(2, '0')}`);
    this.clock.classList.toggle('eng', s.left < 11);

    for (const t of this.parts) {
      const p = s.p.find((q) => q.id === t.id)!;
      const cam = this.cams.get(t.id)!;
      if (p.dead > 0) {
        // Von oben auf den eigenen Matsch schauen.
        cam.position.lerp(new THREE.Vector3(clamp(p.x + Math.sin(time * 0.4) * 2.4, MARKET.w), 4.6, clamp(p.z + Math.cos(time * 0.4) * 2.4, MARKET.d)), 1 - Math.exp(-3 * dt));
        cam.lookAt(p.x, 0.3, p.z);
      } else {
        const c = shoulderCam(p);
        cam.position.set(c.x, c.y, c.z);
        cam.lookAt(c.x + c.dx, c.y + c.dy, c.z + c.dz);
      }
      t.cross.hidden = p.dead > 0;
      t.cross.classList.toggle('laden', p.rl > 0);
      t.hurt = p.dead > 0 ? 1 : Math.max(0, t.hurt - dt * 0.45);
      t.mess.style.opacity = String(Math.min(1, t.hurt * 1.4));
      const hp = '●'.repeat(p.hp) + '○'.repeat(3 - p.hp);
      setText(t.hp, hp);
      setText(t.ammo, p.rl > 0 ? 'lädt nach …' : '▮'.repeat(p.ammo) + '▯'.repeat(AMMO - p.ammo));
      setText(t.melon, p.melon ? 'Melone geladen!' : '');
      setText(t.note, p.dead > 0 ? `Salat! Zurück in ${Math.ceil(p.dead)}` : '');
      t.note.classList.toggle('an', p.dead > 0);
    }
  }

  private place(pool: THREE.Object3D[], list: ShooterState['shots'], model: string, size: number, time: number): void {
    while (pool.length < list.length) {
      const o = this.stage.prop(model);
      o.scale.setScalar(size);
      pool.push(o);
      this.group.add(o);
    }
    pool.forEach((o, i) => {
      const q = list[i];
      o.visible = q !== undefined;
      if (!q) return;
      o.position.set(q.x, q.y, q.z);
      o.rotation.set(time * 9 + i, time * 7, 0);
    });
  }

  private person(p: ShooterPlayer, dt: number): void {
    const f = this.figures.get(p.id)!;
    const gun = this.guns.get(p.id)!;
    const r = Math.max(0, (this.recoil.get(p.id) ?? 0) - dt * 6);
    this.recoil.set(p.id, r);
    f.root.position.set(p.x, p.y, p.z);
    if (p.dead > 0) {
      f.root.rotation.set(-Math.min(1.45, (2.8 - p.dead) * 5), p.a, 0, 'YXZ');
      f.play('stand');
      f.update(dt * 0.2);
      f.mouth(true);
      gun.visible = false;
      return;
    }
    gun.visible = true;
    f.root.rotation.set(0, p.a, 0, 'YXZ');
    // Frisch zurück: blinken.
    f.body.visible = p.safe <= 0 || Math.floor(performance.now() / 90) % 3 > 0;
    if (p.y > 0.05 && p.v < 0.4) f.play('stand');
    else f.walk(p.v);
    f.update(dt);
    f.mouth(p.hit > 0);
    const up = Math.sin(p.pit);
    const fwd = Math.cos(p.pit);
    const low = p.rl > 0 ? -0.9 : 0;
    f.arm('R', [-0.12, up - 0.12 + low + r * 0.3, fwd]);
    f.arm('L', [0.1, up - 0.2 + low, fwd], 1, [-0.5, up - 0.1 + low, fwd]);
    f.hand('R', gun.position);
    gun.rotation.set(-p.pit - low * 0.5 - r * 0.4, p.a, 0, 'YXZ');
  }

  private event(e: FairFx): void {
    const at = { x: e.x ?? 0, y: e.y ?? 0, z: e.z ?? 0 };
    const { fx } = this.stage;
    const red = ['#d9341f', '#f0583a', '#ffd27a'];
    switch (e.k) {
      case 'plopp':
      case 'melone':
        if (e.id) this.recoil.set(e.id, 1);
        break;
      case 'platsch':
        fx.burst(at, red, { n: 9, speed: 2.6, up: 1.8, size: 0.07 });
        fx.blob({ ...at, y: Math.max(at.y, 0.03) }, '#d9341f', e.id ? 0.16 : 0.26, e.id ? 1.2 : 12);
        if (e.id) {
          const t = this.parts.find((q) => q.id === e.id);
          if (t) t.hurt = Math.min(1, t.hurt + 0.45);
        }
        break;
      case 'platzt':
        fx.burst(at, ['#e8425a', '#3f9b3c', '#ffd0d6'], { n: 46, speed: 6, up: 4, size: 0.16, life: 1.2 });
        fx.word('MELONE!', { ...at, y: at.y + 1.4 }, '#ff8a9c', 0.08);
        for (let i = 0; i < 9; i++) fx.blob({ x: at.x + (Math.random() - 0.5) * 4, y: 0.03, z: at.z + (Math.random() - 0.5) * 4 }, '#e8425a', 0.5);
        this.stage.rumble(0.7);
        break;
      case 'ko':
        fx.word('MATSCH!', { ...at, y: 2 }, '#ff6a4a', 0.075, 1.1);
        fx.burst({ ...at, y: 1 }, red, { n: 34, speed: 4, up: 4, size: 0.13, life: 1.1 });
        for (let i = 0; i < 6; i++) fx.blob({ x: at.x + (Math.random() - 0.5) * 1.8, y: 0.03, z: at.z + (Math.random() - 0.5) * 1.8 }, '#d9341f', 0.45);
        break;
      case 'krach':
        fx.word('KRACH!', { ...at, y: 2.4 }, '#ffb928', 0.08);
        fx.burst(at, ['#b9825a', '#8a5a3c', '#fff6e4'], { n: 30, speed: 4, up: 4, size: 0.14, life: 1.2 });
        this.stage.rumble(0.45);
        break;
      case 'nimm':
        fx.word('Melone!', { ...at, y: 2.2 }, '#8fe07a', 0.055);
        break;
    }
  }

  tiles(): Tile[] {
    const out: Tile[] = this.seats.map((id) => ({ cam: this.cams.get(id)!, id }));
    // Zu dritt zeigt die vierte Kachel den Markt von oben.
    if (out.length === 3) {
      this.over.position.set(0, 25, 13);
      this.over.lookAt(0, 0, 0);
      out.push({ cam: this.over });
    }
    return out;
  }

  private readonly over = new THREE.PerspectiveCamera(46, 1, 0.1, 400);
}
