// Tomaten-Kommando: Ich-Sicht mit Waffe in der Hand, eine Kachel pro Person vor diesem Bildschirm.

import * as THREE from 'three';
import type { FairFx, PersonId, PlayerId } from '@krawall/shared';
import { ABILITIES, DASHES, SITES, WEAPONS, eyeOf } from '../games/tomaten';
import type { ArenaState, Fighter } from '../games/tomaten';
import { bake, box, painted } from '../stage/build';
import { cooker, gun, market } from '../stage/market';
import type { Gun } from '../stage/market';
import type { Tile } from '../stage/Stage';
import { View, chip, damp, node, setText } from './View';
import type { ViewInit } from './View';

export const TEAMS = ['#e5402f', '#2b78d8'];
const SKIN: Record<PersonId, string> = { lotte: '#f7c9a4', bruno: '#eab48a', kofi: '#7d4b32', gerda: '#f3c7a8' };
const SPLAT = 'M50 8c9 0 9 14 17 14 7 0 13-9 19-3s-3 12-1 19 12 6 12 14-13 6-15 14 9 13 3 19-13-3-20 0-4 13-13 13-7-12-14-14-14 9-20 2 6-12 3-19S5 58 5 49s13-5 16-12-8-13-2-19 12 5 18 2 4-12 13-12z';
const WEAPON_SVG = ['<path d="M3 21L11 13M14 3a7 7 0 1 0 .01 0z"/>', '<path d="M2 11h13v4H9l-1 5H5l1-5H2zM15 12h7v2h-7zM8 11l-2-6h9l-2 6z"/>', '<path d="M2 12h20v2.500H9L7 19H4l1-4.500H2zM8 7h8v3H8z"/>'];

interface Hand {
  root: THREE.Group;
  guns: { g: Gun; root: THREE.Group }[];
  kick: number;
  swap: number;
  shown: number;
  swing: number;
  bob: number;
}

interface Seat {
  id: PlayerId;
  cam: THREE.PerspectiveCamera;
  hand: Hand;
  y: number;
  roll: number;
  dip: number;
  hurt: number;
  mark: number;
  el: Record<'cross' | 'mark' | 'mess' | 'scope' | 'hp' | 'hpText' | 'dash' | 'ab' | 'abText' | 'gun' | 'ammo' | 'act' | 'actText' | 'note' | 'fog' | 'speed', HTMLElement>;
}

interface Shot {
  o: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  len: number;
  splat: boolean;
}

const V = new THREE.Vector3();

