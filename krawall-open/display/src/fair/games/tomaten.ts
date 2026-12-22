// Tomaten-Kommando: Runden 2 gegen 2 aus der Ich-Sicht. Die Angreifer müssen den Schnellkochtopf bei A oder B
// aufstellen, die Verteidiger das verhindern oder ihn wieder abdrehen. Drei Waffen, dazu Rutschen, Springen, Dash und
// eine Fähigkeit je Figur. Schüsse treffen sofort; die fliegenden Tomaten zeichnet nur die Ansicht.

import { angleDiff, clamp, wrapAngle } from '@krawall/shared';
import type { PersonId, PlayerId } from '@krawall/shared';
import { MiniGame, idle, most } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';
import { BLOCKS, HALF, SITES, SPAWNS, collide, floorAt, ray, way } from './arena';
import type { Block } from './arena';

export interface Weapon {
  name: string;
  mag: number;
  /** Sekunden zwischen zwei Schüssen und zum Nachladen. */
  rate: number;
  reload: number;
  dmg: number;
  head: number;
  /** Ab hier lässt der Schaden nach. */
  range: number;
  /** Lauftempo. */
  move: number;
}
/** 0 = Nahkampf, 1 = Automatik, 2 = Sniper. */
export const WEAPONS: readonly Weapon[] = [
  { name: 'Bratpfanne', mag: 0, rate: 0.5, reload: 0, dmg: 55, head: 1, range: 2.5, move: 1.14 },
  { name: 'Tomaten-Rattler', mag: 26, rate: 0.105, reload: 1.5, dmg: 13, head: 1.6, range: 15, move: 1 },
  { name: 'Gurkenrohr', mag: 4, rate: 1.15, reload: 2.2, dmg: 82, head: 1.8, range: 99, move: 0.94 },
];

export interface Ability {
  name: string;
  wait: number;
}
export const ABILITIES: Record<PersonId, Ability> = {
  lotte: { name: 'Mehlbombe', wait: 20 },
  bruno: { name: 'Käsewand', wait: 22 },
  kofi: { name: 'Chilisprung', wait: 14 },
  gerda: { name: 'Kaffeekränzchen', wait: 24 },
};

export const WINS = 4;
export const PREP = 3.5;
export const ROUND = 65;
export const COOK = 24;
export const PLANT = 2.8;
export const DEFUSE = 3.4;
export const DASHES = 2;

export type ArenaPhase = 'bereit' | 'lauf' | 'kocht' | 'aus';

export interface Fighter {
  id: PlayerId;
  team: number;
  x: number;
  y: number;
  z: number;
  a: number;
  pit: number;
  hp: number;
  max: number;
  /** Waffe, Munition darin, Restzeit Nachladen. */
  w: number;
  ammo: number;
  rl: number;
  dead: boolean;
  /** Tempo und seitlicher Anteil (für Kamera und Animation). */
  v: number;
  vs: number;
  vy: number;
  /** 0 steht, 1 geduckt; rutscht gerade; Dash läuft. */
  duck: number;
  sl: boolean;
  da: boolean;
  /** Dash-Ladungen (0..2, gebrochen = lädt). */
  dash: number;
  /** Restzeit der Fähigkeit und ihre Wirkung (Chili). */
  ab: number;
  hot: number;
  zoom: boolean;
  /** Streuung in rad (für das Fadenkreuz). */
  sp: number;
  hit: number;
  k: number;
  d: number;
}

export interface ArenaState {
  t: number;
  phase: ArenaPhase;
  /** Restzeit der Phase. */
  left: number;
  round: number;
  score: [number, number];
  /** Welches Team greift an? */
  att: number;
  p: Fighter[];
  /** Fortschritt beim Aufstellen oder Abdrehen (0..1), dazu wer. */
  act: number;
  who: PlayerId | null;
  topf: { x: number; z: number; site: number } | null;
  smoke: { n: number; x: number; z: number; r: number; left: number }[];
  walls: { n: number; x: number; z: number; w: number; d: number; hp: number }[];
  tea: { n: number; x: number; z: number; team: number; left: number }[];
  /** Wer die letzte Runde wodurch gewann. */
  won: number;
  why: '' | 'ko' | 'zeit' | 'topf' | 'aus';
}

interface Mind {
  vx: number;
  vz: number;
  /** Zeiten: bis zum nächsten Schuss, Dash, Rutsche, Sprungpuffer, Kante, Hitze. */
  cool: number;
  dash: number;
  dx: number;
  dz: number;
  slide: number;
  slideWait: number;
  jump: number;
  coyote: number;
  heat: number;
  ammo: number[];
  /** Zuletzt getroffen von … (für Bots). */
  from: PlayerId | null;
  plants: number;
  heads: number;
  // Bot
  see: number;
  foe: PlayerId | null;
  spot: [number, number] | null;
  think: number;
  strafe: number;
  err: number;
  skill: number;
  burst: number;
  post: number;
  off: number;
  glide: number;
}

