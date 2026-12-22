// Bauch-Sumo: Drei Durchgänge auf einer schrumpfenden Scheibe. Halten lädt den Stoss auf, Stemmen im letzten Moment
// wirft ihn zurück. Im zweiten Durchgang kreist ein Kochlöffel, im dritten regnet es Knödel.

import { angleDiff, clamp, wrapAngle } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import { MiniGame, idle, most, rankBy } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export interface SumoPlayer {
  id: PlayerId;
  x: number;
  y: number;
  z: number;
  a: number;
  vx: number;
  vy: number;
  vz: number;
  dash: number;
  cd: number;
  brace: boolean;
  /** Aufgeladener Stoss 0..1 und Kippeln an der Kante 0..1. */
  ch: number;
  tip: number;
  /** 1 = normal, bis 1.7 nach Knödeln. */
  fat: number;
  hit: number;
  out: boolean;
  pts: number;
}

export interface SumoState {
  t: number;
  bout: number;
  phase: 'bereit' | 'kampf' | 'pause';
  pt: number;
  /** Radius der Scheibe und der Teil, der als Nächstes abbricht (warn > 0: gleich). */
  r: number;
  next: number;
  warn: number;
  p: SumoPlayer[];
  food: { x: number; z: number } | null;
  winner: PlayerId | null;
  /** Kreisender Kochlöffel: Winkel (geht in beide Richtungen). */
  spoon: { a: number } | null;
  rain: { n: number; x: number; y: number; z: number }[];
}

export const SUMO_BOUTS = 3;
export const SPOON_HUB = 0.7;
export const SUMO_RADII = [6.8, 5.5, 4.3, 3.2, 2.1, 0.9];
const SHRINK_EVERY = 9;
const WARN = 3;

