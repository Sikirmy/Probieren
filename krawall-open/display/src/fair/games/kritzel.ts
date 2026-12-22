// Kritzelkampf: Alle malen am Handy ein Wesen, dann kämpfen die Zeichnungen auf einer Buchseite. Was man malt,
// bestimmt, was das Wesen kann (shared/kritzel.ts) – die Summe ist immer gleich. Zweimal, damit man dazulernt.

import { angleDiff, cleanSketch, doodle, readLines, traitsOf } from '@krawall/shared';
import type { PlayerId, Traits } from '@krawall/shared';
import { MiniGame, clamp, hypot, idle, most, rankBy } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

/** Halbe Breite und Tiefe der Buchseite. */
export const PAGE = { x: 7, z: 4.4 };
export const DRAW = 30;
const FIGHT = 45;
const DASH = 0.32;
/** Halbe Breite des Radiergummis. */
export const RUBBER = 1.25;

export interface Critter {
  id: PlayerId;
  /** Zeichnung als kurzer Text. */
  bild: string;
  fertig: boolean;
  z1: number;
  z2: number;
  z3: number;
  x: number;
  z: number;
  a: number;
  hp: number;
  max: number;
  /** Rammt noch so lange. */
  dash: number;
  cd: number;
  stun: number;
  out: boolean;
  pts: number;
  ko: number;
}

export interface SketchState {
  t: number;
  round: number;
  rounds: number;
  phase: 'malen' | 'schau' | 'kampf' | 'zeigen';
  pt: number;
  p: Critter[];
  /** Radiergummi: warnt erst (`an` = 0), fährt dann quer über die Seite. */
  gummi: { x: number; z: number; dir: number; an: number } | null;
  tinte: { n: number; x: number; z: number }[];
  win: PlayerId | null;
}

interface Own {
  vx: number;
  vz: number;
  hits: Set<PlayerId>;
  last: PlayerId | null;
  lastAt: number;
  rubbed: boolean;
  goal: { x: number; z: number; in: number };
  drawIn: number;
  sketch: string;
}

export const reach = (c: Critter): number => 0.5 + c.z2 * 0.035;
export const speedOf = (c: Critter): number => 3.1 + c.z3 * 0.42;
export const damageOf = (c: Critter): number => 9 + c.z1 * 2.8;

