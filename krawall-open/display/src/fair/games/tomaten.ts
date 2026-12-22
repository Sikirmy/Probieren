// Tomatenschlacht: 3D-Shooter auf dem Wochenmarkt. Kamera hinter der Figur; die Tomate landet dort, wo das
// Fadenkreuz hinzeigt. Marktstände brechen nach genug Treffern zusammen und geben dann keine Deckung mehr.

import { angleDiff, clamp, wrapAngle } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { MiniGame, idle, most, rankBy } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export interface Block {
  k: 'kiste' | 'stand' | 'brunnen' | 'fass';
  x: number;
  z: number;
  /** Halbe Breite/Tiefe und Höhe. */
  w: number;
  d: number;
  h: number;
  /** Drehung für die Ansicht (Vielfache von 90°). */
  r: number;
  /** Unterste Höhe (gestapelte Kisten). */
  y?: number;
}

export const MARKET = { w: 14, d: 11 };

function layout(): Block[] {
  const out: Block[] = [{ k: 'brunnen', x: 0, z: 0, w: 1.25, d: 1.25, h: 1.7, r: 0 }];
  const add = (b: Block) => {
    // Punktsymmetrisch, damit beide Seiten gleich gut stehen.
    out.push(b, { ...b, x: -b.x, z: -b.z, r: b.r + 2 });
  };
  add({ k: 'stand', x: -5.2, z: 4.6, w: 1.2, d: 0.5, h: 1, r: 0 });
  add({ k: 'stand', x: 4.6, z: 6.4, w: 1.2, d: 0.5, h: 1, r: 2 });
  add({ k: 'stand', x: -9.6, z: -1.6, w: 0.5, d: 1.2, h: 1, r: 1 });
  add({ k: 'stand', x: -3.4, z: -5.2, w: 1.2, d: 0.5, h: 1, r: 0 });
  for (const [x, z] of [[-1.2, 3.6], [-8.6, 7.4], [-7.6, 7.4], [6.4, 1.9], [0.2, 8.4], [-11.4, 3.0]] as const) add({ k: 'kiste', x, z, w: 0.46, d: 0.46, h: 0.92, r: 0 });
  add({ k: 'kiste', x: -8.1, z: 7.35, w: 0.46, d: 0.46, h: 1.84, r: 0, y: 0.92 });
  add({ k: 'kiste', x: 6.4, z: 2.8, w: 0.46, d: 0.46, h: 0.92, r: 0 });
  for (const [x, z] of [[-3.0, 1.2], [10.6, 5.4], [-5.8, -2.2]] as const) add({ k: 'fass', x, z, w: 0.36, d: 0.36, h: 0.9, r: 0 });
  return out;
}

export const BLOCKS: readonly Block[] = layout();
export const STAND_HP = 7;
export const AMMO = 8;
export const TOMATO_TIME = 120;

export interface ShooterPlayer {
  id: PlayerId;
  team: number;
  x: number;
  y: number;
  z: number;
  a: number;
  /** Neigung des Blicks (hoch positiv). */
  pit: number;
  hp: number;
  ammo: number;
  /** > 0: lädt nach (Restzeit). */
  rl: number;
  dead: number;
  /** Frisch zurück: kurz unverwundbar. */
  safe: number;
  melon: boolean;
  v: number;
  hit: number;
  k: number;
  d: number;
}

export interface ShooterState {
  t: number;
  left: number;
  duo: boolean;
  target: number;
  score: number[];
  p: ShooterPlayer[];
  shots: { n: number; x: number; y: number; z: number; big: boolean; team: number }[];
  stands: number[];
  melon: { x: number; z: number } | null;
}

