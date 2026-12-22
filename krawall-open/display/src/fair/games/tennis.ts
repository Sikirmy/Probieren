// Pfannen-Tennis: Laufen geht von selbst, der Schwung zählt. Je länger der Ballwechsel, desto verrückter der Ball.

import { angleDiff, clamp, lerp } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { MiniGame, idle, most } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export interface TennisPlayer {
  id: PlayerId;
  /** 0 spielt vorn (z > 0), 1 hinten. */
  side: 0 | 1;
  /** Steht auf dem Platz (bei mehr als zwei pro Seite wechselt man nach jedem Punkt). */
  on: boolean;
  x: number;
  z: number;
  a: number;
  v: number;
  /** Zeit seit dem Schwung (gross = lange her) und seine Richtung. */
  sw: number;
  dir: number;
  cd: number;
  /** Ein Schlag ist vorgemerkt und kommt, sobald der Ball da ist. */
  wait: boolean;
  /** Restzeit: klebt im Honig, hat eine Riesenpfanne, sieht vor Zwiebeltränen nichts. */
  honey: number;
  huge: number;
  onion: number;
}

export type Zutat = 'chili' | 'honig' | 'riese' | 'zwiebel';
export const ZUTATEN: Record<Zutat, string> = { chili: 'Chili-Schmetterball!', honig: 'Honig auf dem Platz!', riese: 'Riesenpfanne!', zwiebel: 'Zwiebeltränen!' };

export interface TennisState {
  t: number;
  phase: 'aufschlag' | 'spiel' | 'punkt';
  pt: number;
  score: [number, number];
  target: number;
  hw: number;
  serve: 0 | 1;
  server: PlayerId;
  /** Wer den Ball gerade erlaufen muss. */
  next: PlayerId | null;
  /** Restzeit bis zum besten Moment. */
  due: number;
  rally: number;
  ball: { x: number; y: number; z: number; hot: boolean; big: boolean; spin: number };
  land: { x: number; z: number } | null;
  /** Zutat, die über dem Netz schwebt: Wer den Ball hindurch spielt, bekommt sie. */
  gift: { n: number; k: Zutat; x: number } | null;
  /** Honigpfützen bremsen. */
  puddles: { n: number; x: number; z: number; left: number }[];
  p: TennisPlayer[];
  text: string;
}

export const COURT = { hl: 9, single: 4.1, double: 5.2 };
const G = 14;
/** So nah am besten Moment ist der Schlag perfekt bzw. gut. */
const PERFECT = 0.13;
const GOOD = 0.34;
/** So lange nach dem besten Moment geht es noch. */
const LATE = 0.42;
const REACH = 2.5;
const RUN = 8.4;
const TIME_LIMIT = 170;

