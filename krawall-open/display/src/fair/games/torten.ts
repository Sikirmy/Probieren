// Tortenschlacht: zwei Teams links und rechts vom Buffet. Lang aufladen wirft flach und schnell, kurz antippen im Bogen
// über die Deckung. Drei Treffer, und man steckt in der Sahne. Wer eine Torte fängt, wirft sie golden zurück.

import { angleDiff, clamp } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { body, fall, jostle, steer, walk } from './body';
import type { Body } from './body';
import { MiniGame, idle, most } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

/** 0 = Torte, 1 = goldene Torte (gefangen), 2 = Riesentorte. */
export type PieKind = 0 | 1 | 2;

export interface PiePlayer extends Body {
  team: 0 | 1;
  /** Aufladen 0..1, Torten auf Vorrat, Sahne am Körper 0..3. */
  ch: number;
  ammo: number;
  cream: number;
  /** Nächste Torte ist besonders. */
  next: PieKind;
  /** Hände oben zum Fangen (s). */
  grab: number;
  /** Steckt in der Sahne (s) und danach kurz unverwundbar. */
  out: number;
  safe: number;
  to: PlayerId | null;
  k: number;
}

export interface Pie {
  n: number;
  k: PieKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  by: PlayerId;
  team: 0 | 1;
}

export interface PieState {
  t: number;
  phase: 'bereit' | 'spiel' | 'pause';
  pt: number;
  left: number;
  golden: boolean;
  score: [number, number];
  p: PiePlayer[];
  pies: Pie[];
  /** Riesentorte zum Abholen. */
  big: { x: number; z: number } | null;
}

export const COURT = { x: 11, z: 6.4, mid: 1.35 };
export const COVER_H = 1.25;
/** Deckung: umgekippte Tische (Mitte, halbe Breite). */
export const COVERS = [-1, 1].flatMap((s) => [
  { x: s * 4.4, z: -3.3, w: 0.35, d: 1.05 },
  { x: s * 4.4, z: 3.3, w: 0.35, d: 1.05 },
  { x: s * 7.6, z: 0, w: 0.35, d: 1.25 },
]);
export const PIE_TIME = 90;
export const PIE_GOAL = 8;
const G = 22;
const AMMO = 3;
const SPLASH = 2.7;

