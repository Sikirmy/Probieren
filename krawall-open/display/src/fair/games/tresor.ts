// Tresorknacker: Jeder dreht am eigenen Schloss. Wie heiss die Stelle ist, sieht man nur am eigenen Handy.
// Der Wächter dreht sich immer wieder um – wer dann noch dreht, fliegt auf. Mit "Hatschi!" weckt man ihn absichtlich.

import { angleDiff } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { MiniGame, clamp, idle, most, rankBy } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export const NIGHT = 80;
/** So viele Zahlen hat ein Schloss. */
export const NUMBERS = 3;
/** Punkte für die offene Tür, zusätzlich zu einem je Zahl. */
export const LOOT = 3;
/** So genau muss man treffen (rad), und so lange stillhalten (s). */
export const TOL = 0.17;
const HOLD = 0.55;

export interface Cracker {
  id: PlayerId;
  x: number;
  /** Stellung des Rads. */
  a: number;
  /** Zahlen in diesem Schloss. */
  n: number;
  /** Offene Tresore. */
  auf: number;
  pts: number;
  st: 'dreht' | 'offen' | 'erwischt';
  pt: number;
  hat: number;
}

export interface VaultState {
  t: number;
  left: number;
  /** Wächter auf der Galerie: `st` geht, stutzt (gleich dreht er sich um) oder schaut. */
  w: { x: number; dir: number; st: 'geht' | 'stutzt' | 'schaut'; pt: number };
  p: Cracker[];
}

interface Own {
  goal: number;
  hold: number;
  moved: number;
  caught: number;
  /** Bot */
  react: number;
  over: number;
}

