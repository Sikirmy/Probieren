// Karacho-Karts: drei Runden über die Insel, mit Rempeln, Driften und Unfug-Paketen. Gas geben die Karts von selbst.

import { clamp } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { MiniGame, idle } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';
import { EDGE, FINISH, LAP, LAPS, ROAD, SHEEP, START, THINGS, gap, sheepD, trackAt } from './track';

export type RaceItem = 'pumpe' | 'seife' | 'gans' | 'schirm';
export const RACE_ITEMS: Record<RaceItem, string> = { pumpe: 'Luftpumpe', seife: 'Seife', gans: 'Wildgans', schirm: 'Schirm' };

export interface Kart {
  id: PlayerId;
  s: number;
  d: number;
  /** Winkel zur Streckenrichtung, rechts positiv. */
  a: number;
  v: number;
  /** Höhe über der Strecke (Sprung). */
  y: number;
  st: number;
  /** Driftrichtung (0 = nicht) und Ladung für den Schub danach. */
  drift: number;
  charge: number;
  /** Restzeit eines Kunststücks in der Luft. */
  trick: number;
  boost: number;
  /** Restzeit des Drehers. */
  spin: number;
  shield: number;
  item: RaceItem | null;
  fin: number;
  rank: number;
}

export interface RaceState {
  t: number;
  p: Kart[];
  soaps: { n: number; s: number; d: number }[];
  geese: { n: number; s: number; d: number }[];
  /** Weggenommene Pakete (Index in THINGS) mit Restzeit. */
  gone: Record<number, number>;
  /** Restzeit nach dem ersten Zieleinlauf, sonst 0. */
  closing: number;
}

const BASE = 20.5;
const TIME_LIMIT = 200;
/** Ab dieser Ladung gibt es Schub: Stufe → [Ladung, Schubdauer]. */
export const TURBO: readonly [number, number][] = [[0.75, 0.75], [1.6, 1.4], [2.7, 2.2]];
export const turboStage = (charge: number): number => TURBO.filter(([c]) => charge >= c).length;

/** So lange dauert der Hüpfer vor dem Drift. */
const HOP = 0.24;
/** Kleine Ausschläge lenken fein, grosse voll. */
const soft = (st: number): number => Math.sign(st) * Math.abs(st) ** 1.35;
const unsoft = (v: number): number => Math.sign(v) * Math.min(1, Math.abs(v)) ** (1 / 1.35);
const AIM = 0.56;
const outward = (bend: number): number => clamp(bend * 5.5, -0.27, 0.27);

/**
 * Angepeilter Winkel zur Strasse. Im Drift hält das Kart die Kurve fast von selbst: Hineinlenken macht den Bogen eng,
 * Gegenlenken weit. `grip` (0 … 1) blendet den Drift weich ein, damit er nicht losreisst.
 */
export function heading(st: number, bend: number, drift: number, grip: number): number {
  const free = soft(st) * AIM - outward(bend);
  if (drift === 0) return free;
  const slide = soft(st) * 0.44 + drift * 0.05 - outward(bend) * 0.3;
  return free + (slide - free) * grip;
}

/** In welcher Runde ist man (1 … LAPS)? */
export const lapOf = (s: number): number => clamp(Math.floor((s - START) / LAP) + 1, 1, LAPS);

export class Rennen extends MiniGame<RaceState> {
  readonly id = 'rennen';
  state: RaceState;
  private count = 0;
  private readonly m = new Map<PlayerId, { vd: number; vy: number; hurt: number; hits: number; skill: number; line: number; think: number; drift: number; use: number; held: boolean; pick: number; grip: number; flip: number; wall: number }>();
  private readonly geese: { n: number; s: number; d: number; by: PlayerId; to: PlayerId | null; life: number }[] = [];

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const order = this.shuffled(slots);
    this.state = {
      t: 0, soaps: [], geese: [], gone: {}, closing: 0,
      p: order.map((s, i) => ({ id: s.id, s: START - 3 - Math.floor(i / 2) * 3.4, d: (i % 2) * 4.4 - 2.2 + (Math.floor(i / 2) % 2) * 1.1 - 0.5, a: 0, v: 0, y: 0, st: 0, drift: 0, charge: 0, trick: 0, boost: 0, spin: 0, shield: 0, item: null, fin: 0, rank: i + 1 })),
    };
    for (const s of slots) this.m.set(s.id, { vd: 0, vy: 0, hurt: 0, hits: 0, skill: this.range(0.93, 1.0), line: this.range(-2, 2), think: 0, drift: 0, use: 0, held: false, pick: 0, grip: 0, flip: 0, wall: 0 });
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    for (const k of Object.keys(s.gone)) {
      const i = Number(k);
      s.gone[i] -= dt;
      if (s.gone[i] <= 0) delete s.gone[i];
    }
    const lead = Math.max(...s.p.map((k) => k.s));
    for (const k of s.p) this.drive(k, input(k.id), dt, lead);
    this.rub();
    this.gooseStep(dt);
    s.soaps = s.soaps.filter((q) => {
      const hit = s.p.find((k) => k.y < 0.4 && k.spin <= 0 && Math.abs(gap(k.s, q.s)) < 1.2 && Math.abs(k.d - q.d) < 1);
      if (hit) this.hurt(hit, 'flutsch');
      return !hit;
    });
    const rank = [...s.p].sort((a, b) => (a.fin && b.fin ? a.fin - b.fin : a.fin ? -1 : b.fin ? 1 : b.s - a.s));
    rank.forEach((k, i) => (k.rank = i + 1));