export class Torten extends MiniGame<PieState> {
  readonly id = 'torten';
  state: PieState;
  private count = 0;
  private bigIn = 9;
  private bigSide = 1;
  private readonly load = new Map<PlayerId, number>();
  private readonly clean = new Map<PlayerId, number>();
  private readonly caught = new Map<PlayerId, number>();
  private readonly mind = new Map<PlayerId, { x: number; z: number; go: number; hold: number; wait: number; saw: number }>();

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const teams = this.teams();
    this.bigSide = this.rnd() < 0.5 ? 1 : -1;
    this.state = {
      t: 0, phase: 'bereit', pt: 1.2, left: PIE_TIME, golden: false, score: [0, 0], pies: [], big: null,
      p: slots.map((s) => ({ ...body(s.id), team: teams[0].includes(s.id) ? 0 : 1, ch: 0, ammo: AMMO, cream: 0, next: 0, grab: 0, out: 0, safe: 0, to: null, k: 0 })),
    };
    for (const team of teams) {
      team.forEach((id, i) => {
        const p = this.state.p.find((q) => q.id === id)!;
        const side = p.team === 0 ? -1 : 1;
        Object.assign(p, { x: side * 6, z: (i - (team.length - 1) / 2) * 3, a: -side * (Math.PI / 2) });
        this.mind.set(id, { x: p.x, z: p.z, go: 0, hold: 0, wait: this.range(0.5, 2), saw: 0 });
        this.load.set(id, 0);
      });
    }
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.pt -= dt;
    if (s.phase === 'bereit' && s.pt <= 0) {
      s.phase = 'spiel';
      this.emit('gong');
    }
    for (const p of s.p) this.move(p, s.phase === 'spiel' ? input(p.id) : idle(), dt);
    jostle(s.p.filter((p) => p.out <= 0), 0.6, () => {});
    for (const pie of s.pies) this.fly(pie, dt);
    s.pies = s.pies.filter((q) => q.y > -50);
    if (s.phase === 'pause') {
      if (s.pt <= 0) this.over = true;
      return;
    }
    if (s.phase !== 'spiel') return;
    s.left = Math.max(0, s.left - dt);
    this.bigIn -= dt;
    if (!s.big && this.bigIn <= 0) {
      this.bigSide = -this.bigSide;
      s.big = { x: this.bigSide * this.range(2.4, 3.4), z: this.range(-4.5, 4.5) };
      this.emit('plopp', { x: s.big.x, y: 0.6, z: s.big.z });
    }
    const done = Math.max(...s.score) >= PIE_GOAL || (s.golden && s.score[0] !== s.score[1]);
    if (!done && s.left > 0) return;
    if (!done && !s.golden && s.score[0] === s.score[1]) {
      s.golden = true;
      s.left = 25;
      this.emit('gold');
      return;
    }
    s.phase = 'pause';
    s.pt = 2;
    this.emit('sieg');
  }

  private move(p: PiePlayer, inp: FairInput, dt: number): void {
    const s = this.state;
    const side = p.team === 0 ? -1 : 1;
    p.safe = Math.max(0, p.safe - dt);
    p.grab = Math.max(0, p.grab - dt);
    if (p.out > 0) {
      p.out -= dt;
      p.vx = p.vz = 0;
      p.ch = 0;
      if (p.out > 0) return;
      Object.assign(p, { out: 0, cream: 0, ammo: AMMO, next: 0, safe: 1.6, x: side * 9.4, z: clamp(p.z, -4.5, 4.5) });
      this.emit('plopp', { x: p.x, y: 0.8, z: p.z }, p.id);
      return;
    }
    // Wie beim Völkerball: Man läuft seitwärts und schaut immer zum Gegner.
    const old = p.to;
    const foes = s.p.filter((q) => q.team !== p.team && q.out <= 0);
    const cost = (q: PiePlayer) => Math.abs(q.z - p.z - inp.my * -1.6) + 0.25 * Math.abs(q.x - p.x) - (q.id === old ? 0.8 : 0);
    const foe = foes.sort((a, b) => cost(a) - cost(b))[0];
    p.to = foe?.id ?? null;
    const slow = (1 - 0.12 * p.cream) * (p.ch > 0 ? 0.62 : 1);
    walk(p, inp, dt, 6.8 * slow, p.y <= 0);
    const look = foe ? Math.atan2(foe.x - p.x, foe.z - p.z) : -side * (Math.PI / 2);
    p.a += angleDiff(p.a, look) * Math.min(1, dt * 12);
    if (inp.ev.some((e) => e.e === 'c') && p.y <= 0) {
      p.vy = 8.4;
      p.y = 0.01;
      this.emit('hopp', p, p.id);
    }
    if ((inp.b || inp.ev.some((e) => e.e === 'dash')) && p.cd <= 0 && p.ch <= 0) {
      p.grab = 0.42;
      p.cd = 1.15;
      this.emit('greif', p, p.id);
    }
    // Vorrat und Sahne
    if (p.ammo < AMMO) {
      const l = this.load.get(p.id)! + dt;
      this.load.set(p.id, l > 1.05 ? 0 : l);
      if (l > 1.05) p.ammo++;
    }
    if (p.cream > 0) {
      const c = this.clean.get(p.id) ?? 0;
      this.clean.set(p.id, c - dt);
      if (c <= 0) {
        p.cream--;
        this.clean.set(p.id, 6);
      }
    }
    if (p.ammo > 0 && p.grab <= 0) {
      const swing = inp.ev.some((e) => e.e === 'swing');
      const tap = inp.ev.some((e) => e.e === 'a');
      if (inp.a && !tap && !swing) p.ch = Math.min(1, p.ch + dt / 0.65);
      else if (p.ch > 0 || tap || swing) this.throw(p, swing ? Math.max(0.75, p.ch) : p.ch, foe);
    } else {
      p.ch = 0;
      if (p.ammo <= 0 && inp.ev.some((e) => e.e === 'a')) this.emit('leer', p, p.id);
    }
    fall(p, dt, 0);
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.x = side * clamp(p.x * side, COURT.mid + 0.55, COURT.x - 0.5);
    p.z = clamp(p.z, -COURT.z + 0.5, COURT.z - 0.5);
    if (p.y < 0.9) {
      for (const c of COVERS) {
        const [dx, dz] = [p.x - c.x, p.z - c.z];
        const [ox, oz] = [c.w + 0.5 - Math.abs(dx), c.d + 0.5 - Math.abs(dz)];
        if (ox <= 0 || oz <= 0) continue;
        if (ox < oz) p.x += Math.sign(dx || 1) * ox;
        else p.z += Math.sign(dz || 1) * oz;
      }
    }
    if (s.big && Math.hypot(s.big.x - p.x, s.big.z - p.z) < 1.1) {
      s.big = null;
      this.bigIn = 13;
      p.next = 2;
      p.ammo = Math.max(1, p.ammo);
      this.emit('mampf', p, p.id);
      this.buzz.push({ id: p.id, k: 'pickup' });
    }
  }

  private throw(p: PiePlayer, ch: number, foe: PiePlayer | undefined): void {
    const side = p.team === 0 ? -1 : 1;
    const v = (p.next === 1 ? 14 : 10) + ch * 11;
    const from = { x: p.x + Math.sin(p.a) * 0.7, y: p.y + 1.35, z: p.z + Math.cos(p.a) * 0.7 };
    let tx = foe ? foe.x : -side * 6;
    let tz = foe ? foe.z : p.z;
    let T = Math.hypot(tx - from.x, tz - from.z) / v;
    if (foe) {
      // Halb vorhalten: Wer stur geradeaus läuft, wird getroffen, wer Haken schlägt, nicht.
      tx += foe.vx * T * 0.6;
      tz += foe.vz * T * 0.6;
      T = Math.hypot(tx - from.x, tz - from.z) / v;
    }
    T = Math.max(0.12, T);
    this.state.pies.push({ n: ++this.count, k: p.next, ...from, vx: (tx - from.x) / T, vy: (0.95 - from.y) / T + (G * T) / 2, vz: (tz - from.z) / T, by: p.id, team: p.team });
    p.next = 0;
    p.ammo--;
    p.ch = 0;
    this.emit('wurf', from, p.id, ch);
  }

  private fly(q: Pie, dt: number): void {
    const s = this.state;
    q.vy -= G * dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.z += q.vz * dt;
    const r = q.k === 2 ? 0.55 : 0.3;
    for (const p of s.p) {
      if (p.team === q.team || p.out > 0 || p.safe > 0) continue;
      const near = Math.hypot(p.x - q.x, p.z - q.z);
      if (near > 0.6 + r || q.y < p.y - 0.1 || q.y > p.y + 1.95 + r) continue;
      if (p.grab > 0 && q.k !== 2) {
        // Gefangen! Sie fliegt golden zurück.
        p.grab = 0;
        p.cd = 0.25;
        p.next = 1;
        p.ammo = Math.min(AMMO, p.ammo + 1);
        this.caught.set(p.id, (this.caught.get(p.id) ?? 0) + 1);
        this.emit('gefangen', { x: p.x, y: 1.6, z: p.z }, p.id);
        this.buzz.push({ id: p.id, k: 'pickup' });
        q.y = -99;
        return;
      }
      this.burst(q, p);
      return;
    }
    const cover = q.y < COVER_H && COVERS.some((c) => Math.abs(q.x - c.x) < c.w + r * 0.7 && Math.abs(q.z - c.z) < c.d + r * 0.5);
    // Auf dem Buffet stehen Etageren: Ganz flache Würfe bleiben dort nicht hängen, sie sind aber niedrig genug.
    if (cover || q.y < 0.15) this.burst(q, null);
  }

  private burst(q: Pie, hit: PiePlayer | null): void {
    const s = this.state;
    const at = { x: q.x, y: Math.max(0.1, q.y), z: q.z };
    this.emit(q.k === 2 ? 'riesig' : 'klatsch', at, hit?.id, q.k);
    if (hit) this.cream(hit, q, q.k === 0 ? 1 : 2);
    if (q.k === 2) for (const p of s.p) if (p !== hit && p.team !== q.team && p.out <= 0 && p.safe <= 0 && Math.hypot(p.x - q.x, p.z - q.z) < SPLASH) this.cream(p, q, 1);
    q.y = -99;
  }

  private cream(p: PiePlayer, q: Pie, n: number): void {
    const s = this.state;
    p.cream = Math.min(3, p.cream + n);
    p.ch = 0;
    this.clean.set(p.id, 6);
    const l = Math.hypot(q.vx, q.vz) || 1;
    p.vx += (q.vx / l) * 4;
    p.vz += (q.vz / l) * 4;
    this.buzz.push({ id: p.id, k: 'hit' });
    if (p.cream < 3 || s.phase !== 'spiel') return;
    p.out = 3;
    s.score[q.team]++;
    const by = s.p.find((o) => o.id === q.by);
    if (by) by.k++;
    this.emit('begraben', { x: p.x, y: 1, z: p.z }, p.id);
    this.buzz.push({ id: p.id, k: 'stun' });
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const me = s.p.find((p) => p.id === id)!;
    const m = this.mind.get(id)!;
    if (s.phase !== 'spiel' || me.out > 0) return out;
    const side = me.team === 0 ? -1 : 1;
    m.go -= dt;
    m.wait -= dt;
    if (m.go <= 0) {
      m.go = this.range(0.7, 1.9);
      m.x = side * this.range(2.6, 9);
      m.z = this.range(-5, 5);
      if (s.big && s.big.x * side > 0 && this.rnd() < 0.7) [m.x, m.z] = [s.big.x, s.big.z];
    }
    // Deckung: Ist man angeschlagen, geht es hinter einen Tisch.
    if (me.cream >= 2) {
      const c = COVERS.filter((q) => q.x * side > 0).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
      [m.x, m.z] = [c.x + side * 0.95, c.z];
    }
    const [dx, dz] = [m.x - me.x, m.z - me.z];
    if (Math.hypot(dx, dz) > 0.4) steer(out, dx, dz, 0.85);
    // Anfliegende Torte: fangen, ausweichen oder zu spät merken.
    const pie = s.pies.find((q) => q.team !== me.team && Math.hypot(q.x - me.x, q.z - me.z) < 4 && (me.x - q.x) * q.vx > 0);
    if (pie && m.saw !== pie.n) {
      m.saw = pie.n;
      const luck = this.rnd();
      if (luck < 0.22 && me.cd <= 0) out.b = true;
      else if (luck < 0.45) out.ev.push({ e: 'c' });
      else if (luck < 0.65) {
        m.z = clamp(me.z + (me.z > pie.z ? 2.4 : -2.4), -5.5, 5.5);
        m.go = 0.5;
      }
    }
    if (m.hold > 0) {
      m.hold -= dt;
      out.a = m.hold > 0;
    } else if (m.wait <= 0 && me.ammo > 0 && me.to) {
      const foe = s.p.find((p) => p.id === me.to)!;
      const hidden = COVERS.some((c) => c.x * side < 0 && Math.abs(c.z - foe.z) < 1.2 && Math.abs(foe.x) > Math.abs(c.x) && Math.abs(foe.x - c.x) < 2);
      m.hold = hidden ? 0.08 : this.range(0.1, 0.7);
      m.wait = this.range(0.9, 2.2);
      out.a = true;
    }
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const [a, b] = p.team === 0 ? s.score : [s.score[1], s.score[0]];
    const small = p.out > 0 ? 'In der Sahne …' : p.next === 2 ? 'Riesentorte!' : p.next === 1 ? 'Goldene Torte!' : ['Sauber', 'Ein Klecks', 'Noch ein Treffer!', ''][p.cream];
    return { big: `${a} : ${b}`, small, a: p.ch > 0 ? p.ch : p.ammo > 0 ? 1 : 0, b: 1 - p.cd / 1.15, pips: p.ammo, pipsMax: AMMO, off: p.out > 0 };
  }

  result() {
    const s = this.state;
    const win = s.score[0] === s.score[1] ? null : s.score[0] > s.score[1] ? 0 : 1;
    const ids = (t: number) => s.p.filter((p) => p.team === t).map((p) => p.id);
    const prizes = [];
    const best = most(s.p, (p) => p.k, 2);
    if (best) prizes.push({ id: best.id, text: `Konditormeister: ${best.k} Leute eingesahnt` });
    const hands = most(s.p.map((p) => ({ id: p.id, n: this.caught.get(p.id) ?? 0 })), (p) => p.n, 2);
    if (hands && hands.id !== best?.id) prizes.push({ id: hands.id, text: `Klebefinger: ${hands.n} Torten gefangen` });
    return { ranks: (win === null ? [s.p.map((p) => p.id)] : [ids(win), ids(1 - win)]).filter((r) => r.length > 0), prizes };
  }
}
