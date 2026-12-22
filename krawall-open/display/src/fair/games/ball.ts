// Riesenball: zwei Teams, ein Ball, der grösser ist als sie selbst. Wer dasht, drischt ihn weg; ein schneller Ball
// walzt Leute platt. Zum Schluss kommt ein zweiter Ball dazu.

import { clamp } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { body, dash, fall, jostle, steer, walk } from './body';
import type { Body } from './body';
import { MiniGame, idle, most } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export interface BallPlayer extends Body {
  team: 0 | 1;
  /** Vom Ball plattgewalzt (s). */
  flat: number;
  goals: number;
}

export interface Ball {
  n: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Radius und Farbe des Teams, das ihn zuletzt berührt hat. */
  r: number;
  by: 0 | 1 | null;
  /** Im Tor: gleich weg. */
  in: boolean;
}

export interface BallState {
  t: number;
  phase: 'anstoss' | 'spiel' | 'tor';
  pt: number;
  left: number;
  golden: boolean;
  score: [number, number];
  p: BallPlayer[];
  b: Ball[];
  /** Letztes Tor: welches Team, wer. */
  last: { team: 0 | 1; id: PlayerId | null; own: boolean } | null;
}

export const FIELD = { x: 13, z: 7.6, corner: 3.2, goal: 3.1, high: 4.2, deep: 2.6 };
export const BALL_TIME = 100;
export const BALL_GOALS = 5;
const DOUBLE = 30;
const R = 1.35;

