// Seifenkisten-Rennen: den Berg hinunter, mit Rempeln, Driften und Unfug-Paketen. Gas gibt die Schwerkraft.

import { clamp } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { MiniGame, idle } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';
import { EDGE, FINISH, ROAD, SHEEP, START, THINGS, sheepD, trackAt } from './track';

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
  drift: number;
  charge: number;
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

const BASE = 15.5;
const TIME_LIMIT = 150;

export class Rennen extends MiniGame<RaceState> {
  readonly id = 'rennen';
  state: RaceState;
  private count = 0;
  private readonly m = new Map<PlayerId, { vd: number; vy: number; hurt: number; hits: number; skill: number; line: number; think: number; drift: number; use: number }>();
  private readonly geese: { n: number; s: number; d: number; by: PlayerId; to: PlayerId | null; life: number }[] = [];

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const order = this.shuffled(slots);
    this.state = {
      t: 0, soaps: [], geese: [], gone: {}, closing: 0,
      p: order.map((s, i) => ({ id: s.id, s: START - Math.floor(i / 4) * 3.2, d: (i % 4) * 2.2 - 3.3, a: 0, v: 0, y: 0, st: 0, drift: 0, charge: 0, boost: 0, spin: 0, shield: 0, item: null, fin: 0, rank: i + 1 })),
    };
    for (const s of slots) this.m.set(s.id, { vd: 0, vy: 0, hurt: 0, hits: 0, skill: this.range(0.93, 1.0), line: this.range(-2, 2), think: 0, drift: 0, use: 0 });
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
      const hit = s.p.find((k) => k.y < 0.4 && k.spin <= 0 && Math.abs(k.s - q.s) < 1.1 && Math.abs(k.d - q.d) < 0.95);
      if (hit) this.hurt(hit, 'flutsch');
      return !hit;
    });
    const rank = [...s.p].sort((a, b) => (a.fin && b.fin ? a.fin - b.fin : a.fin ? -1 : b.fin ? 1 : b.s - a.s));
    rank.forEach((k, i) => (k.rank = i + 1));

    const done = s.p.filter((k) => k.fin > 0).length;
    if (done > 0) {
      if (s.closing === 0) s.closing = 20;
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
    k.boost = Math.max(0, k.boost - dt);
    k.shield = Math.max(0, k.shield - dt);
    const done = k.fin > 0;
    const steer = done ? clamp(-k.d * 0.3 - k.a * 2, -1, 1) : clamp(inp.mx, -1, 1);
    k.st += (steer - k.st) * Math.min(1, dt * 10);
    const off = Math.abs(k.d) > ROAD;
    const air = k.y > 0.05;

    if (k.spin > 0) {
      k.spin = Math.max(0, k.spin - dt);
      k.v *= Math.exp(-1.6 * dt);
      k.drift = 0;
      k.charge = 0;
    }
    // Driften: enger in die Kurve, und beim Loslassen gibt es Schub.
    const hold = inp.a && !done && k.spin <= 0 && k.v > 7;
    if (hold && k.drift === 0 && Math.abs(steer) > 0.25 && !air) k.drift = Math.sign(steer);
    if (k.drift !== 0 && !hold) {
      if (k.charge > 0.7) {
        k.boost = Math.max(k.boost, k.charge > 1.6 ? 1.3 : 0.7);
        this.emit('schub', this.at(k), k.id);
      }
      k.drift = 0;
      k.charge = 0;
    }
    if (k.drift !== 0) k.charge = Math.min(2, k.charge + dt * (0.6 + 0.5 * Math.abs(steer)));

    // Tempo: Gefälle hilft, Wiese bremst, wer hinten liegt, bekommt Rückenwind.
    let want = BASE + here.slope * 26 + clamp((lead - k.s) / 55, 0, 1.6);
    const bot = this.slots.find((q) => q.id === k.id)!.bot;
    if (bot) want *= m.skill;
    if (off && k.boost <= 0) want = 8.5;
    if (k.boost > 0) want += 8;
    if (inp.b && !done) want = 4;
    if (done) want = 9;
    if (k.spin <= 0) k.v += (want - k.v) * Math.min(1, dt * (k.boost > 0 ? 3 : k.v > want ? 1.6 : 0.75));

    const grip = Math.min(1, k.v / 6);
    let yaw = k.st * 1.3 * grip;
    if (k.drift !== 0) yaw = (k.drift * 1.15 + k.st * 0.95) * grip;
    if (air) yaw *= 0.3;
    // Die Kiste zieht von selbst halb mit der Kurve mit, damit man nicht ständig voll einlenken muss.
    k.a += (yaw - here.k * k.v * 0.5) * dt;
    k.a -= k.a * dt * (k.drift !== 0 ? 0.5 : 1.7);
    k.a = clamp(k.a, -0.95, 0.95);
    m.vd *= Math.exp(-4 * dt);
    const slip = k.drift !== 0 ? -k.drift * 0.9 : 0;
    k.d += (Math.sin(k.a) * k.v + m.vd + slip) * dt;
    const s0 = k.s;
    k.s = Math.min(k.s + (Math.cos(k.a) * k.v * dt) / clamp(1 - here.k * k.d, 0.7, 1.4), FINISH + 26);
    if (Math.abs(k.d) > EDGE) {
      k.d = Math.sign(k.d) * EDGE;
      if (Math.sign(k.a) === Math.sign(k.d)) {
        if (Math.abs(k.a) > 0.2) {
          this.emit('zaun', this.at(k), k.id);
          this.buzz.push({ id: k.id, k: 'hit' });
          k.v *= 0.8;
        }
        k.a *= -0.35;
        k.drift = 0;
        k.charge = 0;
      }
    }

    if (air || m.vy > 0) {
      m.vy -= 15 * dt;
      k.y = Math.max(0, k.y + m.vy * dt);
      if (k.y === 0) {
        m.vy = 0;
        k.boost = Math.max(k.boost, 0.45);
        this.emit('rumms', this.at(k), k.id);
      }
    }
    if (k.y < 0.5) this.touch(k, s0);

    SHEEP.forEach((q, i) => {
      if (k.y < 0.8 && k.spin <= 0 && m.hurt <= 0 && Math.abs(k.s - q.s) < 1.3 && Math.abs(k.d - sheepD(i, s.t)) < 1.1) this.hurt(k, 'maeh');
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
      if (t.s < s0 - 1.4 || t.s > k.s + 1.2) return;
      const dd = Math.abs(t.d - k.d);
      switch (t.k) {
        case 'paket':
          if (dd < 1.05 && !(i in s.gone)) {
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
          if (dd < 1.7 && k.y === 0 && m.vy <= 0 && k.v > 6) {
            m.vy = 6.4;
            k.y = 0.06;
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
        if (Math.abs(ds) > 1.9 || Math.abs(dd) > 1.25 || Math.abs(a.y - b.y) > 0.8) continue;
        const ma = this.m.get(a.id)!;
        const mb = this.m.get(b.id)!;
        if (Math.abs(ds) < 1.5) {
          const side = Math.sign(dd || 0.1);
          const push = 3 + Math.abs(Math.sin(a.a) * a.v - Math.sin(b.a) * b.v);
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
      m.line = clamp(ahead.k * 70 + this.range(-1.6, 1.6), -3.4, 3.4);
    }
    let goal = m.line;
    for (const t of THINGS) {
      const ds = t.s - k.s;
      if (ds < 1 || ds > 20) continue;
      if ((t.k === 'heu' || t.k === 'matsch') && Math.abs(goal - t.d) < 1.8) goal = t.d + (goal >= t.d ? 2 : -2);
      if ((t.k === 'schub' || (t.k === 'paket' && !k.item)) && Math.abs(goal - t.d) < 2) goal = t.d;
    }
    for (const q of s.soaps) if (q.s - k.s > 0 && q.s - k.s < 12 && Math.abs(goal - q.d) < 1.2) goal = q.d + (goal >= q.d ? 1.5 : -1.5);
    goal = clamp(goal, -ROAD + 0.7, ROAD - 0.7);
    const wantA = clamp((goal - k.d) * 0.16, -0.4, 0.4);
    out.mx = clamp((wantA - k.a) * 3 + ahead.k * k.v * 0.38, -1, 1);
    out.a = Math.abs(ahead.k) > 0.022 && k.v > 10 && Math.sign(out.mx) === Math.sign(ahead.k) && k.charge < 1.7;
    if (k.item && m.use <= 0) {
      m.use = this.range(1, 3);
      if (this.rnd() < 0.6) out.ev.push({ e: 'item' });
    }
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const k = this.state.p.find((q) => q.id === id);
    if (!k) return {};
    return { big: k.fin > 0 ? `Platz ${k.rank}!` : `Platz ${k.rank}`, small: k.fin > 0 ? 'Im Ziel' : `Noch ${Math.max(0, Math.round(FINISH - k.s))} m`, a: k.charge / 1.6, item: k.item ? RACE_ITEMS[k.item] : null, off: k.fin > 0 };
  }

  result() {
    const list = [...this.state.p].sort((a, b) => a.rank - b.rank);
    const goose = [...this.m.entries()].sort((a, b) => b[1].hits - a[1].hits)[0];
    return { ranks: list.map((k) => [k.id]), prizes: goose && goose[1].hits >= 2 ? [{ id: goose[0], text: `Gänsehirte: ${goose[1].hits} Volltreffer mit der Gans` }] : [] };
  }
}