export class Sumo extends MiniGame<SumoState> {
  readonly id = 'sumo';
  state: SumoState;
  private stage = 0;
  private foodIn = 6;
  private fallen = 0;
  private drops = 0;
  private dropIn = 0;
  private readonly more = new Map<PlayerId, { pow: number; since: number; safe: number; counters: number }>();
  private readonly lastHit = new Map<PlayerId, { by: PlayerId; t: number }>();
  private readonly kos = new Map<PlayerId, number>();
  private readonly mind = new Map<PlayerId, { wait: number; brace: number; side: number; hold: number }>();

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    this.state = {
      t: 0, bout: 1, phase: 'bereit', pt: 1.2, r: SUMO_RADII[0], next: SUMO_RADII[1], warn: 0, food: null, winner: null, spoon: null, rain: [],
      p: slots.map((s) => ({ id: s.id, x: 0, y: 0, z: 0, a: 0, vx: 0, vy: 0, vz: 0, dash: 0, cd: 0, brace: false, ch: 0, tip: 0, fat: 1, hit: 0, out: false, pts: 0 })),
    };
    for (const p of slots) this.more.set(p.id, { pow: 0, since: 9, safe: 0, counters: 0 });
    this.place();
  }

  private place(): void {
    const s = this.state;
    this.stage = 0;
    this.fallen = 0;
    this.foodIn = 5;
    s.r = SUMO_RADII[0];
    s.next = SUMO_RADII[1];
    s.warn = 0;
    s.food = null;
    s.winner = null;
    s.spoon = s.bout === 2 ? { a: 0 } : null;
    s.rain = [];
    this.dropIn = 4;
    this.lastHit.clear();
    this.shuffled(s.p).forEach((p, i) => {
      const w = (i / s.p.length) * Math.PI * 2 + Math.PI / 4;
      Object.assign(p, { x: Math.sin(w) * 4.2, z: Math.cos(w) * 4.2, y: 0, vx: 0, vy: 0, vz: 0, a: w + Math.PI, dash: 0, cd: 0, brace: false, ch: 0, tip: 0, fat: 1, hit: 0, out: false });
    });
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    if (s.phase === 'bereit') {
      s.pt -= dt;
      if (s.pt <= 0) {
        s.phase = 'kampf';
        s.pt = 0;
        this.emit('gong');
      }
      return;
    }
    s.pt += dt;
    for (const p of s.p) if (!p.out) this.move(p, s.phase === 'kampf' ? input(p.id) : idle(), dt);
    this.collide();

    if (s.phase === 'pause') {
      if (s.pt > 2.6) {
        if (s.bout >= SUMO_BOUTS) this.over = true;
        else {
          s.bout++;
          s.phase = 'bereit';
          s.pt = 1.4;
          this.place();
        }
      }
      return;
    }

    // Die Scheibe bricht Ring für Ring ab.
    const due = (this.stage + 1) * SHRINK_EVERY;
    s.warn = this.stage < SUMO_RADII.length - 1 ? clamp(s.pt - (due - WARN), 0, WARN) : 0;
    if (this.stage < SUMO_RADII.length - 1 && s.pt >= due) {
      this.stage++;
      s.r = SUMO_RADII[this.stage];
      s.next = SUMO_RADII[Math.min(this.stage + 1, SUMO_RADII.length - 1)];
      s.warn = 0;
      this.emit('bruch', { x: 0, y: 0, z: 0 }, undefined, SUMO_RADII[this.stage - 1]);
    }

    this.foodIn -= dt;
    if (!s.food && this.foodIn <= 0 && s.r > 2.5) {
      const w = this.range(0, Math.PI * 2);
      const q = this.range(0, s.next * 0.7);
      s.food = { x: Math.sin(w) * q, z: Math.cos(w) * q };
      this.emit('plopp', { x: s.food.x, y: 0.4, z: s.food.z });
    }

    this.trouble(dt);

    const alive = s.p.filter((p) => !p.out);
    if (alive.length <= 1) {
      s.phase = 'pause';
      s.pt = 0;
      const w = alive[0];
      if (w) {
        w.pts += s.p.length;
        s.winner = w.id;
      }
      this.emit('sieg', w, w?.id);
    }
  }

  /** Kochlöffel und Knödelregen. */
  private trouble(dt: number): void {
    const s = this.state;
    if (s.spoon) {
      s.spoon.a = wrapAngle(s.spoon.a + dt * Math.min(2.1, 0.75 + s.pt * 0.045));
      const [sa, ca] = [Math.sin(s.spoon.a), Math.cos(s.spoon.a)];
      for (const p of s.p) {
        const q = this.more.get(p.id)!;
        if (p.out || p.y > 0.42 || p.y < -0.1 || q.safe > 0 || Math.abs(p.x * ca - p.z * sa) > 0.42) continue;
        const d = Math.hypot(p.x, p.z) || 1;
        q.safe = 0.7;
        // Der Löffel dreht im Sinn von +a: In diese Richtung fliegt man auch.
        p.vx = (p.z / d) * 6.5 + (p.x / d) * 3;
        p.vz = (-p.x / d) * 6.5 + (p.z / d) * 3;
        p.vy = 3;
        p.y = 0.05;
        p.hit = 0.6;
        p.ch = 0;
        this.emit('loeffel', { x: p.x, y: 0.8, z: p.z }, p.id);
        this.buzz.push({ id: p.id, k: 'hit' });
      }
      if (s.r < 3) {
        s.spoon = null;
        this.emit('knack', { x: 0, y: 0.6, z: 0 });
      }
    }
    if (s.bout === 3) {
      this.dropIn -= dt;
      if (this.dropIn <= 0 && s.r > 1) {
        this.dropIn = this.range(0.9, 1.7);
        // Mal irgendwohin, mal genau auf jemanden.
        const foe = this.pick(s.p.filter((p) => !p.out));
        const w = this.range(0, Math.PI * 2);
        const q = Math.sqrt(this.rnd()) * s.r * 0.9;
        const aimed = foe && this.rnd() < 0.55;
        s.rain.push({ n: ++this.drops, x: aimed ? foe.x : Math.sin(w) * q, z: aimed ? foe.z : Math.cos(w) * q, y: 13 });
      }
    }
    for (const k of s.rain) {
      k.y -= dt * 9;
      if (k.y > 0.4) continue;
      this.emit('knoedel', { x: k.x, y: 0.2, z: k.z });
      for (const p of s.p) {
        const d = Math.hypot(p.x - k.x, p.z - k.z);
        if (p.out || p.y < -0.2 || d > 1.7) continue;
        const f = p.brace ? 2.5 : 8.5 - d * 2.4;
        const [dx, dz] = d > 0.05 ? [(p.x - k.x) / d, (p.z - k.z) / d] : [p.x / (Math.hypot(p.x, p.z) || 1), p.z / (Math.hypot(p.x, p.z) || 1)];
        p.vx += dx * f;
        p.vz += dz * f;
        p.hit = p.brace ? 0 : 0.5;
        p.ch = 0;
        this.buzz.push({ id: p.id, k: 'hit' });
      }
    }
    s.rain = s.rain.filter((k) => k.y > 0.4);
  }

  private move(p: SumoPlayer, inp: FairInput, dt: number): void {
    const s = this.state;
    const q = this.more.get(p.id)!;
    p.cd = Math.max(0, p.cd - dt);
    p.dash = Math.max(0, p.dash - dt);
    p.hit = Math.max(0, p.hit - dt);
    q.since += dt;
    q.safe = Math.max(0, q.safe - dt);
    if (p.fat > 1) p.fat = Math.max(1, p.fat - dt * 0.06);
    const dist = Math.hypot(p.x, p.z);
    const len = Math.min(1, Math.hypot(inp.mx, inp.my));
    const air = p.y > 0 || p.vy > 0;
    // An der Kante kippelt man kurz und kann sich noch retten.
    const edge = dist > s.r && dist <= s.r + 0.55 && p.y > -0.05;
    if (!air && edge) {
      p.tip = Math.min(1, p.tip + dt / 0.6);
      if (p.tip > 0.1 && p.tip - dt / 0.6 <= 0.1) this.emit('kippel', p, p.id);
    } else if (!air && p.y >= 0) p.tip = Math.max(0, p.tip - dt * 4);
    const onDisc = p.y > -0.05 && (dist <= s.r || (edge && p.tip < 1));
    if (onDisc && !air) {
      p.y = 0;
      p.vy = 0;
      const brace = inp.b && p.dash <= 0;
      if (brace && !p.brace) q.since = 0;
      p.brace = brace;
      if (len > 0.12) p.a += angleDiff(p.a, Math.atan2(inp.mx, -inp.my)) * Math.min(1, dt * 12);
      const push = (p.brace ? 5 : p.ch > 0 ? 11 : 20) * (p.hit > 0 ? 0.25 : 1);
      p.vx += inp.mx * push * dt;
      p.vz += -inp.my * push * dt;
      if (p.cd <= 0 && !p.brace && p.hit <= 0) {
        const swing = inp.ev.some((e) => e.e === 'swing');
        const tap = inp.ev.some((e) => e.e === 'a');
        if (inp.a && !swing && !tap) p.ch = Math.min(1, p.ch + dt / 0.8);
        else if (p.ch > 0 || tap || swing) this.shove(p, swing ? Math.max(0.6, p.ch) : p.ch);
      } else p.ch = 0;
      if (inp.ev.some((e) => e.e === 'c') && !p.brace) {
        p.vy = 6.2;
        this.emit('hopp', p, p.id);
      }
      const k = p.hit > 0 ? 1.7 : p.dash > 0 ? 1.4 : 3.7;
      const f = Math.exp(-k * dt);
      p.vx *= f;
      p.vz *= f;
      if (s.food && Math.hypot(p.x - s.food.x, p.z - s.food.z) < 0.9) {
        p.fat = Math.min(1.8, p.fat + 0.45);
        s.food = null;
        this.foodIn = 8;
        this.emit('mampf', p, p.id);
        this.buzz.push({ id: p.id, k: 'pickup' });
      }
    } else if (dist <= s.r + 0.55 && p.y >= 0 && p.tip < 1) {
      // In der Luft: ein wenig lenken
      p.vx += inp.mx * 7 * dt;
      p.vz += -inp.my * 7 * dt;
    } else {
      p.brace = false;
      p.ch = 0;
    }
    if (!onDisc || p.y > 0 || p.vy > 0) {
      p.vy -= 20 * dt;
      p.y += p.vy * dt;
      if (p.y <= 0 && p.vy < 0 && p.y > -0.6 && dist <= s.r + 0.3 && p.tip < 1) {
        p.y = 0;
        p.vy = 0;
      }
      if (p.y < -7) this.fell(p);
    }
    p.x += p.vx * dt;
    p.z += p.vz * dt;
  }

  private shove(p: SumoPlayer, pow: number): void {
    this.more.get(p.id)!.pow = pow;
    p.ch = 0;
    p.cd = 0.75 + pow * 0.6;
    p.dash = 0.24 + pow * 0.16;
    p.vx += Math.sin(p.a) * (6 + pow * 6.5);
    p.vz += Math.cos(p.a) * (6 + pow * 6.5);
    this.emit('hui', p, p.id, pow);
  }

  private fell(p: SumoPlayer): void {
    p.out = true;
    p.pts += this.fallen++;
    const hit = this.lastHit.get(p.id);
    if (hit && this.state.t - hit.t < 4) this.kos.set(hit.by, (this.kos.get(hit.by) ?? 0) + 1);
    this.emit('platsch', { x: p.x, y: -5, z: p.z }, p.id);
    this.buzz.push({ id: p.id, k: 'stun' });
  }

  private collide(): void {
    const list = this.state.p.filter((p) => !p.out && p.y > -0.6 && p.y < 0.75);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        let nx = b.x - a.x;
        let nz = b.z - a.z;
        const d = Math.hypot(nx, nz) || 0.001;
        const min = 0.66 * (Math.sqrt(a.fat) + Math.sqrt(b.fat));
        if (d >= min) continue;
        nx /= d;
        nz /= d;
        const ma = a.fat * (a.brace ? 3 : 1);
        const mb = b.fat * (b.brace ? 3 : 1);
        const sa = mb / (ma + mb);
        const sb = ma / (ma + mb);
        a.x -= nx * (min - d) * sa;
        a.z -= nz * (min - d) * sa;
        b.x += nx * (min - d) * sb;
        b.z += nz * (min - d) * sb;
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rel <= 0.2) continue;
        // Wer rempelt, schiebt kräftig – ausser der andere stemmt sich dagegen, dann prallt man selbst ab.
        const [qa, qb] = [this.more.get(a.id)!, this.more.get(b.id)!];
        const J = rel * 1.35 + 1.6 + (a.dash > 0 ? 2 + qa.pow * 3.4 : 0) + (b.dash > 0 ? 2 + qb.pow * 3.4 : 0);
        // Erst im letzten Moment gestemmt: Der Angreifer fliegt mit doppelter Wucht zurück.
        const back = (me: SumoPlayer, my: typeof qa, foe: SumoPlayer) => me.brace && my.since < 0.3 && foe.dash > 0;
        const [ca, cb] = [back(a, qa, b), back(b, qb, a)];
        const ka = sa * (a.dash > 0 && !b.brace ? 0.45 : 1) * (cb ? 1.7 : ca ? 0.2 : 1);
        const kb = sb * (b.dash > 0 && !a.brace ? 0.45 : 1) * (ca ? 1.7 : cb ? 0.2 : 1);
        if (ca || cb) {
          const w = ca ? a : b;
          this.more.get(w.id)!.counters++;
          this.emit('konter', { x: w.x, y: 1.4, z: w.z }, w.id);
        }
        a.vx -= nx * J * ka;
        a.vz -= nz * J * ka;
        b.vx += nx * J * kb;
        b.vz += nz * J * kb;
        if (J * ka > 4) a.hit = 0.55;
        if (J * kb > 4) b.hit = 0.55;
        a.dash = b.dash = a.ch = b.ch = 0;
        this.lastHit.set(a.id, { by: b.id, t: this.state.t });
        this.lastHit.set(b.id, { by: a.id, t: this.state.t });
        this.emit('bumm', { x: (a.x + b.x) / 2, y: 0.8, z: (a.z + b.z) / 2 }, undefined, J);
        this.buzz.push({ id: a.id, k: 'hit' }, { id: b.id, k: 'hit' });
      }
    }
  }

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const me = s.p.find((p) => p.id === id)!;
    if (me.out || s.phase !== 'kampf') return out;
    let m = this.mind.get(id);
    if (!m) this.mind.set(id, (m = { wait: 1, brace: 0, side: this.rnd() < 0.5 ? 1 : -1, hold: 0 }));
    m.wait -= dt;
    m.brace -= dt;
    const safe = (s.warn > 0 ? s.next : s.r) - 0.9;
    const dist = Math.hypot(me.x, me.z);
    let tx = 0;
    let tz = 0;
    if (dist > safe) {
      tx = -me.x;
      tz = -me.z;
    } else {
      // Am liebsten den, der nahe am Rand steht – und von innen nach aussen schieben.
      const foe = s.p
        .filter((p) => p !== me && !p.out && p.y > -0.2)
        .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - 0.6 * Math.hypot(a.x, a.z) - (Math.hypot(b.x - me.x, b.z - me.z) - 0.6 * Math.hypot(b.x, b.z)))[0];
      if (s.food && Math.hypot(s.food.x - me.x, s.food.z - me.z) < 3) {
        tx = s.food.x - me.x;
        tz = s.food.z - me.z;
      } else if (foe) {
        const fd = Math.hypot(foe.x, foe.z) || 1;
        const behind = Math.min(1, Math.hypot(foe.x - me.x, foe.z - me.z) / 4);
        tx = foe.x - (foe.x / fd) * behind + m.side * (foe.z / fd) * behind * 0.5 - me.x;
        tz = foe.z - (foe.z / fd) * behind - m.side * (foe.x / fd) * behind * 0.5 - me.z;
        const gap = Math.hypot(foe.x - me.x, foe.z - me.z);
        const facing = Math.abs(angleDiff(me.a, Math.atan2(foe.x - me.x, foe.z - me.z)));
        if (gap < 3.4 && facing < 0.5 && m.wait <= 0) {
          m.hold = this.range(0.05, 0.75);
          m.wait = this.range(1.6, 3.4);
          m.side = -m.side;
        }
        if ((foe.dash > 0 || foe.ch > 0.6) && gap < 3 && this.rnd() < dt * 5) m.brace = 0.45;
      }
    }
    // Fallenden Knödeln ausweichen, über den Löffel springen.
    const k = s.rain.find((q) => q.y < 8 && Math.hypot(q.x - me.x, q.z - me.z) < 1.5);
    if (k) [tx, tz] = [me.x - k.x - me.x * 0.3, me.z - k.z - me.z * 0.3];
    if (s.spoon && me.y <= 0) {
      const w = Math.atan2(me.x, me.z) - s.spoon.a;
      const soon = ((((w % Math.PI) + Math.PI) % Math.PI) * Math.max(1, dist)) / Math.min(2.1, 0.75 + s.pt * 0.045) / Math.max(1, dist);
      if (soon < 0.3 && soon > 0.12 && this.rnd() < dt * 11) out.ev.push({ e: 'c' });
    }
    m.hold -= dt;
    out.a = m.hold > 0 && m.brace <= 0;
    const l = Math.hypot(tx, tz) || 1;
    out.mx = (tx / l) * 0.85;
    out.my = (-tz / l) * 0.85;
    out.b = m.brace > 0;
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    return { big: `${p.pts} Punkte`, small: `Durchgang ${s.bout} von ${SUMO_BOUTS}`, a: p.ch > 0 ? p.ch : 1 - p.cd / 1.35, off: p.out };
  }

  result() {
    const best = most(this.state.p.map((p) => ({ id: p.id, n: this.kos.get(p.id) ?? 0 })), (p) => p.n);
    return { ranks: rankBy(this.state.p, (p) => p.pts), prizes: best ? [{ id: best.id, text: `Rausschmeisser: ${best.n}-mal jemanden über den Rand geschubst` }] : [] };
  }
}