export class Kritzel extends MiniGame<SketchState> {
  readonly id = 'kritzel';
  state: SketchState;
  private readonly own = new Map<PlayerId, Own>();
  private n = 0;
  private gummiIn = 7;
  private tinteIn = 4;
  private order: PlayerId[][] = [];

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    this.state = {
      t: 0, round: 1, rounds: 2, phase: 'malen', pt: 0, gummi: null, tinte: [], win: null,
      p: slots.map((s) => ({ id: s.id, bild: '', fertig: false, z1: 4, z2: 4, z3: 4, x: 0, z: 0, a: 0, hp: 1, max: 1, dash: 0, cd: 0, stun: 0, out: false, pts: 0, ko: 0 })),
    };
    this.blank();
  }

  private blank(): void {
    const s = this.state;
    s.phase = 'malen';
    s.pt = 0;
    s.gummi = null;
    s.tinte = [];
    s.win = null;
    this.order = [];
    this.gummiIn = 7;
    this.tinteIn = 4;
    for (const p of s.p) {
      Object.assign(p, { bild: '', fertig: false, out: false, dash: 0, cd: 0, stun: 0 });
      this.own.set(p.id, { vx: 0, vz: 0, hits: new Set(), last: null, lastAt: -9, rubbed: false, goal: { x: 0, z: 0, in: 0 }, drawIn: this.range(5, 13), sketch: doodle(this.rnd) });
    }
  }

  private show(): void {
    const s = this.state;
    s.phase = 'schau';
    s.pt = 0;
    this.emit('gong');
    s.p.forEach((p, i) => {
      if (!p.bild) p.bild = this.own.get(p.id)!.sketch;
      const k: Traits = traitsOf(readLines(p.bild));
      p.z1 = k.zacken;
      p.z2 = k.speck;
      p.z3 = k.beine;
      p.hp = p.max = Math.round(95 + k.speck * 20);
      const w = (i / s.p.length) * Math.PI * 2 + Math.PI / 2;
      p.x = Math.cos(w) * PAGE.x * 0.66;
      p.z = Math.sin(w) * PAGE.z * 0.62;
      p.a = Math.atan2(-p.x, -p.z);
    });
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.pt += dt;
    if (s.phase === 'malen') {
      for (const p of s.p) for (const e of input(p.id).ev) {
        if (e.e === 'bild' && e.d !== undefined && !p.fertig) p.bild = cleanSketch(e.d) ?? p.bild;
        else if (e.e === 'b' && p.bild && !p.fertig) {
          p.fertig = true;
          this.emit('bereit', undefined, p.id);
        }
      }
      if (s.pt > DRAW || (s.pt > 3 && s.p.every((p) => p.fertig))) this.show();
      return;
    }
    if (s.phase === 'schau') {
      if (s.pt > 4.5) {
        s.phase = 'kampf';
        s.pt = 0;
        this.emit('gong');
      }
      return;
    }
    if (s.phase === 'zeigen') {
      if (s.pt > 3.6) {
        if (s.round >= s.rounds) this.over = true;
        else {
          s.round++;
          this.blank();
        }
      }
      return;
    }
    for (const p of s.p) if (!p.out) this.move(p, input(p.id), dt);
    this.touch();
    this.rubber(dt);
    this.drops(dt);
    const left = s.p.filter((p) => !p.out);
    if (left.length <= 1 || s.pt > FIGHT) this.finish(left);
  }

  private move(p: Critter, inp: FairInput, dt: number): void {
    const o = this.own.get(p.id)!;
    p.cd = Math.max(0, p.cd - dt);
    p.dash = Math.max(0, p.dash - dt);
    p.stun = Math.max(0, p.stun - dt);
    const l = Math.max(1, hypot(inp.mx, inp.my));
    const mx = inp.mx / l;
    const mz = -inp.my / l;
    const want = p.stun > 0 ? 0 : speedOf(p);
    if (p.dash <= 0) {
      const k = 1 - Math.exp(-(p.stun > 0 ? 3 : 9) * dt);
      o.vx += (mx * want - o.vx) * k;
      o.vz += (mz * want - o.vz) * k;
      if (hypot(mx, mz) > 0.2 && p.stun <= 0) p.a += angleDiff(p.a, Math.atan2(mx, mz)) * (1 - Math.exp(-14 * dt));
      if (inp.ev.some((e) => e.e === 'a' || e.e === 'swing') && p.cd <= 0 && p.stun <= 0) {
        // Mit etwas Nachsicht: Steht jemand fast in der Richtung, geht es genau dorthin.
        const foe = this.state.p.filter((q) => q !== p && !q.out && hypot(q.x - p.x, q.z - p.z) < 4.2)
          .map((q) => ({ w: Math.atan2(q.x - p.x, q.z - p.z) })).map((q) => ({ w: q.w, d: Math.abs(angleDiff(p.a, q.w)) })).sort((a, b) => a.d - b.d)[0];
        if (foe && foe.d < 0.6) p.a = foe.w;
        p.dash = DASH;
        p.cd = 1.05;
        o.hits.clear();
        o.vx = Math.sin(p.a) * (7 + want);
        o.vz = Math.cos(p.a) * (7 + want);
        this.emit('hui', p, p.id);
      }
    }
    p.x += o.vx * dt;
    p.z += o.vz * dt;
    const r = reach(p) * 0.7;
    if (Math.abs(p.x) > PAGE.x - r) {
      p.x = Math.sign(p.x) * (PAGE.x - r);
      o.vx *= -0.35;
    }
    if (Math.abs(p.z) > PAGE.z - r) {
      p.z = Math.sign(p.z) * (PAGE.z - r);
      o.vz *= -0.35;
    }
  }

  private touch(): void {
    const list = this.state.p.filter((p) => !p.out);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const [a, b] = [list[i], list[j]];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = hypot(dx, dz) || 0.01;
      const need = reach(a) + reach(b);
      if (d >= need) continue;
      const push = (need - d) / 2;
      a.x -= (dx / d) * push;
      a.z -= (dz / d) * push;
      b.x += (dx / d) * push;
      b.z += (dz / d) * push;
      const both = a.dash > 0 && b.dash > 0;
      if (both) this.emit('klirr', { x: (a.x + b.x) / 2, y: 1, z: (a.z + b.z) / 2 });
      if (a.dash > 0) this.ram(a, b, dx / d, dz / d, both ? 0.5 : 1);
      if (b.dash > 0) this.ram(b, a, -dx / d, -dz / d, both ? 0.5 : 1);
    }
  }

  private ram(a: Critter, b: Critter, x: number, z: number, k: number): void {
    const o = this.own.get(a.id)!;
    if (o.hits.has(b.id)) return;
    o.hits.add(b.id);
    const q = this.own.get(b.id)!;
    q.vx = x * 10;
    q.vz = z * 10;
    o.vx *= 0.25;
    o.vz *= 0.25;
    b.stun = Math.max(b.stun, 0.34);
    q.last = a.id;
    q.lastAt = this.state.t;
    this.hurt(b, damageOf(a) * k * this.range(0.88, 1.12));
    this.emit('treff', { x: b.x, y: 1, z: b.z }, b.id, a.z1);
  }

  private hurt(p: Critter, v: number): void {
    const s = this.state;
    p.hp = Math.max(0, p.hp - v);
    this.buzz.push({ id: p.id, k: 'hit' });
    if (p.hp > 0 || p.out) return;
    p.out = true;
    this.order.push([p.id]);
    const o = this.own.get(p.id)!;
    const by = o.last && s.t - o.lastAt < 3 ? s.p.find((q) => q.id === o.last) : undefined;
    if (by) {
      by.ko++;
      by.pts++;
    }
    this.emit('ko', { x: p.x, y: 0.8, z: p.z }, p.id);
  }

  private rubber(dt: number): void {
    const s = this.state;
    if (!s.gummi) {
      this.gummiIn -= dt;
      if (this.gummiIn > 0) return;
      const dir = this.rnd() < 0.5 ? 1 : -1;
      const prey = this.pick(s.p.filter((p) => !p.out));
      s.gummi = { x: -dir * (PAGE.x + 2.4), z: clamp(prey.z, -PAGE.z + 1, PAGE.z - 1), dir, an: 0 };
      for (const o of this.own.values()) o.rubbed = false;
      this.emit('warnung');
      return;
    }
    const g = s.gummi;
    g.an += dt;
    if (g.an < 1.3) return;
    g.x += g.dir * 8.5 * dt;
    for (const p of s.p) {
      const o = this.own.get(p.id)!;
      if (p.out || o.rubbed || Math.abs(p.x - g.x) > 1.1 || Math.abs(p.z - g.z) > RUBBER + reach(p) * 0.5) continue;
      o.rubbed = true;
      o.vx = g.dir * 7;
      o.vz = (p.z >= g.z ? 1 : -1) * 6;
      p.stun = 0.5;
      this.hurt(p, 30);
      this.emit('radiert', { x: p.x, y: 0.6, z: p.z }, p.id);
    }
    if (Math.abs(g.x) > PAGE.x + 2.6 && g.x * g.dir > 0) {
      s.gummi = null;
      this.gummiIn = Math.max(2.4, 7 - s.pt * 0.12);
    }
  }

  private drops(dt: number): void {
    const s = this.state;
    this.tinteIn -= dt;
    if (this.tinteIn <= 0 && s.tinte.length < 2) {
      this.tinteIn = this.range(5, 8);
      s.tinte.push({ n: ++this.n, x: this.range(-PAGE.x + 1.4, PAGE.x - 1.4), z: this.range(-PAGE.z + 1.1, PAGE.z - 1.1) });
      this.emit('plopp', s.tinte[s.tinte.length - 1]);
    }
    s.tinte = s.tinte.filter((q) => {
      const p = s.p.find((c) => !c.out && hypot(c.x - q.x, c.z - q.z) < reach(c) + 0.35);
      if (!p) return true;
      p.hp = Math.min(p.max, p.hp + 25);
      this.emit('nimm', { x: q.x, y: 0.5, z: q.z }, p.id);
      return false;
    });
  }

  private finish(left: Critter[]): void {
    const s = this.state;
    // Zeit um: Wer noch mehr Kraft hat, liegt vorn.
    const last = rankBy(left, (p) => Math.round((p.hp / p.max) * 100)).reverse();
    this.order.push(...last);
    const n = s.p.length;
    let below = 0;
    for (const g of this.order) {
      for (const id of g) s.p.find((p) => p.id === id)!.pts += below;
      below += g.length;
    }
    const top = this.order[this.order.length - 1];
    s.win = top.length === 1 ? top[0] : null;
    if (n > 1) for (const id of top) s.p.find((p) => p.id === id)!.pts += 1;
    s.phase = 'zeigen';
    s.pt = 0;
    s.gummi = null;
    this.emit('sieg', undefined, s.win ?? undefined);
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const p = s.p.find((q) => q.id === id)!;
    const o = this.own.get(id)!;
    if (s.phase === 'malen') {
      // Strich für Strich, damit man zuschauen kann.
      const lines = o.sketch.split('.');
      const step = o.drawIn / lines.length;
      const want = Math.min(lines.length, Math.floor(s.pt / step));
      if (want > 0 && p.bild.split('.').filter(Boolean).length < want) out.ev.push({ e: 'bild', d: lines.slice(0, want).join('.') });
      else if (want === lines.length && !p.fertig && s.pt > o.drawIn + 0.5) out.ev.push({ e: 'b' });
      return out;
    }
    if (s.phase !== 'kampf' || p.out) return out;
    o.goal.in -= dt;
    const foes = s.p.filter((q) => q !== p && !q.out).sort((a, b) => hypot(a.x - p.x, a.z - p.z) - hypot(b.x - p.x, b.z - p.z));
    const foe = foes[0];
    if (!foe) return out;
    const d = hypot(foe.x - p.x, foe.z - p.z);
    if (o.goal.in <= 0) {
      o.goal.in = this.range(0.25, 0.6);
      const ink = s.tinte.find((q) => hypot(q.x - p.x, q.z - p.z) < 5);
      const shy = p.cd > 0.35 && d < 2.6;
      if (ink && p.hp < p.max * 0.75) Object.assign(o.goal, ink);
      else if (shy) Object.assign(o.goal, { x: p.x - (foe.x - p.x) + this.range(-2, 2), z: p.z - (foe.z - p.z) + this.range(-2, 2) });
      else Object.assign(o.goal, { x: foe.x + this.range(-0.8, 0.8), z: foe.z + this.range(-0.8, 0.8) });
      if (!shy && p.cd <= 0 && d < 2.9 && this.rnd() < 0.62) out.ev.push({ e: 'a' });
      const g = s.gummi;
      if (g && Math.abs(p.z - g.z) < RUBBER + 0.8 && this.rnd() < 0.75) o.goal.z = g.z > 0 ? p.z - 3 : p.z + 3;
    }
    const gx = o.goal.x - p.x;
    const gz = o.goal.z - p.z;
    const l = Math.max(0.6, hypot(gx, gz));
    out.mx = gx / l;
    out.my = -gz / l;
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const mode = s.phase === 'malen' ? (p.fertig ? 'fertig' : 'malen') : 'kampf';
    if (mode === 'malen') return { mode, big: `${Math.max(0, Math.ceil(DRAW - s.pt))}`, small: `Bild ${s.round} von ${s.rounds}` };
    if (mode === 'fertig') return { mode, big: 'Schön!', small: 'Die anderen malen noch' };
    const best = (['Zacken', 'Speck', 'Beine'] as const)[[p.z1, p.z2, p.z3].indexOf(Math.max(p.z1, p.z2, p.z3))];
    if (s.phase === 'schau') return { mode, big: `Viel ${best}!`, small: best === 'Zacken' ? 'Dein Wesen sticht hart zu' : best === 'Speck' ? 'Dein Wesen hält viel aus' : 'Dein Wesen ist schnell', a: 1 };
    return { mode, big: p.out ? 'Ausradiert!' : `${Math.ceil(p.hp)}`, small: `${p.pts} Punkte`, a: 1 - p.cd / 1.05, off: p.out };
  }

  result() {
    const s = this.state;
    const prizes = [];
    const ko = most(s.p, (p) => p.ko, 2);
    if (ko) prizes.push({ id: ko.id, text: `Wilder Stift: ${ko.ko} Wesen ausradiert` });
    const spiky = most(s.p, (p) => p.z1, 6);
    if (spiky) prizes.push({ id: spiky.id, text: 'Kaktus-Künstler: die meisten Zacken' });
    return { ranks: rankBy(s.p, (p) => p.pts), prizes };
  }
}