/** Kamera hinter der rechten Schulter – Spiel und Ansicht benutzen dieselbe. */
export function shoulderCam(p: { x: number; y: number; z: number; a: number; pit: number }): { x: number; y: number; z: number; dx: number; dy: number; dz: number } {
  const sa = Math.sin(p.a);
  const ca = Math.cos(p.a);
  const cp = Math.cos(p.pit);
  const dx = sa * cp;
  const dy = Math.sin(p.pit);
  const dz = ca * cp;
  let back = 3.1;
  // Der Markt ist von Häusern umgeben: Die Kamera bleibt davor.
  const limX = MARKET.w + 0.3;
  const limZ = MARKET.d + 0.3;
  const ox = clamp(p.x - ca * 0.8, -limX, limX);
  const oz = clamp(p.z + sa * 0.8, -limZ, limZ);
  const oy = p.y + 1.75;
  // Nicht in Stände und Kisten hinein.
  for (const b of BLOCKS) {
    if (b.h < 1.5) continue;
    const t = rayBox(ox, oy, oz, -dx, -dy, -dz, b, 0.25);
    if (t !== null) back = Math.min(back, Math.max(0.5, t - 0.1));
  }
  for (const [o, d, lim] of [[ox, -dx, limX], [oz, -dz, limZ]]) {
    if (Math.abs(d) > 1e-6) back = Math.min(back, Math.max(0.5, (Math.sign(d) * lim - o) / d));
  }
  return { x: clamp(ox - dx * back, -limX, limX), y: Math.max(0.4, oy - dy * back), z: clamp(oz - dz * back, -limZ, limZ), dx, dy, dz };
}

function rayBox(x: number, y: number, z: number, dx: number, dy: number, dz: number, b: Block, pad = 0): number | null {
  let lo = 0;
  let hi = 1e9;
  for (const [o, d, mn, mx] of [
    [x, dx, b.x - b.w - pad, b.x + b.w + pad],
    [y, dy, 0, b.h + pad],
    [z, dz, b.z - b.d - pad, b.z + b.d + pad],
  ]) {
    if (Math.abs(d) < 1e-6) {
      if (o < mn || o > mx) return null;
      continue;
    }
    const a = (mn - o) / d;
    const c = (mx - o) / d;
    lo = Math.max(lo, Math.min(a, c));
    hi = Math.min(hi, Math.max(a, c));
  }
  return lo <= hi ? lo : null;
}

interface Shot {
  n: number;
  by: PlayerId;
  team: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  big: boolean;
  life: number;
}

const V = 20;
const G = 9;
const R = 0.38;

