// Angelkönig: Alle stehen am Steg und angeln im selben See. Auswerfen, auf den Biss warten, anreissen, kurbeln.
// Zieht der Fisch, muss man loslassen, sonst reisst die Schnur. Wer seinen Schwimmer auf einen fremden Fisch wirft, klaut ihn.

import type { PlayerId } from '@krawall/shared';
import { angleDiff } from '@krawall/shared';
import { MiniGame, clamp, hypot, idle, most, rankBy } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export const LAKE = { x: 8.4, z0: -2.6, z1: 6 };
export const TIME = 80;
/** Steg: Hier stehen alle. */
export const DOCK = -4.4;

export interface FishKind {
  name: string;
  kg: number;
  /** Länge in m. */
  len: number;
  /** Wie stark er zieht. */
  pull: number;
  v: number;
}

export const FISH: readonly FishKind[] = [
  { name: 'Sardinchen', kg: 1, len: 0.75, pull: 0.55, v: 1.1 },
  { name: 'Barsch', kg: 2, len: 1.05, pull: 0.8, v: 0.9 },
  { name: 'Hecht', kg: 4, len: 1.6, pull: 1.15, v: 0.75 },
  { name: 'Goldfisch', kg: 8, len: 1.45, pull: 1.35, v: 1.5 },
  { name: 'Alter Stiefel', kg: 0, len: 1.05, pull: 0.25, v: 0.35 },
];
export const GOLD = 3;
export const BOOT = 4;

export interface Fish {
  n: number;
  k: number;
  x: number;
  z: number;
  a: number;
}

export interface Angler {
  id: PlayerId;
  x: number;
  z: number;
  /** Wurfrichtung (0 = gerade in den See, rechts im Bild positiv). */
  a: number;
  st: 'ziel' | 'wurf' | 'wartet' | 'biss' | 'drill' | 'fang' | 'pause';
  pt: number;
  /** Schwimmer. */
  ox: number;
  oz: number;
  /** Spannung der Schnur 0..1. */
  st1: number;
  zieht: boolean;
  /** Kurbel-Tempo in rad/s. */
  v: number;
  kg: number;
  zahl: number;
  /** Art des letzten Fangs. */
  k: number;
}

export interface FishState {
  t: number;
  left: number;
  p: Angler[];
  f: Fish[];
}

interface Own {
  from: { x: number; z: number };
  to: { x: number; z: number };
  fish: number | null;
  phase: number;
  biteIn: number;
  nibble: boolean;
  big: number;
  stolen: number;
  boots: number;
  /** Bot */
  aim: number;
  len: number;
  wait: number;
  react: number;
}

const FLY = 0.65;
const CATCH = 1.0;
export const CAST = { min: 2.6, max: 9.6 };

