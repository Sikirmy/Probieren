// Kellner-Chaos: Teller an der Theke stapeln, zu den Tischen mit Klingel tragen – und nichts fallen lassen.

import { angleDiff, clamp } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { MiniGame, idle, most, rankBy } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export interface WaiterPlayer {
  id: PlayerId;
  x: number;
  z: number;
  a: number;
  v: number;
  /** Teller auf dem Tablett. */
  n: number;
  /** Schieflage des Stapels in Weltrichtung; bei Länge 1 fällt etwas herunter. */
  ox: number;
  oz: number;
  pts: number;
  /** Pause bis zum nächsten Dash und Restzeit des laufenden. */
  cd: number;
  da: number;
  hit: number;
}

export interface WaiterState {
  t: number;
  left: number;
  p: WaiterPlayer[];
  /** Gewünschte Teller je Tisch, 0 = zufrieden. */
  tables: { want: number; wait: number }[];
  /** Tänzer, die im Weg sind. */
  guests: { x: number; z: number; a: number }[];
  puddles: { x: number; z: number }[];
}

export const ROOM = { w: 8.4, d: 5.6 };
export const TABLES = [
  { x: -5.6, z: -0.4 },
  { x: 0, z: 0.1 },
  { x: 5.6, z: -0.4 },
  { x: -3.4, z: 3.5 },
  { x: 3.4, z: 3.5 },
  { x: 7.3, z: 3.6 },
  { x: -7.3, z: 3.6 },
];
export const TABLE_R = 0.86;
export const WAITER_TIME = 95;
export const MAX_PLATES = 8;
export const DASH_WAIT = 1.8;
/** Theke an der Rückwand: Hier füllt sich das Tablett. */
export const COUNTER = { x: 3.4, z: -4.1 };