export class Tennis extends MiniGame<TennisState> {
  readonly id = 'tennis';
  state: TennisState;
  private v = { x: 0, y: 0, z: 0, ax: 0 };
  private hitBy: 0 | 1 = 0;
  private bounces = 0;
  private meet = { x: 0, z: 0, at: 0 };
  private readonly heat = new Map<PlayerId, number>();
  private readonly perfect = new Map<PlayerId, number>();
  /** Vorgemerkter Schlag. Ein neuer Schwung ersetzt ihn – so zählt nach dem Ausholen der richtige Schwung. */
  private readonly early = new Map<PlayerId, { x: number; y: number; v: number; at: number }>();
  private readonly sticks = new Map<PlayerId, { x: number; y: number }>();
  private count = 0;
  private giftIn = 3;
  private readonly plan = new Map<PlayerId, { e: number; x: number; v: number; key: number }>();
  private shot = 0;
  private longest = 0;

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const teams = this.teams();
    const double = Math.max(teams[0].length, teams[1].length) > 1;
    const p = teams.flatMap((ids, side) =>
      ids.map((id, i): TennisPlayer => ({ id, side: side as 0 | 1, on: i < 2, x: 0, z: 0, a: side === 0 ? Math.PI : 0, v: 0, sw: 9, dir: 0, cd: 0, wait: false, honey: 0, huge: 0, onion: 0 })),
    );
    this.state = {
      t: 0, phase: 'aufschlag', pt: 0, score: [0, 0], target: 5, hw: double ? COURT.double : COURT.single, serve: this.rnd() < 0.5 ? 0 : 1, server: p[0].id, next: null, due: 9, rally: 0,
      ball: { x: 0, y: 1, z: 0, hot: false, big: false, spin: 0 }, land: null, gift: null, puddles: [], p, text: '',
    };
    this.newPoint();
    for (const q of p) {
      const h = this.home(q);
      q.x = h.x;
      q.z = h.z;
    }
  }

  private sideOn(side: number): TennisPlayer[] {
    return this.state.p.filter((p) => p.side === side && p.on);
  }

  private home(p: TennisPlayer): { x: number; z: number } {
    const s = p.side === 0 ? 1 : -1;
    if (!p.on) {
      const wait = this.state.p.filter((q) => q.side === p.side && !q.on).indexOf(p);
      return { x: this.state.hw + 2 + wait * 1.1, z: s * 6 };
    }
    const mates = this.sideOn(p.side);
    const x = mates.length > 1 ? (mates.indexOf(p) === 0 ? -1 : 1) * this.state.hw * 0.48 : 0;
    return { x, z: s * (COURT.hl - 0.9) };
  }

  private newPoint(): void {
    const s = this.state;
    s.phase = 'aufschlag';
    s.pt = 0;
    s.rally = 0;
    s.next = null;
    s.land = null;
    s.due = 9;
    s.text = '';
    s.ball.hot = s.ball.big = false;
    s.ball.spin = 0;
    const team = this.sideOn(s.serve);
    s.server = team[(s.score[0] + s.score[1]) % team.length].id;
    this.early.clear();
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.pt += dt;
    for (const p of s.p) {
      p.sw += dt;
      p.cd = Math.max(0, p.cd - dt);
      p.huge = Math.max(0, p.huge - dt);
      p.onion = Math.max(0, p.onion - dt);
      p.honey = Math.max(0, p.honey - dt);
      if (!p.on) continue;
      const inp = input(p.id);
      this.sticks.set(p.id, { x: inp.mx, y: inp.my });
      for (const e of inp.ev) {
        if (e.e === 'swing' || e.e === 'a') this.swing(p, clamp(e.x ?? inp.mx, -1, 1), clamp(e.v ?? 0.6, 0, 1), clamp(e.y ?? 0, -1, 1));
      }
      p.wait = this.early.has(p.id);
    }
    for (const q of s.puddles) q.left -= dt;
    s.puddles = s.puddles.filter((q) => q.left > 0);
    if (!s.gift && s.phase === 'spiel') {
      this.giftIn -= dt;
      if (this.giftIn <= 0) s.gift = { n: ++this.count, k: this.pick<Zutat>(['chili', 'honig', 'riese', 'zwiebel']), x: this.pick([-0.6, 0, 0.6]) * s.hw };
    }
    if (s.phase === 'aufschlag') {
      const srv = s.p.find((p) => p.id === s.server)!;
      const h = this.home(srv);
      s.ball.x = srv.x + (srv.side === 0 ? 0.55 : -0.55);
      s.ball.z = srv.z + (srv.side === 0 ? -0.35 : 0.35);
      // Der Ball hüpft auf der Pfanne, bis geschlagen wird.
      s.ball.y = 1.05 + Math.abs(Math.sin(s.pt * 4.2)) * 0.75;
      if (s.pt > 5 && Math.hypot(srv.x - h.x, srv.z - h.z) < 0.4) this.swing(srv, this.range(-0.5, 0.5), 0.5, 0);
    } else if (s.phase === 'spiel') {
      this.flight(dt);
    } else if (s.pt > 2.3) {
      const lead = Math.abs(s.score[0] - s.score[1]);
      if (Math.max(...s.score) >= s.target || (s.t > TIME_LIMIT && lead > 0)) this.over = true;
      else {
        this.rotate();
        s.serve = s.serve === 0 ? 1 : 0;
        this.newPoint();
      }
    }
    this.run(dt);
  }

  /** Mehr als zwei pro Seite: Der Nächste aus der Schlange kommt herein. */
  private rotate(): void {
    for (const side of [0, 1]) {
      const all = this.state.p.filter((p) => p.side === side);
      if (all.length < 3) continue;
      const first = all.find((p) => p.on)!;
      const waiting = all.find((p) => !p.on)!;
      first.on = false;
      waiting.on = true;
      // Ans Ende der Reihe, damit alle gleich oft drankommen.
      this.state.p.splice(this.state.p.indexOf(first), 1);
      this.state.p.push(first);
    }
  }

  private run(dt: number): void {
    const s = this.state;
    for (const p of s.p) {
      const h = this.home(p);
      let tx = h.x;
      let tz = h.z;
      if (s.phase === 'spiel' && s.next === p.id) {
        // Neben den Ball stellen: Vorhand ist rechts vom Spieler.
        tx = this.meet.x + (p.side === 0 ? -0.75 : 0.75);
        tz = this.meet.z + (p.side === 0 ? 0.25 : -0.25);
      }
      // Wer den Stick bewegt, läuft selbst; losgelassen hilft das Spiel wieder.
      const st = this.sticks.get(p.id);
      if (p.on && st && s.phase !== 'aufschlag' && Math.hypot(st.x, st.y) > 0.25) {
        const view = p.side === 0 ? 1 : -1;
        tx = clamp(p.x + st.x * view * 1.6, -s.hw - 1.6, s.hw + 1.6);
        tz = clamp(p.z - st.y * view * 1.6, Math.min(view * 1, view * (COURT.hl + 2)), Math.max(view * 1, view * (COURT.hl + 2)));
      }
      if (s.puddles.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1.5)) p.honey = 0.25;
      const dx = tx - p.x;
      const dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      const solo = this.sideOn(p.side).length < this.sideOn(p.side === 0 ? 1 : 0).length;
      const v = Math.min(d / dt, (s.next === p.id ? RUN : 4.4) * (solo ? 1.2 : 1) * (p.honey > 0 ? 0.42 : 1), d * 9);
      p.v = d > 0.05 ? v : 0;
      if (d > 0.02) {
        p.x += (dx / d) * v * dt;
        p.z += (dz / d) * v * dt;
      }
      const ahead = p.side === 0 ? Math.PI : 0;
      const face = d > 0.9 && p.v > 2 && p.sw > 0.4 ? Math.atan2(dx, dz) : ahead;
      p.a += angleDiff(p.a, face) * Math.min(1, dt * 11);
    }
  }

  private swing(p: TennisPlayer, x: number, v: number, y: number): void {
    const s = this.state;
    if (p.cd > 0) return;
    if (s.phase === 'aufschlag') {
      if (s.server !== p.id || s.pt < 0.5) return;
      this.mark(p, x);
      this.hit(p, x * 0.8, 0.4 + v * 0.35, 0.6, 0);
      return;
    }
    if (s.phase !== 'spiel' || this.hitBy === p.side) {
      // Schwingen ohne Ball ist erlaubt und macht nichts kaputt.
      this.mark(p, x);
      return;
    }
    this.early.set(p.id, { x, y, v, at: s.t });
    this.tryHit(p);
  }

  /** Schlägt, wenn der Ball da ist. Je näher der Schwung am besten Moment lag, desto besser der Schlag. */
  private tryHit(p: TennisPlayer): boolean {
    const s = this.state;
    const e = this.early.get(p.id);
    if (!e || !p.on || this.hitBy === p.side) return false;
    const now = s.t - this.meet.at;
    // Vor dem besten Moment nur, wenn auch gerade erst geschwungen wurde.
    if (now < 0 && (now < -GOOD * 0.6 || s.t - e.at > 0.08)) return false;
    if (now > LATE || !this.canReach(p)) return false;
    const off = Math.abs(e.at - this.meet.at);
    const quality = off < PERFECT ? 1 : off < GOOD ? 0.65 : 0.3;
    this.mark(p, e.x);
    this.hit(p, e.x, e.v, quality, e.y);
    return true;
  }

  private canReach(p: TennisPlayer): boolean {
    const b = this.state.ball;
    return Math.hypot(b.x - p.x, b.z - p.z) < REACH + (p.huge > 0 ? 1.6 : 0) && b.y < 3.2;
  }

  private mark(p: TennisPlayer, x: number): void {
    p.sw = 0;
    p.dir = x;
  }

  private hit(p: TennisPlayer, x: number, power: number, quality: number, slice: number): void {
    const s = this.state;
    const b = s.ball;
    s.phase = 'spiel';
    this.shot++;
    s.rally++;
    this.longest = Math.max(this.longest, s.rally);
    this.hitBy = p.side;
    this.bounces = 0;
    this.early.clear();
    const view = p.side === 0 ? 1 : -1;
    const perfect = quality > 0.9 && s.rally > 1;
    const heat = perfect ? (this.heat.get(p.id) ?? 0) + 1 : 0;
    if (perfect) this.perfect.set(p.id, (this.perfect.get(p.id) ?? 0) + 1);
    const fire = heat >= 3;
    this.heat.set(p.id, fire ? 0 : heat);
    // Je länger der Ballwechsel, desto verrückter.
    b.big = s.rally >= 4 && s.rally % 4 < 2;
    b.hot = fire || s.rally >= 12;
    b.spin = s.rally >= 7 && s.rally % 3 === 0 ? (this.rnd() < 0.5 ? -1 : 1) * 5 : 0;
    const smash = b.y > 1.75 && Math.abs(p.z) < COURT.hl && s.rally > 1;
    const drop = slice < -0.45 && !smash;
    const lob = quality < 0.4 && power < 0.35;
    p.cd = 0.25;
    let T = lob ? 1.75 : drop ? 1.15 : smash ? 0.72 : lerp(1.35, 0.92, power) * Math.max(0.78, 1 - s.rally * 0.012) * (perfect ? 0.9 : 1) * (fire ? 0.78 : 1);
    const lx = clamp(x * view * (lob ? 0.4 : 1), -1, 1) * s.hw * 0.84;
    const lz = -view * (drop ? this.range(2.2, 3) : smash ? 7.4 : lerp(4.8, 8, clamp(power + this.range(-0.12, 0.12), 0, 1)));
    // Flugzeit so lang, dass der Ball sicher übers Netz kommt.
    for (let i = 0; i < 24; i++) {
      const vy = (0.5 * G * T * T - b.y) / T;
      const tn = (b.z / (b.z - lz)) * T;
      if (b.y + vy * tn - 0.5 * G * tn * tn > 1.3) break;
      T += 0.05;
    }
    this.v = { x: (lx - b.x) / T - 0.5 * b.spin * T, y: (0.5 * G * T * T - b.y) / T, z: (lz - b.z) / T, ax: b.spin };
    s.land = { x: lx, z: lz };
    this.predict(T);
    this.emit(fire ? 'feuer' : smash ? 'schmetter' : perfect ? 'perfekt' : 'pfanne', b, p.id, power);
    this.buzz.push({ id: p.id, k: 'shot' });
    if (fire) s.text = 'Feuerball!';
    else if (smash) s.text = 'Schmetterball!';
    else if (drop) s.text = 'Stoppball!';
    else if (b.spin) s.text = 'Flatterball!';
    else if (b.big) s.text = 'Riesenball!';
    else s.text = '';
  }

  /** Wo und wann ist der Ball nach dem Aufspringen am besten zu treffen, und wer läuft hin? */
  private predict(T: number): void {
    const s = this.state;
    const side = this.hitBy === 0 ? 1 : 0;
    const vx = (this.v.x + this.v.ax * T) * 0.72;
    const vz = this.v.z * 0.72;
    const vy = (G * T - this.v.y) * 0.8;
    // Bis der Ball wieder auf 1 m gefallen ist oder die Grundlinie weit hinter sich hat.
    let q = (vy + Math.sqrt(Math.max(0, vy * vy - 2 * G * 1.0))) / G;
    const limit = (COURT.hl + 1.5 - Math.abs(s.land!.z)) / Math.abs(vz);
    q = Math.min(q, Math.max(0.25, limit));
    this.meet = { x: s.land!.x + vx * q, z: s.land!.z + vz * q, at: s.t + T + q };
    const team = this.sideOn(side).sort((a, b) => Math.hypot(a.x - this.meet.x, (a.z - this.meet.z) * 0.5) - Math.hypot(b.x - this.meet.x, (b.z - this.meet.z) * 0.5));
    s.next = team[0]?.id ?? null;
  }

  private flight(dt: number): void {
    const s = this.state;
    const b = s.ball;
    const v = this.v;
    v.x += v.ax * dt;
    v.y -= G * dt;
    const z0 = b.z;
    b.x += v.x * dt;
    b.y += v.y * dt;
    b.z += v.z * dt;
    if (s.gift && z0 * b.z <= 0 && z0 !== b.z && Math.abs(b.x - s.gift.x) < 0.95 && s.land) this.collect();
    s.due = this.meet.at - s.t;
    const r = b.big ? 0.32 : 0.16;
    if (b.y < r && v.y < 0) {
      b.y = r;
      this.bounces++;
      this.emit('tock', b);
      s.land = null;
      v.ax = 0;
      v.y = -v.y * 0.8;
      v.x *= 0.72;
      v.z *= 0.72;
      if (this.bounces >= 2) {
        this.point(this.hitBy);
        return;
      }
    }
    if (Math.abs(b.z) > COURT.hl + 6) {
      this.point(this.hitBy);
      return;
    }
    for (const id of [...this.early.keys()]) if (this.tryHit(s.p.find((q) => q.id === id)!)) break;
  }

  /** Der Ball fliegt durch die Zutat über dem Netz. */
  private collect(): void {
    const s = this.state;
    const g = s.gift!;
    s.gift = null;
    this.giftIn = this.range(3, 6);
    const us = this.sideOn(this.hitBy);
    const foe = this.hitBy === 0 ? 1 : 0;
    const them = this.sideOn(foe);
    this.emit('zutat', { x: g.x, y: 1.9, z: 0 }, us[0]?.id, ['chili', 'honig', 'riese', 'zwiebel'].indexOf(g.k));
    s.text = ZUTATEN[g.k];
    if (g.k === 'riese') for (const p of us) p.huge = 11;
    else if (g.k === 'zwiebel') for (const p of them) p.onion = 5;
    else if (g.k === 'honig') {
      const z = foe === 0 ? 1 : -1;
      for (let i = 0; i < 3; i++) s.puddles.push({ n: ++this.count, x: (i - 1) * s.hw * 0.62 + this.range(-0.4, 0.4), z: z * this.range(5, 8), left: 10 });
    } else {
      // Chili: Der Ball wird mitten im Flug schneller und landet flacher.
      const b = s.ball;
      b.hot = true;
      const T = Math.max(0.3, Math.abs((s.land!.z - b.z) / this.v.z) * 0.72);
      this.v.z = (s.land!.z - b.z) / T;
      this.v.x = (s.land!.x - b.x) / T;
      this.v.ax = 0;
      this.v.y = (0.5 * G * T * T - b.y) / T;
      this.predict(T);
    }
  }

  private point(side: 0 | 1): void {
    const s = this.state;
    s.score[side]++;
    s.phase = 'punkt';
    s.pt = 0;
    s.next = null;
    s.land = null;
    s.text = s.score[side] >= s.target ? 'Spiel und Sieg!' : s.rally <= 1 ? 'Ass!' : 'Punkt!';
    this.emit('punkt', s.ball, undefined, side);
    for (const p of s.p) this.buzz.push({ id: p.id, k: p.side === side ? 'holeIn' : 'lipOut' });
  }

  bot(id: PlayerId): FairInput {
    const s = this.state;
    const out = idle();
    const p = s.p.find((q) => q.id === id)!;
    if (s.phase === 'aufschlag' && s.server === id && s.pt > 1.4) out.ev.push({ e: 'swing', x: this.range(-0.8, 0.8), v: this.range(0.3, 0.8) });
    if (s.phase !== 'spiel' || s.next !== id) return out;
    let m = this.plan.get(id);
    if (!m || m.key !== this.shot) {
      // Dorthin spielen, wo gerade niemand steht; manchmal daneben im Takt.
      const foes = this.sideOn(p.side === 0 ? 1 : 0);
      const mid = foes.reduce((q, f) => q + f.x, 0) / (foes.length || 1);
      const view = p.side === 0 ? 1 : -1;
      const miss = this.rnd() < 0.09 + s.rally * 0.016;
      m = { key: this.shot, e: miss ? 0.6 : this.range(-0.4, 0.2), x: clamp((mid > 0 ? -1 : 1) * view * this.range(0, 1.1) + this.range(-0.3, 0.3), -1, 1), v: this.range(0.25, 0.9) };
      this.plan.set(id, m);
    }
    // Erst schwingen, wenn der Ball auch erreichbar ist.
    const e = s.t - this.meet.at;
    if (e >= m.e && p.cd <= 0 && !this.early.has(id)) out.ev.push({ e: 'swing', x: m.x, v: m.v });
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const heat = this.heat.get(id) ?? 0;
    const small = !p.on ? 'Gleich bist du dran' : s.phase === 'aufschlag' && s.server === id ? 'Dein Aufschlag' : s.next === id ? (p.wait ? 'Schlag kommt …' : s.due < 0.35 ? 'JETZT!' : 'Dein Ball!') : heat === 2 ? 'Noch ein perfekter Schlag!' : '';
    return { big: `${s.score[p.side]} : ${s.score[p.side === 0 ? 1 : 0]}`, small, a: s.next === id || (s.phase === 'aufschlag' && s.server === id) ? 1 : 0, pips: heat, pipsMax: 3, off: !p.on };
  }

  result() {
    const s = this.state;
    const win = s.score[0] >= s.score[1] ? 0 : 1;
    const ids = (side: number) => s.p.filter((p) => p.side === side).map((p) => p.id);
    const best = most(s.p.map((p) => ({ id: p.id, n: this.perfect.get(p.id) ?? 0 })), (p) => p.n, 2);
    return { ranks: [ids(win), ids(1 - win)], prizes: best ? [{ id: best.id, text: `Pfannen-Profi: ${best.n} perfekte Schläge` }] : [] };
  }
}