export class Tresor extends MiniGame<VaultState> {
  readonly id = 'tresor';
  state: VaultState;
  private readonly own = new Map<PlayerId, Own>();
  private wait = 6;
  private look = 2;
  private readonly half: number;

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const gap = slots.length > 5 ? 2.15 : 2.6;
    this.half = ((slots.length - 1) / 2) * gap + 1;
    this.state = {
      t: 0, left: NIGHT, w: { x: 0, dir: 1, st: 'geht', pt: 0 },
      p: slots.map((s, i) => ({ id: s.id, x: (i - (slots.length - 1) / 2) * gap, a: 0, n: 0, auf: 0, pts: 0, st: 'dreht', pt: 0, hat: 1 })),
    };
    for (const p of this.state.p) {
      this.own.set(p.id, { goal: 0, hold: 0, moved: 0, caught: 0, react: 0.3, over: 0 });
      this.hide(p);
    }
  }

  /** Neue geheime Stelle, nie gleich nebenan. */
  private hide(p: Cracker): void {
    const o = this.own.get(p.id)!;
    o.goal = p.a + this.range(0.9, Math.PI) * (this.rnd() < 0.5 ? 1 : -1);
    o.hold = 0;
    o.over = this.range(-0.9, 0.9);
  }

  /** 0 = eiskalt, 1 = genau hier. */
  warm(p: Cracker): number {
    const d = Math.abs(angleDiff(p.a, this.own.get(p.id)!.goal));
    return d < TOL ? 1 : clamp(1 - d / 2.2, 0, 0.9);
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.left = Math.max(0, NIGHT - s.t);
    if (s.left <= 0) {
      this.over = true;
      return;
    }
    this.guard(dt);
    for (const p of s.p) this.crack(p, input(p.id), dt);
  }

  private guard(dt: number): void {
    const w = this.state.w;
    w.pt += dt;
    if (w.st === 'geht') {
      w.x += w.dir * 1.5 * dt;
      if (Math.abs(w.x) > this.half) w.dir = -Math.sign(w.x);
      this.wait -= dt;
      if (this.wait <= 0) this.wake(0.85);
    } else if (w.st === 'stutzt') {
      if (w.pt < this.wait) return;
      w.st = 'schaut';
      w.pt = 0;
      this.look = this.range(1.4, 2.6);
      for (const o of this.own.values()) o.moved = 0;
      this.emit('licht');
    } else if (w.pt > this.look) {
      w.st = 'geht';
      w.pt = 0;
      if (this.rnd() < 0.5) w.dir *= -1;
      // Gegen Ende wird er misstrauischer.
      this.wait = this.range(2.8, 6.4) * (this.state.left < 25 ? 0.7 : 1);
      this.emit('puh');
    }
  }

  private wake(warn: number): void {
    const w = this.state.w;
    w.st = 'stutzt';
    w.pt = 0;
    this.wait = warn;
    this.emit('hm', { x: w.x, y: 5, z: 0 });
    for (const p of this.state.p) this.buzz.push({ id: p.id, k: 'warn' });
  }

  private crack(p: Cracker, inp: FairInput, dt: number): void {
    const s = this.state;
    const o = this.own.get(p.id)!;
    p.pt += dt;
    if (p.st !== 'dreht') {
      if (p.pt > (p.st === 'offen' ? 1.8 : 2.8)) {
        p.st = 'dreht';
        p.pt = 0;
        this.hide(p);
      }
      return;
    }
    const turn = clamp(inp.ax, -9 * dt, 9 * dt);
    p.a = angleDiff(0, p.a + turn);
    if (s.w.st === 'schaut') {
      // Eine Viertelsekunde Schrecksekunde, und Zittern zählt nicht.
      if (s.w.pt > 0.25) o.moved += Math.abs(turn);
      if (o.moved > 0.3) {
        p.st = 'erwischt';
        p.pt = 0;
        p.n = Math.max(0, p.n - 1);
        o.caught++;
        this.emit('erwischt', { x: p.x, y: 2, z: 0 }, p.id);
        this.buzz.push({ id: p.id, k: 'stun' });
        return;
      }
    }
    if (inp.ev.some((e) => e.e === 'a') && p.hat > 0 && s.w.st === 'geht') {
      p.hat--;
      this.emit('hatschi', { x: p.x, y: 2.6, z: 1 }, p.id);
      this.wake(0.4);
    }
    const near = Math.abs(angleDiff(p.a, o.goal)) < TOL && Math.abs(turn) / dt < 1.2;
    o.hold = near ? o.hold + dt : 0;
    if (o.hold < HOLD) return;
    p.n++;
    p.pts++;
    this.emit('klack', { x: p.x, y: 2.2, z: 0 }, p.id, p.n);
    this.buzz.push({ id: p.id, k: 'holeIn' });
    if (p.n < NUMBERS) {
      this.hide(p);
      return;
    }
    p.n = 0;
    p.auf++;
    p.pts += LOOT;
    p.hat = Math.min(2, p.hat + 1);
    p.st = 'offen';
    p.pt = 0;
    this.emit('offen', { x: p.x, y: 1.6, z: 0.6 }, p.id);
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const p = s.p.find((q) => q.id === id)!;
    const o = this.own.get(id)!;
    if (p.st !== 'dreht') return out;
    if (s.w.st === 'geht') {
      o.react = this.rnd() < 0.15 ? this.range(1.1, 1.5) : this.range(0.25, 0.7);
      if (p.hat > 0 && s.w.pt > 1 && s.left < NIGHT - 8 && this.rnd() < dt * 0.045) {
        out.ev.push({ e: 'a' });
        return out;
      }
    } else if (s.w.st === 'schaut' ? s.w.pt + 0.6 > o.react : s.w.pt > o.react) return out;
    // Tastet sich heran: erst daran vorbei, dann zurück.
    const d = angleDiff(p.a, o.goal + o.over);
    if (Math.abs(d) < 0.08) o.over = Math.abs(o.over) < 0.1 ? 0 : -o.over * this.range(0.2, 0.7);
    out.ax = clamp(d * 2.4, -1.05, 1.05) * dt;
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const small = `${p.pts} Gold · noch ${Math.ceil(s.left)} s`;
    const base = { pips: p.n, pipsMax: NUMBERS, b: p.hat > 0 && s.w.st === 'geht' ? 1 : 0, dash: p.hat };
    if (p.st === 'erwischt') return { ...base, mode: 'aus', big: 'Erwischt!', small, a: 0, off: true };
    if (p.st === 'offen') return { ...base, mode: 'aus', big: 'Offen!', small, a: 1 };
    if (s.w.st !== 'geht') return { ...base, mode: 'still', big: 'STILLHALTEN!', small, a: this.warm(p) };
    const w = this.warm(p);
    return { ...base, mode: 'dreht', big: w >= 1 ? 'Hier! Stillhalten' : w > 0.72 ? 'Heiss!' : w > 0.45 ? 'Wärmer …' : 'Kalt', small, a: w };
  }

  result() {
    const s = this.state;
    const prizes = [];
    const best = most(s.p, (p) => p.auf, 2);
    if (best) prizes.push({ id: best.id, text: `Feine Finger: ${best.auf} Tresore offen` });
    const seen = most(s.p, (p) => this.own.get(p.id)!.caught, 2);
    if (seen) prizes.push({ id: seen.id, text: `Stadtbekannt: ${this.own.get(seen.id)!.caught}-mal erwischt` });
    return { ranks: rankBy(s.p, (p) => p.pts), prizes };
  }
}