export class Tomaten extends MiniGame<ShooterState> {
  readonly id = 'tomaten';
  state: ShooterState;
  private shots: Shot[] = [];
  private count = 0;
  private melonIn = 15;
  private readonly cool = new Map<PlayerId, number>();
  private readonly vy = new Map<PlayerId, number>();
  private readonly calm = new Map<PlayerId, number>();
  private readonly mind = new Map<PlayerId, { way: number; think: number; strafe: number; err: number; burst: number; path: number[] }>();
  private readonly way: { x: number; z: number }[] = [];
  private readonly links: number[][] = [];

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    // Gerade Zahl: zwei Teams. Ungerade: jeder gegen jeden.
    const duo = slots.length % 2 === 0;
    const teams = duo ? this.teams() : slots.map((s) => [s.id]);
    const p = teams.flatMap((ids, team) => ids.map((id): ShooterPlayer => ({ id, team, x: 0, y: 0, z: 0, a: 0, pit: -0.05, hp: 3, ammo: AMMO, rl: 0, dead: 0, safe: 1.5, melon: false, v: 0, hit: 0, k: 0, d: 0 })));
    this.state = { t: 0, left: TOMATO_TIME, duo, target: duo ? 6 + slots.length : 8, score: teams.map(() => 0), p, shots: [], stands: BLOCKS.map((b) => (b.k === 'stand' ? STAND_HP : 0)), melon: null };
    for (let x = -12; x <= 12; x += 3) {
      for (let z = -9; z <= 9; z += 3) if (!this.blocked(x, z, 0.5)) this.way.push({ x, z });
    }
    this.way.forEach((a, i) => {
      this.links[i] = this.way.map((b, j) => (i !== j && Math.hypot(a.x - b.x, a.z - b.z) < 4.6 && this.walkable(a, b) ? j : -1)).filter((j) => j >= 0);
    });
    p.forEach((q) => this.spawn(q, true));
  }

  private solid(i: number): boolean {
    return BLOCKS[i].k !== 'stand' || this.state.stands[i] > 0;
  }

  private blocked(x: number, z: number, r: number): boolean {
    return Math.abs(x) > MARKET.w - r || Math.abs(z) > MARKET.d - r || BLOCKS.some((b, i) => (!this.state || this.solid(i)) && Math.abs(x - b.x) < b.w + r && Math.abs(z - b.z) < b.d + r);
  }

  private walkable(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    for (let i = 1; i < 10; i++) if (this.blocked(a.x + ((b.x - a.x) * i) / 10, a.z + ((b.z - a.z) * i) / 10, 0.45)) return false;
    return true;
  }

  private sees(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): boolean {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    return !BLOCKS.some((q, i) => {
      if (!this.solid(i)) return false;
      const t = rayBox(a.x, a.y + 1.3, a.z, dx / d, dy / d, dz / d, q);
      return t !== null && t < d;
    });
  }

  private spawn(p: ShooterPlayer, first = false): void {
    // Zu Beginn auf der eigenen Seite, später möglichst weit weg von Gegnern.
    const s = this.state;
    const foes = s.p.filter((q) => q.team !== p.team && q.dead <= 0);
    let best = this.way[0];
    let score = -1e9;
    for (const w of this.way) {
      const side = s.duo ? (p.team === 0 ? w.z : -w.z) : 0;
      const near = Math.min(20, ...foes.map((f) => Math.hypot(f.x - w.x, f.z - w.z)));
      const mates = Math.min(3, ...s.p.filter((q) => q !== p && q.dead <= 0).map((q) => Math.hypot(q.x - w.x, q.z - w.z)));
      const v = (first ? side * 2 : near) + mates * 3 + this.rnd() * (first ? 2 : 5);
      if (v > score) {
        score = v;
        best = w;
      }
    }
    Object.assign(p, { x: best.x, y: 0, z: best.z, a: Math.atan2(-best.x, -best.z), pit: -0.06, hp: 3, ammo: AMMO, rl: 0, dead: 0, safe: 1.6, melon: false, hit: 0 });
    this.vy.set(p.id, 0);
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.left = Math.max(0, TOMATO_TIME - s.t);
    this.melonIn -= dt;
    if (!s.melon && this.melonIn <= 0) {
      const spots = this.way.filter((w) => Math.hypot(w.x, w.z) < 6);
      s.melon = { ...this.pick(spots) };
      this.emit('plopp', { x: s.melon.x, y: 0.6, z: s.melon.z });
    }
    for (const p of s.p) {
      if (p.dead > 0) {
        p.dead -= dt;
        if (p.dead <= 0) this.spawn(p);
        continue;
      }
      this.control(p, input(p.id), dt);
    }
    this.fly(dt);
    s.shots = this.shots.map((q) => ({ n: q.n, x: q.x, y: q.y, z: q.z, big: q.big, team: q.team }));
    if (s.left <= 0 || Math.max(...s.score) >= s.target) this.over = true;
  }

  private control(p: ShooterPlayer, inp: FairInput, dt: number): void {
    const s = this.state;
    p.a = wrapAngle(p.a - inp.ax);
    p.pit = clamp(p.pit + inp.ay, -0.7, 0.6);
    p.safe = Math.max(0, p.safe - dt);
    p.hit = Math.max(0, p.hit - dt);
    const cool = Math.max(0, (this.cool.get(p.id) ?? 0) - dt);
    this.cool.set(p.id, cool);
    const calm = (this.calm.get(p.id) ?? 0) + dt;
    this.calm.set(p.id, calm);
    if (p.hp < 3 && calm > 6) {
      p.hp++;
      this.calm.set(p.id, 3);
    }
    const len = Math.min(1, Math.hypot(inp.mx, inp.my));
    const sp = 5 * (p.hit > 0 ? 0.6 : 1);
    const sa = Math.sin(p.a);
    const ca = Math.cos(p.a);
    p.v = len * sp;
    this.slide(p, (sa * inp.my - ca * inp.mx) * sp * dt, (ca * inp.my + sa * inp.mx) * sp * dt);

    // Springen – auch auf Kisten.
    const floor = this.floor(p);
    let vy = this.vy.get(p.id) ?? 0;
    if (p.y <= floor + 0.02 && vy <= 0) {
      p.y = floor;
      vy = 0;
      if (inp.ev.some((e) => e.e === 'c')) {
        vy = 6.6;
        this.emit('hopp', p, p.id);
      }
    }
    if (p.y > floor || vy > 0) {
      vy -= 17 * dt;
      p.y = Math.max(floor, p.y + vy * dt);
      if (p.y === floor) vy = 0;
    }
    this.vy.set(p.id, vy);

    if (s.melon && Math.hypot(p.x - s.melon.x, p.z - s.melon.z) < 0.95) {
      s.melon = null;
      this.melonIn = 18;
      p.melon = true;
      this.emit('nimm', p, p.id);
      this.buzz.push({ id: p.id, k: 'pickup' });
    }

    if (p.rl > 0) {
      p.rl -= dt;
      if (p.rl <= 0) {
        p.rl = 0;
        p.ammo = AMMO;
      }
    } else if ((inp.ev.some((e) => e.e === 'b' || e.e === 'shake') && p.ammo < AMMO) || p.ammo === 0) {
      p.rl = 1.15;
      this.emit('laden', p, p.id);
    }
    if ((inp.a || inp.ev.some((e) => e.e === 'a')) && cool <= 0 && p.rl <= 0 && p.ammo > 0) this.shoot(p);
  }

  private floor(p: ShooterPlayer): number {
    let h = 0;
    BLOCKS.forEach((b, i) => {
      if (this.solid(i) && Math.abs(p.x - b.x) < b.w + R * 0.7 && Math.abs(p.z - b.z) < b.d + R * 0.7 && p.y >= b.h - 0.12) h = Math.max(h, b.h);
    });
    return h;
  }

  private slide(p: ShooterPlayer, dx: number, dz: number): void {
    p.x = clamp(p.x + dx, -MARKET.w + R, MARKET.w - R);
    p.z = clamp(p.z + dz, -MARKET.d + R, MARKET.d - R);
    BLOCKS.forEach((b, i) => {
      if (!this.solid(i) || p.y >= b.h - 0.12) return;
      const ox = b.w + R - Math.abs(p.x - b.x);
      const oz = b.d + R - Math.abs(p.z - b.z);
      if (ox <= 0 || oz <= 0) return;
      if (ox < oz) p.x = b.x + Math.sign(p.x - b.x || 1) * (b.w + R);
      else p.z = b.z + Math.sign(p.z - b.z || 1) * (b.d + R);
    });
    for (const q of this.state.p) {
      if (q === p || q.dead > 0) continue;
      const ex = p.x - q.x;
      const ez = p.z - q.z;
      const d = Math.hypot(ex, ez) || 0.01;
      if (d < 0.8 && Math.abs(p.y - q.y) < 1.2) {
        p.x = q.x + (ex / d) * 0.8;
        p.z = q.z + (ez / d) * 0.8;
      }
    }
  }

  private shoot(p: ShooterPlayer): void {
    const c = shoulderCam(p);
    // Wohin zeigt das Fadenkreuz? Gegner in der Nähe der Linie ziehen den Schuss etwas an.
    let far = 22;
    if (c.dy < -0.01) far = Math.min(far, c.y / -c.dy);
    BLOCKS.forEach((b, i) => {
      if (!this.solid(i)) return;
      const t = rayBox(c.x, c.y, c.z, c.dx, c.dy, c.dz, b);
      if (t !== null && t > 3) far = Math.min(far, t);
    });
    let aim = { x: c.x + c.dx * far, y: c.y + c.dy * far, z: c.z + c.dz * far };
    let best = 0.085;
    for (const q of this.state.p) {
      if (q.team === p.team || q.dead > 0) continue;
      const vx = q.x - c.x;
      const vy = q.y + 0.95 - c.y;
      const vz = q.z - c.z;
      const d = Math.hypot(vx, vy, vz);
      const off = Math.acos(clamp((vx * c.dx + vy * c.dy + vz * c.dz) / d, -1, 1)) - 0.45 / d;
      if (off < best && this.sees(p, q)) {
        best = off;
        aim = { x: q.x, y: q.y + 0.95, z: q.z };
      }
    }
    const big = p.melon;
    p.melon = false;
    const m = { x: p.x + Math.sin(p.a) * 0.55 - Math.cos(p.a) * 0.28, y: p.y + 1.05, z: p.z + Math.cos(p.a) * 0.55 + Math.sin(p.a) * 0.28 };
    const dx = aim.x - m.x;
    const dy = aim.y - m.y;
    const dz = aim.z - m.z;
    const speed = big ? 15 : V;
    const T = Math.max(0.05, Math.hypot(dx, dy, dz) / speed);
    this.shots.push({ n: ++this.count, by: p.id, team: p.team, ...m, vx: dx / T, vy: dy / T + 0.5 * G * T, vz: dz / T, big, life: 3 });
    p.ammo--;
    this.cool.set(p.id, big ? 0.7 : 0.3);
    this.emit(big ? 'melone' : 'plopp', m, p.id);
    this.buzz.push({ id: p.id, k: 'shot' });
  }

  private fly(dt: number): void {
    const s = this.state;
    this.shots = this.shots.filter((q) => {
      // Zwei Teilschritte, damit schnelle Tomaten nichts überspringen.
      for (let i = 0; i < 2; i++) {
        const h = dt / 2;
        q.vy -= G * h;
        q.x += q.vx * h;
        q.y += q.vy * h;
        q.z += q.vz * h;
        for (const p of s.p) {
          if (p.team === q.team || p.dead > 0) continue;
          const cy = clamp(q.y, p.y + 0.3, p.y + 1.45);
          if (Math.hypot(q.x - p.x, q.y - cy, q.z - p.z) < (q.big ? 0.75 : 0.5)) {
            this.splat(q, p);
            return false;
          }
        }
        const wall = BLOCKS.findIndex((b, j) => this.solid(j) && Math.abs(q.x - b.x) < b.w && Math.abs(q.z - b.z) < b.d && q.y < b.h && q.y > (b.y ?? 0) - 0.05);
        if (wall >= 0 || q.y < 0.05) {
          if (wall >= 0 && BLOCKS[wall].k === 'stand') this.damage(wall, q.big ? 7 : 1);
          this.splat(q, null);
          return false;
        }
      }
      q.life -= dt;
      return q.life > 0 && Math.abs(q.x) < MARKET.w + 6 && Math.abs(q.z) < MARKET.d + 6;
    });
  }

  private damage(i: number, n: number): void {
    const s = this.state;
    s.stands[i] = Math.max(0, s.stands[i] - n);
    if (s.stands[i] === 0) this.emit('krach', { x: BLOCKS[i].x, y: 1, z: BLOCKS[i].z });
  }

  private splat(q: Shot, target: ShooterPlayer | null): void {
    const s = this.state;
    this.emit(q.big ? 'platzt' : 'platsch', q, target?.id, q.team);
    if (target) this.wound(target, q, q.big ? 3 : 1);
    if (!q.big) return;
    for (const p of s.p) if (p !== target && p.team !== q.team && p.dead <= 0 && Math.hypot(p.x - q.x, p.y + 0.8 - q.y, p.z - q.z) < 2.9) this.wound(p, q, 2);
    BLOCKS.forEach((b, i) => {
      if (b.k === 'stand' && s.stands[i] > 0 && Math.hypot(b.x - q.x, b.z - q.z) < 3) this.damage(i, 7);
    });
  }

  private wound(p: ShooterPlayer, q: Shot, n: number): void {
    const s = this.state;
    if (p.safe > 0 || p.dead > 0) return;
    p.hp -= n;
    p.hit = 0.45;
    this.calm.set(p.id, 0);
    this.buzz.push({ id: p.id, k: 'hit' });
    if (p.hp > 0) return;
    p.hp = 0;
    p.dead = 2.8;
    p.d++;
    const by = s.p.find((o) => o.id === q.by)!;
    by.k++;
    s.score[q.team]++;
    this.emit('ko', p, p.id);
    this.buzz.push({ id: p.id, k: 'stun' }, { id: by.id, k: 'holeIn' });
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const p = s.p.find((q) => q.id === id)!;
    if (p.dead > 0) return out;
    let m = this.mind.get(id);
    if (!m) this.mind.set(id, (m = { way: -1, think: 0, strafe: 1, err: 0, burst: 0, path: [] }));
    m.think -= dt;
    m.burst -= dt;
    const foes = s.p.filter((q) => q.team !== p.team && q.dead <= 0).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const foe = foes.find((q) => this.sees(p, q));
    if (m.think <= 0) {
      m.think = this.range(0.5, 1.2);
      m.strafe = this.rnd() < 0.5 ? -1 : 1;
      m.err = this.range(-0.1, 0.1);
      const goal = s.melon && this.rnd() < 0.5 ? s.melon : (foes[0] ?? this.pick(this.way));
      m.path = this.route(p, goal);
      if (this.rnd() < 0.1) out.ev.push({ e: 'c' });
    }
    let wx = 0;
    let wz = 0;
    const next = m.path[0] !== undefined ? this.way[m.path[0]] : null;
    if (next) {
      wx = next.x - p.x;
      wz = next.z - p.z;
      if (Math.hypot(wx, wz) < 0.8) m.path.shift();
    }
    let look = Math.atan2(wx, wz);
    if (foe) {
      const d = Math.hypot(foe.x - p.x, foe.z - p.z);
      look = Math.atan2(foe.x - p.x, foe.z - p.z) + m.err;
      // Die Schulterkamera sitzt rechts: etwas nach links ausgleichen.
      const pit = Math.atan2(foe.y + 0.95 - (p.y + 1.75), d + 0.4);
      out.ay = clamp(pit - p.pit, -1.5 * dt, 1.5 * dt);
      if (d < 7) {
        const side = look + (Math.PI / 2) * m.strafe;
        wx = Math.sin(side) - (d < 3.5 ? Math.sin(look) : 0);
        wz = Math.cos(side) - (d < 3.5 ? Math.cos(look) : 0);
      }
      const off = Math.abs(angleDiff(p.a, look));
      if (off < 0.12 && d < 15 && m.burst <= 0) {
        out.a = true;
        m.burst = this.range(0.45, 1.0);
      }
    }
    out.ax = -clamp(angleDiff(p.a, look), -2.7 * dt, 2.7 * dt);
    const l = Math.hypot(wx, wz);
    if (l > 0.1) {
      const sa = Math.sin(p.a);
      const ca = Math.cos(p.a);
      out.my = ((wx * sa + wz * ca) / l) * 0.85;
      out.mx = ((-wx * ca + wz * sa) / l) * 0.85;
    }
    if (p.ammo < 3 && !foe) out.ev.push({ e: 'b' });
    return out;
  }

  /** Breitensuche über die Wegpunkte. */
  private route(from: { x: number; z: number }, to: { x: number; z: number }): number[] {
    const near = (q: { x: number; z: number }) => {
      let best = 0;
      let d = 1e9;
      this.way.forEach((w, i) => {
        const e = Math.hypot(w.x - q.x, w.z - q.z) + (this.walkable(q, w) ? 0 : 6);
        if (e < d) {
          d = e;
          best = i;
        }
      });
      return best;
    };
    const a = near(from);
    const b = near(to);
    const prev = new Map<number, number>([[a, -1]]);
    const queue = [a];
    while (queue.length > 0) {
      const i = queue.shift()!;
      if (i === b) break;
      for (const j of this.links[i]) {
        if (!prev.has(j)) {
          prev.set(j, i);
          queue.push(j);
        }
      }
    }
    if (!prev.has(b)) return [a];
    const path: number[] = [];
    for (let i = b; i !== -1; i = prev.get(i)!) path.unshift(i);
    return path;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const own = s.score[p.team];
    const other = Math.max(...s.score.filter((_, i) => i !== p.team));
    return { big: `${own} : ${other}`, small: p.dead > 0 ? 'Gleich zurück …' : `Noch ${Math.ceil(s.left)} s`, pips: p.ammo, pipsMax: AMMO, a: p.rl > 0 ? 0 : 1, b: p.rl > 0 ? 1 - p.rl / 1.15 : 1, item: p.melon ? 'Melone!' : null, off: p.dead > 0 };
  }

  result() {
    const s = this.state;
    const ranks = rankBy(s.score.map((v, i) => ({ id: String(i), v })), (q) => q.v).map((g) => g.flatMap((t) => s.p.filter((p) => p.team === Number(t)).map((p) => p.id)));
    const best = most(s.p, (p) => p.k, 2);
    return { ranks, prizes: best ? [{ id: best.id, text: `Salatkönig: ${best.k} Volltreffer` }] : [] };
  }
}
