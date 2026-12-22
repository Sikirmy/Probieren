// Karacho-Karts: ein Rundkurs um die Insel. Eine Kachel pro Person vor diesem Bildschirm.

import * as THREE from 'three';
import { angleDiff } from '@krawall/shared';
import type { FairFx, PlayerId } from '@krawall/shared';
import { LAPS, ROAD, SHEEP, START, THINGS, TRACK, inPlace, onTrack, sheepD } from '../games/track';
import { lapOf, turboStage } from '../games/rennen';
import type { Kart, RaceState } from '../games/rennen';
import { box, painted } from '../stage/build';
import { cheer } from '../stage/crowd';
import { Island } from '../stage/racetrack';
import { Figure } from '../stage/Figure';
import { onlySymbol, paint } from '../stage/Stage';
import type { Spot, Tile } from '../stage/Stage';
import { FAIR_COLORS } from '@krawall/shared';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const SIZE = 0.66;
/** Funkenfarbe je Schubstufe: Staub, blau, orange, pink. */
const SPARKS = [['#f3dfbf'], ['#39c8ff', '#c9f4ff'], ['#ff8a1f', '#ffe08a'], ['#ff4fc3', '#ffd0f2']];

interface Cart {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  driver: Figure;
  umbrella: THREE.Object3D;
  spin: number;
  /** Gedämpfte Schräglage, Drehung und Federung. */
  slide: number;
  roll: number;
  squash: number;
  air: boolean;
  turn: number;
  steering: THREE.Object3D;
  flames: THREE.Mesh[];
}

interface Seat {
  id: PlayerId;
  cam: THREE.PerspectiveCamera;
  yaw: number;
  shadow: THREE.Vector3;
  place: HTMLElement;
  lap: HTMLElement;
  speed: HTMLElement;
  call: number;
  callText: string;
  item: HTMLElement;
  note: HTMLElement;
  bar: HTMLElement;
}