export class Kellner extends MiniGame<WaiterState> {
  readonly id = 'kellner';
  state: WaiterState;
  private readonly m = new Map<PlayerId, { vx: number; vz: number; ox: number; oz: number; load: number; give: number; dropped: number; goal: number; full: number; stuck: number; dx: number; dz: number; hits: Set<PlayerId>; shoved: number }>();
  private guestGoal: { x: number; z: number }[] = [];
  private nextOrder = 0;

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const n = slots.length;
    this.state = {
      t: 0, left: WAITER_TIME,
      p: this.shuffled(slots).map((s, i) => ({ id: s.id, x: (i - (n - 1) / 2) * 1.5, z: 1.9, a: Math.PI, v: 0, n: 0, ox: 0, oz: 0, pts: 0, cd: 0, da: 0, hit: 0 })),
      tables: TABLES.map(() => ({ want: 0, wait: 0 })),
      guests: [0, 1, 2].map((i) => ({ x: -4 + i * 4, z: 2 - i, a: 0 })),
      puddles: [{ x: -2.9, z: 1.1 }, { x: 3.1, z: 1.4 }],
    };
    for (const s of slots) this.m.set(s.id, { vx: 0, vz: 0, ox: 0, oz: 0, load: 0, give: 0, dropped: 0, goal: -1, full: 3, stuck: 0, dx: 0, dz: 0, hits: new Set(), shoved: 0 });
    this.guestGoal = this.state.guests.map(() => this.spot());
    for (let i = 0; i < 2; i++) this.order();
  }

  private spot(): { x: number; z: number } {
    return { x: this.range(-ROOM.w + 1, ROOM.w - 1), z: this.range(-2.6, ROOM.d - 0.8) };
  }

  private order(): void {
    const free = this.state.tables.map((t, i) => (t.want === 0 ? i : -1)).filter((i) => i >= 0);
    if (free.length === 0) return;
    const i = this.pick(free);
    this.state.tables[i] = { want: 2 + Math.floor(this.rnd() * 3), wait: 0 };
    this.emit('klingel', { x: TABLES[i].x, y: 1.6, z: TABLES[i].z });
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.left = Math.max(0, WAITER_TIME - s.t);
    if (s.left <= 0) {
      this.over = true;
      return;
    }
    const active = s.tables.filter((t) => t.want > 0).length;
    this.nextOrder -= dt;
    if (active < Math.min(5, 1 + Math.ceil(s.p.length * 0.6)) && this.nextOrder <= 0) {
      this.order();
      this.nextOrder = 1.2;
    }
    for (const t of s.tables) if (t.want > 0) t.wait += dt;

    s.guests.forEach((g, i) => {
      const goal = this.guestGoal[i];
      const dx = goal.x - g.x;
      const dz = goal.z - g.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.4 || this.rnd() < dt * 0.12) this.guestGoal[i] = this.spot();
      const v = 1.15;
      g.x += (dx / (d || 1)) * v * dt;
      g.z += (dz / (d || 1)) * v * dt;
      g.a += angleDiff(g.a, Math.atan2(dx, dz)) * Math.min(1, dt * 5);
      this.tablesOut(g, 0.45);
    });
    for (const p of s.p) this.move(p, input(p.id), dt);
    this.bump();
  }

  private tablesOut(p: { x: number; z: number }, r: number): boolean {
    let touched = false;
    for (const t of TABLES) {
      const dx = p.x - t.x;
      const dz = p.z - t.z;
      const d = Math.hypot(dx, dz) || 0.01;
      if (d < TABLE_R + r) {
        p.x = t.x + (dx / d) * (TABLE_R + r);
        p.z = t.z + (dz / d) * (TABLE_R + r);
        touched = true;
      }
    }
    return touched;
  }

  private move(p: WaiterPlayer, inp: FairInput, dt: number): void {
    const s = this.state;
    const m = this.m.get(p.id)!;
    p.cd = Math.max(0, p.cd - dt);
    p.hit = Math.max(0, p.hit - dt);
    p.da = Math.max(0, p.da - dt);
    const wet = s.puddles.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.75);
    const max = 4.6 - p.n * 0.16;
    const grip = (wet ? 1.2 : 6.5) * (p.hit > 0 ? 0.3 : 1);
    const vx0 = m.vx;
    const vz0 = m.vz;
    m.vx += (inp.mx * max - m.vx) * Math.min(1, grip * dt);
    m.vz += (-inp.my * max - m.vz) * Math.min(1, grip * dt);
    if (p.cd <= 0 && inp.ev.some((e) => e.e === 'a' || e.e === 'swing')) {
      p.cd = DASH_WAIT;
      p.da = 0.24;
      m.hits.clear();
      const l = Math.hypot(inp.mx, inp.my);
      [m.dx, m.dz] = l > 0.2 ? [inp.mx / l, -inp.my / l] : [Math.sin(p.a), Math.cos(p.a)];
      p.a = Math.atan2(m.dx, m.dz);
      this.emit('dash', { x: p.x, y: 0.8, z: p.z }, p.id);
    }
    if (p.da > 0) {
      m.vx = m.dx * 11.5;
      m.vz = m.dz * 11.5;
      for (const q of s.p) {
        const [ex, ez] = [q.x - p.x, q.z - p.z];
        const d = Math.hypot(ex, ez) || 0.01;
        if (q === p || d > 1.45 || m.hits.has(q.id) || (ex * m.dx + ez * m.dz) / d < -0.2) continue;
        m.hits.add(q.id);
        m.shoved++;
        // Zur Seite weg aus der Bahn, damit man selbst durchkommt.
        this.knock(q, m.dx * 0.55 + (ex / d) * 0.75, m.dz * 0.55 + (ez / d) * 0.75, 6.2);
        this.emit('bumm', { x: (p.x + q.x) / 2, y: 0.9, z: (p.z + q.z) / 2 }, p.id, 5);
      }
    }
    p.x = clamp(p.x + m.vx * dt, -ROOM.w, ROOM.w);
    p.z = clamp(p.z + m.vz * dt, -4.35, ROOM.d);
    if (this.tablesOut(p, 0.42)) {
      m.vx *= 0.8;
      m.vz *= 0.8;
    }
    p.v = Math.hypot(m.vx, m.vz);
    if (Math.hypot(inp.mx, inp.my) > 0.12) p.a += angleDiff(p.a, Math.atan2(inp.mx, -inp.my)) * Math.min(1, dt * 9);

    // Der Stapel: Er bleibt zurück, wenn man losrennt, und schwappt nach vorn beim Bremsen. Je höher, desto schlimmer.
    if (p.n > 0) {
      const tall = 0.55 + p.n * 0.13;
      // Beim Dash hält man das Tablett fest: Der Stapel schwankt, fällt aber nur, wenn er schon hoch ist.
      const push = 0.85 * tall * (p.da > 0 || p.cd > DASH_WAIT - 0.6 ? 0.42 : 1);
      const auto = inp.sensor ? 4.5 : 9;
      const tip = inp.sensor ? 7.5 : 0;
      const fx = (-(m.vx - vx0) / dt) * push - p.ox * auto + p.ox * p.n * 0.35 + inp.tx * tip;
      const fz = (-(m.vz - vz0) / dt) * push - p.oz * auto + p.oz * p.n * 0.35 - inp.ty * tip;
      m.ox += (fx - m.ox * 2.4) * dt;
      m.oz += (fz - m.oz * 2.4) * dt;
      p.ox += m.ox * dt;
      p.oz += m.oz * dt;
      if (Math.hypot(p.ox, p.oz) > 1) this.drop(p, p.n > 5 ? 2 : 1);
    } else {
      p.ox = p.oz = m.ox = m.oz = 0;
    }

    // An der Theke füllt sich das Tablett, am Tisch leert es sich.
    if (p.z < COUNTER.z + 0.55 && Math.abs(p.x) < COUNTER.x) {
      m.load += dt;
      if (m.load > 0.42 && p.n < MAX_PLATES) {
        m.load = 0;
        p.n++;
        this.emit('teller', { x: p.x, y: 1.2, z: p.z }, p.id, p.n);
        this.buzz.push({ id: p.id, k: 'tap' });
      }
    } else m.load = 0;
    m.give = Math.max(0, m.give - dt);
    s.tables.forEach((t, i) => {
      if (t.want <= 0 || p.n <= 0 || m.give > 0 || Math.hypot(TABLES[i].x - p.x, TABLES[i].z - p.z) > TABLE_R + 1.05) return;
      m.give = 0.16;
      p.n--;
      t.want--;
      p.pts++;
      this.emit('serviert', { x: TABLES[i].x, y: 1.1, z: TABLES[i].z }, p.id);
      this.buzz.push({ id: p.id, k: 'pickup' });
      if (t.want === 0) {
        p.pts++;
        this.emit('satt', { x: TABLES[i].x, y: 1.6, z: TABLES[i].z }, p.id);
      }
    });
  }

  private drop(p: WaiterPlayer, count: number): void {
    const m = this.m.get(p.id)!;
    const n = Math.min(count, p.n);
    p.n -= n;
    m.dropped += n;
    const l = Math.hypot(p.ox, p.oz) || 1;
    this.emit('klirr', { x: p.x + (p.ox / l) * 0.7, y: 1, z: p.z + (p.oz / l) * 0.7 }, p.id, n);
    this.buzz.push({ id: p.id, k: 'hit' });
    p.ox *= 0.35 / l;
    p.oz *= 0.35 / l;
    m.ox = m.oz = 0;
  }

  private knock(p: WaiterPlayer, nx: number, nz: number, force: number): void {
    const m = this.m.get(p.id)!;
    m.vx += nx * force;
    m.vz += nz * force;
    m.ox -= nx * force * 0.36;
    m.oz -= nz * force * 0.36;
    if (force > 2) {
      p.hit = 0.3;
      this.buzz.push({ id: p.id, k: 'hit' });
    }
  }

  private bump(): void {
    const s = this.state;
    const knock = this.knock.bind(this);
    for (let i = 0; i < s.p.length; i++) {
      const a = s.p[i];
      for (let j = i + 1; j < s.p.length; j++) {
        const b = s.p[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz) || 0.01;
        if (d > 0.88) continue;
        const nx = dx / d;
        const nz = dz / d;
        const push = (0.88 - d) / 2;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
        const ma = this.m.get(a.id)!;
        const mb = this.m.get(b.id)!;
        const rel = (ma.vx - mb.vx) * nx + (ma.vz - mb.vz) * nz;
        if (rel < 0.8 || a.da > 0 || b.da > 0) continue;
        knock(a, -nx, -nz, rel * 0.8);
        knock(b, nx, nz, rel * 0.8);
        this.emit('bumm', { x: (a.x + b.x) / 2, y: 0.9, z: (a.z + b.z) / 2 }, undefined, rel);
      }
      for (const g of s.guests) {
        const dx = a.x - g.x;
        const dz = a.z - g.z;
        const d = Math.hypot(dx, dz) || 0.01;
        if (d > 0.86) continue;
        a.x = g.x + (dx / d) * 0.86;
        a.z = g.z + (dz / d) * 0.86;
        if (a.hit <= 0) knock(a, dx / d, dz / d, 2.1);
      }
    }
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const p = s.p.find((q) => q.id === id)!;
    const m = this.m.get(id)!;
    let gx: number;
    let gz: number;
    if (p.n === 0 || (p.z < COUNTER.z + 0.6 && p.n < m.full)) {
      m.goal = -1;
      gx = clamp(p.x, -2.8, 2.8);
      gz = -4.3;
      if (p.n === 0) m.full = 3 + Math.floor(this.rnd() * 3);
    } else {
      if (m.goal < 0 || s.tables[m.goal].want === 0) {
        const open = TABLES.map((t, i) => ({ i, d: Math.hypot(t.x - p.x, t.z - p.z) + this.rnd() * 2 })).filter((t) => s.tables[t.i].want > 0);
        m.goal = open.sort((a, b) => a.d - b.d)[0]?.i ?? -1;
      }
      gx = m.goal >= 0 ? TABLES[m.goal].x : 0;
      gz = m.goal >= 0 ? TABLES[m.goal].z : -1.5;
    }
    let dx = gx - p.x;
    let dz = gz - p.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    // Um Tische und Tänzer herum ausweichen.
    for (const [i, o] of [...TABLES, ...s.guests].entries()) {
      if (i === m.goal) continue;
      const ox = o.x - p.x;
      const oz = o.z - p.z;
      const od = Math.hypot(ox, oz);
      const ahead = (ox * dx + oz * dz) / (od || 1);
      const range = i < TABLES.length ? 2.1 : 1.7;
      if (od < range && ahead > 0.1 && od < d) {
        const side = ox * dz - oz * dx > 0 ? -1 : 1;
        const w = ((range - od) / range) * 2.4;
        dx += -dz * -side * w * 0.9;
        dz += dx * -side * w * 0.9;
      }
    }
    const l = Math.hypot(dx, dz) || 1;
    const calm = 0.75 - Math.hypot(p.ox, p.oz) * 0.35;
    const near = Math.min(1, d / 1.2 + 0.25);
    out.mx = (dx / l) * calm * near;
    out.my = (-dz / l) * calm * near;
    // Dash: mit leeren Händen zur Theke – oder wenn jemand mit vollem Tablett im Weg steht.
    if (p.cd <= 0) {
      const foe = s.p.some((q) => q !== p && q.n > 2 && Math.hypot(q.x - p.x, q.z - p.z) < 1.9 && Math.abs(angleDiff(Math.atan2(dx, dz), Math.atan2(q.x - p.x, q.z - p.z))) < 0.6);
      if ((foe && p.n < 5 && this.rnd() < dt * 2) || (p.n === 0 && d > 4 && this.rnd() < dt * 0.8)) out.ev.push({ e: 'a' });
    }
    if (p.v < 0.3 && d > 1.9) m.stuck += dt;
    else m.stuck = 0;
    if (m.stuck > 0.8) {
      out.mx = -out.my;
      out.my = out.mx;
      if (m.stuck > 1.5) m.stuck = 0;
    }
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const p = this.state.p.find((q) => q.id === id);
    if (!p) return {};
    return { big: `${p.pts} Punkte`, small: `Noch ${Math.ceil(this.state.left)} s`, pips: p.n, pipsMax: MAX_PLATES, a: 1 - p.cd / DASH_WAIT, b: Math.min(1, Math.hypot(p.ox, p.oz)) };
  }

  result() {
    const s = this.state;
    const clumsy = most(s.p.map((p) => ({ id: p.id, n: this.m.get(p.id)!.dropped })), (p) => p.n, 3);
    return { ranks: rankBy(s.p, (p) => p.pts), prizes: clumsy ? [{ id: clumsy.id, text: `Scherben bringen Glück: ${clumsy.n} Teller zerdeppert` }] : [] };
  }
}