    const done = s.p.filter((k) => k.fin > 0).length;
    if (done > 0) {
      if (s.closing === 0) s.closing = 25;
      s.closing = Math.max(0.01, s.closing - dt);
    }
    const human = this.slots.filter((q) => !q.bot).map((q) => q.id);
    const waiting = s.p.some((k) => k.fin === 0 && (human.length === 0 || human.includes(k.id)));
    if (!waiting || (done > 0 && s.closing <= 0.02) || s.t > TIME_LIMIT) this.over = true;
  }

  private drive(k: Kart, inp: FairInput, dt: number, lead: number): void {
    const s = this.state;
    const m = this.m.get(k.id)!;
    const here = trackAt(k.s);
    m.hurt = Math.max(0, m.hurt - dt);
    m.wall = Math.max(0, m.wall - dt);
    k.boost = Math.max(0, k.boost - dt);
    k.shield = Math.max(0, k.shield - dt);
    const done = k.fin > 0;
    const steer = done ? clamp(-k.d * 0.3 - k.a * 2, -1, 1) : clamp(inp.mx, -1, 1);
    k.st += (steer - k.st) * Math.min(1, dt * 11);
    k.trick = Math.max(0, k.trick - dt);
    const press = inp.a && !m.held;
    m.held = inp.a;
    const off = Math.abs(k.d) > ROAD;
    const air = k.y > 0.05;

    if (k.spin > 0) {
      k.spin = Math.max(0, k.spin - dt);
      k.v *= Math.exp(-1.6 * dt);
      k.drift = 0;
      k.charge = 0;
    }
    // Driften: enger in die Kurve, und beim Loslassen gibt es Schub.
    const hold = inp.a && !done && k.spin <= 0 && k.v > 8;
    if (press && !done && k.spin <= 0) {
      if (air && k.trick <= 0) {
        // Kunststück in der Luft: gibt Schub bei der Landung.
        k.trick = 0.55;
        m.drift = 1;
        this.emit('trick', this.at(k), k.id);
        this.buzz.push({ id: k.id, k: 'pickup' });
      } else if (!air && k.v > 8) {
        // Der kleine Hüpfer, mit dem der Drift beginnt. Die Richtung entscheidet sich erst bei der Landung.
        m.vy = 2.2;
        m.pick = HOP;
        k.y = 0.02;
      }
    }
    m.pick = Math.max(0, m.pick - dt);
    const bend = trackAt(k.s + k.v * 0.45).k;
    if (hold && k.drift === 0 && m.pick <= 0 && !air) {
      // Die Kurve redet mit: Nur ein deutlicher Ausschlag am Stick setzt sich gegen sie durch.
      const lean = steer + clamp(bend * 16, -0.6, 0.6);
      if (Math.abs(lean) > 0.24) {
        k.drift = Math.sign(lean);
        k.charge = 0;
        m.grip = 0;
        m.flip = 0;
        this.emit('quietsch', this.at(k), k.id);
      }
    }
    if (k.drift !== 0 && hold) {
      m.grip = Math.min(1, m.grip + dt * 2.4);
      // Kurve geht andersherum weiter und man lenkt schon dorthin: Der Drift wechselt die Seite, die Ladung bleibt.
      m.flip = steer * k.drift < -0.4 && bend * k.drift < -0.012 ? m.flip + dt : 0;
      if (m.flip > 0.16) {
        k.drift = -k.drift;
        m.flip = 0;
        m.grip = 0.2;
        this.emit('quietsch', this.at(k), k.id);
      }
    }
    if (k.drift !== 0 && !hold) {
      const stage = turboStage(k.charge);
      if (stage > 0 && k.spin <= 0) {
        k.boost = Math.max(k.boost, TURBO[stage - 1][1]);
        this.emit('schub', this.at(k), k.id, stage);
        this.buzz.push({ id: k.id, k: 'shot' });
      }
      k.drift = 0;
      k.charge = 0;
    }
    if (k.drift !== 0 && k.y < 0.3) {
      const before = turboStage(k.charge);
      k.charge = Math.min(3, k.charge + dt * (0.8 + 0.4 * Math.max(0, steer * k.drift)));
      if (turboStage(k.charge) > before) this.buzz.push({ id: k.id, k: 'tap' });
    }

    // Tempo: Gefälle hilft, Wiese bremst, wer hinten liegt, bekommt Rückenwind.
    let want = BASE + clamp(here.slope * 20, -1.5, 2.5) + clamp((lead - k.s) / 45, 0, 2.2) - (k.drift !== 0 ? 0.4 : 0);
    const bot = this.slots.find((q) => q.id === k.id)!.bot;
    if (bot) want *= m.skill;
    if (off && k.boost <= 0) want = 12;
    if (k.boost > 0) want += 8.5;
    if (inp.b && !done) want = 4;
    if (done) want = 9;
    if (k.spin <= 0) k.v += (want - k.v) * Math.min(1, dt * (k.boost > 0 ? 3.4 : k.v > want ? 1.4 : 1.05));

    // Der Stick gibt an, wie schräg das Kart zur Strasse fährt – nicht, wie schnell es sich dreht. Losgelassen folgt es
    // also der Strasse; in Kurven trägt es dabei sanft nach aussen, dagegen lenkt man an.
    const ds = (Math.cos(k.a) * k.v) / clamp(1 - here.k * k.d, 0.6, 1.6);
    const goal = heading(k.st, here.k, k.drift, m.grip) * Math.min(1, k.v / 6);
    k.a += (goal - k.a) * Math.min(1, dt * (air && k.y > 0.4 ? 2 : k.drift !== 0 ? 5 : 6.5));
    m.vd *= Math.exp(-4 * dt);
    k.d += (Math.sin(k.a) * k.v + m.vd) * dt;
    const s0 = k.s;
    k.s = Math.min(k.s + ds * dt, FINISH + 60);
    const lap = (s: number) => Math.floor((s - START) / LAP);
    if (!done && lap(k.s) > lap(s0) && k.s > START + 5 && k.s < FINISH - 5) this.emit('runde', this.at(k), k.id, lap(k.s) + 1);
    if (Math.abs(k.d) > EDGE) {
      k.d = Math.sign(k.d) * EDGE;
      if (Math.sign(k.a) === Math.sign(k.d)) {
        // An der Bande schrammt man entlang; nur steiles Hineinfahren kostet spürbar Tempo.
        if (Math.abs(k.a) > 0.2 && m.wall <= 0) {
          this.emit('zaun', this.at(k), k.id);
          this.buzz.push({ id: k.id, k: 'hit' });
          k.v *= 1 - Math.min(0.3, Math.abs(k.a) * 0.45);
          m.vd = -Math.sign(k.d) * 4;
          m.wall = 0.5;
        }
        k.a = 0;
      }
    }

    if (air || m.vy > 0) {
      m.vy -= 15 * dt;
      k.y = Math.max(0, k.y + m.vy * dt);
      if (k.y === 0) {
        if (m.vy < -4) this.emit('rumms', this.at(k), k.id);
        m.vy = 0;
        if (m.drift > 0) k.boost = Math.max(k.boost, 1.1);
        m.drift = 0;
      }
    }
    if (k.y < 0.5) this.touch(k, s0);

    SHEEP.forEach((q, i) => {
      if (k.y < 0.8 && k.spin <= 0 && m.hurt <= 0 && Math.abs(gap(k.s, q.s)) < 1.4 && Math.abs(k.d - sheepD(i, s.t)) < 1.15) this.hurt(k, 'maeh');
    });

    if (!done && k.item && inp.ev.some((e) => e.e === 'item' || e.e === 'b' || e.e === 'shake')) this.use(k);
    if (!done && k.s >= FINISH) {
      k.fin = s.t;
      this.emit('ziel', this.at(k), k.id, s.p.filter((q) => q.fin > 0).length);
      this.buzz.push({ id: k.id, k: 'holeIn' });
    }
  }

  private at(k: { s: number; d: number }): { x: number; y: number; z: number } {
    // Ereignisse in Streckenkoordinaten; die Ansicht rechnet sie um.
    return { x: k.d, y: 0, z: k.s };
  }

  private touch(k: Kart, s0: number): void {
    const s = this.state;
    const m = this.m.get(k.id)!;
    THINGS.forEach((t, i) => {
      const g = gap(k.s, t.s);
      if (g > 1.2 || g < s0 - k.s - 1.4) return;
      const dd = Math.abs(t.d - k.d);
      switch (t.k) {
        case 'paket':
          if (dd < 1.2 && !(i in s.gone)) {
            s.gone[i] = 4;
            this.emit('paket', this.at(t), k.id);
            if (!k.item && k.fin === 0) {
              k.item = this.draw(k);
              this.buzz.push({ id: k.id, k: 'pickup' });
            }
          }
          break;
        case 'schub':
          if (dd < 1.4 && k.boost < 0.6) {
            k.boost = 1;
            this.emit('schub', this.at(k), k.id);
          }
          break;
        case 'matsch':
          if (dd < 1.5 && k.boost <= 0) k.v = Math.min(k.v, Math.max(7, k.v * 0.95));
          break;
        case 'rampe':
          if (dd < 1.9 && k.y < 0.25 && m.vy <= 2.7 && k.v > 6) {
            m.vy = 8.2;
            k.y = Math.max(k.y, 0.26);
            this.emit('hopp', this.at(k), k.id);
          }
          break;
        case 'heu':
          if (dd < 1.15 && m.hurt <= 0) {
            m.hurt = 1;
            if (k.shield > 0) k.shield = 0;
            else k.v *= 0.45;
            m.vd = (k.d >= t.d ? 1 : -1) * 6;
            this.emit('heu', this.at(t), k.id);
            this.buzz.push({ id: k.id, k: 'hit' });
          }
          break;
      }
    });
  }

  /** Wer hinten liegt, zieht die besseren Sachen. */
  private draw(k: Kart): RaceItem {
    const back = this.state.p.length > 1 ? (k.rank - 1) / (this.state.p.length - 1) : 0;
    const r = this.rnd();
    if (back < 0.2) return r < 0.5 ? 'seife' : r < 0.85 ? 'schirm' : 'pumpe';
    if (back < 0.7) return r < 0.35 ? 'gans' : r < 0.6 ? 'pumpe' : r < 0.8 ? 'seife' : 'schirm';
    return r < 0.55 ? 'pumpe' : r < 0.95 ? 'gans' : 'schirm';
  }

  private use(k: Kart): void {
    const s = this.state;
    const item = k.item;
    k.item = null;
    if (item === 'pumpe') {
      k.boost = Math.max(k.boost, 2);
      this.emit('schub', this.at(k), k.id);
    } else if (item === 'schirm') {
      k.shield = 8;
      this.emit('schirm', this.at(k), k.id);
    } else if (item === 'seife') {
      for (const o of [-1.1, 0, 1.1]) s.soaps.push({ n: ++this.count, s: k.s - 2.6 - Math.abs(o) * 0.4, d: clamp(k.d + o, -ROAD, ROAD) });
      if (s.soaps.length > 24) s.soaps.splice(0, s.soaps.length - 24);
      this.emit('plopp', this.at(k), k.id);
    } else if (item === 'gans') {
      const ahead = s.p.filter((q) => q !== k && q.fin === 0 && q.s > k.s + 0.5).sort((a, b) => a.s - b.s)[0];
      this.geese.push({ n: ++this.count, s: k.s + 1.6, d: k.d, by: k.id, to: ahead?.id ?? null, life: 6 });
      this.emit('gans', this.at(k), k.id);
      if (ahead) this.buzz.push({ id: ahead.id, k: 'warn' });
    }
  }

  private gooseStep(dt: number): void {
    const s = this.state;
    for (let i = this.geese.length - 1; i >= 0; i--) {
      const g = this.geese[i];
      const to = s.p.find((q) => q.id === g.to);
      g.life -= dt;
      g.s += (to ? to.v + 11 : 30) * dt;
      if (to) g.d += clamp(to.d - g.d, -7 * dt, 7 * dt);
      if (to && Math.abs(g.s - to.s) < 1.2 && Math.abs(g.d - to.d) < 1.2) {
        this.hurt(to, 'schnatter');
        this.m.get(g.by)!.hits++;
        g.life = 0;
      }
      if (g.life <= 0) this.geese.splice(i, 1);
    }
    s.geese = this.geese.map((g) => ({ n: g.n, s: g.s, d: g.d }));
  }

  private hurt(k: Kart, sound: string): void {
    const m = this.m.get(k.id)!;
    this.emit(sound, this.at(k), k.id);
    if (k.shield > 0) {
      k.shield = 0;
      return;
    }
    if (m.hurt > 0) return;
    m.hurt = 2;
    k.spin = 1.1;
    k.boost = 0;
    this.buzz.push({ id: k.id, k: 'stun' });
  }

  private rub(): void {
    const list = this.state.p;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const ds = b.s - a.s;
        const dd = b.d - a.d;
        if (Math.abs(ds) > 1.45 || Math.abs(dd) > 1 || Math.abs(a.y - b.y) > 0.8) continue;
        const ma = this.m.get(a.id)!;
        const mb = this.m.get(b.id)!;
        if (Math.abs(ds) < 1.15) {
          const side = Math.sign(dd || 0.1);
          const push = 2.4 + Math.abs(Math.sin(a.a) * a.v - Math.sin(b.a) * b.v);
          ma.vd -= side * push * (a.boost > 0 ? 0.4 : 1);
          mb.vd += side * push * (b.boost > 0 ? 0.4 : 1);
          a.d -= side * 0.04;
          b.d += side * 0.04;
        } else {
          const back = ds > 0 ? a : b;
          const front = ds > 0 ? b : a;
          if (back.v > front.v) {
            const mid = (back.v + front.v) / 2;
            front.v = mid + 1;
            back.v = mid - 1;
          }
        }
        if (ma.hurt <= 0 && mb.hurt <= 0 && Math.abs(ma.vd) > 3) this.emit('rempel', this.at({ s: (a.s + b.s) / 2, d: (a.d + b.d) / 2 }));
      }
    }
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const k = s.p.find((q) => q.id === id)!;
    const m = this.m.get(id)!;
    m.think -= dt;
    m.use -= dt;
    const ahead = trackAt(k.s + 9 + k.v * 0.5);
    if (m.think <= 0) {
      m.think = this.range(0.5, 1.4);
      m.line = clamp(ahead.k * 80 + this.range(-1.8, 1.8), -4, 4);
    }
    let goal = m.line;
    for (const t of THINGS) {
      const ds = gap(k.s, t.s);
      if (ds < 1 || ds > 20) continue;
      if ((t.k === 'heu' || t.k === 'matsch') && Math.abs(goal - t.d) < 1.8) goal = t.d + (goal >= t.d ? 2 : -2);
      if ((t.k === 'schub' || (t.k === 'paket' && !k.item)) && Math.abs(goal - t.d) < 2) goal = t.d;
    }
    for (const q of s.soaps) if (gap(k.s, q.s) > 0 && gap(k.s, q.s) < 14 && Math.abs(goal - q.d) < 1.2) goal = q.d + (goal >= q.d ? 1.5 : -1.5);
    goal = clamp(goal, -ROAD + 0.7, ROAD - 0.7);
    const wantA = clamp((goal - k.d) * 0.13, -0.4, 0.4);
    const here = trackAt(k.s + k.v * 0.12);
    out.mx = unsoft((wantA + outward(here.k)) / AIM);
    // Driften, solange die Kurve reicht; loslassen, sobald sie aufgeht.
    const corner = Math.abs(here.k) > 0.024 && Math.abs(ahead.k) > 0.014 && Math.sign(here.k) === Math.sign(ahead.k);
    if (k.drift !== 0) {
      out.a = corner && k.charge < 2.8 && Math.sign(here.k) === k.drift;
      out.mx = unsoft((wantA - k.drift * 0.05 + outward(here.k) * 0.3) / 0.44);
    } else out.a = (corner && k.v > 12 && m.skill > 0.95 && Math.sign(out.mx) === Math.sign(here.k)) || (k.y > 0.9 && k.trick <= 0);
    if (k.item && m.use <= 0) {
      m.use = this.range(1, 3);
      if (this.rnd() < 0.6) out.ev.push({ e: 'item' });
    }
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const k = this.state.p.find((q) => q.id === id);
    if (!k) return {};
    return { big: k.fin > 0 ? `Platz ${k.rank}!` : `Platz ${k.rank}`, small: k.fin > 0 ? 'Im Ziel' : `Runde ${lapOf(k.s)} von ${LAPS}`, a: k.drift !== 0 ? k.charge / 2.7 : 1, item: k.item ? RACE_ITEMS[k.item] : null, off: k.fin > 0 };
  }

  result() {
    const list = [...this.state.p].sort((a, b) => a.rank - b.rank);
    const goose = [...this.m.entries()].sort((a, b) => b[1].hits - a[1].hits)[0];
    return { ranks: list.map((k) => [k.id]), prizes: goose && goose[1].hits >= 2 ? [{ id: goose[0], text: `Gänsehirte: ${goose[1].hits} Volltreffer mit der Gans` }] : [] };
  }
}
