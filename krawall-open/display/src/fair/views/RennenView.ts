// Seifenkisten-Rennen: ein langer Bergrücken in den Wolken. Eine Kachel pro Person vor diesem Bildschirm.

import * as THREE from 'three';
import { angleDiff, mulberry32 } from '@krawall/shared';
import type { FairFx, PlayerId } from '@krawall/shared';
import { EDGE, FINISH, ROAD, SHEEP, START, THINGS, TRACK_LEN, onTrack, sheepD, trackAt } from '../games/track';
import type { Kart, RaceState } from '../games/rennen';
import { bake, box, clouds, house, painted } from '../stage/build';
import { Figure } from '../stage/Figure';
import { finish, onlySymbol, paint } from '../stage/Stage';
import type { Spot, Tile } from '../stage/Stage';
import { FAIR_COLORS } from '@krawall/shared';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const SIZE = 0.82;
/** Randstein, abwechselnd rot und hell. */
const CURB = '#fff0d2';

interface Cart {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  driver: Figure;
  umbrella: THREE.Object3D;
  spin: number;
}

interface Seat {
  id: PlayerId;
  cam: THREE.PerspectiveCamera;
  yaw: number;
  shadow: THREE.Vector3;
  place: HTMLElement;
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
  private readonly over = new THREE.PerspectiveCamera(50, 1, 0.1, 600);

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ fog: ['#f9e6c8', 60, 230] });
    this.stage.shadowArea(17);
    this.ground();
    this.things();
    this.scenery();
  }

  /** Strasse, Wiese und Felsflanken als ein Band pro Abschnitt. */
  private ground(): void {
    const across: [number, number, string][] = [
      [-14, -9, '#8d5d44'], [-12.5, -3.4, '#a87350'], [-11.6, -0.7, '#7fae4d'], [-9, 0.12, '#8fc25a'], [-EDGE, 0, '#98cb61'], [-ROAD - 0.3, 0.02, '#a5d36c'], [-ROAD - 0.3, 0.05, CURB], [-ROAD + 0.2, 0.05, CURB], [-ROAD + 0.2, 0.03, '#d9a56c'], [-1.6, 0.03, '#e2b27a'], [1.6, 0.03, '#e2b27a'],
      [ROAD - 0.2, 0.03, '#d9a56c'], [ROAD - 0.2, 0.05, CURB], [ROAD + 0.3, 0.05, CURB], [ROAD + 0.3, 0.02, '#a5d36c'], [EDGE, 0, '#98cb61'], [9, 0.12, '#8fc25a'], [11.6, -0.7, '#7fae4d'], [12.5, -3.4, '#a87350'], [14, -9, '#8d5d44'],
    ];
    const c = new THREE.Color();
    const STEP = 2;
    const CHUNK = 80;
    for (let from = -40; from < TRACK_LEN; from += CHUNK) {
      const pos: number[] = [];
      const col: number[] = [];
      const idx: number[] = [];
      const n = CHUNK / STEP;
      for (let i = 0; i <= n; i++) {
        const s = Math.min(from + i * STEP, TRACK_LEN);
        across.forEach(([d, y, color], j) => {
          // Vor dem Start geht es gerade nach hinten weiter.
          const p = onTrack(Math.max(0, s), d);
          const back = Math.min(0, s);
          const wob = Math.abs(d) > EDGE ? Math.sin(s * 0.13 + d) * (Math.abs(d) > 11 ? 1.1 : 0.25) : 0;
          pos.push(p.x + Math.sin(p.a) * back, p.y + y + wob * (Math.abs(d) > 12 ? 0.8 : 0.3), p.z + Math.cos(p.a) * back);
          c.set(color);
          const road = Math.abs(d) < ROAD - 0.1;
          if (road && Math.floor(s / 4) % 2 === 0) c.offsetHSL(0, 0, -0.025);
          if (!road && Math.abs(d) > ROAD) c.offsetHSL(0, 0, Math.sin(s * 0.21 + d * 0.7) * 0.02);
          if (color === CURB) c.set(Math.floor(s / 6) % 2 ? '#e5402f' : '#fff0d2');
          col.push(c.r, c.g, c.b);
          if (i > 0 && j > 0) {
            const a = i * across.length + j;
            const b = a - across.length;
            idx.push(b - 1, a - 1, a, b - 1, a, b);
          }
        });
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      // Die Bahn läuft von Reihe zu Reihe nach vorn, rechts ist +d: Dreiecke zeigen nach oben.
      const m = new THREE.Mesh(geo, finish('bemalt'));
      (m.material as THREE.Material).side = THREE.DoubleSide;
      m.receiveShadow = true;
      m.userData.own = true;
      this.group.add(m);
    }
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
      if (t.k === 'heu') hay.push({ ...at, s: 1.75 });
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
        const shape = new THREE.Shape([new THREE.Vector2(-1.6, 0), new THREE.Vector2(1.4, 0), new THREE.Vector2(1.4, 0.75)]);
        const geo = new THREE.ExtrudeGeometry(shape, { depth: 3.4, bevelEnabled: false });
        geo.translate(0, 0, -1.7);
        geo.rotateY(-Math.PI / 2);
        const g = new THREE.Group();
        g.add(painted(geo, '#c98a55'));
        for (let k = 0; k < 4; k++) {
          const s = box(3.3, 0.05, 0.3, k % 2 ? '#e5402f' : '#fff0d2', 0, 0.12 + k * 0.17, -1.05 + k * 0.68);
          s.rotation.x = -0.245;
          g.add(s);
        }
        put(g, 0.03);
      }
    });
    this.chunks('heuballen', hay);
    SHEEP.forEach(() => {
      const q = this.stage.prop('schaf');
      q.scale.setScalar(1.25);
      this.sheep.push(q);
      this.group.add(q);
    });
  }

  /** Abschnittsweise bündeln, damit nur gezeichnet wird, was in der Nähe ist. */
  private chunks(name: string, spots: Spot[], color?: string): void {
    for (let i = 0; i < spots.length; i += 14) this.group.add(this.stage.many(name, spots.slice(i, i + 14), color));
  }

  private scenery(): void {
    const rnd = mulberry32(11);
    const trees: Record<string, Spot[]> = { baum: [], baum_rosa: [], tanne: [], busch: [] };
    for (let s = 4; s < TRACK_LEN - 4; s += 5.5) {
      for (const side of [-1, 1]) {
        const kind = s > 700 ? (rnd() < 0.75 ? 'tanne' : 'baum') : rnd() < 0.3 ? 'baum_rosa' : rnd() < 0.72 ? 'baum' : 'busch';
        if (rnd() < 0.78) trees[kind].push(this.spot(s + rnd() * 4, side * (8.4 + rnd() * 2.1), rnd() * 6, kind === 'busch' ? 0.9 + rnd() * 0.4 : 1.15 + rnd() * 0.6, -0.05));
      }
    }
    for (const [k, list] of Object.entries(trees)) for (let i = 0; i < list.length; i += 6) this.group.add(this.stage.forest(k, list.slice(i, i + 6)));

    // Zaun: Pfosten und Latten
    const posts: THREE.Matrix4[] = [];
    const rails: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let s = 0; s < TRACK_LEN - 3; s += 3) {
      for (const side of [-1, 1]) {
        const a = onTrack(s, side * (EDGE + 0.75));
        const b = onTrack(s + 3, side * (EDGE + 0.75));
        posts.push(new THREE.Matrix4().makeTranslation(a.x, a.y + 0.32, a.z));
        const va = new THREE.Vector3(a.x, a.y + 0.48, a.z);
        const vb = new THREE.Vector3(b.x, b.y + 0.48, b.z);
        const len = va.distanceTo(vb);
        const m = new THREE.Matrix4().lookAt(vb, va, up);
        m.setPosition(va.lerp(vb, 0.5)).scale(new THREE.Vector3(1, 1, len));
        rails.push(m);
      }
    }
    for (const [list, geo, color] of [[posts, new THREE.BoxGeometry(0.16, 0.95, 0.16), '#fff0d2'], [rails, new THREE.BoxGeometry(0.07, 0.17, 1), '#f6dcae']] as const) {
      for (let i = 0; i < list.length; i += 60) {
        const part = list.slice(i, i + 60);
        const inst = new THREE.InstancedMesh(painted(geo, color).geometry, finish('bemalt'), part.length);
        part.forEach((m, k) => inst.setMatrixAt(k, m));
        inst.castShadow = true;
        this.group.add(inst);
      }
    }
    const fixed = new THREE.Group();
    for (const s of [START + 3.4, FINISH]) {
      const arch = this.stage.prop('torbogen');
      const p = onTrack(s, 0);
      arch.position.set(p.x, p.y, p.z);
      arch.rotation.y = p.a + Math.PI;
      arch.scale.setScalar(1.08);
      this.group.add(arch);
      // Schachbrett auf der Strasse
      for (let i = 0; i < 18; i++) {
        for (let k = 0; k < 2; k++) {
          const q = onTrack(s + k * 0.5, -4.34 + i * 0.51);
          const tile = box(0.51, 0.02, 0.5, (i + k) % 2 ? '#33232e' : '#fffaf0', q.x, q.y + 0.05, q.z);
          tile.castShadow = false;
          tile.rotation.y = p.a;
          fixed.add(tile);
        }
      }
    }
    // Wegweiser in scharfen Kurven, Häuser am Ziel
    for (let s = 60; s < TRACK_LEN - 60; s += 38) {
      const k = trackAt(s + 14).k;
      if (Math.abs(k) < 0.02) continue;
      const sign = this.stage.prop('wegweiser');
      const at = this.spot(s, k > 0 ? -7.3 : 7.3, Math.PI);
      sign.position.set(at.x, at.y!, at.z);
      sign.rotation.y = at.r!;
      sign.scale.set(k > 0 ? 1.6 : -1.6, 1.6, 1.6);
      fixed.add(sign);
    }
    const walls = ['#fbe9c6', '#f3b8a0', '#f6cf8f', '#cfe3cf'];
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1;
      const at = this.spot(FINISH - 26 + Math.floor(i / 2) * 8, side * 10.4, side > 0 ? -Math.PI / 2 : Math.PI / 2);
      const h = house(4.4, 3.8 + (i % 3) * 0.6, 3, walls[i % 4], i % 3 ? '#c9573a' : '#d3694a');
      h.position.set(at.x, at.y!, at.z);
      h.rotation.y = at.r!;
      fixed.add(h);
    }
    this.group.add(bake(fixed));
    const fans: Spot[] = [];
    for (let i = 0; i < 9; i++) fans.push(this.spot(START - 8 + i * 3, i % 2 ? 8 : -8, i % 2 ? -Math.PI / 2 : Math.PI / 2, 1.3), this.spot(FINISH - 10 + i * 2.2, i % 2 ? 8 : -8, i % 2 ? -Math.PI / 2 : Math.PI / 2, 1.3));
    this.group.add(this.stage.many('schaf', fans.filter((_, i) => i % 2 === 0)), this.stage.many('huhn', fans.filter((_, i) => i % 2 === 1).map((p) => ({ ...p, s: 1.8 }))));
    const sky: [number, number, number, number][] = [];
    for (let s = 0; s < TRACK_LEN; s += 34) {
      const p = onTrack(s, (s / 34) % 2 < 1 ? -32 - rnd() * 20 : 32 + rnd() * 20);
      sky.push([p.x, p.y - 12 + rnd() * 18, p.z, 3 + rnd() * 3]);
    }
    this.group.add(clouds(sky));
  }

  private cart(id: PlayerId): Cart {
    const look = this.players.get(id)!;
    const color = FAIR_COLORS[look.color];
    const root = new THREE.Group();
    const inner = this.stage.model('seifenkiste_leicht').scene.clone();
    paint(inner, color.hex);
    onlySymbol(inner, color.symbol);
    root.add(inner);
    root.scale.setScalar(SIZE);
    const driver = this.figure(id, 1.2);
    driver.play('fahren', 0);
    driver.root.position.set(0, 0.6 - driver.hips, -0.5);
    root.add(driver.root);
    driver.tag(true, false, 0.9);
    const umbrella = this.stage.prop('schirm', color.hex);
    umbrella.position.set(0, 0.95, -0.7);
    root.add(umbrella);
    this.group.add(root);
    const c: Cart = { root, wheels: ['rad_vl', 'rad_vr', 'rad_hl', 'rad_hr'].map((n) => inner.getObjectByName(n) ?? inner.getObjectByName(`${n}_netz`)!), driver, umbrella, spin: 0 };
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
      const place = node('div', 'f-platz', t);
      const item = node('div', 'f-item gross', t);
      const bar = node('i', '', node('div', 'f-drift', t));
      const note = node('div', 'f-ruf klein', t);
      return { id, cam: new THREE.PerspectiveCamera(64, 1, 0.1, 600), yaw: NaN, shadow: new THREE.Vector3(), place, item, note, bar };
    });
    // Streckenleiste: Wer ist wo?
    const strip = node('div', 'f-strecke', this.hud);
    const dots = new Map<PlayerId, HTMLElement>();
    for (const k of s.p) {
      const d = node('i', this.local.includes(k.id) ? 'ich' : '', strip);
      d.style.setProperty('--c', this.hex(k.id));
      dots.set(k.id, d);
    }
    this.map = { dots };
  }

  update(s: RaceState, fx: FairFx[], dt: number, time: number): void {
    if (!this.map) this.build(s);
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
      t.bar.style.transform = `scaleX(${Math.min(1, k.charge / 1.6)})`;
      t.bar.parentElement!.style.opacity = k.charge > 0.05 ? '1' : '0';
      t.bar.classList.toggle('voll', k.charge > 0.7);
      const text = k.fin > 0 ? (k.rank === 1 ? 'Gewonnen!' : `${k.rank}. Platz!`) : s.closing > 0 ? `Noch ${Math.ceil(s.closing)} s` : '';
      setText(t.note, text);
      t.note.classList.toggle('an', text !== '');
    }
    for (const k of s.p) this.map!.dots.get(k.id)!.style.left = `${Math.min(100, Math.max(0, ((k.s - START) / (FINISH - START)) * 100))}%`;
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
    c.spin = k.spin > 0 ? c.spin + dt * 13 : 0;
    const slide = k.drift * -0.28;
    c.root.position.set(p.x, p.y + 0.02 + k.y + Math.sin(time * 31 + k.s) * 0.012 * Math.min(1, k.v / 10), p.z);
    // Nase in Fahrtrichtung, mit Gefälle und Kurvenlage.
    const nose = k.y > 0.05 ? -0.12 : p.slope;
    c.root.rotation.set(nose, p.a - k.a + slide + c.spin, -p.bank * Math.cos(k.a) - k.st * 0.05, 'YXZ');
    for (const w of c.wheels) w.rotation.x += (k.v * dt) / 0.34;
    c.driver.play(k.fin > 0 ? 'jubel' : 'fahren');
    if (k.fin > 0) c.driver.root.position.y = 0.6 - c.driver.hips + 0.3;
    c.driver.update(dt);
    c.driver.mouth(k.spin > 0 || k.boost > 0.2 || k.y > 0.1);
    c.driver.root.rotation.z = damp(c.driver.root.rotation.z, k.st * 0.22, 8, dt);
    c.umbrella.visible = k.shield > 0;
    const back = { x: p.x - Math.sin(p.a) * 1.2, y: p.y + k.y + 0.25, z: p.z - Math.cos(p.a) * 1.2 };
    if (k.boost > 0 && Math.random() < dt * 50) this.stage.fx.burst(back, ['#ffffff', '#bfefff', '#ffe08a'], { n: 1, speed: 1.4, up: 1, g: 1, size: 0.16, life: 0.6 });
    if (k.drift !== 0 && Math.random() < dt * 45) this.stage.fx.burst(back, k.charge > 1.6 ? ['#ff7a2a'] : k.charge > 0.7 ? ['#39b8d8'] : ['#f3dfbf'], { n: 1, speed: 1.5, up: 1.4, size: 0.12, life: 0.45, g: 4 });
    if (Math.abs(k.d) > ROAD && k.v > 5 && Math.random() < dt * 25) this.stage.fx.burst(back, ['#8fc25a', '#d9a56c'], { n: 1, speed: 1, up: 1.6, size: 0.1, life: 0.5 });
  }

  /** Verfolgerkamera: folgt der Richtung etwas träge und geht bei Schub auf. */
  private chase(t: Seat, k: Kart, dt: number): void {
    const p = onTrack(k.s, k.d);
    const yaw = p.a - k.a * 0.55;
    t.yaw = Number.isNaN(t.yaw) ? yaw : t.yaw + angleDiff(t.yaw, yaw) * (1 - Math.exp(-5.5 * dt));
    const back = 4.5;
    const h = onTrack(k.s - 4, k.d * 0.9);
    t.cam.position.set(p.x - Math.sin(t.yaw) * back, damp(t.cam.position.y || h.y, Math.max(h.y, p.y) + 2.35 + k.y * 0.5, 12, dt), p.z - Math.cos(t.yaw) * back);
    const f = onTrack(k.s + 7, k.d * 0.6);
    t.cam.lookAt(p.x + Math.sin(t.yaw) * 5, f.y + 0.9 + k.y * 0.4, p.z + Math.cos(t.yaw) * 5);
    t.cam.fov = damp(t.cam.fov, 62 + k.v * 0.35 + (k.boost > 0 ? 9 : 0), 5, dt);
    t.shadow.set(p.x + Math.sin(t.yaw) * 7, p.y, p.z + Math.cos(t.yaw) * 7);
  }

  private event(e: FairFx): void {
    // Orte kommen in Streckenkoordinaten: x = quer, z = Weg.
    const p = onTrack(e.z ?? 0, e.x ?? 0);
    const at = { x: p.x, y: p.y + 0.7, z: p.z };
    const { fx } = this.stage;
    const word = (text: string, color = '#ffffff') => fx.word(text, { ...at, y: at.y + 1.6 }, color, 0.055, 0.8);
    switch (e.k) {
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