const RUN = 6.3;
const JUMP = 6.4;
const GRAV = 17.5;
export const EYE = 1.42;
export const DUCK_EYE = 0.82;
export const eyeOf = (p: { duck: number }): number => EYE + (DUCK_EYE - EYE) * p.duck;

export class Tomaten extends MiniGame<ArenaState> {
  readonly id = 'tomaten';
  state: ArenaState;
  private readonly m = new Map<PlayerId, Mind>();
  private readonly person = new Map<PlayerId, PersonId>();
  private count = 0;
  /** Worauf es die Angreifer-Bots diese Runde abgesehen haben. */
  private plan = 0;

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    const teams = this.teams();
    const big = Math.max(teams[0].length, teams[1].length);
    this.state = {
      t: 0, phase: 'bereit', left: PREP, round: 0, score: [0, 0], att: this.rnd() < 0.5 ? 0 : 1, act: 0, who: null, topf: null, smoke: [], walls: [], tea: [], won: -1, why: '',
      p: teams.flatMap((list, team) => list.map((id): Fighter => {
        // Wer allein gegen zwei steht, hält mehr aus.
        const max = Math.round(100 * (big / list.length) ** 0.65);
        return { id, team, x: 0, y: 0, z: 0, a: 0, pit: 0, hp: max, max, w: 1, ammo: 0, rl: 0, dead: false, v: 0, vs: 0, vy: 0, duck: 0, sl: false, da: false, dash: DASHES, ab: 0, hot: 0, zoom: false, sp: 0, hit: 0, k: 0, d: 0 };
      })),
    };
    for (const s of slots) {
      this.person.set(s.id, s.person ?? 'lotte');
      this.m.set(s.id, { vx: 0, vz: 0, cool: 0, dash: 0, dx: 0, dz: 0, slide: 0, slideWait: 0, jump: 0, coyote: 0, heat: 0, ammo: [], from: null, plants: 0, heads: 0, see: 0, foe: null, spot: null, think: 0, strafe: 1, err: 0, skill: this.range(0.75, 1.1), burst: 0, post: 0, off: 0, glide: 0 });
    }
    this.fresh();
  }

  private fresh(): void {
    const s = this.state;
    s.round++;
    if (s.round > 1) s.att = 1 - s.att;
    Object.assign(s, { phase: 'bereit', left: PREP, act: 0, who: null, topf: null, smoke: [], walls: [], tea: [], why: '' });
    this.plan = this.rnd() < 0.5 ? 0 : 1;
    const n = [0, 0];
    for (const p of s.p) {
      const [x, z, dir] = SPAWNS[p.team === s.att ? 0 : 1][n[p.team]++ % 4];
      const m = this.m.get(p.id)!;
      Object.assign(p, { x, y: 0, z, a: (dir * Math.PI) / 2, pit: 0, hp: p.max, w: p.w, rl: 0, dead: false, v: 0, vs: 0, vy: 0, duck: 0, sl: false, da: false, dash: DASHES, ab: 0, hot: 0, zoom: false, hit: 0 });
      Object.assign(m, { vx: 0, vz: 0, cool: 0, dash: 0, slide: 0, slideWait: 0, jump: 0, heat: 0, ammo: WEAPONS.map((w) => w.mag), from: null, foe: null, see: 0, spot: null, think: 0 });
      p.ammo = m.ammo[p.w];
    }
  }

  private blocks(): Block[] {
    return this.state.walls.map((w) => ({ k: 'kaese' as const, x: w.x, z: w.z, w: w.w, d: w.d, h: 2.1 }));
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.left = Math.max(0, s.left - dt);
    if (s.phase === 'aus') {
      if (s.left <= 0) {
        if (Math.max(...s.score) >= WINS) {
          this.over = true;
          return;
        }
        this.fresh();
      }
    } else if (s.phase === 'bereit' && s.left <= 0) {
      s.phase = 'lauf';
      s.left = ROUND;
      this.emit('gong');
    }
    const walls = this.blocks();
    for (const p of s.p) if (!p.dead) this.move(p, input(p.id), dt, walls);
    for (const q of s.smoke) q.left -= dt;
    s.smoke = s.smoke.filter((q) => q.left > 0);
    for (const q of s.tea) {
      q.left -= dt;
      for (const p of s.p) if (!p.dead && p.team === q.team && Math.hypot(p.x - q.x, p.z - q.z) < 3) p.hp = Math.min(p.max, p.hp + 20 * dt);
    }
    s.tea = s.tea.filter((q) => q.left > 0);
    s.walls = s.walls.filter((q) => {
      q.hp -= 14 * dt;
      if (q.hp <= 0) this.emit('krach', { x: q.x, y: 1, z: q.z });
      return q.hp > 0;
    });
    if (s.phase === 'lauf' || s.phase === 'kocht') this.objective(dt);
  }

  // ── Bewegung ──

  private move(p: Fighter, inp: FairInput, dt: number, walls: Block[]): void {
    const s = this.state;
    const m = this.m.get(p.id)!;
    const frozen = s.phase === 'bereit';
    const wp = WEAPONS[p.w];
    m.cool = Math.max(0, m.cool - dt);
    m.slideWait = Math.max(0, m.slideWait - dt);
    m.jump = Math.max(0, m.jump - dt);
    m.heat = Math.max(0, m.heat - dt * 2.6);
    p.hit = Math.max(0, p.hit - dt * 2);
    p.ab = Math.max(0, p.ab - dt);
    p.hot = Math.max(0, p.hot - dt);
    p.dash = Math.min(DASHES, p.dash + dt / 4.5);

    // Zielen: mit Zoom feiner, nah am Gegner etwas gebremst (Hilfe für den Daumen).
    let k = p.zoom ? (p.w === 2 ? 0.34 : 0.7) : 1;
    const near = this.under(p, 0.075);
    if (near) k *= 0.62;
    p.a = wrapAngle(p.a - inp.ax * k);
    p.pit = clamp(p.pit + inp.ay * k, -1.35, 1.35);

    for (const e of inp.ev) {
      if (e.e === 'weapon' && m.dash <= 0) this.swap(p, e.v === undefined ? (p.w + 1) % 3 : clamp(Math.round(e.v), 0, 2));
      else if (e.e === 'c') m.jump = 0.14;
      else if (e.e === 'b' || e.e === 'shake') this.reload(p);
      else if (e.e === 'dash' && !frozen) this.dash(p, m, inp);
      else if (e.e === 'item' && !frozen) this.ability(p, m);
    }
    p.zoom = inp.b && p.w > 0 && p.rl <= 0 && !p.sl && m.dash <= 0;

    // Wunschrichtung in der Welt
    const [sa, ca] = [Math.sin(p.a), Math.cos(p.a)];
    const l = Math.max(1, Math.hypot(inp.mx, inp.my));
    const [ix, iy] = [inp.mx / l, inp.my / l];
    const wx = sa * iy - ca * ix;
    const wz = ca * iy + sa * ix;
    const ground = p.y <= floorAt(p.x, p.y, p.z, walls) + 0.001 && p.vy <= 0;
    m.coyote = ground ? 0.1 : Math.max(0, m.coyote - dt);
    const speed = Math.hypot(m.vx, m.vz);

    // Rutschen: aus dem Lauf heraus ducken gibt einen Schubs, der langsam ausläuft.
    if (inp.c && !frozen && ground && m.slide <= 0 && m.slideWait <= 0 && speed > 4.2) {
      m.slide = 0.85;
      m.slideWait = 1.15;
      const b = Math.max(speed, Math.min(12, speed + 4.6)) / speed;
      m.vx *= b;
      m.vz *= b;
      this.emit('rutsch', p, p.id);
    }
    if (m.slide > 0) {
      m.slide -= dt;
      if (!inp.c && m.slide < 0.55) m.slide = 0;
    }
    p.sl = m.slide > 0;
    const want = p.sl || inp.c ? 1 : 0;
    p.duck += (want - p.duck) * Math.min(1, dt * 14);

    if (m.dash > 0) {
      m.dash -= dt;
      [m.vx, m.vz] = [m.dx * 19, m.dz * 19];
      p.vy = 0;
      if (m.dash <= 0) [m.vx, m.vz] = [m.dx * 8.5, m.dz * 8.5];
    } else {
      const max = frozen ? 0 : RUN * wp.move * (inp.c && !p.sl ? 0.5 : 1) * (p.zoom ? 0.55 : 1) * (p.hot > 0 ? 1.35 : 1);
      if (ground && !p.sl) {
        const f = Math.max(0, 1 - 9 * dt);
        m.vx *= f;
        m.vz *= f;
        this.push(m, wx, wz, max, 78 * dt);
      } else if (ground) {
        const f = Math.max(0, 1 - 0.9 * dt);
        m.vx *= f;
        m.vz *= f;
        this.push(m, wx, wz, 5, 9 * dt);
      } else this.push(m, wx, wz, max * 0.9, 24 * dt);
      p.vy -= GRAV * dt;
    }
    p.da = m.dash > 0;

    // Sprung: kurz vor der Landung gedrückt zählt noch, und auch kurz nach der Kante. Aus der Rutsche behält er Tempo.
    if (m.jump > 0 && m.coyote > 0 && !frozen) {
      m.jump = m.coyote = 0;
      p.vy = JUMP * (p.hot > 0 ? 1.25 : 1);
      m.slide = 0;
      this.emit('hopp', p, p.id);
    }

    const [ox, oz] = [p.x, p.z];
    // In zwei Schritten, damit auch ein Dash nicht durch dünne Mauern kommt.
    const tall = p.duck > 0.5 ? 1.0 : 1.55;
    for (let i = 0; i < 2; i++) {
      p.x += (m.vx * dt) / 2;
      p.z += (m.vz * dt) / 2;
      collide(p, tall, walls);
    }
    const [rx, rz] = [(p.x - ox) / dt, (p.z - oz) / dt];
    // An Wänden entlanggleiten: verlorenes Tempo bleibt verloren.
    if (Math.hypot(rx, rz) < Math.hypot(m.vx, m.vz) - 0.05) [m.vx, m.vz] = [rx, rz];
    const floor = floorAt(p.x, p.y, p.z, walls);
    p.y += p.vy * dt;
    if (p.y <= floor || (ground && p.vy <= 0 && floor > p.y - 0.42)) {
      if (p.vy < -7) this.emit('rumms', p, p.id);
      p.y = floor;
      p.vy = 0;
    }
    p.v = Math.hypot(m.vx, m.vz);
    p.vs = -ca * m.vx + sa * m.vz;

    // Waffe
    if (p.rl > 0) {
      p.rl = Math.max(0, p.rl - dt);
      if (p.rl === 0) {
        m.ammo[p.w] = wp.mag;
        this.emit('nimm', p, p.id);
      }
    }
    p.sp = this.spread(p, m);
    if (inp.a && !frozen && s.phase !== 'aus' && m.cool <= 0 && p.rl <= 0 && !p.da) {
      if (p.w === 0) this.smack(p, m);
      else if (m.ammo[p.w] > 0) this.fire(p, m, walls);
      else this.reload(p);
    }
    p.ammo = m.ammo[p.w];
    if (p.w > 0 && p.ammo === 0 && p.rl <= 0 && m.cool <= 0) this.reload(p);
  }

  private push(m: Mind, x: number, z: number, max: number, by: number): void {
    const now = m.vx * x + m.vz * z;
    const add = Math.min(by, Math.max(0, max * Math.hypot(x, z) - now));
    m.vx += x * add;
    m.vz += z * add;
  }

  private dash(p: Fighter, m: Mind, inp: FairInput): void {
    if (p.dash < 1 || m.dash > 0) return;
    p.dash -= 1;
    const [sa, ca] = [Math.sin(p.a), Math.cos(p.a)];
    const l = Math.hypot(inp.mx, inp.my);
    const [ix, iy] = l > 0.25 ? [inp.mx / l, inp.my / l] : [0, 1];
    m.dx = sa * iy - ca * ix;
    m.dz = ca * iy + sa * ix;
    m.dash = 0.19;
    m.slide = 0;
    this.emit('dash', p, p.id);
    this.buzz.push({ id: p.id, k: 'pickup' });
  }

  private swap(p: Fighter, w: number): void {
    if (w === p.w) return;
    p.w = w;
    p.rl = 0;
    const m = this.m.get(p.id)!;
    m.cool = 0.28;
    m.heat = 0;
    this.emit('laden', p, p.id);
  }

  private reload(p: Fighter): void {
    const m = this.m.get(p.id)!;
    const w = WEAPONS[p.w];
    if (w.mag === 0 || p.rl > 0 || m.ammo[p.w] >= w.mag) return;
    p.rl = w.reload;
    this.emit('laden', p, p.id);
  }

  private ability(p: Fighter, m: Mind): void {
    if (p.ab > 0) return;
    const s = this.state;
    const who = this.person.get(p.id)!;
    p.ab = ABILITIES[who].wait;
    const [sa, ca] = [Math.sin(p.a), Math.cos(p.a)];
    if (who === 'lotte') {
      const cp = Math.cos(p.pit);
      const d = clamp(ray(p.x, p.y + eyeOf(p), p.z, sa * cp, Math.sin(p.pit), ca * cp, 13).t - 0.4, 1, 13);
      s.smoke.push({ n: ++this.count, x: p.x + sa * d * cp, z: p.z + ca * d * cp, r: 3.1, left: 8 });
      this.emit('mehl', { x: p.x + sa * d * cp, y: 1, z: p.z + ca * d * cp }, p.id);
    } else if (who === 'bruno') {
      const d = 2.4;
      const along = Math.abs(sa) > Math.abs(ca);
      s.walls.push({ n: ++this.count, x: p.x + sa * d, z: p.z + ca * d, w: along ? 0.35 : 2, d: along ? 2 : 0.35, hp: 200 });
      this.emit('kaese', { x: p.x + sa * d, y: 1, z: p.z + ca * d }, p.id);
    } else if (who === 'kofi') {
      p.hot = 4;
      p.vy = 9.2;
      m.vx += sa * 4;
      m.vz += ca * 4;
      this.emit('chili', p, p.id);
    } else {
      s.tea.push({ n: ++this.count, x: p.x, z: p.z, team: p.team, left: 6 });
      this.emit('tee', p, p.id);
    }
    this.buzz.push({ id: p.id, k: 'pickup' });
  }

  // ── Schiessen ──

  private spread(p: Fighter, m: Mind): number {
    const run = Math.max(0, p.v - 2.5) * 0.0028 + (p.vy !== 0 ? 0.035 : 0);
    if (p.w === 2) return p.zoom ? 0.0008 + run * 0.5 : 0.06 + run;
    if (p.w === 1) return (0.011 + m.heat * 0.034 + run) * (p.zoom ? 0.5 : 1) * (p.duck > 0.5 && !p.sl ? 0.75 : 1);
    return 0;
  }

  /** Gegner nahe am Fadenkreuz und sichtbar. */
  private under(p: Fighter, cone: number, max = 40): Fighter | null {
    let best: Fighter | null = null;
    let near = cone;
    const walls = this.state.walls.length ? this.blocks() : [];
    for (const q of this.state.p) {
      if (q.dead || q.team === p.team) continue;
      const [dx, dz] = [q.x - p.x, q.z - p.z];
      const l = Math.hypot(dx, dz);
      if (l > max || l < 0.3) continue;
      const ha = Math.abs(angleDiff(p.a, Math.atan2(dx, dz)));
      if (ha > near + 0.45 / l) continue;
      const low = Math.atan2(q.y - p.y - eyeOf(p), l);
      const high = Math.atan2(q.y + eyeOf(q) + 0.35 - p.y - eyeOf(p), l);
      if (p.pit < low - cone || p.pit > high + cone) continue;
      if (!this.sees(p, q, walls)) continue;
      near = ha;
      best = q;
    }
    return best;
  }

  sees(p: Fighter, q: Fighter, walls: Block[] = this.blocks()): boolean {
    const [ex, ey, ez] = [p.x, p.y + eyeOf(p), p.z];
    const [dx, dy, dz] = [q.x - ex, q.y + eyeOf(q) - 0.1 - ey, q.z - ez];
    const l = Math.hypot(dx, dy, dz) || 1;
    if (ray(ex, ey, ez, dx / l, dy / l, dz / l, l, walls).t < l - 0.05) return false;
    // Mehlwolken versperren die Sicht.
    for (const c of this.state.smoke) {
      const t = clamp(((c.x - ex) * dx + (1.2 - ey) * dy + (c.z - ez) * dz) / (l * l), 0, 1);
      if (Math.hypot(ex + dx * t - c.x, ey + dy * t - 1.2, ez + dz * t - c.z) < c.r * 0.85) return false;
    }
    return true;
  }

  /** Strahl gegen Kopf (Kugel) und Körper (Zylinder). */
  private body(q: Fighter, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, pad: number): { t: number; head: boolean } | null {
    const tall = eyeOf(q);
    let out: { t: number; head: boolean } | null = null;
    const hx = q.x - ox;
    const hy = q.y + tall + 0.05 - oy;
    const hz = q.z - oz;
    const along = hx * dx + hy * dy + hz * dz;
    if (along > 0 && along < max && Math.hypot(hx - dx * along, hy - dy * along, hz - dz * along) < 0.4 + pad) out = { t: along - 0.3, head: true };
    const flat = Math.hypot(dx, dz);
    if (flat > 1e-4) {
      const t = (hx * dx + hz * dz) / (flat * flat);
      if (t > 0 && t < max && Math.abs((hx * dz - hz * dx) / flat) < 0.36 + pad) {
        const y = oy + dy * t - q.y;
        if (y > -0.05 && y < tall - 0.3 && (!out || t < out.t)) out = { t: Math.max(0, t - 0.3), head: false };
      }
    }
    return out;
  }

  private fire(p: Fighter, m: Mind, walls: Block[]): void {
    const w = WEAPONS[p.w];
    m.cool = w.rate;
    m.ammo[p.w]--;
    const r = p.sp * Math.sqrt(this.rnd());
    const f = this.rnd() * Math.PI * 2;
    const a = p.a + Math.cos(f) * r;
    const pit = p.pit + Math.sin(f) * r;
    m.heat = Math.min(1, m.heat + (p.w === 1 ? 0.13 : 0));
    // Rückstoss zieht den Blick hoch.
    p.pit = clamp(p.pit + (p.w === 2 ? 0.03 : 0.0035 + m.heat * 0.004), -1.35, 1.35);
    if (p.w === 1) p.a += (this.rnd() - 0.5) * 0.007 * m.heat;
    const cp = Math.cos(pit);
    const [dx, dy, dz] = [Math.sin(a) * cp, Math.sin(pit), Math.cos(a) * cp];
    const [ox, oy, oz] = [p.x, p.y + eyeOf(p), p.z];
    const wall = ray(ox, oy, oz, dx, dy, dz, 70, walls);
    let best = wall.t;
    let who: { q: Fighter; head: boolean } | null = null;
    for (const q of this.state.p) {
      if (q.dead || q.team === p.team) continue;
      const h = this.body(q, ox, oy, oz, dx, dy, dz, best, p.w === 1 ? 0.07 : 0.03);
      if (h && h.t < best) {
        best = h.t;
        who = { q, head: h.head };
      }
    }
    const end = { x: ox + dx * best, y: oy + dy * best, z: oz + dz * best };
    this.emit(p.w === 2 ? 'gurke' : 'schuss', end, p.id, who ? 1 : 0);
    if (who) {
      const fall = best > w.range ? Math.max(0.5, 1 - (best - w.range) * 0.028) : 1;
      this.damage(who.q, p, w.dmg * fall * (who.head ? w.head : 1), who.head);
    } else if (wall.b?.k === 'kaese') {
      const c = this.state.walls.find((q) => q.x === wall.b!.x && q.z === wall.b!.z);
      if (c) c.hp -= w.dmg;
    }
  }

  private smack(p: Fighter, m: Mind): void {
    m.cool = WEAPONS[0].rate;
    this.emit('hieb', p, p.id);
    // Ein kleiner Satz nach vorn hilft beim Treffen.
    m.vx += Math.sin(p.a) * 3.2;
    m.vz += Math.cos(p.a) * 3.2;
    for (const q of this.state.p) {
      if (q.dead || q.team === p.team) continue;
      const [dx, dz] = [q.x - p.x, q.z - p.z];
      const l = Math.hypot(dx, dz);
      if (l > WEAPONS[0].range || Math.abs(q.y - p.y) > 1.6 || Math.abs(angleDiff(p.a, Math.atan2(dx, dz))) > 0.9 || !this.sees(p, q)) continue;
      const back = Math.abs(angleDiff(q.a, Math.atan2(dx, dz))) < 0.9;
      const o = this.m.get(q.id)!;
      o.vx += (dx / l) * 9;
      o.vz += (dz / l) * 9;
      q.vy = Math.max(q.vy, 3);
      this.emit('pfanne', { x: q.x, y: q.y + 1.2, z: q.z }, p.id);
      this.damage(q, p, back ? 150 : WEAPONS[0].dmg, back);
    }
  }

  private damage(q: Fighter, by: Fighter, dmg: number, head: boolean): void {
    const s = this.state;
    if (s.phase === 'aus') return;
    q.hp -= dmg;
    q.hit = 1;
    const m = this.m.get(q.id)!;
    m.from = by.id;
    this.emit('treff', { x: q.x, y: q.y + eyeOf(q), z: q.z }, q.id, Math.round(dmg));
    this.emit('marke', undefined, by.id, q.hp <= 0 ? 2 : head ? 1 : 0);
    this.buzz.push({ id: q.id, k: 'hit' });
    if (head) this.m.get(by.id)!.heads++;
    if (q.hp > 0) return;
    q.hp = 0;
    q.dead = true;
    q.d++;
    q.v = 0;
    by.k++;
    this.emit('ko', { x: q.x, y: q.y, z: q.z }, q.id, s.p.indexOf(by) * 10 + by.w);
    this.buzz.push({ id: q.id, k: 'stun' }, { id: by.id, k: 'holeIn' });
  }

  // ── Runde ──

  private objective(dt: number): void {
    const s = this.state;
    const alive = (t: number) => s.p.filter((p) => p.team === t && !p.dead);
    const def = 1 - s.att;
    let who: Fighter | undefined;
    if (s.phase === 'lauf') {
      who = alive(s.att).find((p) => p.y < 0.3 && SITES.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < q.r));
      s.act = who ? s.act + dt / PLANT : Math.max(0, s.act - dt);
      if (who && s.act >= 1) {
        const site = SITES.findIndex((q) => Math.hypot(who!.x - q.x, who!.z - q.z) < q.r);
        s.topf = { x: who.x + Math.sin(who.a) * 0.7, z: who.z + Math.cos(who.a) * 0.7, site };
        const at = { x: s.topf.x, y: 0, z: s.topf.z };
        collide(at, 0.8);
        Object.assign(s.topf, { x: at.x, z: at.z });
        this.m.get(who.id)!.plants++;
        s.phase = 'kocht';
        s.left = COOK;
        s.act = 0;
        this.emit('topf', at, who.id, site);
      }
    } else {
      const c = s.topf!;
      who = alive(def).find((p) => Math.hypot(p.x - c.x, p.z - c.z) < 1.7);
      s.act = who ? s.act + dt / DEFUSE : Math.max(0, s.act - dt * 0.5);
      if (who && s.act >= 1) {
        this.m.get(who.id)!.plants++;
        this.emit('abgedreht', { x: c.x, y: 0.6, z: c.z }, who.id);
        return this.end(def, 'aus');
      }
    }
    s.who = who?.id ?? null;
    if (alive(def).length === 0) return this.end(s.att, 'ko');
    if (alive(s.att).length === 0 && s.phase === 'lauf') return this.end(def, 'ko');
    if (s.left <= 0) {
      if (s.phase === 'lauf') {
        // Wer beim Pfiff gerade aufstellt, darf fertig werden.
        if (!who) this.end(def, 'zeit');
      } else {
        const c = s.topf!;
        this.emit('platzt', { x: c.x, y: 0.5, z: c.z });
        for (const p of s.p) if (!p.dead && Math.hypot(p.x - c.x, p.z - c.z) < 6) {
          p.dead = true;
          p.hp = 0;
          this.buzz.push({ id: p.id, k: 'stun' });
        }
        this.end(s.att, 'topf');
      }
    }
  }

  private end(team: number, why: ArenaState['why']): void {
    const s = this.state;
    s.score[team]++;
    s.won = team;
    s.why = why;
    s.phase = 'aus';
    s.left = 4;
    s.act = 0;
    s.who = null;
    this.emit('sieg', undefined, undefined, team);
  }

  // ── Bots ──

  bot(id: PlayerId, dt: number): FairInput {
    const s = this.state;
    const out = idle();
    const p = s.p.find((q) => q.id === id)!;
    const m = this.m.get(id)!;
    if (p.dead || s.phase === 'aus') return out;
    m.think -= dt;
    const foes = s.p.filter((q) => !q.dead && q.team !== p.team);
    const walls = this.blocks();
    const attack = p.team === s.att;
    const mates = s.p.filter((q) => q.team === p.team);
    const rank = mates.indexOf(p);

    // Sehen: nur im Blickfeld, sehr nah auch dahinter.
    let foe = foes
      .filter((q) => {
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        const side = Math.abs(angleDiff(p.a, Math.atan2(q.x - p.x, q.z - p.z)));
        return (side < 1.05 || d < 3 || (m.from === q.id && p.hit > 0)) && this.sees(p, q, walls);
      })
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    if (s.phase === 'bereit') foe = undefined as never;
    m.see = foe ? m.see + dt : Math.max(0, m.see - dt * 0.7);
    if (foe) {
      if (m.foe !== foe.id) m.see = 0;
      m.foe = foe.id;
      m.spot = [foe.x, foe.z];
    }

    let gx = 0;
    let gz = 0;
    if (s.phase === 'kocht') {
      const c = s.topf!;
      if (attack) {
        const w = rank * 2.4 + 0.6 + s.round;
        [gx, gz] = [c.x + Math.sin(w) * 4.4, c.z + Math.cos(w) * 3.4];
      } else [gx, gz] = [c.x, c.z];
    } else if (attack) {
      const q = SITES[mates.length > 2 ? (this.plan + rank) % 2 : this.plan];
      [gx, gz] = [q.x - 0.4, q.z + (q.z > 0 ? -0.6 : 0.6) * rank];
    } else {
      if (m.think <= 0) {
        m.think = this.range(5, 9);
        m.strafe = this.rnd() < 0.5 ? -1 : 1;
        m.post = mates.length > 1 ? (rank + (this.rnd() < 0.2 ? 1 : 0)) % 2 : this.rnd() < 0.5 ? 0 : 1;
        m.off = this.range(-1, 1);
      }
      const q = SITES[m.post];
      [gx, gz] = [q.x + 2.6 + m.off * 1.6, q.z + (q.z > 0 ? -2.4 : 2.4)];
    }

    let look = p.a;
    let pit = 0;
    const busy = s.who === id;
    if (foe) {
      const d = Math.hypot(foe.x - p.x, foe.z - p.z);
      const react = 0.32 / m.skill;
      // Ruhig werden dauert einen Moment; danach bleibt ein kleiner Fehler.
      m.err += (this.range(-1, 1) - m.err) * dt * 5;
      const wob = (0.1 * Math.exp(-m.see * 1.6) + 0.02) / m.skill;
      const aimAt = foe.y + (m.skill > 1 ? eyeOf(foe) - 0.12 : eyeOf(foe) * 0.62);
      look = Math.atan2(foe.x - p.x, foe.z - p.z) + m.err * wob;
      pit = Math.atan2(aimAt - p.y - eyeOf(p), d) + m.err * wob * 0.6;
      const want = d < 2.6 ? 0 : d > 19 ? 2 : p.w === 2 && d > 10 ? 2 : 1;
      if (want !== p.w && m.cool <= 0 && p.rl <= 0) out.ev.push({ e: 'weapon', v: want });
      out.b = want === 2 || (want === 1 && d > 11);
      const off = Math.abs(angleDiff(p.a, look));
      m.burst -= dt;
      if (m.see > react && off < 0.12 + 0.35 / d && m.burst > -0.05) out.a = true;
      if (m.burst < -0.3) m.burst = this.range(0.4, 1);
      if (p.w === 2 && !(p.zoom && m.see > react + 0.35)) out.a = false;
      // Seitwärts ausweichen, mit Druck auf das Ziel
      if (this.rnd() < dt * 1.4) m.strafe *= -1;
      out.mx = m.strafe * (p.w === 2 ? 0.25 : 0.9);
      out.my = d > 12 && !busy ? 0.6 : d < 2.6 ? 1 : 0;
      if (busy) out.mx = out.my = 0;
      if (this.rnd() < dt * 0.35 && p.dash >= 1) out.ev.push({ e: 'dash' });
      if (this.rnd() < dt * 0.4) out.ev.push({ e: 'c' });
      if (p.ab <= 0 && this.rnd() < dt * 0.6) out.ev.push({ e: 'item' });
      if (p.w === 0) out.a = d < 2.7;
    } else {
      const w = way(p.x, p.z, gx, gz);
      if (w.left > 0.9 && !busy) {
        look = Math.atan2(w.dx, w.dz);
        const [sa, ca] = [Math.sin(p.a), Math.cos(p.a)];
        const go = attack || w.left > 1.4 ? 1 : 0.6;
        out.my = (w.dx * sa + w.dz * ca) * go;
        out.mx = (-w.dx * ca + w.dz * sa) * go;
        const straight = Math.abs(angleDiff(p.a, look)) < 0.3 && w.left > 8;
        if (straight && this.rnd() < dt * 0.5) m.glide = 0.8;
        m.glide -= dt;
        out.c = m.glide > 0;
        if (straight && this.rnd() < dt * 0.22 && p.dash >= 1.9) out.ev.push({ e: 'dash' });
      } else {
        // Angekommen: wachsam umschauen, am liebsten dorthin, wo zuletzt jemand war.
        const face = m.spot && m.see > 0 ? Math.atan2(m.spot[0] - p.x, m.spot[1] - p.z) : attack && s.topf ? Math.atan2(s.topf.x - p.x, s.topf.z - p.z) + Math.sin(s.t * 0.9 + rank * 2) * 0.8 : attack ? Math.PI / 2 + Math.sin(s.t * 0.9 + rank * 2) * 1.6 : -Math.PI / 2 + Math.sin(s.t * 0.7 + rank * 2) * 0.9;
        look = face;
      }
      if (p.hit > 0.4 && m.from) {
        const q = s.p.find((o) => o.id === m.from);
        if (q) look = Math.atan2(q.x - p.x, q.z - p.z);
      }
      if (p.w === 0 && m.cool <= 0) out.ev.push({ e: 'weapon', v: 1 });
      else if (p.w > 0 && p.ammo < WEAPONS[p.w].mag * 0.4 && p.rl <= 0) out.ev.push({ e: 'b' });
      if (p.ab <= 0 && w.left < 7 && attack && s.phase === 'lauf' && this.person.get(id) !== 'gerda' && this.rnd() < dt * 0.5) out.ev.push({ e: 'item' });
      if (p.ab <= 0 && this.person.get(id) === 'gerda' && p.hp < p.max * 0.6 && this.rnd() < dt) out.ev.push({ e: 'item' });
    }
    const zoom = p.zoom ? (p.w === 2 ? 0.34 : 0.7) : 1;
    const turn = 5.4 * m.skill * dt;
    out.ax = clamp(-angleDiff(p.a, look), -turn, turn) / zoom;
    out.ay = clamp(pit - p.pit, -turn * 0.7, turn * 0.7) / zoom;
    return out;
  }

  // ── Anzeige und Wertung ──

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const attack = p.team === s.att;
    const job = p.dead ? 'Ausgeschieden – nächste Runde!' : s.phase === 'bereit' ? (attack ? 'Angriff: Topf zu A oder B' : 'Verteidigen: A und B halten') : s.who === id ? (attack ? 'Topf wird aufgestellt …' : 'Topf wird abgedreht …') : p.rl > 0 ? 'Lädt nach …' : s.phase === 'kocht' ? (attack ? 'Topf beschützen!' : 'Topf abdrehen!') : attack ? 'Angriff' : 'Verteidigung';
    return {
      big: `${s.score[p.team]} : ${s.score[1 - p.team]}`, small: job, item: ABILITIES[this.person.get(id)!].name, a: WEAPONS[p.w].mag ? p.ammo / WEAPONS[p.w].mag : 1, b: 1 - p.ab / ABILITIES[this.person.get(id)!].wait,
      pips: Math.ceil((p.hp / p.max) * 5), pipsMax: 5, off: p.dead, weapon: p.w, dash: p.dash / DASHES, zoom: p.w > 0,
    };
  }

  result() {
    const s = this.state;
    const win = s.score[0] === s.score[1] ? null : s.score[0] > s.score[1] ? 0 : 1;
    const ids = (t: number) => s.p.filter((p) => p.team === t).map((p) => p.id);
    const ranks = win === null ? [s.p.map((p) => p.id)] : [ids(win), ids(1 - win)];
    const prizes = [];
    const best = most(s.p, (p) => p.k, 3);
    if (best) prizes.push({ id: best.id, text: `Küchenchef: ${best.k} Gegner zu Sosse verarbeitet` });
    const heads = most(s.p, (p) => this.m.get(p.id)!.heads, 4);
    if (heads && heads !== best) prizes.push({ id: heads.id, text: 'Adlerauge: die meisten Kopftreffer' });
    return { ranks: ranks.filter((r) => r.length > 0), prizes };
  }
}

export { BLOCKS, HALF, SITES };
