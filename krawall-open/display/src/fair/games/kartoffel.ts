// Heisse Kartoffel: Einer trägt sie und muss jemanden berühren, bevor sie platzt. Die Pfanne wird von aussen heiss –
// wer hineintritt, hüpft und bekommt die Kartoffel. Wer geplatzt ist, rächt sich vom Rand aus mit rollenden Knödeln.

import { clamp, wrapAngle } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { body, dash, fall, jostle, steer, walk } from './body';
import type { Body } from './body';
import { MiniGame, idle, most, rankBy } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export interface PotatoPlayer extends Body {
  out: boolean;
  /** Trägt eine Kartoffel (Nummer) oder keine (0). */
  hot: number;
  /** Eben abgegeben: So lange kann man sie nicht zurückbekommen. */
  safe: number;
  pts: number;
}

export interface PotatoState {
  t: number;
  bout: number;
  bouts: number;
  phase: 'bereit' | 'lauf' | 'peng' | 'pause';
  pt: number;
  /** Kühler Bereich der Pfanne. */
  r: number;
  p: PotatoPlayer[];
  /** Kartoffeln mit Hitze 0..1 (1 = platzt). */
  k: { n: number; heat: number }[];
  /** Rollende Knödel der Ausgeschiedenen. */
  d: { n: number; x: number; z: number; vx: number; vz: number; by: PlayerId }[];
  winner: PlayerId | null;
}

/** Radius der Pfanne; draussen stehen die Ausgeschiedenen. */
export const PAN = 8.6;
export const RIM = 10.1;
/** Pfeffermühlen zum Haken schlagen. */
export const MILLS = [0, 1, 2].map((i) => ({ x: Math.sin(i * 2.094 + 0.5) * 3.3, z: Math.cos(i * 2.094 + 0.5) * 3.3, r: 0.62 }));
const SMALLEST = 4.6;