export class Riesenball extends MiniGame<BallState> {
  readonly id = 'ball';
  state: BallState;
  private balls = 0;
  private double = false;
  private touched: PlayerId[] = [];
  private readonly saves = new Map<PlayerId, number>();
  private readonly mind = new Map<PlayerId, { wait: number; side: number; guard: boolean }>();

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const teams = this.teams();
    this.state = {
      t: 0, phase: 'anstoss', pt: 1.6, left: BALL_TIME, golden: false, score: [0, 0], b: [], last: null,
      p: slots.map((s) => ({ ...body(s.id), team: teams[0].includes(s.id) ? 0 : 1, flat: 0, goals: 0 })),
    };
    for (const t of teams) t.forEach((id, i) => this.mind.set(id, { wait: 0, side: this.rnd() < 0.5 ? 1 : -1, guard: i === 1 }));
    this.kickoff();
  }

  private newBall(x: number, z: number, y: number): void {
    this.state.b.push({ n: ++this.balls, x, y, z, vx: 0, vy: 0, vz: 0, r: R, by: null, in: false });
  }

  private kickoff(): void {
    const s = this.state;
    s.phase = 'anstoss';
    s.pt = 1.6;
    s.b = [];
    this.touched = [];
    if (this.double) {
      this.newBall(0, -3, 7);
      this.newBall(0, 3, 9);
    } else this.newBall(0, 0, 7);
    for (const team of [0, 1] as const) {
      const list = s.p.filter((p) => p.team === team);
      list.forEach((p, i) => {
        const side = team === 0 ? -1 : 1;
        Object.assign(p, { ...body(p.id, side * (5 + (i % 2) * 2.4), (i - (list.length - 1) / 2) * 3, -side * (Math.PI / 2)), flat: 0 });
      });
    }
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.pt -= dt;
    if (s.phase === 'anstoss' && s.pt <= 0) {
      s.phase = 'spiel';
      this.emit('gong');
    }
    const live = s.phase === 'spiel';
    for (const p of s.p) this.move(p, s.phase === 'anstoss' ? idle() : input(p.id), dt);
    jostle(s.p.filter((p) => p.flat <= 0), 0.62, (a, b, rammed) => {
      if (!rammed) return;
      this.emit('bumm', { x: (a.x + b.x) / 2, y: 0.9, z: (a.z + b.z) / 2 }, rammed.id, 6);
      this.buzz.push({ id: rammed.id, k: 'hit' });
    });
    for (const b of s.b) this.roll(b, dt);
    this.between();
    if (s.phase === 'tor') {
      if (s.pt > 0) return;
      if (Math.max(...s.score) >= BALL_GOALS || s.golden || s.left <= 0) this.over = true;
      else this.kickoff();
      return;
    }
    if (!live) return;
    s.left = Math.max(0, s.left - dt);
    if (!this.double && !s.golden && s.left <= DOUBLE) {
      this.double = true;
      this.newBall(0, this.range(-3, 3), 11);
      this.emit('doppelt', { x: 0, y: 2, z: 0 });
    }
    if (s.left <= 0) {
      if (s.golden || s.score[0] !== s.score[1]) this.over = true;
      else {
        // Unentschieden: Das nächste Tor entscheidet.
        s.golden = true;
        s.left = 30;
        this.emit('gold');
      }
    }
  }

  private move(p: BallPlayer, inp: FairInput, dt: number): void {
    const s = this.state;
    if (p.flat > 0) {
      p.flat -= dt;
      p.vx = p.vz = 0;
      p.cd = Math.max(0, p.cd - dt);
      fall(p, dt, 0);
      if (p.flat <= 0) this.emit('plopp', { x: p.x, y: 0.6, z: p.z }, p.id);
      return;
    }
    // Wer in Unterzahl spielt, ist etwas flinker.
    const mine = s.p.filter((q) => q.team === p.team).length;
    walk(p, inp, dt, mine * 2 < s.p.length ? 7.6 : 6.9, p.y <= 0);
    const push = inp.ev.some((e) => e.e === 'a' || e.e === 'swing' || e.e === 'dash');
    if (push && dash(p, inp, 14, 1.05)) this.emit('hui', p, p.id);
    if (inp.ev.some((e) => e.e === 'c') && p.y <= 0 && p.hit <= 0) {
      p.vy = 9.4;
      p.y = 0.01;
      this.emit('hopp', p, p.id);
    }
    fall(p, dt, 0);
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    const c = this.inside(p.x, p.z, 0.6, false);
    p.x = c.x;
    p.z = c.z;
  }

  /** Nächster Punkt im Feld (abgerundete Ecken); im Tor geht es ein Stück weiter. */
  private inside(x: number, z: number, r: number, goal: boolean): { x: number; z: number; nx: number; nz: number } {
    const X = FIELD.x - r;
    const Z = FIELD.z - r;
    if (goal && Math.abs(x) > X - 0.01 && Math.abs(z) < FIELD.goal - r * 0.35) {
      const zz = Math.abs(x) > FIELD.x ? clamp(z, r - FIELD.goal, FIELD.goal - r) : z;
      return { x: clamp(x, -FIELD.x - FIELD.deep + r * 0.4, FIELD.x + FIELD.deep - r * 0.4), z: zz, nx: 0, nz: 0 };
    }
    const c = FIELD.corner;
    const [cx, cz] = [FIELD.x - c, FIELD.z - c];
    if (Math.abs(x) > cx && Math.abs(z) > cz) {
      const dx = Math.abs(x) - cx;
      const dz = Math.abs(z) - cz;
      const d = Math.hypot(dx, dz);
      if (d <= c - r) return { x, z, nx: 0, nz: 0 };
      const [ux, uz] = [(dx / d) * Math.sign(x), (dz / d) * Math.sign(z)];
      return { x: Math.sign(x) * cx + ux * (c - r), z: Math.sign(z) * cz + uz * (c - r), nx: -ux, nz: -uz };
    }
    const qx = clamp(x, -X, X);
    const qz = clamp(z, -Z, Z);
    return { x: qx, z: qz, nx: Math.sign(qx - x), nz: Math.sign(qz - z) };
  }

  private roll(b: Ball, dt: number): void {
    const s = this.state;
    b.vy -= 17 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (b.y < b.r) {
      b.y = b.r;
      if (b.vy < -2.5) {
        this.emit('ballhops', { x: b.x, y: 0.1, z: b.z }, undefined, -b.vy);
        b.vy *= -0.55;
      } else b.vy = 0;
    }
    const k = Math.exp(-(b.y <= b.r + 0.02 ? 0.55 : 0.12) * dt);
    b.vx *= k;
    b.vz *= k;
    const c = this.inside(b.x, b.z, b.r, true);
    if (c.nx || c.nz) {
      const v = b.vx * c.nx + b.vz * c.nz;
      if (v < 0) {
        b.vx -= 1.8 * v * c.nx;
        b.vz -= 1.8 * v * c.nz;
        if (v < -3) this.emit('bande', { x: b.x, y: b.y, z: b.z }, undefined, -v);
      }
    }
    if (Math.abs(c.x - b.x) > 0.001 && c.nx === 0) b.vx *= -0.2;
    b.x = c.x;
    b.z = c.z;
    if (!b.in && Math.abs(b.x) > FIELD.x + 0.35) {
      b.in = true;
      if (s.phase === 'spiel') this.goal(b);
    }

    for (const p of s.p) {
      if (p.flat > 0) continue;
      const dx = b.x - p.x;
      const dy = b.y - (p.y + 0.8);
      const dz = b.z - p.z;
      const d = Math.hypot(dx, dy, dz) || 0.001;
      const min = b.r + 0.55;
      if (d >= min) continue;
      const [nx, ny, nz] = [dx / d, dy / d, dz / d];
      const flat = Math.hypot(nx, nz) || 0.001;
      const [hx, hz] = [nx / flat, nz / flat];
      const toMe = -(b.vx * hx + b.vz * hz);
      // Ein schneller Ball walzt jeden platt, der nicht gerade selbst losstürmt oder springt.
      if (toMe > 8.5 && p.dash <= 0 && p.y < 0.4) {
        p.flat = 1.25;
        p.hit = 0;
        b.vx *= 0.86;
        b.vz *= 0.86;
        this.emit('platt', { x: p.x, y: 0.4, z: p.z }, p.id);
        this.buzz.push({ id: p.id, k: 'stun' });
        continue;
      }
      const along = p.vx * hx + p.vz * hz;
      const hard = p.dash > 0 && along > 3;
      const J = hard ? 15.5 : Math.max(0, along - (b.vx * hx + b.vz * hz)) * 0.62 + 0.4;
      if (hard) {
        b.vx = hx * J + b.vx * 0.15;
        b.vz = hz * J + b.vz * 0.15;
        b.vy = p.y > 0.3 ? 2 : 5.4;
        p.dash = 0;
        p.vx *= 0.25;
        p.vz *= 0.25;
        this.emit('wumms', { x: p.x + hx * 0.6, y: 1.1, z: p.z + hz * 0.6 }, p.id, J);
        this.buzz.push({ id: p.id, k: 'hit' });
        const own = p.team === 0 ? -1 : 1;
        if (b.x * own > FIELD.x - 4 && toMe > 2.5) this.saves.set(p.id, (this.saves.get(p.id) ?? 0) + 1);
      } else {
        b.vx += hx * J;
        b.vz += hz * J;
        p.vx -= hx * 0.8;
        p.vz -= hz * 0.8;
      }
      b.by = p.team;
      this.touched = [p.id, ...this.touched.filter((q) => q !== p.id)].slice(0, 4);
      const push = (min - d) * 0.6;
      b.x += hx * push;
      b.z += hz * push;
      p.x -= hx * (min - d) * 0.4;
      p.z -= hz * (min - d) * 0.4;
    }
  }

  private between(): void {
    const [a, b] = this.state.b;
    if (!a || !b) return;
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 0.001;
    if (d >= a.r + b.r) return;
    const n = [(b.x - a.x) / d, (b.y - a.y) / d, (b.z - a.z) / d];
    const v = (a.vx - b.vx) * n[0] + (a.vy - b.vy) * n[1] + (a.vz - b.vz) * n[2];
    const o = (a.r + b.r - d) / 2;
    a.x -= n[0] * o;
    a.z -= n[2] * o;
    b.x += n[0] * o;
    b.z += n[2] * o;
    if (v <= 0) return;
    a.vx -= n[0] * v;
    a.vy -= n[1] * v;
    a.vz -= n[2] * v;
    b.vx += n[0] * v;
    b.vy += n[1] * v;
    b.vz += n[2] * v;
    this.emit('ballhops', { x: (a.x + b.x) / 2, y: a.y, z: (a.z + b.z) / 2 }, undefined, v);
  }

  private goal(b: Ball): void {
    const s = this.state;
    const team = b.x > 0 ? 0 : 1;
    s.score[team]++;
    const who = this.touched.find((id) => s.p.find((p) => p.id === id)!.team === team);
    if (who) s.p.find((p) => p.id === who)!.goals++;
    s.last = { team, id: who ?? this.touched[0] ?? null, own: !who && this.touched.length > 0 };
    s.phase = 'tor';
    s.pt = 2.4;
    this.emit('tor', { x: b.x, y: b.y, z: b.z }, s.last.id ?? undefined, team);
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const me = s.p.find((p) => p.id === id)!;
    const m = this.mind.get(id)!;
    m.wait -= dt;
    if (s.phase !== 'spiel') return out;
    const aim = me.team === 0 ? 1 : -1;
    // Der Hüter kümmert sich um den Ball, der dem eigenen Tor am nächsten ist, die anderen um den nächsten.
    const b = [...s.b].filter((q) => !q.in).sort((p, q) => (m.guard ? (p.x - q.x) * aim : Math.hypot(p.x - me.x, p.z - me.z) - Math.hypot(q.x - me.x, q.z - me.z)))[0];
    if (!b) return out;
    const [bx, bz] = [b.x + b.vx * 0.3, b.z + b.vz * 0.3];
    const far = bx * aim;
    const goalZ = clamp(m.side * 1.2, -2, 2);
    // Hinter den Ball kommen (vom gegnerischen Tor aus gesehen), dann drauf.
    const gx = aim * FIELD.x - bx;
    const gz = goalZ - bz;
    const l = Math.hypot(gx, gz) || 1;
    let tx = bx - (gx / l) * 2.1;
    let tz = bz - (gz / l) * 2.1;
    if (m.guard && far > 1) {
      tx = -aim * 9;
      tz = clamp(bz * 0.5, -2.6, 2.6);
    }
    const behind = (b.x - me.x) * aim;
    if (behind < 0.4 && Math.abs(b.z - me.z) < 2.2) tz = b.z + (me.z > b.z ? 2.6 : -2.6);
    const dx = b.x - me.x;
    const dz = b.z - me.z;
    const dist = Math.hypot(dx, dz);
    const toGoal = (dx * gx + dz * gz) / (dist * l || 1);
    // Rollt er schnell auf einen zu, hilft Springen – oder dagegenhalten.
    const danger = -(b.vx * dx + b.vz * dz) / (dist || 1);
    if (danger > 8 && dist < 4 && this.rnd() < dt * 5) out.ev.push({ e: this.rnd() < 0.6 ? 'c' : 'a' });
    if (dist < 3 && (toGoal > 0.6 || (m.guard && behind > 0.8)) && m.wait <= 0) {
      steer(out, dx, dz);
      out.ev.push({ e: 'a' });
      m.wait = this.range(0.5, 1.3);
      m.side = this.rnd() < 0.5 ? 1 : -1;
      return out;
    }
    steer(out, tx - me.x, tz - me.z, Math.min(1, Math.hypot(tx - me.x, tz - me.z)) * 0.88);
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const [a, b] = p.team === 0 ? s.score : [s.score[1], s.score[0]];
    return { big: `${a} : ${b}`, small: p.team === 0 ? 'Rot: Tor ist rechts' : 'Blau: Tor ist links', a: 1 - p.cd / 1.05, off: p.flat > 0 };
  }

  result() {
    const s = this.state;
    const win = s.score[0] === s.score[1] ? null : s.score[0] > s.score[1] ? 0 : 1;
    const ids = (t: number) => s.p.filter((p) => p.team === t).map((p) => p.id);
    const prizes = [];
    const best = most(s.p, (p) => p.goals, 2);
    if (best) prizes.push({ id: best.id, text: `Torkanone: ${best.goals} Tore` });
    const wall = most(s.p.map((p) => ({ id: p.id, n: this.saves.get(p.id) ?? 0 })), (p) => p.n, 2);
    if (wall && wall.id !== best?.id) prizes.push({ id: wall.id, text: `Bollwerk: ${wall.n} Bälle vor dem Tor weggehauen` });
    return { ranks: (win === null ? [s.p.map((p) => p.id)] : [ids(win), ids(1 - win)]).filter((r) => r.length > 0), prizes };
  }
}