export class RennenView extends View<RaceState> {
  private readonly carts = new Map<PlayerId, Cart>();
  private readonly parcels = new Map<number, THREE.Object3D>();
  private readonly sheep: THREE.Object3D[] = [];
  private readonly soaps: THREE.Object3D[] = [];
  private readonly geese: THREE.Object3D[] = [];
  private seats: Seat[] = [];
  private map: { dots: Map<PlayerId, HTMLElement> } | null = null;
  private readonly island: Island;
  private readonly over = new THREE.PerspectiveCamera(50, 1, 0.1, 600);

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ sunFrom: [-11, 13, -8], fog: ['#c9e8ea', 90, 420] });
    this.stage.shadowArea(24);
    this.island = new Island(this.stage, this.local.length > 2 ? 28 : 48);
    this.group.add(this.island.group);
    this.things();
  }

  private spot(s: number, d: number, r = 0, size = 1, y = 0): Spot {
    const p = onTrack(s, d);
    return { x: p.x, y: p.y + y, z: p.z, r: p.a + r, s: size };
  }

  private things(): void {
    const hay: Spot[] = [];
    THINGS.forEach((t, i) => {
      const at = this.spot(t.s, t.d);
      const p = onTrack(t.s, t.d);
      const put = (o: THREE.Object3D, lift = 0) => {
        o.position.set(at.x, at.y! + lift, at.z);
        o.rotation.set(p.slope, p.a, 0, 'YXZ');
        this.group.add(o);
        return o;
      };
      if (t.k === 'heu') hay.push({ ...at, s: 2 });
      else if (t.k === 'paket') this.parcels.set(i, put(this.stage.prop('paket'), 0.2));
      else if (t.k === 'matsch') {
        const mud = painted(new THREE.CircleGeometry(1.55, 22), '#7d5237', { vary: 0.12, shadow: false });
        const pos = mud.geometry.getAttribute('position');
        for (let k = 1; k < pos.count; k++) {
          const f = 0.82 + 0.2 * Math.sin(k * 2.1) + 0.1 * Math.sin(k * 0.9);
          pos.setXY(k, pos.getX(k) * f, pos.getY(k) * f * 1.3);
        }
        mud.rotation.x = -Math.PI / 2;
        const g = new THREE.Group();
        g.add(mud);
        put(g, 0.07);
      } else if (t.k === 'schub') {
        const g = new THREE.Group();
        g.add(box(2.7, 0.05, 3, '#fff6e4'));
        for (let k = 0; k < 3; k++) {
          for (const q of [-1, 1]) {
            const arrow = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.05, 0.32), new THREE.MeshStandardMaterial({ color: '#39b8d8', emissive: '#39b8d8', emissiveIntensity: 0.55 }));
            arrow.position.set(q * 0.48, 0.05, -0.95 + k * 0.85);
            arrow.rotation.y = q * 0.62;
            arrow.userData.own = true;
            g.add(arrow);
          }
        }
        put(g, 0.06);
      } else if (t.k === 'rampe') {
        const shape = new THREE.Shape([new THREE.Vector2(-1.6, 0), new THREE.Vector2(1.6, 0), new THREE.Vector2(1.6, 0.95)]);
        const geo = new THREE.ExtrudeGeometry(shape, { depth: 3.8, bevelEnabled: false });
        geo.translate(0, 0, -1.9);
        geo.rotateY(-Math.PI / 2);
        const g = new THREE.Group();
        g.add(painted(geo, '#c98a55'));
        for (let k = 0; k < 4; k++) {
          const s = box(3.7, 0.05, 0.36, k % 2 ? '#e5402f' : '#fff0d2', 0, 0.16 + k * 0.2, -1.05 + k * 0.7);
          s.rotation.x = -0.29;
          g.add(s);
        }
        put(g, 0.03);
      }
    });
    this.group.add(this.stage.many('heuballen', hay));
    SHEEP.forEach(() => {
      const q = this.stage.prop('schaf');
      q.scale.setScalar(1.25);
      this.sheep.push(q);
      this.group.add(q);
    });
  }

  private cart(id: PlayerId): Cart {
    const look = this.players.get(id)!;
    const color = FAIR_COLORS[look.color];
    const root = new THREE.Group();
    const inner = this.stage.model('kart_leicht').scene.clone();
    paint(inner, color.hex);
    onlySymbol(inner, color.symbol);
    root.add(inner);
    root.scale.setScalar(SIZE);
    const driver = this.figure(id, 1.15);
    driver.play('fahren', 0);
    driver.root.position.set(0, 0.56 - driver.hips, -0.42);
    root.add(driver.root);
    driver.tag(true, false, 0.9);
    const umbrella = this.stage.prop('schirm', color.hex);
    umbrella.position.set(0, 0.95, -0.7);
    root.add(umbrella);
    const part = (n: string) => inner.getObjectByName(n) ?? inner.getObjectByName(`${n}_netz`)!;
    const flames = [-1, 1].map((s) => {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.8, 10).rotateX(-Math.PI / 2 - 0.55), new THREE.MeshBasicMaterial({ color: '#ffb52e', transparent: true, opacity: 0.92 }));
      f.position.set(0.32 * s, 1.0, -1.58);
      f.userData.own = true;
      f.visible = false;
      root.add(f);
      return f;
    });
    this.group.add(root);
    const c: Cart = { root, wheels: ['rad_vl', 'rad_vr', 'rad_hl', 'rad_hr'].map(part), steering: part('lenkrad'), driver, umbrella, spin: 0, slide: 0, roll: 0, squash: 0, air: false, turn: 0, flames };
    for (const w of c.wheels) w.rotation.order = 'YXZ';
    this.carts.set(id, c);
    return c;
  }

  private build(s: RaceState): void {
    for (const k of s.p) this.cart(k.id);
    const ids = this.owners(s.p[0].id);
    const nodes = this.tileHud(ids.length === 3 ? 4 : ids.length);
    this.seats = ids.map((id, i) => {
      const t = nodes[i];
      t.style.setProperty('--c', this.hex(id));
      if (ids.length > 1) node('div', 'f-wer', t, this.name(id));
      // Rechts oben liegt die Streckenkarte über der Ecke.
      t.classList.toggle('neben-plan', ids.length > 1 && i === 1);
      const speed = node('div', 'f-tempo', t);
      const place = node('div', 'f-platz', t);
      const lap = node('div', 'f-umlauf', t);
      const item = node('div', 'f-item gross', t);
      const bar = node('i', '', node('div', 'f-drift', t));
      const note = node('div', 'f-ruf klein', t);
      return { id, cam: new THREE.PerspectiveCamera(64, 1, 0.1, 900), yaw: NaN, shadow: new THREE.Vector3(), place, lap, speed, call: 0, callText: '', item, note, bar };
    });
    // Kleine Karte: Wer ist wo?
    const xs = TRACK.map((p) => p.x);
    const zs = TRACK.map((p) => p.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    // Von oben gesehen: x nach rechts, z nach unten
    this.toMap = (x, z) => [((x - x0) / (x1 - x0)) * 100, ((z - z0) / (z1 - z0)) * 100];
    const strip = node('div', `f-plan k${nodes.length}`, this.hud);
    strip.style.aspectRatio = `${(x1 - x0) / (z1 - z0)}`;
    const line = TRACK.filter((_, i) => i % 3 === 0).map((p) => this.toMap(p.x, p.z).map((v) => v.toFixed(1)).join(',')).join(' ');
    const f = this.toMap(TRACK[START / 2].x, TRACK[START / 2].z);
    strip.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="${line}" class="rand"/><polygon points="${line}"/><path d="M${f[0] - 4} ${f[1]}h8" class="ziel"/></svg>`;
    const dots = new Map<PlayerId, HTMLElement>();
    for (const k of s.p) {
      const d = node('i', this.local.includes(k.id) ? 'ich' : '', strip);
      d.style.setProperty('--c', this.hex(k.id));
      dots.set(k.id, d);
    }
    this.map = { dots };
  }

  private toMap: (x: number, z: number) => [number, number] = () => [0, 0];

  update(s: RaceState, fx: FairFx[], dt: number, time: number): void {
    if (!this.map) this.build(s);
    this.island.update(time, dt);
    for (const k of s.p) this.drive(k, dt, time);
    this.parcels.forEach((o, i) => {
      o.visible = !(i in s.gone);
      o.rotation.y = time * 1.4 + i;
    });
    this.sheep.forEach((q, i) => {
      const d = sheepD(i, s.t);
      const p = onTrack(SHEEP[i].s, d);
      const next = sheepD(i, s.t + 0.1);
      q.position.set(p.x, p.y + Math.abs(Math.sin(s.t * 7 + i)) * 0.08, p.z);
      q.rotation.y = p.a + (next > d ? -Math.PI / 2 : Math.PI / 2);
    });
    this.pool(this.soaps, s.soaps, 'seife', 1.7, 0.02);
    this.pool(this.geese, s.geese, 'gans', 1.4, 0.35 + Math.abs(Math.sin(time * 12)) * 0.15);
    for (const e of fx) this.event(e);

    for (const t of this.seats) {
      const k = s.p.find((q) => q.id === t.id)!;
      this.chase(t, k, dt);
      setText(t.place, `${k.rank}.`);
      setText(t.item, k.item ? { pumpe: 'Luftpumpe', seife: 'Seife', gans: 'Wildgans', schirm: 'Schirm' }[k.item] : '');
      t.item.hidden = !k.item;
      setText(t.lap, k.fin > 0 ? 'Im Ziel' : `Runde ${lapOf(k.s)}/${LAPS}`);
      t.speed.style.opacity = k.boost > 0 ? '1' : '0';
      t.bar.style.transform = `scaleX(${Math.min(1, k.charge / 2.7)})`;
      t.bar.dataset.stufe = String(turboStage(k.charge));
      t.bar.parentElement!.style.opacity = k.charge > 0.05 ? '1' : '0';
      t.call = Math.max(0, t.call - dt);
      const text = k.fin > 0 ? (k.rank === 1 ? 'Gewonnen!' : `${k.rank}. Platz!`) : t.call > 0 ? t.callText : s.closing > 0 ? `Noch ${Math.ceil(s.closing)} s` : '';
      setText(t.note, text);
      t.note.classList.toggle('an', text !== '');
    }
    for (const k of s.p) {
      const p = onTrack(k.s, k.d);
      const [x, y] = this.toMap(p.x, p.z);
      Object.assign(this.map!.dots.get(k.id)!.style, { left: `${x}%`, top: `${y}%`, zIndex: String(20 - k.rank) });
    }
    if (this.seats.length === 3) {
      const lead = [...s.p].sort((a, b) => a.rank - b.rank)[0];
      const p = onTrack(lead.s + 6, 0);
      this.over.position.lerp(new THREE.Vector3(p.x + 14, p.y + 17, p.z + 14), 1 - Math.exp(-2 * dt));
      this.over.lookAt(p.x, p.y, p.z);
      this.overAt.set(p.x, p.y, p.z);
    }
  }

  private readonly overAt = new THREE.Vector3();

  private pool(list: THREE.Object3D[], data: { s: number; d: number }[], model: string, size: number, lift: number): void {
    while (list.length < data.length) {
      const o = this.stage.prop(model);
      o.scale.setScalar(size);
      list.push(o);
      this.group.add(o);
    }
    list.forEach((o, i) => {
      const q = data[i];
      o.visible = q !== undefined;
      if (!q) return;
      const p = onTrack(q.s, q.d);
      o.position.set(p.x, p.y + lift, p.z);
      o.rotation.y = p.a;
    });
  }

  private drive(k: Kart, dt: number, time: number): void {
    const c = this.carts.get(k.id)!;
    const p = onTrack(k.s, k.d);
    const air = k.y > 0.3;
    c.spin = k.spin > 0 ? c.spin + dt * 13 : 0;
    // Im Drift steht das Kart deutlich quer, beim Gegenlenken etwas weniger.
    c.slide = damp(c.slide, k.drift * -(0.42 + 0.16 * k.st * k.drift), 5, dt);
    c.roll = damp(c.roll, -k.st * 0.07 - k.drift * 0.1, 9, dt);
    if (c.air && !air) c.squash = 1;
    c.air = air;
    c.squash = Math.max(0, c.squash - dt * 4);
    c.turn = k.trick > 0 ? (1 - k.trick / 0.55) * Math.PI * 2 : 0;
    const bump = Math.sin(time * 34 + k.s) * 0.012 * Math.min(1, k.v / 10);
    c.root.position.set(p.x, p.y + 0.02 + k.y + bump, p.z);
    c.root.rotation.set(air ? -0.14 : p.slope, p.a - k.a + c.slide + c.spin + c.turn, -p.bank * Math.cos(k.a) + c.roll, 'YXZ');
    const q = Math.sin(c.squash * Math.PI) * 0.16;
    c.root.scale.set(SIZE * (1 + q * 0.6), SIZE * (1 - q), SIZE * (1 + q * 0.6));
    c.wheels.forEach((w, i) => {
      w.rotation.x += (k.v * dt) / ((i < 2 ? 0.27 : 0.335) * SIZE);
      // Vorderräder zeigen in die gelenkte Richtung, im Drift also gegen die Kurve.
      if (i < 2) w.rotation.y = damp(w.rotation.y, -k.st * 0.42 - c.slide * 0.5, 14, dt);
    });
    c.steering.rotation.z = -k.st * 0.9;
    c.driver.play(k.fin > 0 ? 'jubel' : 'fahren');
    c.driver.root.position.y = 0.56 - c.driver.hips + (k.fin > 0 ? 0.28 : 0);
    c.driver.update(dt);
    c.driver.mouth(k.spin > 0 || k.boost > 0.2 || k.y > 0.1);
    c.driver.root.rotation.z = damp(c.driver.root.rotation.z, k.st * 0.14 + k.drift * 0.16, 8, dt);
    c.umbrella.visible = k.shield > 0;
    for (const [i, f] of c.flames.entries()) {
      f.visible = k.boost > 0;
      f.scale.set(1, 1, 0.8 + Math.sin(time * 50 + i * 2) * 0.3 + Math.min(1, k.boost) * 0.5);
    }
    const yaw = c.root.rotation.y;
    const { fx } = this.stage;
    for (const side of [-1, 1]) {
      const wheel = { x: p.x - Math.sin(yaw) * 0.6 + Math.cos(yaw) * 0.5 * side, y: p.y + k.y + 0.1, z: p.z - Math.cos(yaw) * 0.6 - Math.sin(yaw) * 0.5 * side };
      if (k.drift !== 0 && !air && Math.random() < dt * 34) {
        const stage = turboStage(k.charge);
        fx.burst(wheel, SPARKS[stage], { n: stage > 0 ? 2 : 1, speed: 1.6 + stage * 0.6, up: 1.6 + stage * 0.7, size: stage > 0 ? 0.075 : 0.16, life: 0.4, g: stage > 0 ? 7 : 0.5 });
      }
      if (Math.abs(k.d) > ROAD + 0.6 && k.v > 5 && !air && Math.random() < dt * 16) fx.burst(wheel, inPlace('bruecke', k.s) ? ['#c98a55'] : ['#7fae3c', '#b08a5a'], { n: 1, speed: 1.2, up: 2, size: 0.1, life: 0.5 });
      if (k.boost > 0 && Math.random() < dt * 22) fx.burst({ x: wheel.x, y: wheel.y + 0.6, z: wheel.z }, ['#ffffff', '#ffe9b0'], { n: 1, speed: 0.8, up: 0.7, g: -0.6, size: 0.15, life: 0.6 });
    }
  }

  /** Verfolgerkamera: folgt der Richtung etwas träge, schaut im Drift in die Kurve und geht bei Schub auf. */
  private chase(t: Seat, k: Kart, dt: number): void {
    const p = onTrack(k.s, k.d);
    // Der Blick geht etwas voraus in die Kurve, dann sieht man rechtzeitig, wohin man lenken muss.
    const yaw = p.a + angleDiff(p.a, onTrack(k.s + 7, 0).a) * 0.75 - k.a * 0.5;
    t.yaw = Number.isNaN(t.yaw) ? yaw : t.yaw + angleDiff(t.yaw, yaw) * (1 - Math.exp(-6.5 * dt));
    const back = 5.1 + (k.boost > 0 ? 0.35 : 0);
    const h = onTrack(k.s - 4, k.d * 0.9);
    const y = Math.max(h.y, p.y) + 2.25 + k.y * 0.55;
    t.cam.position.set(p.x - Math.sin(t.yaw) * back, t.cam.position.y === 0 ? y : damp(t.cam.position.y, y, 11, dt), p.z - Math.cos(t.yaw) * back);
    const f = onTrack(k.s + 8, k.d * 0.6);
    t.cam.lookAt(p.x + Math.sin(t.yaw) * 5, (f.y + p.y) / 2 + 1 + k.y * 0.5, p.z + Math.cos(t.yaw) * 5);
    t.cam.rotateZ(k.st * -0.012 - k.drift * 0.02);
    t.cam.fov = damp(t.cam.fov, 58 + k.v * 0.36 + (k.boost > 0 ? 12 : 0), 6, dt);
    t.shadow.set(p.x + Math.sin(t.yaw) * 13, p.y, p.z + Math.cos(t.yaw) * 13);
  }

  private event(e: FairFx): void {
    // Orte kommen in Streckenkoordinaten: x = quer, z = Weg.
    const p = onTrack(e.z ?? 0, e.x ?? 0);
    const at = { x: p.x, y: p.y + 0.7, z: p.z };
    const { fx } = this.stage;
    const word = (text: string, color = '#ffffff') => fx.word(text, { ...at, y: at.y + 1.6 }, color, 0.055, 0.8);
    const seat = this.seats.find((t) => t.id === e.id);
    switch (e.k) {
      case 'runde':
        cheer.value = 1;
        if (seat) {
          seat.call = 1.8;
          seat.callText = e.v === LAPS ? 'Letzte Runde!' : `Runde ${e.v}`;
        }
        break;
      case 'trick':
        word('YIPPIE!', '#ffd35a');
        fx.burst(at, ['#ffd35a', '#ff8fb0', '#8fd0ff'], { n: 14, speed: 3, up: 2, size: 0.09, g: 3 });
        break;
      case 'schub':
        if (e.v) fx.burst({ ...at, y: p.y + 0.4 }, SPARKS[e.v], { n: 16, speed: 4, up: 2.5, size: 0.1, life: 0.5 });
        break;
      case 'paket':
        fx.burst(at, ['#f2649b', '#ffb928', '#fff6e4'], { n: 14, speed: 3, up: 3, floor: p.y });
        break;
      case 'heu':
        word('RUMMS!', '#ffb928');
        fx.burst(at, ['#e9c35a', '#f6dc8e'], { n: 26, speed: 4, up: 4, size: 0.11, floor: p.y });
        break;
      case 'flutsch':
        word('FLUTSCH!', '#ffb3d0');
        fx.burst(at, ['#ffffff', '#ffd0e2'], { n: 16, speed: 2.5, up: 2.5, g: 1, floor: p.y });
        break;
      case 'schnatter':
        word('SCHNATTER!', '#ffffff');
        fx.burst(at, ['#ffffff', '#fff0d2', '#ffb928'], { n: 22, speed: 3, up: 3, g: 2, size: 0.12, floor: p.y });
        break;
      case 'maeh':
        word('MÄÄÄH!', '#ffffff');
        fx.burst(at, ['#fff6e4'], { n: 12, speed: 2.4, up: 2, g: 2, size: 0.14, floor: p.y });
        break;
      case 'zaun':
        fx.burst(at, ['#fff0d2', '#d9a56c'], { n: 10, speed: 3, floor: p.y });
        break;
      case 'ziel':
        cheer.value = 1;
        fx.burst({ ...at, y: at.y + 3 }, ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c', '#f2649b'], { n: 46, speed: 5, up: 4, g: 4, life: 2, floor: p.y });
        break;
    }
  }

  tiles(): Tile[] {
    const out: Tile[] = this.seats.map((t) => ({ cam: t.cam, id: t.id, shadowAt: t.shadow }));
    if (out.length === 3) out.push({ cam: this.over, shadowAt: this.overAt });
    return out;
  }
}