export class Angeln extends MiniGame<FishState> {
  readonly id = 'angeln';
  state: FishState;
  private readonly own = new Map<PlayerId, Own>();
  private n = 0;
  private golds = [54, 26];

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const wide = Math.min(2.6, 16.5 / slots.length);
    this.state = {
      t: 0, left: TIME, f: [],
      p: slots.map((s, i) => {
        const x = (i - (slots.length - 1) / 2) * wide;
        return { id: s.id, x, z: DOCK + Math.abs(x) * 0.05, a: 0, st: 'ziel', pt: 0, ox: x, oz: DOCK + 1, st1: 0, zieht: false, v: 0, kg: 0, zahl: 0, k: 0 };
      }),
    };
    for (const p of this.state.p) this.own.set(p.id, { from: { x: 0, z: 0 }, to: { x: 0, z: 0 }, fish: null, phase: 0, biteIn: 0, nibble: false, big: 0, stolen: 0, boots: 0, aim: 0, len: 6, wait: this.range(0.3, 1.4), react: 0.3 });
    for (let i = 0; i < this.crowd; i++) this.spawn();
  }

  private get crowd(): number {
    return 7 + Math.round(this.slots.length * 0.6);
  }

  private spawn(k?: number): void {
    const r = this.rnd();
    const kind = k ?? (r < 0.4 ? 0 : r < 0.72 ? 1 : r < 0.9 ? 2 : BOOT);
    this.state.f.push({ n: ++this.n, k: kind, x: this.range(-LAKE.x, LAKE.x), z: this.range(LAKE.z0 + 1, LAKE.z1), a: this.range(0, 6.2) });
  }

  private hookedBy(f: Fish): Angler | undefined {
    return this.state.p.find((p) => (p.st === 'drill' || p.st === 'biss') && this.own.get(p.id)!.fish === f.n);
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.left = Math.max(0, TIME - s.t);
    if (s.left <= 0) {
      this.over = true;
      return;
    }
    if (this.golds.length > 0 && s.left < this.golds[0]) {
      this.golds.shift();
      this.spawn(GOLD);
      this.emit('gold');
    }
    if (s.f.length < this.crowd && this.rnd() < dt * 0.8) this.spawn();
    for (const p of s.p) this.angler(p, input(p.id), dt);
    for (const f of s.f) this.swim(f, dt);
  }

  private swim(f: Fish, dt: number): void {
    const s = this.state;
    if (this.hookedBy(f)) return;
    const kind = FISH[f.k];
    // Ein wartender Schwimmer in der Nähe lockt.
    const bait = s.p.filter((p) => p.st === 'wartet' && p.pt > 0.35 && (this.own.get(p.id)!.fish === null || this.own.get(p.id)!.fish === f.n))
      .map((p) => ({ p, d: hypot(p.ox - f.x, p.oz - f.z) })).filter((q) => q.d < 2.7).sort((a, b) => a.d - b.d)[0];
    let want = f.a;
    let v = kind.v;
    if (bait) {
      const o = this.own.get(bait.p.id)!;
      o.fish = f.n;
      want = Math.atan2(bait.p.ox - f.x, bait.p.oz - f.z);
      v = Math.min(1.7, bait.d * 1.6 + 0.3);
      if (bait.d < 0.3) {
        o.biteIn -= dt;
        v = 0;
        if (o.nibble && o.biteIn < 0.5) {
          o.nibble = false;
          this.emit('zuppel', { x: bait.p.ox, y: 0, z: bait.p.oz }, bait.p.id);
          this.buzz.push({ id: bait.p.id, k: 'tap' });
        }
        if (o.biteIn <= 0) {
          bait.p.st = 'biss';
          bait.p.pt = 0;
          this.emit('biss', { x: bait.p.ox, y: 0, z: bait.p.oz }, bait.p.id);
          this.buzz.push({ id: bait.p.id, k: 'warn' });
        }
      }
    } else {
      f.a += Math.sin(s.t * 0.7 + f.n * 2.3) * 0.5 * dt;
      if (Math.abs(f.x) > LAKE.x - 0.6 || f.z < LAKE.z0 + 0.8 || f.z > LAKE.z1 - 0.5) want = Math.atan2(-f.x, 1.6 - f.z);
    }
    f.a += angleDiff(f.a, want) * (1 - Math.exp(-3 * dt));
    f.x = clamp(f.x + Math.sin(f.a) * v * dt, -LAKE.x, LAKE.x);
    f.z = clamp(f.z + Math.cos(f.a) * v * dt, LAKE.z0, LAKE.z1);
  }

  private to(p: Angler, st: Angler['st']): void {
    p.st = st;
    p.pt = 0;
  }

  private angler(p: Angler, inp: FairInput, dt: number): void {
    const s = this.state;
    const o = this.own.get(p.id)!;
    p.pt += dt;
    const turn = Math.abs(inp.ax) / dt;
    p.v += (Math.min(turn, 22) - p.v) * (1 - Math.exp(-7 * dt));
    const pull = inp.ev.find((e) => e.e === 'swing' || e.e === 'a' || e.e === 'draw');
    switch (p.st) {
      case 'ziel': {
        p.a = clamp(p.a + inp.mx * 1.5 * dt, -1, 1);
        p.ox = p.x + Math.sin(p.a) * 0.8;
        p.oz = p.z + 0.9;
        if (!pull || p.pt < 0.25) break;
        const len = CAST.min + (pull.v ?? 0.55) * (CAST.max - CAST.min);
        o.from = { x: p.x, z: p.z };
        o.to = this.land(p, len);
        this.to(p, 'wurf');
        this.emit('wurf', p, p.id);
        break;
      }
      case 'wurf': {
        const k = Math.min(1, p.pt / FLY);
        p.ox = o.from.x + (o.to.x - o.from.x) * k;
        p.oz = o.from.z + (o.to.z - o.from.z) * k;
        if (k < 1) break;
        o.fish = null;
        o.biteIn = this.range(0.5, 1.5);
        o.nibble = this.rnd() < 0.4;
        this.to(p, 'wartet');
        this.emit('plopp2', { x: p.ox, y: 0, z: p.oz }, p.id);
        // Volltreffer auf einen Fisch, den gerade jemand anderes am Haken hat: geklaut!
        const prey = s.p.find((q) => q !== p && q.st === 'drill' && hypot(q.ox - p.ox, q.oz - p.oz) < 1.15);
        if (prey) {
          const q = this.own.get(prey.id)!;
          o.fish = q.fish;
          q.fish = null;
          o.stolen++;
          this.to(prey, 'pause');
          this.hook(p, o);
          this.emit('geklaut', { x: p.ox, y: 0.5, z: p.oz }, p.id);
          this.buzz.push({ id: prey.id, k: 'stun' }, { id: p.id, k: 'holeIn' });
        }
        break;
      }
      case 'wartet': {
        if (o.fish !== null && !s.f.some((f) => f.n === o.fish && hypot(f.x - p.ox, f.z - p.oz) < 3)) o.fish = null;
        if (!pull || p.pt < 0.3) break;
        // Zu früh gezogen: Der Fisch erschrickt.
        const f = s.f.find((q) => q.n === o.fish);
        if (f) f.a += Math.PI;
        o.fish = null;
        this.to(p, 'pause');
        this.emit('leer', p, p.id);
        break;
      }
      case 'biss': {
        const f = s.f.find((q) => q.n === o.fish);
        if (!f) this.to(p, 'wartet');
        else if (pull) this.hook(p, o);
        else if (p.pt > CATCH) {
          f.a += Math.PI;
          f.x += Math.sin(f.a) * 1.5;
          f.z = clamp(f.z + Math.cos(f.a) * 1.5, LAKE.z0, LAKE.z1);
          o.fish = null;
          o.biteIn = this.range(0.5, 1.5);
          this.to(p, 'wartet');
          this.emit('weg', { x: p.ox, y: 0.4, z: p.oz }, p.id);
        }
        break;
      }
      case 'drill':
        this.fight(p, o, dt);
        break;
      case 'fang':
        if (p.pt > 1.5) this.to(p, 'ziel');
        break;
      case 'pause':
        p.ox += (p.x - p.ox) * Math.min(1, dt * 5);
        p.oz += (p.z + 0.9 - p.oz) * Math.min(1, dt * 5);
        if (p.pt > 0.8) this.to(p, 'ziel');
        break;
    }
  }

  /** Wo landet der Wurf? Ein Fisch in der Richtung zieht den Schwimmer etwas zu sich – mit dem Handy trifft man die Kraft nie genau. */
  private land(p: Angler, len: number): { x: number; z: number } {
    const list = this.state.f.map((f) => ({ l: hypot(f.x - p.x, f.z - p.z), w: Math.atan2(f.x - p.x, f.z - p.z) }))
      .filter((q) => Math.abs(angleDiff(p.a, q.w)) < 0.2 && Math.abs(q.l - len) < 3.2).sort((a, b) => Math.abs(a.l - len) - Math.abs(b.l - len));
    const l = list[0] ? list[0].l - 0.3 : len;
    return { x: clamp(p.x + Math.sin(p.a) * l, -LAKE.x, LAKE.x), z: clamp(p.z + Math.cos(p.a) * l, LAKE.z0, LAKE.z1) };
  }

  private hook(p: Angler, o: Own): void {
    this.to(p, 'drill');
    p.st1 = 0.15;
    p.zieht = false;
    o.react = 0.3;
    o.phase = this.range(0.7, 1.4);
    this.emit('dran', { x: p.ox, y: 0.3, z: p.oz }, p.id);
    this.buzz.push({ id: p.id, k: 'hit' });
  }

  private fight(p: Angler, o: Own, dt: number): void {
    const s = this.state;
    const f = s.f.find((q) => q.n === o.fish);
    if (!f) {
      this.to(p, 'pause');
      return;
    }
    const kind = FISH[f.k];
    o.phase -= dt;
    if (o.phase <= 0) {
      p.zieht = !p.zieht && kind.pull > 0.3;
      o.phase = p.zieht ? this.range(0.7, 1.3) * (0.7 + kind.pull * 0.4) : this.range(1.1, 2);
      o.react = this.rnd() < 0.09 ? this.range(0.9, 1.5) : this.range(0.18, 0.42);
      if (p.zieht) {
        o.wait = o.react;
        this.emit('zerrt', { x: f.x, y: 0, z: f.z }, p.id);
        this.buzz.push({ id: p.id, k: 'boom' });
      }
    }
    const crank = p.v;
    const dx = p.x - f.x;
    const dz = p.z - f.z;
    const d = hypot(dx, dz) || 1;
    let go = Math.min(crank, 15) * 0.17;
    if (p.zieht) {
      // Kurz austrudeln ist erlaubt; wer weiterkurbelt, spannt die Schnur.
      go = go * 0.25 - 0.8 * kind.pull;
      if (crank > 2.5) p.st1 += dt * (0.35 + crank * 0.055) * (0.55 + kind.pull * 0.5);
      else p.st1 -= dt * 0.35;
    } else p.st1 -= dt * 0.55;
    p.st1 = clamp(p.st1, 0, 1);
    f.a = Math.atan2(-dx, -dz) + Math.sin(s.t * 9 + f.n) * (p.zieht ? 0.6 : 0.25);
    f.x = clamp(f.x + ((dx / d) * go + Math.cos(s.t * 3 + f.n) * 0.5 * kind.pull) * dt, -LAKE.x, LAKE.x);
    f.z = Math.min(LAKE.z1, f.z + (dz / d) * go * dt);
    p.ox = f.x;
    p.oz = f.z;
    if (p.st1 >= 1) {
      o.fish = null;
      p.st1 = 0;
      f.a += Math.PI;
      this.to(p, 'pause');
      this.emit('riss', { x: f.x, y: 0.5, z: f.z }, p.id);
      this.buzz.push({ id: p.id, k: 'stun' });
    } else if (d < 1.35) {
      s.f = s.f.filter((q) => q !== f);
      o.fish = null;
      p.k = f.k;
      p.kg += kind.kg;
      p.zahl++;
      o.big = Math.max(o.big, kind.kg);
      if (f.k === BOOT) o.boots++;
      this.to(p, 'fang');
      this.emit(f.k === BOOT ? 'stiefel' : 'fang', { x: f.x, y: 0.4, z: f.z }, p.id, f.k);
      this.buzz.push({ id: p.id, k: 'holeIn' });
    }
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const p = s.p.find((q) => q.id === id)!;
    const o = this.own.get(id)!;
    o.wait -= dt;
    if (p.st === 'ziel') {
      if (p.pt < dt * 1.5) {
        const list = s.f.map((f) => ({ f, l: hypot(f.x - p.x, f.z - p.z), w: Math.atan2(f.x - p.x, f.z - p.z) })).filter((q) => Math.abs(q.w) < 0.95 && q.l < CAST.max - 0.4 && (!this.hookedBy(q.f) || this.rnd() < 0.12));
        const best = list.sort((a, b) => a.l - FISH[a.f.k].kg * 0.8 - (b.l - FISH[b.f.k].kg * 0.8))[Math.floor(this.rnd() * Math.min(3, list.length))];
        o.aim = best ? best.w + this.range(-0.08, 0.08) : this.range(-0.6, 0.6);
        o.len = best ? best.l : this.range(4, 7);
        o.wait = this.range(0.5, 1.3);
      }
      const d = angleDiff(p.a, o.aim);
      out.mx = clamp(d * 4, -1, 1);
      if (Math.abs(d) < 0.06 && o.wait <= 0) out.ev.push({ e: 'swing', v: clamp((o.len - CAST.min) / (CAST.max - CAST.min), 0, 1) });
    } else if (p.st === 'wartet') {
      o.wait = this.range(0.3, 0.75);
      // Beisst lange nichts: neu versuchen.
      if (p.pt > 6) out.ev.push({ e: 'swing', v: 0.5 });
    } else if (p.st === 'biss') {
      if (o.wait <= 0) out.ev.push({ e: 'swing', v: 0.5 });
      else if (p.pt < dt * 1.5) o.wait = this.rnd() < 0.12 ? 2 : this.range(0.3, 0.75);
    } else if (p.st === 'drill') {
      // Merkt erst nach einem Augenblick, dass der Fisch zieht.
      const calm = !p.zieht || (p.st1 < 0.2 && this.rnd() < 0.3);
      if (!p.zieht) o.wait = o.react;
      out.ax = (calm || o.wait > 0 ? 10 + Math.sin(s.t + p.x) * 1.5 : 0) * dt;
    }
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const p = this.state.p.find((q) => q.id === id);
    if (!p) return {};
    const kg = `${p.kg} kg`;
    const small = `${kg} · noch ${Math.ceil(this.state.left)} s`;
    switch (p.st) {
      case 'ziel': return { mode: 'wurf', big: 'Auswerfen!', small };
      case 'wurf': return { mode: 'warten', big: 'Hui …', small };
      case 'wartet': return { mode: 'warten', big: 'Warten …', small };
      case 'biss': return { mode: 'biss', big: 'ANREISSEN!', small };
      case 'drill': return { mode: p.zieht ? 'zieht' : 'kurbel', big: p.zieht ? 'LASSEN!' : 'KURBELN!', small, a: p.st1 };
      case 'fang': return { mode: 'warten', big: `${FISH[p.k].name}!`, small };
      case 'pause': return { mode: 'warten', big: 'Mist …', small };
    }
  }

  result() {
    const s = this.state;
    const of = (p: Angler) => this.own.get(p.id)!;
    const prizes = [];
    const big = most(s.p, (p) => of(p).big, 4);
    if (big) prizes.push({ id: big.id, text: of(big).big >= 8 ? 'Goldhändchen: hat den Goldfisch' : 'Dickster Fisch: 4 Kilo am Stück' });
    const thief = most(s.p, (p) => of(p).stolen, 1);
    if (thief) prizes.push({ id: thief.id, text: `Fischdieb: ${of(thief).stolen}-mal geklaut` });
    const boot = most(s.p, (p) => of(p).boots, 2);
    if (boot) prizes.push({ id: boot.id, text: `Schuhladen: ${of(boot).boots} alte Stiefel` });
    return { ranks: rankBy(s.p, (p) => p.kg), prizes };
  }
}