export class Kartoffel extends MiniGame<PotatoState> {
  readonly id = 'kartoffel';
  state: PotatoState;
  private count = 0;
  private fuse = new Map<number, number>();
  private readonly given = new Map<PlayerId, number>();
  private readonly revenge = new Map<PlayerId, number>();
  private readonly mind = new Map<PlayerId, { wait: number; turn: number; jink: number }>();

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const n = slots.length;
    this.state = {
      t: 0, bout: 1, bouts: n <= 2 ? 5 : n === 3 ? 3 : n <= 5 ? 2 : 1, phase: 'bereit', pt: 1.4, r: PAN, k: [], d: [], winner: null,
      p: slots.map((s) => ({ ...body(s.id), out: false, hot: 0, safe: 0, pts: 0 })),
    };
    for (const s of slots) this.mind.set(s.id, { wait: 0, turn: this.rnd() < 0.5 ? 1 : -1, jink: 0 });
    this.place();
  }

  private get alive(): PotatoPlayer[] {
    return this.state.p.filter((p) => !p.out);
  }

  private place(): void {
    const s = this.state;
    s.r = PAN;
    s.k = [];
    s.d = [];
    s.winner = null;
    this.fuse.clear();
    this.shuffled(s.p).forEach((p, i) => {
      const w = (i / s.p.length) * Math.PI * 2;
      Object.assign(p, { ...body(p.id, Math.sin(w) * 5.6, Math.cos(w) * 5.6, w + Math.PI), out: false, hot: 0, safe: 0 });
    });
  }

  /** Neue Kartoffel(n): ab sechs Leuten sind zwei unterwegs. */
  private serve(): void {
    const s = this.state;
    const n = this.alive.length >= 6 ? 2 : 1;
    s.k = [];
    this.fuse.clear();
    for (const p of this.shuffled(this.alive).slice(0, n)) {
      s.k.push({ n: ++this.count, heat: 0 });
      this.fuse.set(this.count, this.range(9, 13));
      p.hot = this.count;
      p.safe = 0;
      this.emit('heiss', { x: p.x, y: 2.4, z: p.z }, p.id);
      this.buzz.push({ id: p.id, k: 'stun' });
    }
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.pt -= dt;
    if (s.phase === 'bereit') {
      if (s.pt > 0) return;
      s.phase = 'lauf';
      this.serve();
      this.emit('gong');
      return;
    }
    const run = s.phase === 'lauf' || s.phase === 'peng';
    for (const p of s.p) {
      const inp = run ? input(p.id) : idle();
      if (p.out) this.rimWalk(p, inp, dt);
      else this.move(p, inp, dt);
    }
    if (run) this.touch();
    this.dumplings(dt);
    if (s.phase === 'lauf') {
      s.r = Math.max(SMALLEST, s.r - dt * 0.085);
      for (const k of [...s.k]) {
        k.heat += dt / this.fuse.get(k.n)!;
        if (k.heat >= 1) this.explode(k.n);
      }
    } else if (s.phase === 'peng' && s.pt <= 0) {
      if (this.alive.length <= 1) this.finish();
      else {
        s.phase = 'lauf';
        this.serve();
      }
    } else if (s.phase === 'pause' && s.pt <= 0) {
      if (s.bout >= s.bouts) this.over = true;
      else {
        s.bout++;
        s.phase = 'bereit';
        s.pt = 1.4;
        this.place();
      }
    }
  }

  private finish(): void {
    const s = this.state;
    s.phase = 'pause';
    s.pt = 2.4;
    const w = this.alive[0];
    if (w) {
      w.pts += s.p.length;
      s.winner = w.id;
    }
    this.emit('sieg', w, w?.id);
  }

  private explode(n: number): void {
    const s = this.state;
    const p = s.p.find((q) => q.hot === n);
    s.k = s.k.filter((k) => k.n !== n);
    if (!p) return;
    p.hot = 0;
    p.out = true;
    // Wer früher platzt, bekommt weniger.
    p.pts += s.p.length - 1 - this.alive.length;
    this.emit('peng', { x: p.x, y: 1.2, z: p.z }, p.id);
    this.buzz.push({ id: p.id, k: 'stun' });
    for (const q of this.alive) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d > 3.4) continue;
      const f = 9 - d * 1.8;
      q.vx += ((q.x - p.x) / (d || 1)) * f;
      q.vz += ((q.z - p.z) / (d || 1)) * f;
      q.vy = 5;
      q.y = 0.01;
      q.hit = 0.6;
    }
    // Im hohen Bogen auf den Pfannenrand
    p.a = Math.atan2(p.x, p.z);
    p.vy = 13;
    p.y = 0.5;
    p.hit = 0;
    p.cd = 2;
    if (s.k.length === 0 || this.alive.length <= 1) {
      for (const q of s.p) q.hot = 0;
      s.k = [];
      s.phase = 'peng';
      s.pt = 1.5;
    }
  }

  private move(p: PotatoPlayer, inp: FairInput, dt: number): void {
    const s = this.state;
    p.safe = Math.max(0, p.safe - dt);
    // Mit der Kartoffel in der Hand rennt man etwas schneller.
    walk(p, inp, dt, p.hot ? 7.7 : 6.9, p.y <= 0);
    if (inp.ev.some((e) => e.e === 'a' || e.e === 'swing' || e.e === 'dash') && dash(p, inp, 13, p.hot ? 1.3 : 1.7, 0.24)) this.emit('hui', p, p.id);
    if (inp.ev.some((e) => e.e === 'c') && p.y <= 0 && p.hit <= 0) {
      p.vy = 8.6;
      p.y = 0.01;
      this.emit('hopp', p, p.id);
    }
    fall(p, dt, 0);
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    for (const m of MILLS) {
      const d = Math.hypot(p.x - m.x, p.z - m.z) || 0.001;
      if (d >= m.r + 0.55) continue;
      p.x = m.x + ((p.x - m.x) / d) * (m.r + 0.55);
      p.z = m.z + ((p.z - m.z) / d) * (m.r + 0.55);
    }
    const d = Math.hypot(p.x, p.z) || 0.001;
    if (d > PAN) {
      p.x *= PAN / d;
      p.z *= PAN / d;
    }
    if (p.y > 0 || d <= s.r + 0.1 || (s.phase !== 'lauf' && s.phase !== 'peng')) return;
    // Autsch! Zurück ins Kühle – und zur Strafe die Kartoffel, wenn man sie nicht schon hat.
    p.vx = (-p.x / d) * 6.5;
    p.vz = (-p.z / d) * 6.5;
    p.vy = 8;
    p.y = 0.01;
    p.hit = 0.4;
    p.dash = 0;
    this.emit('autsch', { x: p.x, y: 0.3, z: p.z }, p.id);
    this.buzz.push({ id: p.id, k: 'hit' });
    const from = this.pick(s.p.filter((q) => q.hot && q !== p));
    if (from && !p.hot) this.pass(from, p);
    else if (p.hot) {
      const k = s.k.find((q) => q.n === p.hot);
      if (k) k.heat = Math.min(0.97, k.heat + 0.12);
    }
  }

  private pass(from: PotatoPlayer, to: PotatoPlayer): void {
    to.hot = from.hot;
    from.hot = 0;
    from.safe = 0.9;
    this.given.set(from.id, (this.given.get(from.id) ?? 0) + 1);
    const k = this.state.k.find((q) => q.n === to.hot);
    // Wer sie bekommt, hat immer noch einen kleinen Augenblick.
    if (k) k.heat = Math.min(k.heat, 1 - 1.4 / this.fuse.get(k.n)!);
    this.emit('gegeben', { x: to.x, y: 2.3, z: to.z }, to.id);
    this.buzz.push({ id: to.id, k: 'stun' });
  }

  private touch(): void {
    jostle(this.alive, 0.62, (a, b, rammed) => {
      if (rammed) {
        this.emit('bumm', { x: (a.x + b.x) / 2, y: 0.9, z: (a.z + b.z) / 2 }, rammed.id, 6);
        this.buzz.push({ id: rammed.id, k: 'hit' });
      }
      const [p, q] = [a as PotatoPlayer, b as PotatoPlayer];
      if (p.hot && !q.hot && q.safe <= 0) this.pass(p, q);
      else if (q.hot && !p.hot && p.safe <= 0) this.pass(q, p);
    }, 7);
  }

  /** Auf dem Rand entlanglaufen und Knödel hineinrollen. */
  private rimWalk(p: PotatoPlayer, inp: FairInput, dt: number): void {
    const s = this.state;
    p.cd = Math.max(0, p.cd - dt);
    p.hit = p.dash = 0;
    let w = Math.atan2(p.x, p.z);
    const along = inp.mx * Math.cos(w) + inp.my * Math.sin(w);
    const r = Math.hypot(p.x, p.z);
    if (p.y <= 0.3) w += (along * 6.2 * dt) / RIM;
    p.vx = Math.cos(w) * along * 6.2;
    p.vz = -Math.sin(w) * along * 6.2;
    const q = r + (RIM - r) * Math.min(1, dt * 4);
    p.x = Math.sin(w) * q;
    p.z = Math.cos(w) * q;
    fall(p, dt, q > PAN ? 0.3 : 0);
    p.a = wrapAngle(w + Math.PI);
    if (s.phase === 'pause' || p.cd > 0 || !inp.ev.some((e) => e.e === 'a' || e.e === 'swing')) return;
    p.cd = 2.6;
    s.d.push({ n: ++this.count, x: Math.sin(w) * (PAN - 0.3), z: Math.cos(w) * (PAN - 0.3), vx: -Math.sin(w) * 8, vz: -Math.cos(w) * 8, by: p.id });
    this.emit('kegel', { x: p.x, y: 0.6, z: p.z }, p.id);
  }

  private dumplings(dt: number): void {
    const s = this.state;
    for (const d of s.d) {
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      for (const p of this.alive) {
        if (p.y > 0.7 || p.hit > 0 || Math.hypot(p.x - d.x, p.z - d.z) > 1.05) continue;
        p.vx = d.vx * 0.9;
        p.vz = d.vz * 0.9;
        p.vy = 6;
        p.y = 0.01;
        p.hit = 0.8;
        p.dash = 0;
        d.x = 99;
        this.revenge.set(d.by, (this.revenge.get(d.by) ?? 0) + 1);
        this.emit('knoedel', { x: p.x, y: 0.4, z: p.z }, p.id);
        this.buzz.push({ id: p.id, k: 'hit' });
        break;
      }
      for (const m of MILLS) if (Math.hypot(m.x - d.x, m.z - d.z) < m.r + 0.4) d.x = 99;
    }
    s.d = s.d.filter((d) => Math.hypot(d.x, d.z) < PAN + 0.2);
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const me = s.p.find((p) => p.id === id)!;
    const m = this.mind.get(id)!;
    m.wait -= dt;
    m.jink -= dt;
    if (m.jink <= 0) {
      m.jink = this.range(0.7, 1.8);
      if (this.rnd() < 0.4) m.turn = -m.turn;
    }
    if (s.phase !== 'lauf') return out;
    if (me.out) {
      out.mx = m.turn * Math.cos(Math.atan2(me.x, me.z)) * 0.5;
      out.my = m.turn * Math.sin(Math.atan2(me.x, me.z)) * 0.5;
      if (me.cd <= 0 && this.rnd() < dt * 0.7) out.ev.push({ e: 'a' });
      return out;
    }
    const r = Math.hypot(me.x, me.z);
    if (me.hot) {
      const foe = this.alive.filter((p) => !p.hot && p.safe <= 0).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
      if (!foe) return out;
      const [dx, dz] = [foe.x + foe.vx * 0.2 - me.x, foe.z + foe.vz * 0.2 - me.z];
      steer(out, dx, dz, 0.92);
      if (Math.hypot(dx, dz) < 3 && m.wait <= 0) {
        out.ev.push({ e: 'a' });
        m.wait = this.range(1.2, 2.4);
      }
    } else {
      const it = s.p.filter((p) => p.hot).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
      if (!it) return out;
      const [dx, dz] = [me.x - it.x, me.z - it.z];
      const d = Math.hypot(dx, dz) || 1;
      // Weg vom Träger, am Rand entlang ausweichen
      const edge = clamp((r - s.r + 2.4) / 2, 0, 1.4);
      const tx = dx / d - (me.x / (r || 1)) * edge * 1.5 + m.turn * (me.z / (r || 1)) * edge;
      const tz = dz / d - (me.z / (r || 1)) * edge * 1.5 - m.turn * (me.x / (r || 1)) * edge;
      steer(out, tx, tz, d > 5.5 ? 0.45 : 0.9);
      if (d < 2 && m.wait <= 0 && r < s.r - 2.5 && this.rnd() < dt * 4) {
        out.ev.push({ e: 'a' });
        m.wait = 2;
      }
      if (it.dash > 0 && d < 2.6 && this.rnd() < dt * 5) out.ev.push({ e: 'c' });
    }
    // Um die Mühlen herum
    for (const q of MILLS) {
      const [dx, dz] = [me.x - q.x, me.z - q.z];
      const d = Math.hypot(dx, dz);
      if (d < 1.7 && out.mx * dx - out.my * dz < 0) {
        out.mx += (dx / d) * 0.6 + (dz / d) * 0.5 * m.turn;
        out.my -= (dz / d) * 0.6 - (dx / d) * 0.5 * m.turn;
      }
    }
    if (s.d.some((d) => Math.hypot(d.x - me.x, d.z - me.z) < 2) && this.rnd() < dt * 6) out.ev.push({ e: 'c' });
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const round = s.bouts > 1 ? `Runde ${s.bout} von ${s.bouts}` : `Noch ${this.alive.length} dabei`;
    if (p.out) return { big: 'Rache!', small: 'Am Rand laufen und Knödel rollen', a: 1 - p.cd / 2.6, mode: 'rand' };
    return { big: p.hot ? 'Gib sie weiter!' : 'Lauf weg!', small: round, a: 1 - p.cd / 1.7, mode: p.hot ? 'heiss' : 'lauf' };
  }

  result() {
    const s = this.state;
    const prizes = [];
    const n = (m: Map<PlayerId, number>) => s.p.map((p) => ({ id: p.id, n: m.get(p.id) ?? 0 }));
    const giver = most(n(this.given), (p) => p.n, 3);
    if (giver) prizes.push({ id: giver.id, text: `Grosszügig: ${giver.n}-mal die Kartoffel verschenkt` });
    const mad = most(n(this.revenge), (p) => p.n, 2);
    if (mad && mad.id !== giver?.id) prizes.push({ id: mad.id, text: `Rächer vom Rand: ${mad.n} Leute umgekegelt` });
    return { ranks: rankBy(s.p, (p) => p.pts), prizes };
  }
}