export class TomatenView extends View<ArenaState> {
  private seats: Seat[] = [];
  private readonly guns = new Map<PlayerId, { root: THREE.Group; g: Gun[]; kick: number }>();
  private readonly marks = new Map<PlayerId, THREE.Mesh>();
  private readonly shots: Shot[] = [];
  private readonly beams: { m: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>; left: number }[] = [];
  private readonly pot = cooker();
  private readonly smoke = new Map<number, THREE.Group>();
  private readonly walls = new Map<number, THREE.Object3D>();
  private readonly tea = new Map<number, THREE.Object3D>();
  private readonly score2 = node('div', 'f-stand', this.hud);
  private readonly clock = node('div', 'f-uhr', this.hud);
  private readonly feed = node('div', 'ks-feed', this.hud);
  private state: ArenaState | null = null;
  private lastPhase = '';
  private readonly puffMat = new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 1, emissive: '#fff0dc', emissiveIntensity: 0.25 });

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ sunFrom: [-9, 15, 8], sunPower: 4, low: '#ffe3b8', fog: ['#f3dcb6', 60, 220] });
    this.stage.shadowArea(29);
    this.group.add(market(this.stage), this.pot.root);
    this.pot.root.visible = false;
    for (const q of SITES) this.group.add(this.letter(q.name, q.x, q.z));
  }

  /** Grosser Buchstabe über der Kochstelle, durch Wände sichtbar. */
  private letter(text: string, x: number, z: number): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffb928';
    g.strokeStyle = '#33232e';
    g.lineWidth = 7;
    g.beginPath();
    g.roundRect(8, 8, 80, 80, 22);
    g.fill();
    g.stroke();
    g.font = '58px Chango, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#33232e';
    g.fillText(text, 48, 52);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.85, fog: false, toneMapped: false }));
    s.scale.setScalar(0.055);
    s.position.set(x, 3.6, z);
    s.renderOrder = 15;
    return s;
  }

  private build(s: ArenaState): void {
    for (const p of s.p) {
      const f = this.figure(p.id, 1.12);
      f.tag(true, true, 0.8);
      const root = new THREE.Group();
      const list = [0, 1, 2].map((k) => gun(this.stage, k, TEAMS[p.team]));
      list.forEach((g) => root.add(g.root));
      this.guns.set(p.id, { root, g: list, kick: 0 });
      this.group.add(root);
      // Halstuch und Pfeil in der Teamfarbe
      const scarf = painted(new THREE.TorusGeometry(0.235, 0.075, 8, 22).rotateX(Math.PI / 2).scale(1, 0.8, 0.9), TEAMS[p.team], { finish: 'stoff' });
      scarf.position.y = 0.86 * 1.12;
      f.root.add(scarf);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.24, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: TEAMS[p.team], toneMapped: false }));
      arrow.position.y = 2.18;
      arrow.userData.own = true;
      f.root.add(arrow);
      this.marks.set(p.id, arrow);
    }
    const ids = this.owners(s.p[0].id);
    const nodes = this.tileHud(ids.length === 3 ? 4 : ids.length);
    this.seats = ids.map((id, i) => {
      const t = nodes[i];
      const me = s.p.find((p) => p.id === id)!;
      t.style.setProperty('--c', this.hex(id));
      t.style.setProperty('--t', TEAMS[me.team]);
      const speed = node('div', 'f-tempo', t);
      const fog = node('div', 'ks-nebel', t);
      const scope = node('div', 'ks-rohr', t);
      const mess = node('div', 'f-matsch', t);
      mess.innerHTML = [0, 1, 2].map((k) => `<svg viewBox="0 0 100 100" style="--k:${k}"><path d="${SPLAT}"/></svg>`).join('');
      if (ids.length > 1) node('div', 'f-wer', t, this.name(id));
      const cross = node('div', 'ks-kreuz', t);
      cross.innerHTML = '<i></i><i></i><i></i><i></i><b></b>';
      const mark = node('div', 'ks-treffer', t);
      mark.innerHTML = '<svg viewBox="0 0 24 24"><path d="M2 2l6 6M22 2l-6 6M2 22l6-6M22 22l-6-6"/></svg>';
      const low = node('div', 'ks-links', t);
      const bar = node('div', 'ks-leben', low);
      const hp = node('i', '', bar);
      const hpText = node('b', '', bar);
      const row = node('div', 'ks-reihe', low);
      const dash = node('div', 'ks-dash', row);
      for (let k = 0; k < DASHES; k++) node('i', '', dash);
      const ab = node('div', 'ks-koennen', row);
      const abText = node('span', '', ab, ABILITIES[this.players.get(id)!.person].name);
      const right = node('div', 'ks-rechts', t);
      const g = node('div', 'ks-waffen', right);
      g.innerHTML = WEAPON_SVG.map((d) => `<svg viewBox="0 0 24 24">${d}</svg>`).join('');
      const ammo = node('b', '', right);
      const act = node('div', 'ks-tat', t);
      const actText = node('span', '', act);
      const note = node('div', 'f-ruf klein', t);
      return { id, cam: new THREE.PerspectiveCamera(70, 1, 0.03, 500), hand: this.makeHand(id, TEAMS[me.team]), y: 1.42, roll: 0, dip: 0, hurt: 0, mark: 0, el: { cross, mark, mess, scope, hp, hpText, dash, ab, abText, gun: g, ammo, act, actText, note, fog, speed } };
    });
  }

  /** Waffe und Hände vor der Kamera. Klein und nah, damit nichts in Wänden steckt. */
  private makeHand(id: PlayerId, color: string): Hand {
    const root = new THREE.Group();
    root.visible = false;
    this.group.add(root);
    const skin = SKIN[this.players.get(id)!.person];
    const sleeve = this.hex(id);
    const guns = [0, 1, 2].map((k) => {
      const g = gun(this.stage, k, color);
      const hold = new THREE.Group();
      hold.add(g.root);
      const arms = new THREE.Group();
      const arm = (from: [number, number, number], to: [number, number, number]) => {
        const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
        const fist = painted(new THREE.SphereGeometry(0.075, 14, 10).scale(1, 0.92, 1.12), skin, { finish: 'haut' });
        fist.position.copy(a);
        const thumb = painted(new THREE.CapsuleGeometry(0.024, 0.05, 3, 8), skin, { finish: 'haut' });
        thumb.position.set(a.x + (a.x > b.x ? 0.05 : -0.05), a.y + 0.045, a.z);
        thumb.rotation.x = 1.2;
        const l = a.distanceTo(b);
        const s = painted(new THREE.CylinderGeometry(0.075, 0.13, l, 14), sleeve, { finish: 'stoff' });
        s.position.copy(a).lerp(b, 0.58);
        s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.clone().sub(b).normalize());
        const cuff = painted(new THREE.TorusGeometry(0.082, 0.02, 8, 16).rotateX(Math.PI / 2), '#fff0d2', { finish: 'stoff' });
        cuff.position.copy(a).lerp(b, 0.12);
        cuff.quaternion.copy(s.quaternion);
        arms.add(fist, thumb, s, cuff);
      };
      if (k === 0) arm([0, 0, 0], [-0.12, -0.4, -0.55]);
      else {
        arm([0, -0.12, 0], [-0.16, -0.42, -0.6]);
        arm([0.01, -0.05, k === 1 ? 0.36 : 0.44], [0.42, -0.5, -0.35]);
      }
      hold.add(bake(arms));
      hold.traverse((o) => (o.castShadow = false));
      // Die Modelle zeigen nach +z, die Kamera schaut nach -z.
      hold.rotation.y = Math.PI;
      const pose = new THREE.Group();
      pose.add(hold);
      root.add(pose);
      return { g, root: pose };
    });
    return { root, guns, kick: 0, swap: 0, shown: 1, swing: 0, bob: 0 };
  }

  update(s: ArenaState, fx: FairFx[], dt: number, time: number): void {
    this.state = s;
    if (this.seats.length === 0) this.build(s);
    for (const p of s.p) this.person(p, s, dt, time);
    this.things(s, dt, time);
    for (const e of fx) this.event(e, s);
    this.fly(dt);
    setText(this.score2, `${s.score[0]} : ${s.score[1]}`);
    this.score2.style.setProperty('--a', TEAMS[0]);
    this.score2.style.setProperty('--b', TEAMS[1]);
    const left = Math.ceil(s.phase === 'bereit' ? 65 : s.left);
    setText(this.clock, s.phase === 'kocht' ? `Topf ${left}` : s.phase === 'aus' ? '' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
    this.clock.classList.toggle('eng', s.phase === 'kocht' || (s.phase === 'lauf' && s.left < 11));
    if (s.phase !== this.lastPhase) {
      if (s.phase === 'bereit') this.feed.textContent = '';
      this.lastPhase = s.phase;
    }
    for (const t of this.seats) this.seat(t, s, dt, time);
  }

  // ── Eigene Sicht ──

  private seat(t: Seat, s: ArenaState, dt: number, time: number): void {
    const p = s.p.find((q) => q.id === t.id)!;
    const { cam, hand, el } = t;
    const wide = cam.aspect || 1.6;
    const rad = Math.PI / 180;
    const base = Math.min(82, Math.max(58, (2 * Math.atan(Math.tan(47 * rad) / wide)) / rad));
    if (p.dead) this.watch(t, p, s, dt, time);
    else {
      // Treppen und Ducken weich, Landung federt nach.
      const y = p.y + eyeOf(p);
      t.y = Math.abs(t.y - y) > 2.5 ? y : p.vy !== 0 ? y : damp(t.y, y, 18, dt);
      const step = p.vy === 0 && !p.sl ? Math.min(1, p.v / 6) : 0;
      hand.bob += dt * p.v * 1.55;
      t.roll = damp(t.roll, -p.vs * 0.0045 + (p.sl ? 0.055 : 0), 9, dt);
      t.dip = damp(t.dip, p.vy < -2 ? Math.min(0.12, -p.vy * 0.012) : 0, p.vy < -2 ? 20 : 9, dt);
      cam.position.set(p.x, t.y - t.dip + Math.sin(hand.bob * 2) * 0.022 * step, p.z);
      cam.rotation.set(p.pit + hand.kick * 0.01, p.a + Math.PI, t.roll, 'YXZ');
      const zoom = p.zoom ? (p.w === 2 ? 0.27 : 0.68) : 1;
      cam.fov = damp(cam.fov, base * zoom + (p.zoom ? 0 : (p.da ? 13 : 0) + (p.sl ? 7 : 0) + (p.hot > 0 ? 5 : 0)), p.zoom ? 22 : 13, dt);
      this.pose(hand, p, dt, time, step);
    }
    // Anzeigen
    t.mark = Math.max(0, t.mark - dt * 5);
    t.hurt = p.dead ? 0.9 : Math.max(0, t.hurt - dt * 0.6);
    const scoped = !p.dead && p.zoom && p.w === 2 && cam.fov < base * 0.5;
    el.scope.style.opacity = scoped ? '1' : '0';
    el.cross.hidden = p.dead || p.w === 2;
    const px = (Math.tan(p.sp) / Math.tan((cam.fov * rad) / 2)) * 50;
    el.cross.style.setProperty('--g', `${Math.max(0.5, px).toFixed(2)}`);
    el.cross.classList.toggle('nah', p.w === 0);
    el.mark.style.opacity = String(Math.min(1, t.mark * 1.6));
    el.mark.style.scale = String(1 + t.mark * 0.35);
    el.mess.style.opacity = String(Math.min(0.9, t.hurt));
    el.speed.style.opacity = p.da ? '1' : p.sl ? '.5' : '0';
    el.hp.style.transform = `scaleX(${p.hp / p.max})`;
    el.hp.parentElement!.classList.toggle('knapp', p.hp < p.max * 0.35);
    setText(el.hpText, String(Math.ceil(p.hp)));
    [...el.dash.children].forEach((n, i) => (n as HTMLElement).style.setProperty('--v', String(Math.min(1, Math.max(0, p.dash - i)))));
    const wait = ABILITIES[this.players.get(t.id)!.person].wait;
    el.ab.style.setProperty('--v', String(1 - p.ab / wait));
    el.ab.classList.toggle('da', p.ab <= 0);
    [...el.gun.children].forEach((n, i) => n.classList.toggle('an', i === p.w));
    setText(el.ammo, p.rl > 0 ? 'lädt …' : WEAPONS[p.w].mag ? String(p.ammo) : '∞');
    const inside = s.smoke.some((q) => Math.hypot(cam.position.x - q.x, cam.position.z - q.z) < q.r * 0.9 && q.left < 7.7);
    el.fog.style.opacity = inside && !p.dead ? '1' : '0';
    const attack = p.team === s.att;
    const mine = s.who === t.id;
    el.act.hidden = s.act <= 0.02 || s.phase === 'aus';
    el.act.style.setProperty('--v', String(s.act));
    setText(el.actText, s.phase === 'kocht' ? (mine ? 'Du drehst den Topf ab' : 'Topf wird abgedreht') : mine ? 'Du stellst den Topf auf' : 'Topf wird aufgestellt');
    let note = '';
    if (s.phase === 'bereit') note = attack ? 'Angriff! Topf nach A oder B' : 'Verteidigen! Haltet A und B';
    else if (s.phase === 'aus') note = `${s.won === p.team ? 'Runde gewonnen!' : 'Runde verloren'}`;
    else if (p.dead) note = 'Matsch!';
    setText(el.note, note);
    el.note.classList.toggle('an', note !== '');
  }

  /** Ausgeschieden: über die Schulter des Mitspielers schauen, sonst auf den Topf oder die eigene Pfütze. */
  private watch(t: Seat, p: Fighter, s: ArenaState, dt: number, time: number): void {
    t.hand.root.visible = false;
    const mate = s.p.find((q) => !q.dead && q.team === p.team);
    t.cam.fov = damp(t.cam.fov, 62, 6, dt);
    if (mate) {
      V.set(mate.x - Math.sin(mate.a) * 2.5 - Math.cos(mate.a) * 0.9, mate.y + 2.2, mate.z - Math.cos(mate.a) * 2.5 + Math.sin(mate.a) * 0.9);
      t.cam.position.lerp(V, 1 - Math.exp(-6 * dt));
      t.cam.lookAt(mate.x + Math.sin(mate.a) * 3, mate.y + 1.2, mate.z + Math.cos(mate.a) * 3);
    } else {
      const c = s.topf ?? p;
      V.set(c.x + Math.sin(time * 0.3) * 4, 5.6, c.z + Math.cos(time * 0.3) * 4);
      t.cam.position.lerp(V, 1 - Math.exp(-3 * dt));
      t.cam.lookAt(c.x, 0.4, c.z);
    }
  }

  /** Haltung der Waffe: wippen, Rückstoss, Nachladen, Wechsel, Hieb, Rutschen. */
  private pose(h: Hand, p: Fighter, dt: number, time: number, step: number): void {
    h.root.visible = !(p.zoom && p.w === 2);
    h.kick = Math.max(0, h.kick - dt * (p.w === 2 ? 3 : 11));
    h.swing = Math.max(0, h.swing - dt * 2.7);
    if (h.shown !== p.w) {
      h.shown = p.w;
      h.swap = 1;
    }
    h.swap = Math.max(0, h.swap - dt * 3.8);
    h.guns.forEach((g, i) => (g.root.visible = i === p.w));
    const o = h.guns[p.w].root;
    const re = p.rl > 0 ? Math.sin(Math.min(1, (1 - p.rl / WEAPONS[p.w].reload) * 1.05) * Math.PI) : 0;
    const bx = Math.cos(h.bob) * 0.022 * step;
    const by = -Math.abs(Math.sin(h.bob)) * 0.026 * step + Math.sin(time * 1.8) * 0.004;
    const zoom = p.zoom ? 1 : 0;
    const air = Math.max(-0.07, Math.min(0.07, -p.vy * 0.01));
    if (p.w === 0) {
      const k = h.swing > 0 ? Math.sin((1 - h.swing) * Math.PI) : 0;
      o.position.set(0.42 - k * 0.5 + bx, -0.46 + k * 0.2 + by + air - h.swap * 0.5, -0.85 - k * 0.3);
      o.rotation.set(-0.15 - k * 1.25, 0.25 + k * 0.7, 0.35 + k * 0.9);
    } else {
      o.position.set(0.33 * (1 - zoom * 0.9) + bx, -0.4 + zoom * 0.02 + by + air - h.swap * 0.5 - re * 0.16, -0.86 + h.kick * 0.09 + (p.da ? 0.12 : 0));
      o.rotation.set(h.kick * (p.w === 2 ? 0.3 : 0.05) - h.swap * 0.7 - re * 0.75, 0.05 * (1 - zoom), (p.sl ? 0.32 : 0) + re * 0.5);
    }
    h.root.scale.setScalar(0.5);
    const load = h.guns[1].g.load;
    load.forEach((q, i) => (q.visible = p.w !== 1 || p.ammo > (i * WEAPONS[1].mag) / load.length));
  }

  // ── Alle anderen ──

  private person(p: Fighter, s: ArenaState, dt: number, time: number): void {
    const f = this.figures.get(p.id)!;
    const g = this.guns.get(p.id)!;
    g.kick = Math.max(0, g.kick - dt * 8);
    const arrow = this.marks.get(p.id)!;
    arrow.visible = !p.dead;
    arrow.position.y = 2.18 - p.duck * 0.5 + Math.sin(time * 4) * 0.04;
    arrow.rotation.y = time * 2;
    f.root.position.set(p.x, p.y, p.z);
    if (p.dead) {
      f.root.rotation.set(damp(f.root.rotation.x, -1.5, 9, dt), p.a, 0, 'YXZ');
      f.root.position.y = 0.12;
      f.play('stand');
      f.update(dt * 0.2);
      f.mouth(true);
      g.root.visible = false;
      f.tag(false, true, 0.8);
      return;
    }
    f.tag(true, true, 0.8);
    g.root.visible = true;
    g.g.forEach((q, i) => (q.root.visible = i === p.w));
    // Rutschen: nach hinten gelehnt, Hintern am Boden.
    const lean = p.sl ? -0.75 : p.da ? 0.35 : 0;
    f.root.rotation.set(damp(f.root.rotation.x, lean, 14, dt), p.a, damp(f.root.rotation.z, 0, 14, dt), 'YXZ');
    f.root.position.y = p.y - p.duck * (p.sl ? 0.12 : 0.32);
    if (p.vy !== 0 || p.sl) f.play('stand');
    else if (s.phase === 'aus' && s.won === p.team) f.play('jubel');
    else f.walk(p.v);
    f.update(dt);
    f.mouth(p.hit > 0.3 || p.da || p.vy !== 0);
    if (s.phase === 'aus' && s.won === p.team) {
      g.root.visible = false;
      return;
    }
    const up = Math.sin(p.pit) - lean * 0.6;
    const low = p.rl > 0 ? -0.55 : 0;
    const smack = p.w === 0 ? g.kick : 0;
    f.arm('R', [-0.2, up - 0.25 + low + smack * 1.2, 1 - smack * 0.4]);
    if (p.w > 0) f.arm('L', [0.12, up - 0.3 + low, 1], 1, [-0.7, up - 0.1 + low, 1]);
    f.hand('R', g.root.position);
    g.root.rotation.set(-p.pit - low * 0.6 - g.kick * (p.w === 0 ? -1.2 : 0.25), p.a, 0, 'YXZ');
    g.root.scale.setScalar(1.12);
  }

  // ── Topf, Wolken, Wände ──

  private things(s: ArenaState, dt: number, time: number): void {
    const { root, lid, lamp } = this.pot;
    root.visible = s.topf !== null && !(s.phase === 'aus' && s.why === 'topf');
    if (s.topf) {
      const hot = s.phase === 'kocht' ? 1 - s.left / 24 : 0;
      root.position.set(s.topf.x, 0, s.topf.z);
      root.rotation.y = 0.6 + Math.sin(time * 40) * 0.03 * hot;
      root.scale.setScalar(1.15 + Math.sin(time * (6 + hot * 22)) * 0.035 * (0.3 + hot));
      lid.position.y = 0.58 + Math.abs(Math.sin(time * (9 + hot * 26))) * 0.05 * (0.2 + hot);
      lamp.material.color.set(Math.sin(time * (5 + hot * 24)) > 0 && s.phase === 'kocht' ? '#ff5a2f' : '#5a1f1a');
      if (s.phase === 'kocht' && Math.random() < dt * (6 + hot * 30)) this.stage.fx.burst({ x: s.topf.x + 0.25, y: 1.05, z: s.topf.z }, ['#ffffff', '#fff0dc'], { n: 1, speed: 0.4, up: 1.8 + hot, g: -0.8, size: 0.14, life: 0.9 });
    }
    this.sync(this.smoke, s.smoke, (q) => {
      const g = new THREE.Group();
      for (let i = 0; i < 15; i++) {
        const m = new THREE.Mesh(PUFF, this.puffMat);
        const a = i * 2.4;
        const r = i === 0 ? 0 : q.r * (0.3 + 0.45 * Math.sqrt(i / 15));
        m.position.set(Math.cos(a) * r, 0.7 + ((i * 7) % 5) * 0.42, Math.sin(a) * r);
        m.scale.setScalar(q.r * (0.42 + ((i * 3) % 4) * 0.05));
        g.add(m);
      }
      g.position.set(q.x, 0, q.z);
      return g;
    }, (o, q) => {
      const k = Math.min(1, (8 - q.left) * 3.2, q.left * 1.6);
      o.scale.setScalar(Math.max(0.01, k));
      o.rotation.y = time * 0.12;
      o.children.forEach((c, i) => (c.position.y += Math.sin(time * 1.4 + i) * 0.0015));
    });
    this.sync(this.walls, s.walls, (q) => {
      const g = new THREE.Group();
      const long = q.w > q.d;
      const len = Math.max(q.w, q.d) * 2;
      const c = new THREE.Group();
      c.add(box(len, 2.1, 0.7, '#ffcf4a', 0, 1.05, 0), box(len + 0.06, 0.16, 0.76, '#f2a92c', 0, 2.05, 0), box(len + 0.06, 0.16, 0.76, '#f2a92c', 0, 0.08, 0));
      for (let i = 0; i < 9; i++) {
        const hole = painted(new THREE.SphereGeometry(0.12 + (i % 3) * 0.06, 12, 9).scale(1, 1, 0.2), '#e09a22');
        for (const side of [-1, 1]) {
          const h = hole.clone();
          h.position.set(-len / 2 + 0.35 + ((i * 1.37) % (len - 0.6)), 0.4 + ((i * 0.83) % 1.4), side * 0.35);
          c.add(h);
        }
      }
      g.add(bake(c));
      if (!long) g.children[0].rotation.y = Math.PI / 2;
      g.position.set(q.x, 0, q.z);
      g.scale.y = 0.05;
      return g;
    }, (o) => (o.scale.y = damp(o.scale.y, 1, 14, dt)));
    this.sync(this.tea, s.tea, (q) => {
      const g = new THREE.Group();
      const cloth = painted(new THREE.CylinderGeometry(3, 3, 0.02, 40), '#fff6e4', { shadow: false });
      const ring = painted(new THREE.TorusGeometry(2.95, 0.07, 6, 48).rotateX(Math.PI / 2), TEAMS[q.team], { shadow: false });
      const can = painted(new THREE.LatheGeometry([[0, 0], [0.2, 0], [0.26, 0.16], [0.2, 0.34], [0.1, 0.42], [0, 0.44]].map(([x, y]) => new THREE.Vector2(x, y)), 18), '#ff8fa0');
      const spout = painted(new THREE.CylinderGeometry(0.03, 0.05, 0.26, 8), '#ff8fa0');
      spout.position.set(0.3, 0.24, 0);
      spout.rotation.z = -0.9;
      g.add(cloth, ring, can, spout);
      g.position.set(q.x, 0.03, q.z);
      return g;
    }, (o, q) => {
      o.scale.setScalar(Math.min(1, (6 - q.left) * 5 + 0.05, q.left * 3 + 0.01));
      if (Math.random() < dt * 14) this.stage.fx.burst({ x: q.x + (Math.random() - 0.5) * 4.4, y: 0.2, z: q.z + (Math.random() - 0.5) * 4.4 }, ['#7bdc6a', '#c9f7a8'], { n: 1, speed: 0.2, up: 1.5, g: -0.3, size: 0.09, life: 1 });
    });
  }

  private sync<T extends { n: number }, O extends THREE.Object3D>(map: Map<number, O>, list: T[], make: (q: T) => O, each: (o: O, q: T) => void): void {
    for (const [n, o] of map) {
      if (list.some((q) => q.n === n)) continue;
      map.delete(n);
      this.stage.remove(o);
      this.group.remove(o);
    }
    for (const q of list) {
      let o = map.get(q.n);
      if (!o) {
        o = make(q);
        map.set(q.n, o);
        this.group.add(o);
      }
      each(o, q);
    }
  }

  // ── Geschosse und Ereignisse ──

  private shoot(p: Fighter, at: { x: number; y: number; z: number }, hit: boolean): void {
    let q = this.shots.find((o) => o.t < 0);
    if (!q) {
      if (this.shots.length > 60) return;
      const o = this.stage.prop('tomate');
      o.scale.setScalar(0.8);
      this.group.add(o);
      this.shots.push((q = { o, from: new THREE.Vector3(), to: new THREE.Vector3(), t: 0, len: 1, splat: true }));
    }
    const [sa, ca, cp] = [Math.sin(p.a), Math.cos(p.a), Math.cos(p.pit)];
    q.from.set(p.x + sa * cp * 0.75 - ca * 0.17, p.y + eyeOf(p) - 0.16 + Math.sin(p.pit) * 0.75, p.z + ca * cp * 0.75 + sa * 0.17);
    q.to.set(at.x, at.y, at.z);
    q.len = Math.max(0.1, q.from.distanceTo(q.to));
    q.t = 0;
    q.splat = !hit;
    q.o.visible = true;
  }

  private fly(dt: number): void {
    for (const q of this.shots) {
      if (q.t < 0) continue;
      q.t += (dt * 62) / q.len;
      if (q.t >= 1) {
        q.t = -1;
        q.o.visible = false;
        if (q.splat) {
          this.stage.fx.burst(q.to, ['#d9341f', '#f0583a', '#ffd27a'], { n: 5, speed: 2.2, up: 1.4, size: 0.05, life: 0.5 });
          this.stage.fx.blob(q.to, '#cf2f1c', 0.13, 9);
        }
        continue;
      }
      q.o.position.lerpVectors(q.from, q.to, q.t);
      q.o.rotation.x += dt * 20;
    }
    for (const b of this.beams) {
      b.left = Math.max(0, b.left - dt * 3.4);
      b.m.visible = b.left > 0;
      b.m.material.opacity = b.left * 0.8;
      b.m.scale.x = b.m.scale.z = 0.4 + b.left * 0.6;
    }
  }

  private beam(p: Fighter, at: { x: number; y: number; z: number }): void {
    let b = this.beams.find((q) => q.left <= 0);
    if (!b) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6, 1, true), new THREE.MeshBasicMaterial({ color: '#c6f27a', transparent: true, depthWrite: false, toneMapped: false }));
      m.userData.own = true;
      this.group.add(m);
      this.beams.push((b = { m, left: 0 }));
    }
    const from = new THREE.Vector3(p.x + Math.sin(p.a) * 0.9 - Math.cos(p.a) * 0.16, p.y + eyeOf(p) - 0.14 + Math.sin(p.pit) * 0.9, p.z + Math.cos(p.a) * 0.9 + Math.sin(p.a) * 0.16);
    const to = new THREE.Vector3(at.x, at.y, at.z);
    b.m.position.copy(from).lerp(to, 0.5);
    b.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    b.m.scale.y = from.distanceTo(to);
    b.left = 1;
  }

  private event(e: FairFx, s: ArenaState): void {
    const at = { x: e.x ?? 0, y: e.y ?? 0, z: e.z ?? 0 };
    const { fx } = this.stage;
    const p = s.p.find((q) => q.id === e.id);
    const seat = this.seats.find((q) => q.id === e.id);
    const red = ['#d9341f', '#f0583a', '#ffd27a'];
    switch (e.k) {
      case 'schuss':
      case 'gurke':
        if (!p) break;
        this.guns.get(p.id)!.kick = 1;
        if (seat) seat.hand.kick = 1;
        if (e.k === 'schuss') this.shoot(p, at, e.v === 1);
        else {
          this.beam(p, at);
          fx.burst(at, ['#8fd05a', '#d8edae', '#4c9a3a'], { n: 16, speed: 3, up: 2, size: 0.08 });
          fx.blob(at, '#8fd05a', 0.2, 10);
          if (seat) this.stage.rumble(0.25);
        }
        break;
      case 'hieb':
        if (p) this.guns.get(p.id)!.kick = 1;
        if (seat) seat.hand.swing = 1;
        break;
      case 'pfanne':
        fx.word('BONG!', { ...at, y: at.y + 0.9 }, '#ffb928', 0.06);
        fx.burst(at, ['#ffffff', '#ffb928'], { n: 14, speed: 4, up: 2, size: 0.09 });
        break;
      case 'treff':
        fx.burst(at, red, { n: 8, speed: 2.4, up: 1.6, size: 0.07 });
        if (seat) seat.hurt = Math.min(1, seat.hurt + 0.1 + (e.v ?? 10) * 0.007);
        break;
      case 'marke':
        if (seat) {
          seat.mark = 1;
          seat.el.mark.dataset.art = String(e.v ?? 0);
        }
        break;
      case 'ko': {
        fx.word('MATSCH!', { ...at, y: at.y + 2 }, '#ff6a4a', 0.06, 1.1);
        fx.burst({ ...at, y: at.y + 1 }, red, { n: 40, speed: 4.5, up: 4, size: 0.14, life: 1.1 });
        for (let i = 0; i < 7; i++) fx.blob({ x: at.x + (Math.random() - 0.5) * 2, y: at.y + 0.03, z: at.z + (Math.random() - 0.5) * 2 }, '#cf2f1c', 0.45, 20);
        const by = s.p[Math.floor((e.v ?? 0) / 10)];
        if (by && e.id) {
          const row = node('div', 'ks-zeile', this.feed);
          row.append(chip(this.players.get(by.id)!), Object.assign(document.createElement('span'), { innerHTML: `<svg viewBox="0 0 24 24">${WEAPON_SVG[(e.v ?? 0) % 10]}</svg>` }), chip(this.players.get(e.id)!));
          while (this.feed.childElementCount > 4) this.feed.firstChild!.remove();
        }
        break;
      }
      case 'dash':
        if (p) fx.burst({ x: p.x, y: p.y + 0.5, z: p.z }, ['#ffffff', '#cfefff'], { n: 12, speed: 2, up: 0.8, g: 0, size: 0.13, life: 0.45, spread: 0.7 });
        break;
      case 'rutsch':
        if (p) fx.burst({ x: p.x, y: p.y + 0.1, z: p.z }, ['#e8c999', '#cfa67b'], { n: 10, speed: 2, up: 1, size: 0.11, life: 0.5 });
        break;
      case 'rumms':
        if (p) fx.puff({ x: p.x, y: p.y + 0.1, z: p.z }, 6, 0.16, '#ead2a8');
        break;
      case 'chili':
        if (p) {
          fx.word('CHILI!', { x: p.x, y: p.y + 2.2, z: p.z }, '#ff7a2a', 0.055);
          fx.burst({ x: p.x, y: p.y + 0.2, z: p.z }, ['#ff5a1f', '#ffb928', '#ffe08a'], { n: 30, speed: 3, up: 1, size: 0.14, life: 0.6 });
        }
        break;
      case 'mehl':
        fx.word('PUFF!', { ...at, y: 3 }, '#ffffff', 0.06);
        break;
      case 'krach':
        fx.burst(at, ['#ffcf4a', '#f2a92c'], { n: 30, speed: 3.5, up: 3, size: 0.16, life: 1 });
        break;
      case 'topf':
        fx.word('TOPF STEHT!', { ...at, y: 2.6 }, '#ffb928', 0.07, 1.6);
        break;
      case 'abgedreht':
        fx.word('ABGEDREHT!', { ...at, y: 2.2 }, '#8fe07a', 0.075, 1.6);
        break;
      case 'platzt':
        fx.word('SUPPE!', { ...at, y: 3 }, '#ff6a4a', 0.11, 1.8);
        fx.burst(at, ['#e5402f', '#ff8a4a', '#ffd27a', '#7bbf4a'], { n: 130, speed: 9, up: 9, size: 0.24, life: 1.9 });
        for (let i = 0; i < 26; i++) fx.blob({ x: at.x + (Math.random() - 0.5) * 9, y: 0.03, z: at.z + (Math.random() - 0.5) * 9 }, '#e5402f', 0.7, 6);
        this.stage.rumble(1);
        break;
    }
  }

  tiles(): Tile[] {
    const out: Tile[] = this.seats.map((t) => ({
      cam: t.cam, id: t.id,
      before: () => {
        const s = this.state!;
        const me = s.p.find((p) => p.id === t.id)!;
        for (const p of s.p) {
          const own = p.id === t.id;
          this.figures.get(p.id)!.root.visible = !own || p.dead;
          this.guns.get(p.id)!.root.visible &&= !own;
          // Gegner verrät kein Namensschild, nur der Pfeil – und der verschwindet hinter Wänden.
          const tag = this.stage.tags.get(p.id);
          if (tag) tag.visible = !own && !p.dead && p.team === me.team;
          this.marks.get(p.id)!.visible = !p.dead && p.team !== me.team;
        }
        if (!me.dead) {
          t.hand.root.visible = !(me.zoom && me.w === 2);
          t.hand.root.position.copy(t.cam.position);
          t.hand.root.quaternion.copy(t.cam.quaternion);
        }
      },
      after: () => {
        t.hand.root.visible = false;
        const s = this.state!;
        for (const p of s.p) {
          this.figures.get(p.id)!.root.visible = true;
          this.guns.get(p.id)!.root.visible = !p.dead && !(s.phase === 'aus' && s.won === p.team);
        }
      },
    }));
    // Zu dritt zeigt die vierte Kachel den Markt von oben.
    if (out.length === 3) {
      this.over.position.set(0, 33, 17);
      this.over.lookAt(0, 0, 0);
      out.push({ cam: this.over });
    }
    return out;
  }

  private readonly over = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
}

const PUFF = new THREE.IcosahedronGeometry(1, 3);
