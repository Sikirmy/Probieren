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
}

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
  p: TennisPlayer[];
  text: string;
}

export const COURT = { hl: 9, single: 4.1, double: 5.2 };
const G = 14;
const EARLY = 0.42;
const LATE = 0.26;
const REACH = 2.3;
const RUN = 7.4;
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
  /** Etwas zu früh geschwungen: Der Schlag kommt, sobald der Ball da ist. */
  private readonly early = new Map<PlayerId, { x: number; v: number; at: number }>();
  private readonly plan = new Map<PlayerId, { e: number; x: number; v: number; key: number }>();
  private shot = 0;
  private longest = 0;

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const teams = this.teams();
    const double = Math.max(teams[0].length, teams[1].length) > 1;
    const p = teams.flatMap((ids, side) =>
      ids.map((id, i): TennisPlayer => ({ id, side: side as 0 | 1, on: i < 2, x: 0, z: 0, a: side === 0 ? Math.PI : 0, v: 0, sw: 9, dir: 0, cd: 0 })),
    );
    this.state = {
      t: 0, phase: 'aufschlag', pt: 0, score: [0, 0], target: 5, hw: double ? COURT.double : COURT.single, serve: this.rnd() < 0.5 ? 0 : 1, server: p[0].id, next: null, due: 9, rally: 0,
      ball: { x: 0, y: 1, z: 0, hot: false, big: false, spin: 0 }, land: null, p, text: '',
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
      if (!p.on) continue;
      for (const e of input(p.id).ev) {
        if (e.e === 'swing' || e.e === 'a') this.swing(p, clamp(e.x ?? 0, -1, 1), clamp(e.v ?? 0.6, 0, 1));
      }
    }
    if (s.phase === 'aufschlag') {
      const srv = s.p.find((p) => p.id === s.server)!;
      const h = this.home(srv);
      s.ball.x = srv.x + (srv.side === 0 ? 0.55 : -0.55);
      s.ball.z = srv.z + (srv.side === 0 ? -0.35 : 0.35);
      // Der Ball hüpft auf der Pfanne, bis geschlagen wird.
      s.ball.y = 1.05 + Math.abs(Math.sin(s.pt * 4.2)) * 0.75;
      if (s.pt > 6 && Math.hypot(srv.x - h.x, srv.z - h.z) < 0.4) this.swing(srv, this.range(-0.5, 0.5), 0.5);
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
      const dx = tx - p.x;
      const dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      const solo = this.sideOn(p.side).length < this.sideOn(p.side === 0 ? 1 : 0).length;
      const v = Math.min(d / dt, (s.next === p.id ? RUN : 4.4) * (solo ? 1.2 : 1), d * 9);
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

  private swing(p: TennisPlayer, x: number, v: number): void {
    const s = this.state;
    if (p.cd > 0) return;
    if (s.phase === 'aufschlag') {
      if (s.server !== p.id || s.pt < 0.5) return;
      this.mark(p, x);
      this.hit(p, x * 0.8, 0.35 + v * 0.3, 0.6);
      return;
    }
    if (s.phase !== 'spiel' || this.hitBy === p.side) return;
    const e = s.t - this.meet.at;
    if (e < -EARLY && e > -EARLY - 0.45) {
      this.early.set(p.id, { x, v, at: s.t });
      p.cd = 0.4;
      return;
    }
    this.mark(p, x);
    p.cd = 0.5;
    if (e >= -EARLY && e <= LATE && this.canReach(p)) this.hit(p, x, v, 1 - Math.abs(e) / EARLY);
    else this.emit('luft', p, p.id);
  }

  private canReach(p: TennisPlayer): boolean {
    const b = this.state.ball;
    return Math.hypot(b.x - p.x, b.z - p.z) < REACH && b.y < 2.7;
  }

  private mark(p: TennisPlayer, x: number): void {
    p.sw = 0;
    p.dir = x;
  }

  private hit(p: TennisPlayer, x: number, power: number, quality: number): void {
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
    const perfect = quality > 0.7 && s.rally > 1;
    const heat = perfect ? (this.heat.get(p.id) ?? 0) + 1 : 0;
    if (perfect) this.perfect.set(p.id, (this.perfect.get(p.id) ?? 0) + 1);
    const fire = heat >= 3;
    this.heat.set(p.id, fire ? 0 : heat);
    // Je länger der Ballwechsel, desto verrückter.
    b.big = s.rally >= 4 && s.rally % 4 < 2;
    b.hot = fire || s.rally >= 12;
    b.spin = s.rally >= 7 && s.rally % 3 === 0 ? (this.rnd() < 0.5 ? -1 : 1) * 5 : 0;
    const lob = quality < 0.25;
    let T = lob ? 1.65 : lerp(1.4, 0.98, power) * Math.max(0.78, 1 - s.rally * 0.012) * (perfect ? 0.9 : 1) * (fire ? 0.78 : 1);
    const lx = clamp(x * view * (lob ? 0.4 : 1), -1, 1) * s.hw * 0.84;
    const lz = -view * lerp(4.6, 7.8, clamp(power + this.range(-0.12, 0.12), 0, 1));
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
    this.emit(fire ? 'feuer' : perfect ? 'perfekt' : 'pfanne', b, p.id, power);
    this.buzz.push({ id: p.id, k: 'shot' });
    if (fire) s.text = 'Feuerball!';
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
    b.x += v.x * dt;
    b.y += v.y * dt;
    b.z += v.z * dt;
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
    for (const [id, e] of this.early) {
      if (s.t - this.meet.at < -EARLY) continue;
      const p = s.p.find((q) => q.id === id)!;
      this.early.delete(id);
      if (p.on && this.canReach(p)) {
        this.mark(p, e.x);
        this.hit(p, e.x, e.v, 0.15);
        break;
      }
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
      const miss = this.rnd() < 0.06 + s.rally * 0.014;
      m = { key: this.shot, e: miss ? 0.5 : this.range(-0.3, 0.16), x: clamp((mid > 0 ? -1 : 1) * view * this.range(0, 1.1) + this.range(-0.3, 0.3), -1, 1), v: this.range(0.25, 0.9) };
      this.plan.set(id, m);
    }
    // Erst schwingen, wenn der Ball auch erreichbar ist.
    const e = s.t - this.meet.at;
    if (e >= m.e && p.cd <= 0 && (this.canReach(p) || e > LATE)) out.ev.push({ e: 'swing', x: m.x, v: m.v });
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const heat = this.heat.get(id) ?? 0;
    const small = !p.on ? 'Gleich bist du dran' : s.phase === 'aufschlag' && s.server === id ? 'Dein Aufschlag' : s.next === id ? 'Dein Ball!' : heat === 2 ? 'Noch ein perfekter Schlag!' : '';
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
