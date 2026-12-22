// Dach-Rennen: zu Fuss über die Dächer der Altstadt. Springen, rutschen, Würsten ausweichen – und die anderen schubsen.
// Wer stürzt, plumpst in einen Heuwagen und klettert am letzten Dach wieder hoch.

import { clamp } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { GRAVITY, body, dash, jostle, steer, walk } from './body';
import type { Body } from './body';
import { MiniGame, idle, most } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';
import { ROPE, course, onRoof, roofX, roofY, swing } from './roofs';
import type { Course, Roof } from './roofs';

export interface Runner extends Body {
  /** Letztes betretenes Dach. */
  roof: number;
  ground: boolean;
  /** Schub durch Chili (s), Sturz (s bis zum Wiederaufstehen). */
  hotfoot: number;
  gone: number;
  /** Ankunftszeit oder 0. */
  fin: number;
  place: number;
}

export interface RoofState {
  t: number;
  seed: number;
  /** Restzeit, sobald jemand im Ziel ist (sonst 0). */
  left: number;
  p: Runner[];
  /** Chilis, die gerade weg sind. */
  eaten: number[];
}

const SPEED = 7.4;
const JUMP = 9.4;
const LIMIT = 150;

export class Dach extends MiniGame<RoofState> {
  readonly id = 'dach';
  state: RoofState;
  readonly way: Course;
  private wait = 0;
  private readonly back = new Map<number, number>();
  private readonly held = new Map<PlayerId, boolean>();
  /** Kurz nach der Kante darf man noch springen, kurz vor der Landung schon drücken. */
  private readonly feel = new Map<PlayerId, { coyote: number; early: number; climb: number; hurt: number }>();
  private readonly falls = new Map<PlayerId, number>();
  /** Wie oft hintereinander am selben Dach gescheitert? */
  private readonly stuck = new Map<PlayerId, { roof: number; n: number }>();
  private readonly shoves = new Map<PlayerId, number>();
  private readonly mind = new Map<PlayerId, { skill: number; off: number; edge: number; pick: number; g: number; wait: number }>();

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    this.way = course(seed);
    this.state = {
      t: 0, seed, left: 0, eaten: [],
      p: this.shuffled(slots).map((s, i) => ({ ...body(s.id, ((i % 4) - 1.5) * 2.1, i < 4 ? -1 : 2, Math.PI), roof: 0, ground: true, hotfoot: 0, gone: 0, fin: 0, place: i + 1 })),
    };
    for (const s of slots) {
      this.feel.set(s.id, { coyote: 0, early: 0, climb: 0, hurt: 0 });
      this.mind.set(s.id, { skill: this.range(0.86, 0.98), off: 0, edge: 0.6, pick: 0, g: -1, wait: 0 });
    }
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    for (const p of s.p) this.move(p, p.fin ? idle() : input(p.id), dt);
    jostle(s.p.filter((p) => p.gone <= 0 && !p.fin), 0.52, (a, b, rammed) => {
      if (!rammed) return;
      const by = rammed === a ? b : a;
      this.shoves.set(by.id, (this.shoves.get(by.id) ?? 0) + 1);
      this.emit('bumm', { x: (a.x + b.x) / 2, y: a.y + 0.9, z: (a.z + b.z) / 2 }, rammed.id, 6);
      this.buzz.push({ id: rammed.id, k: 'hit' });
    }, 7.5);
    [...s.p].sort((a, b) => (a.fin && b.fin ? a.fin - b.fin : a.fin ? -1 : b.fin ? 1 : a.z - b.z)).forEach((p, i) => (p.place = i + 1));
    for (const [i, at] of this.back) if (s.t > at) this.back.delete(i);
    s.eaten = [...this.back.keys()];
    const done = s.p.filter((p) => p.fin).length;
    if (done > 0) s.left = Math.max(0, s.left - dt);
    if (done === s.p.length || (done > 0 && s.left <= 0) || s.t > LIMIT) {
      this.wait += dt;
      if (this.wait > 1.8 || s.t > LIMIT) this.over = true;
    }
  }

  private move(p: Runner, inp: FairInput, dt: number): void {
    const s = this.state;
    const f = this.feel.get(p.id)!;
    const { roofs, traps, chili, finish } = this.way;
    if (p.gone > 0) {
      p.gone -= dt;
      if (p.gone > 0) return;
      let r = roofs[p.roof];
      const k = this.stuck.get(p.id);
      if (k && k.roof === p.roof && k.n >= 3) {
        // Dreimal am selben Sprung gescheitert: Der Heuwagen fährt einen ein Dach weiter.
        r = roofs.find((q) => q.g === r.g + 1 && !q.amp && q.k !== 'markise') ?? roofs.find((q) => q.g === r.g + 2) ?? r;
        p.roof = r.n;
      }
      // Zurück auf das letzte Dach, mitten drauf und ohne Hindernis im Gesicht.
      Object.assign(p, { ...body(p.id, roofX(r, s.t), r.z + r.l - 0.8, Math.PI), gone: 0 });
      p.y = roofY(r, p.x, p.z, s.t) + 1.4;
      f.hurt = 1;
      this.emit('plopp', { x: p.x, y: p.y, z: p.z }, p.id);
      return;
    }
    f.hurt = Math.max(0, f.hurt - dt);
    f.climb = Math.max(0, f.climb - dt);
    f.early = inp.ev.some((e) => e.e === 'a' || e.e === 'c') ? 0.14 : Math.max(0, f.early - dt);
    f.coyote = p.ground ? 0.1 : Math.max(0, f.coyote - dt);
    p.hotfoot = Math.max(0, p.hotfoot - dt);
    // Wer hinten liegt, bekommt etwas Rückenwind.
    const lead = Math.min(...s.p.map((q) => q.z));
    const tail = 1 + clamp((p.z - lead - 8) / 60, 0, 1) * 0.13;
    walk(p, inp, dt, SPEED * tail * (p.hotfoot > 0 ? 1.32 : 1), p.ground);
    if (!p.ground && Math.hypot(inp.mx, inp.my) > 0.1) {
      // In der Luft bleibt das Tempo, damit Sprünge berechenbar sind.
      p.vx += (inp.mx * SPEED - p.vx) * Math.min(1, dt * 3.2);
      p.vz += (-inp.my * SPEED * tail * (p.hotfoot > 0 ? 1.32 : 1) - p.vz) * Math.min(1, dt * 1.6);
    }
    const b = inp.b || inp.ev.some((e) => e.e === 'dash' || e.e === 'swing');
    if (b && !this.held.get(p.id) && dash(p, inp, 13, 1.7, 0.22)) this.emit('hui', p, p.id);
    this.held.set(p.id, inp.b);
    if (f.early > 0 && f.coyote > 0 && p.hit <= 0) {
      p.vy = JUMP;
      p.ground = false;
      f.early = f.coyote = 0;
      this.emit('hopp', p, p.id);
    }
    const was = p.y;
    if (!p.ground) p.vy -= GRAVITY * dt;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.y += p.vy * dt;

    // Worauf steht man? Das höchste Dach unter den Füssen.
    let floor: Roof | null = null;
    let top = -99;
    for (const r of roofs) {
      if (Math.abs(r.z - p.z) > r.l + 1 || !onRoof(r, p.x, p.z, s.t, 0.12)) continue;
      const y = roofY(r, p.x, p.z, s.t);
      if (was >= y - 0.3 && y > top) [floor, top] = [r, y];
      else if (p.y < y - 0.3 && p.y > y - 1.5 && p.vy < 2 && f.climb <= 0 && p.hit <= 0) {
        // Knapp zu kurz gesprungen: An der Kante hochkraxeln.
        p.vy = 8;
        p.vz = Math.min(p.vz, -3);
        f.climb = 0.7;
        this.emit('kraxel', p, p.id);
      }
    }
    if (floor && p.vy <= 0 && (p.y <= top || (p.ground && p.y - top < 0.35))) {
      if (floor.k === 'markise') {
        p.y = top;
        p.vy = 15.2;
        p.ground = false;
        f.coyote = 0;
        p.roof = floor.n;
        this.emit('boing', { x: p.x, y: top, z: p.z }, p.id);
      } else {
        if (!p.ground && p.vy < -9) this.emit('rumms', { x: p.x, y: top, z: p.z }, p.id);
        p.y = top;
        p.vy = 0;
        p.ground = true;
        if (floor.g >= roofs[p.roof].g) p.roof = floor.n;
        if (floor.k === 'rutsche') p.vz -= 13 * dt;
        if (floor.k === 'giebel' && Math.abs(p.x - floor.x) > 0.55) p.vx += Math.sign(p.x - floor.x) * 7 * dt;
        if (floor.amp) p.x += roofX(floor, s.t) - roofX(floor, s.t - dt);
      }
    } else if (p.ground) p.ground = false;

    for (const q of traps) {
      if (Math.abs(q.z - p.z) > q.r + 1 || Math.abs(p.y - q.y) > 2.6) continue;
      if (q.k === 'kamin') {
        const d = Math.hypot(p.x - q.x, p.z - q.z) || 0.001;
        if (d >= q.r + 0.42 || p.y > q.y + 1.5) continue;
        const [nx, nz] = [(p.x - q.x) / d, (p.z - q.z) / d];
        p.x = q.x + nx * (q.r + 0.42);
        p.z = q.z + nz * (q.r + 0.42);
        const v = p.vx * nx + p.vz * nz;
        if (v < 0) {
          p.vx -= nx * v;
          p.vz -= nz * v;
        }
        continue;
      }
      if (p.hit > 0 || f.hurt > 0) continue;
      const w = swing(q, s.t);
      let push: [number, number] | null = null;
      if (q.k === 'hahn') {
        // Zwei Arme drehen sich knapp über dem Dach: drüberspringen oder mitlaufen.
        const [dx, dz] = [p.x - q.x, p.z - q.z];
        const along = dx * Math.sin(w) + dz * Math.cos(w);
        const off = dx * Math.cos(w) - dz * Math.sin(w);
        if (Math.abs(along) < q.r && Math.abs(off) < 0.45 && p.y < q.y + 0.75) push = [Math.cos(w) * Math.sign(q.speed * along) * 7, -Math.sin(w) * Math.sign(q.speed * along) * 7];
      } else {
        const wx = q.x + Math.sin(w) * ROPE * 0.95;
        const wy = q.y + 1 + ROPE * (1 - Math.cos(w));
        const vx = Math.cos(w) * Math.cos(q.ph + q.speed * s.t) * q.speed;
        if (Math.abs(p.x - wx) < 0.95 && Math.abs(p.z - q.z) < 0.75 && Math.abs(p.y + 0.9 - wy) < 1.35) push = [Math.sign(vx) * 8, 1.5];
      }
      if (!push) continue;
      p.vx = push[0];
      p.vz = push[1];
      p.vy = 5;
      p.ground = false;
      p.hit = 0.55;
      p.dash = 0;
      f.hurt = 1.1;
      this.emit(q.k === 'hahn' ? 'loeffel' : 'wursthieb', { x: p.x, y: p.y + 1, z: p.z }, p.id);
      this.buzz.push({ id: p.id, k: 'hit' });
    }
    chili.forEach((c, i) => {
      if (this.back.has(i) || Math.hypot(c.x - p.x, c.z - p.z) > 1 || Math.abs(c.y - p.y - 0.6) > 1.3) return;
      this.back.set(i, s.t + 3.5);
      p.hotfoot = 2.6;
      this.emit('chili', p, p.id);
      this.buzz.push({ id: p.id, k: 'pickup' });
    });
    if (p.y < roofs[p.roof].y - 9) {
      const k = this.stuck.get(p.id);
      this.stuck.set(p.id, { roof: p.roof, n: k?.roof === p.roof ? k.n + 1 : 1 });
      p.gone = 0.75;
      p.hotfoot = 0;
      this.falls.set(p.id, (this.falls.get(p.id) ?? 0) + 1);
      this.emit('heu', { x: p.x, y: p.y + 1, z: p.z }, p.id);
      this.buzz.push({ id: p.id, k: 'stun' });
    }
    if (!p.fin && p.z < finish && p.ground) {
      p.fin = s.t;
      if (s.left === 0) s.left = 20;
      this.emit('ziel', p, p.id);
      this.buzz.push({ id: p.id, k: 'pickup' });
    }
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const p = s.p.find((q) => q.id === id)!;
    const m = this.mind.get(id)!;
    if (p.fin || p.gone > 0) return out;
    const { roofs, traps } = this.way;
    const at = roofs[p.roof];
    if (m.g !== at.g) {
      m.g = at.g;
      m.pick = this.rnd();
      m.off = this.range(-0.5, 0.5);
      m.edge = this.range(0.15, 0.9);
    }
    const list = roofs.filter((r) => r.g === at.g + 1);
    const next = list[Math.floor(m.pick * list.length)] ?? list[0];
    out.my = m.skill;
    if (!next) return out;
    const edge = p.z - (at.z - at.l);
    const nx = roofX(next, s.t + 0.55);
    // Auf dem Dach bleiben, aber schon zum nächsten hin
    const reach = (r: Roof, x: number, pad: number) => clamp(x, roofX(r, s.t) - Math.max(0, r.w - pad), roofX(r, s.t) + Math.max(0, r.w - pad));
    let tx = p.ground ? reach(at, at.k === 'giebel' && edge > 2.5 ? at.x : nx + m.off * next.w * 0.6, 0.6) : reach(next, p.x, 0.5);
    for (const q of traps) {
      if (q.k !== 'kamin' || q.z > p.z || p.z - q.z > 4 || Math.abs(q.x - p.x) > q.r + 0.7) continue;
      const side = Math.abs(at.x + at.w - q.x) > Math.abs(at.x - at.w - q.x) ? 1 : -1;
      tx = q.x + side * (q.r + 0.85);
    }
    out.mx = clamp((tx - p.x) * 1.6, -1, 1);
    if (!p.ground) return out;
    const trap = traps.find((q) => q.k !== 'kamin' && q.z < p.z && p.z - q.z < 4.2);
    if (trap && this.rnd() < 0.92) {
      const d = p.z - trap.z;
      const soon = swing(trap, s.t + d / SPEED);
      if (trap.k === 'wurst' && d < 2.6 && d > 1.4 && Math.abs(trap.x + Math.sin(soon) * ROPE - p.x) < 1.3) out.my = 0;
      if (trap.k === 'hahn' && d < 3.4) {
        const w = Math.atan2(p.x - trap.x, p.z - trap.z);
        const gap = Math.abs(((((w - swing(trap, s.t + 0.22)) % Math.PI) + Math.PI * 1.5) % Math.PI) - Math.PI / 2);
        if (gap < 0.35 && this.rnd() < dt * 14) out.ev.push({ e: 'a' });
      }
    }
    if (next.amp && edge < 2.2 && Math.abs(nx - p.x) > next.w - 0.5) out.my = edge < 0.9 ? -0.3 : 0;
    else if (edge < m.edge + Math.max(0, -p.vz) * dt) out.ev.push({ e: 'a' });
    m.wait -= dt;
    const foe = s.p.find((q) => q !== p && !q.fin && q.gone <= 0 && q.z < p.z && p.z - q.z < 2 && Math.abs(q.x - p.x) < 0.8 && Math.abs(q.y - p.y) < 0.6);
    if (foe && edge > 4 && m.wait <= 0) {
      m.wait = this.range(2.5, 6);
      out.b = true;
    }
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const p = this.state.p.find((q) => q.id === id);
    if (!p) return {};
    const way = clamp(p.z / this.way.finish, 0, 1);
    return { big: `Platz ${p.place}`, small: p.fin ? 'Im Ziel!' : p.gone > 0 ? 'Rauf mit dir!' : `${Math.round(way * 100)} % geschafft`, b: 1 - p.cd / 1.7, off: p.fin > 0 };
  }

  result() {
    const s = this.state;
    const sorted = [...s.p].sort((a, b) => a.place - b.place);
    const prizes = [];
    const n = (m: Map<PlayerId, number>) => s.p.map((p) => ({ id: p.id, n: m.get(p.id) ?? 0 }));
    const shover = most(n(this.shoves), (p) => p.n, 2);
    if (shover) prizes.push({ id: shover.id, text: `Schubser vom Dienst: ${shover.n} Rempler auf dem Dach` });
    const hay = most(n(this.falls), (p) => p.n, 3);
    if (hay && hay.id !== shover?.id) prizes.push({ id: hay.id, text: `Heuwagen-Stammgast: ${hay.n}-mal abgestürzt` });
    return { ranks: sorted.map((p) => [p.id]), prizes };
  }
}
