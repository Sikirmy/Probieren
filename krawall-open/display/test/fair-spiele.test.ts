import { describe, expect, it } from 'vitest';
import { INK, cleanSketch, doodle, packLines, readLines, traitsOf } from '@krawall/shared';
import type { MiniId, PersonId, Pt } from '@krawall/shared';
import { GAMES } from '../src/fair/games';
import { idle } from '../src/fair/games/MiniGame';
import type { FairInput, MiniGame } from '../src/fair/games/MiniGame';
import { EDGE, FINISH, LAP, LAPS, ROAD, START, TRACK, onTrack , trackAt } from '../src/fair/games/track';
import { SPAWNS, SPOTS, WIDE, way } from '../src/fair/games/arena';
import type { Sumo } from '../src/fair/games/sumo';
import type { Tennis } from '../src/fair/games/tennis';
import type { Tomaten } from '../src/fair/games/tomaten';
import type { Rennen } from '../src/fair/games/rennen';
import type { Duell } from '../src/fair/games/duell';
import type { Kellner } from '../src/fair/games/kellner';
import type { Kritzel } from '../src/fair/games/kritzel';
import { BOOT } from '../src/fair/games/angeln';
import type { Angeln } from '../src/fair/games/angeln';
import type { Tresor } from '../src/fair/games/tresor';

const DT = 1 / 60;
const make = <T extends MiniGame>(id: MiniId, humans: number, bots: number, seed = 1): T =>
  GAMES[id]([...Array(humans + bots)].map((_, i) => ({ id: `p${i}`, bot: i >= humans })), seed) as unknown as T;

function run(game: MiniGame, limit: number, human: (id: string) => FairInput = () => idle(), humans = 0): { t: number; fx: Record<string, number> } {
  const fx: Record<string, number> = {};
  let t = 0;
  while (!game.over && t < limit) {
    const cache = new Map<string, FairInput>();
    game.step(DT, (id) => {
      if (!cache.has(id)) cache.set(id, Number(id.slice(1)) < humans ? human(id) : game.bot(id, DT));
      return cache.get(id)!;
    });
    for (const f of game.fx) fx[f.k] = (fx[f.k] ?? 0) + 1;
    game.fx = [];
    game.buzz = [];
    t += DT;
  }
  return { t, fx };
}

/** Kein NaN irgendwo im Zustand, sonst sieht man auf dem Bildschirm nichts mehr. */
function finite(v: unknown): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  if (v && typeof v === 'object') return Object.values(v).every(finite);
  return true;
}

describe('Jedes Minispiel läuft mit Bots bis zum Ende', () => {
  const max: Record<MiniId, number> = { sumo: 190, tennis: 240, tomaten: 460, rennen: 201, duell: 130, kellner: 96, kritzel: 175, angeln: 82, tresor: 82 };
  for (const id of Object.keys(GAMES) as MiniId[]) {
    for (const n of [2, 3, 4, 8]) {
      it(`${id} mit ${n} Bots`, () => {
        const game = make(id, 0, n, n * 7);
        const { t, fx } = run(game, max[id] + 5);
        expect(game.over).toBe(true);
        expect(t).toBeLessThan(max[id]);
        expect(finite(game.state)).toBe(true);
        const { ranks } = game.result();
        expect(ranks.flat().sort()).toEqual([...Array(n)].map((_, i) => `p${i}`));
        // Der Zustand geht als JSON an andere Bildschirme und darf nicht zu gross werden.
        expect(JSON.stringify(game.state).length).toBeLessThan(8000);
        if (process.env.ZEIG) console.log(id, n, t.toFixed(0), JSON.stringify(fx), JSON.stringify(ranks), JSON.stringify(game.result().prizes));
      });
    }
  }
});

describe('Bauch-Sumo', () => {
  it('ein Bauchstoss schiebt weiter als blosses Laufen, Stemmen hält dagegen', () => {
    const shove = (dash: boolean, brace: boolean) => {
      const g = make<Sumo>('sumo', 2, 0);
      g.state.phase = 'kampf';
      const [a, b] = g.state.p;
      Object.assign(a, { x: -1.6, z: 0, a: Math.PI / 2 });
      Object.assign(b, { x: 0, z: 0 });
      let first = true;
      run(g, 0.9, (id) => {
        const i = idle();
        if (id === a.id) {
          i.mx = 1;
          if (dash && first) i.ev.push({ e: 'a' });
          first = false;
        } else i.b = brace;
        return i;
      }, 2);
      return b.x;
    };
    expect(shove(true, false)).toBeGreaterThan(shove(false, false) + 0.8);
    expect(shove(true, true)).toBeLessThan(shove(true, false) - 1);
  });
});

describe('Pfannen-Tennis', () => {
  it('1 gegen 1 und 2 gegen 2 stehen auf zwei Seiten', () => {
    for (const n of [2, 4]) {
      const g = make<Tennis>('tennis', n, 0);
      expect([0, 1].map((s) => g.state.p.filter((p) => p.side === s && p.on).length)).toEqual([n / 2, n / 2]);
    }
  });
  it('zwei Menschen und zwei Bots spielen je zusammen', () => {
    const g = make<Tennis>('tennis', 2, 2);
    const side = (id: string) => g.state.p.find((p) => p.id === id)!.side;
    expect(side('p0')).not.toBe(side('p1'));
    expect(side('p2')).not.toBe(side('p3'));
  });
  it('wer wie ein Anfänger schwingt (Ausholen zählt mit, Takt ungenau), trifft fast alles', () => {
    for (const seed of [1, 2, 3]) {
      const g = make<Tennis>('tennis', 1, 1, seed);
      let key = '';
      let at = 0;
      let calls = 0;
      let hits = 0;
      const human = (): FairInput => {
        const s = g.state;
        const out = idle();
        if (s.phase === 'aufschlag' && s.server === 'p0' && s.pt > 1 && s.pt < 1.02) out.ev.push({ e: 'swing', x: 0, v: 0.5 });
        const k = s.next === 'p0' ? `${s.rally}|${s.score}` : '';
        if (k !== key) {
          if (key !== '' && s.phase === 'spiel') hits++;
          if (k !== '') calls++;
          key = k;
          // Ausholen, dann der eigentliche Schwung, bis zu 0,3 s daneben
          at = Math.sin(calls * 7.3) * 0.3;
        }
        if (k && Math.abs(s.due - at - 0.4) < 0.009) out.ev.push({ e: 'swing', x: 1, v: 0.4 });
        if (k && Math.abs(s.due - at) < 0.009) out.ev.push({ e: 'swing', x: -0.6, v: 0.7 });
        return out;
      };
      run(g, 240, human, 1);
      if (process.env.ZEIG) console.log('Anfänger', calls, hits, g.state.score);
      expect(hits / calls).toBeGreaterThan(0.75);
    }
  });
  it('wer gar nicht schwingt, verliert', () => {
    const g = make<Tennis>('tennis', 1, 1);
    run(g, 240, () => idle(), 1);
    expect(g.result().ranks[0]).toEqual(['p1']);
  });
  it('wer im richtigen Moment schwingt, hält jeden Ballwechsel lange', () => {
    const g = make<Tennis>('tennis', 2, 0);
    let longest = 0;
    run(g, 60, (id) => {
      const i = idle();
      longest = Math.max(longest, g.state.rally);
      if (g.state.phase === 'aufschlag' || (g.state.next === id && Math.abs(g.state.due) < 0.05)) i.ev.push({ e: 'swing', x: 0, v: 0.4 });
      return i;
    }, 2);
    expect(longest).toBeGreaterThan(12);
  });
});

describe('Tomaten-Kommando', () => {
  /** Zwei Menschen, Runde läuft, freies Schussfeld in der Nordgasse. */
  const duel = () => {
    const g = make<Tomaten>('tomaten', 2, 0);
    while (g.state.phase !== 'lauf') g.step(DT, () => idle());
    const a = g.state.p.find((p) => p.team === g.state.west)!;
    const b = g.state.p.find((p) => p !== a)!;
    Object.assign(a, { x: -14, z: -19, a: Math.PI / 2, pit: -0.05 });
    Object.assign(b, { x: -9.5, z: -19, a: Math.PI / 2 });
    return { g, a, b };
  };
  it('zwei Teams, und von jedem Start führt ein Weg zu allen Treffpunkten', () => {
    const g = make<Tomaten>('tomaten', 4, 0);
    expect(g.state.p.map((p) => p.team).sort()).toEqual([0, 0, 1, 1]);
    for (const side of SPAWNS) for (const [x, z] of side) for (const [gx, gz] of SPOTS) expect(way(x, z, gx, gz).left).toBeLessThan(75);
  });
  it('alle drei Waffen setzen Gegner ausser Gefecht, Kopftreffer zählen mehr', () => {
    for (const [w, dist, pit] of [[0, 1.8, 0], [1, 5, -0.12], [2, 5, -0.12]] as const) {
      const { g, a, b } = duel();
      b.x = a.x + dist;
      a.w = w;
      a.pit = pit;
      // Von vorn, damit die Pfanne nicht als Angriff von hinten zählt; a hält beliebig viel aus.
      a.hp = a.max = 9999;
      b.a = -Math.PI / 2;
      let t = 0;
      for (; t < 8 && !b.dead; t += DT) {
        g.step(DT, (id) => ({ ...idle(), b: id === a.id && w === 2 }));
        a.pit = pit;
        b.x = a.x + dist;
        b.z = a.z;
      }
      expect(b.dead, `Waffe ${w}`).toBe(true);
      expect(t).toBeGreaterThan(w === 2 ? 0 : 0.4);
      expect(t).toBeLessThan(3);
    }
  });
  it('Rutschen und Dash sind schneller als Laufen, und beides geht nicht endlos', () => {
    const { g, a } = duel();
    a.x = -20;
    const go = (n: number, f: Partial<FairInput>) => {
      let max = 0;
      for (let i = 0; i < n; i++) {
        g.step(DT, (id) => (id === a.id ? { ...idle(), my: 1, ...f, ev: i === 0 ? (f.ev ?? []) : [] } : idle()));
        max = Math.max(max, a.v);
      }
      return max;
    };
    const run = go(40, {});
    expect(run).toBeGreaterThan(5.5);
    const slide = go(20, { c: true });
    expect(a.duck).toBeGreaterThan(0.9);
    expect(slide).toBeGreaterThan(run + 2);
    expect(go(80, { c: true })).toBeLessThanOrEqual(slide);
    expect(a.v).toBeLessThan(run);
    a.x = -20;
    const from = a.x;
    go(12, { ev: [{ e: 'dash' }] });
    expect(a.x - from).toBeGreaterThan(2.8);
    expect(a.dash).toBeLessThan(1.2);
    go(12, { ev: [{ e: 'dash' }] });
    expect(a.dash).toBeLessThan(0.3);
    a.x = -20;
    expect(go(12, { ev: [{ e: 'dash' }] })).toBeLessThan(12);
    // Nach dem Dash lässt sich die Waffe wieder wechseln.
    go(12, { ev: [{ e: 'weapon', v: 2 }] });
    expect(a.w).toBe(2);
  });
  it('springt auf Kisten, aber nicht durch Mauern', () => {
    const { g, a } = duel();
    Object.assign(a, { x: 7.4 * WIDE - 1.1, z: -8 * WIDE, a: Math.PI / 2 });
    for (let i = 0; i < 50; i++) g.step(DT, (id) => (id === a.id ? { ...idle(), my: 0.25, ev: i === 0 ? [{ e: 'c' }] : [] } : idle()));
    expect(a.y).toBeCloseTo(1.1, 1);
    Object.assign(a, { x: -16, z: 0, y: 0, a: -Math.PI / 2, dash: 2 });
    for (let i = 0; i < 30; i++) g.step(DT, (id) => (id === a.id ? { ...idle(), my: 1, ev: i % 14 ? [] : [{ e: 'dash' }] } : idle()));
    expect(a.x).toBeGreaterThan(-14 * WIDE);
  });
  it('geschossen wird nur, wenn das Fadenkreuz auf einem Gegner liegt', () => {
    const { g, a, b } = duel();
    a.w = 1;
    const full = a.ammo;
    a.a = 0;
    for (let i = 0; i < 40; i++) g.step(DT, () => ({ ...idle(), a: true }));
    expect(a.ammo).toBe(full);
    a.a = Math.PI / 2;
    b.max = b.hp = 9999;
    for (let i = 0; i < 40; i++) g.step(DT, () => idle());
    expect(a.ammo).toBeLessThan(full);
    // Weit weg braucht das Gurkenrohr den Zoom.
    Object.assign(b, { x: -26, z: 2, a: 0 });
    Object.assign(a, { x: -26, z: -12, pit: -0.02, a: 0 });
    const far = (zoom: boolean) => {
      for (let i = 0; i < 40; i++) g.step(DT, (id) => (id === a.id ? { ...idle(), b: zoom, ev: i === 0 && a.w !== 2 ? [{ e: 'weapon', v: 2 }] : [] } : idle()));
      return a.ammo;
    };
    expect(far(false)).toBe(4);
    expect(far(true)).toBeLessThan(4);
  });
  it('Runde: wer das andere Team ausschaltet, gewinnt; bei Zeitablauf zählt die Gesundheit', () => {
    for (const late of [false, true]) {
      const { g, a, b } = duel();
      Object.assign(b, { x: 30, z: 12 });
      if (late) b.hp = 40;
      else b.dead = true;
      for (let i = 0; i < 60 * 80 && g.state.phase === 'lauf'; i++) g.step(DT, () => idle());
      expect(g.state.score[a.team]).toBe(1);
      expect(g.state.why).toBe(late ? 'zeit' : 'ko');
    }
  });
  it('Fähigkeiten: Mehl nimmt die Sicht, Käse hält Schüsse auf, Kaffee heilt', () => {
    const slots = ['lotte', 'bruno', 'kofi', 'gerda'].map((person, i) => ({ id: `p${i}`, bot: false, person: person as PersonId }));
    const g = GAMES.tomaten(slots, 1) as unknown as Tomaten;
    while (g.state.phase !== 'lauf') g.step(DT, () => idle());
    const by = (i: number) => g.state.p.find((p) => p.id === `p${i}`)!;
    g.step(DT, () => ({ ...idle(), ev: [{ e: 'item' }] }));
    expect(g.state.smoke.length).toBe(1);
    expect(g.state.walls.length).toBe(1);
    expect(by(2).vy).toBeGreaterThan(6);
    expect(g.state.tea.length).toBe(1);
    const old = by(3);
    old.hp = 50;
    for (let i = 0; i < 60; i++) g.step(DT, () => idle());
    expect(old.hp).toBeGreaterThan(60);
    expect(old.ab).toBeGreaterThan(10);
  });
  it('Bots finden sich auf der grossen Karte, und die Partien dauern nicht zu lang', () => {
    const why: Record<string, number> = {};
    const times: number[] = [];
    let att = 0;
    let n = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const g = make<Tomaten>('tomaten', 0, 4, seed);
      let last = '';
      while (!g.over && g.state.t < 500) {
        g.step(DT, (id) => g.bot(id, DT));
        g.fx = [];
        g.buzz = [];
        if (g.state.phase === 'aus' && last !== 'aus') {
          why[g.state.why] = (why[g.state.why] ?? 0) + 1;
          n++;
          if (g.state.won === g.state.west) att++;
        }
        last = g.state.phase;
      }
      times.push(Math.round(g.state.t));
    }
    if (process.env.ZEIG) console.log('Runden', JSON.stringify(why), 'Westen', att, 'von', n, 'Dauer', times.join(' '));
    expect(Math.max(...times)).toBeLessThan(460);
    expect(att / n).toBeGreaterThan(0.25);
    expect(att / n).toBeLessThan(0.75);
    expect(why.ko / n).toBeGreaterThan(0.7);
  }, 20000);
});

describe('Karacho-Karts', () => {
  it('der Rundkurs schliesst sich, ist fahrbar und kommt sich selbst nicht zu nah', () => {
    expect(LAP).toBeGreaterThan(600);
    const [a, b] = [onTrack(0, 0), onTrack(LAP - 0.01, 0)];
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.1);
    for (const p of TRACK) expect(Math.abs(p.k)).toBeLessThan(1 / (EDGE + 3));
    for (let i = 0; i < LAP; i += 10) {
      for (let j = i + 90; j < Math.min(LAP, i + LAP - 90); j += 10) {
        const [p, q] = [onTrack(i, 0), onTrack(j, 0)];
        expect(Math.hypot(p.x - q.x, p.z - q.z), `${i} und ${j}`).toBeGreaterThan(EDGE * 2 + 8);
      }
    }
  });
  it('wer nicht lenkt, kommt trotzdem herum, aber hinter den Bots', () => {
    const g = make<Rennen>('rennen', 1, 3);
    run(g, 201, () => idle(), 1);
    expect(g.state.p.find((k) => k.id === 'p0')!.s).toBeGreaterThan(START + LAP);
    expect(g.result().ranks[0]).not.toEqual(['p0']);
  });
  it('Bots fahren alle drei Runden zügig zu Ende und driften dabei', () => {
    const g = make<Rennen>('rennen', 0, 4);
    let drift = 0;
    let off = 0;
    let n = 0;
    const turbo: Record<number, number> = {};
    for (let i = 0; i < 201 * 60 && !g.over; i++) {
      g.step(DT, (id) => g.bot(id, DT));
      for (const e of g.fx) if (e.k === 'schub' && e.v) turbo[e.v] = (turbo[e.v] ?? 0) + 1;
      g.fx = [];
      for (const k of g.state.p) {
        n++;
        if (k.drift) drift++;
        if (Math.abs(k.d) > ROAD) off++;
      }
    }
    const best = Math.min(...g.state.p.map((k) => k.fin || 999));
    if (process.env.ZEIG) console.log('Runden', LAPS, 'Bestzeit', best, g.state.p.map((k) => k.fin), 'Turbos', JSON.stringify(turbo), 'Drift', drift / n, 'neben der Bahn', off / n);
    expect(best).toBeLessThan(135);
    expect(Object.values(turbo).reduce((a, b) => a + b, 0)).toBeGreaterThan(12);
    expect(off / n).toBeLessThan(0.12);
  });
  /** Fährt bis zur ersten Stelle, an der die Kurve in Richtung `side` zieht (0 = Gerade). */
  const at = (side: number) => {
    const g = make<Rennen>('rennen', 1, 0);
    const k = g.state.p[0];
    let s = START + 10;
    while (side === 0 ? Math.abs(trackAt(s).k) > 0.004 : trackAt(s).k * side < 0.03 || trackAt(s + 10).k * side < 0.03) s += 1;
    Object.assign(k, { s, v: 20, d: 0, a: 0 });
    const go = (n: number, mx: number, a = false) => {
      for (let i = 0; i < n; i++) g.step(DT, () => ({ ...idle(), mx, a }));
    };
    return { k, go };
  };
  it('losgelassen fährt das Kart der Strasse nach, ohne zu pendeln', () => {
    const { k, go } = at(0);
    go(30, 1);
    expect(k.d).toBeGreaterThan(1.5);
    go(30, 0);
    expect(Math.abs(k.a)).toBeLessThan(0.08);
  });
  it('der Drift setzt sanft ein, Gegenlenken geht nach aussen', () => {
    const turn = (mx: number) => {
      const { k, go } = at(0);
      go(24, 0.6, true);
      expect(k.drift).toBe(1);
      const before = k.a;
      go(6, 0.6, true);
      expect(Math.abs(k.a - before), 'kein Ruck').toBeLessThan(0.12);
      go(30, mx, true);
      expect(k.drift, 'der Drift reisst nicht ab').toBe(1);
      return k.a;
    };
    expect(turn(1)).toBeGreaterThan(0.35);
    expect(turn(-1)).toBeLessThan(-0.2);
    expect(Math.abs(turn(0))).toBeLessThan(0.12);
  });
  it('die Kurve hilft bei der Driftrichtung, ein voller Ausschlag geht vor', () => {
    for (const side of [1, -1]) {
      const drift = (mx: number) => {
        const { k, go } = at(side);
        go(22, mx * side, true);
        return k.drift * side;
      };
      expect(drift(0)).toBe(1);
      expect(drift(-0.15)).toBe(1);
      expect(drift(-1)).not.toBe(1);
    }
  });
  it('auch wer spät und grob lenkt, bleibt auf der Strasse', () => {
    const g = make<Rennen>('rennen', 1, 0);
    const k = g.state.p[0];
    const late: number[] = [];
    let off = 0;
    let n = 0;
    while (!g.over && k.fin === 0 && n < 60 * 190) {
      // Sieht nur, ob er links oder rechts der Mitte ist und wohin die Kurve geht; 0,25 s Reaktion, drei Stellungen.
      const want = -k.d * 0.22 + trackAt(k.s + 6).k * 9;
      late.push(Math.abs(want) < 0.25 ? 0 : Math.sign(want) * 0.6);
      const mx = late.length > 15 ? late.shift()! : 0;
      g.step(DT, () => ({ ...idle(), mx }));
      n++;
      if (Math.abs(k.d) > ROAD) off++;
    }
    if (process.env.ZEIG) console.log('Runden Anfänger', k.fin, off / n);
    expect(k.fin).toBeGreaterThan(0);
    expect(off / n).toBeLessThan(0.08);
  });
});

describe('Duell um zwölf', () => {
  it('zu früh ziehen kostet die Runde, die Zeit misst das Handy', () => {
    const g = make<Duell>('duell', 2, 0);
    let pulled = false;
    while (g.state.phase !== 'zeigen') {
      g.step(DT, (id) => {
        const i = idle();
        if (id === 'p0' && !pulled) {
          pulled = true;
          i.ev.push({ e: 'draw' });
        }
        if (id === 'p1' && g.state.phase === 'zieht' && g.state.pt > 0.4) i.ev.push({ e: 'draw', v: 0.3 });
        return i;
      });
    }
    const [a, b] = ['p0', 'p1'].map((id) => g.state.p.find((p) => p.id === id)!);
    expect(a.st).toBe('frueh');
    expect(a.pts).toBe(0);
    expect(b.ms).toBe(300);
    expect(b.st).toBe('sieger');
  });
});

describe('Bauch-Sumo: neue Kniffe', () => {
  const two = () => {
    const g = make<Sumo>('sumo', 2, 0);
    while (g.state.phase !== 'kampf') g.step(DT, () => idle());
    const [a, b] = g.state.p;
    Object.assign(a, { x: -1.5, z: 0, a: Math.PI / 2, vx: 0, vz: 0 });
    Object.assign(b, { x: 1, z: 0, a: -Math.PI / 2, vx: 0, vz: 0 });
    return { g, a, b };
  };
  it('ein aufgeladener Stoss schleudert weiter als ein schneller', () => {
    const push = (hold: number) => {
      const { g, a, b } = two();
      let far = 0;
      for (let t = 0; t < hold + 0.8; t += DT) {
        g.step(DT, (id) => ({ ...idle(), a: id === a.id && t < hold }));
        far = Math.max(far, b.vx);
      }
      return far;
    };
    expect(push(0.85)).toBeGreaterThan(push(0.03) * 1.3);
  });
  it('im letzten Moment gestemmt fliegt der Angreifer zurück', () => {
    const { g, a, b } = two();
    let t = 0;
    const fx: string[] = [];
    for (; t < 1.6; t += DT) {
      g.step(DT, (id) => ({ ...idle(), a: id === a.id && t < 0.8, b: id === b.id && t > 0.84 }));
      fx.push(...g.fx.map((f) => f.k));
      g.fx = [];
    }
    expect(fx).toContain('konter');
    expect(a.x).toBeLessThan(b.x - 3);
  });
  it('an der Kante kann man sich noch retten – wer nichts tut, fällt', () => {
    for (const save of [true, false]) {
      const { g, a } = two();
      Object.assign(a, { x: 0, z: -(g.state.r + 0.15) });
      for (let i = 0; i < 120; i++) g.step(DT, (id) => ({ ...idle(), my: id === a.id && save && Math.abs(a.z) > 4 ? -1 : 0 }));
      expect(a.y < -0.5 || a.out).toBe(!save);
    }
  });
  it('über den Kochlöffel kann man springen', () => {
    const { g, a, b } = two();
    g.state.spoon = { a: 0.35 };
    Object.assign(a, { x: 3, z: 0.6 });
    b.x = -5;
    for (let i = 0; i < 200 && a.hit === 0; i++) g.step(DT, () => idle());
    expect(a.hit).toBeGreaterThan(0);
  });
});

describe('Kellner-Chaos', () => {
  it('ein hoher Stapel fällt beim Losreissen, sachtes Gehen hält ihn', () => {
    const walk = (speed: number) => {
      const g = make<Kellner>('kellner', 1, 0);
      const p = g.state.p[0];
      g.state.guests = [];
      g.state.puddles = [];
      Object.assign(p, { x: -6, z: 1.6, n: 8 });
      let t = 0;
      run(g, 3, () => {
        t += DT;
        return { ...idle(), mx: Math.sin(t * 6) > 0 ? speed : -speed };
      }, 1);
      return p.n;
    };
    expect(walk(0.3)).toBe(8);
    expect(walk(1)).toBeLessThan(8);
  });
  it('der Dash ist schnell, drängt andere weg und wirft kleine Stapel nicht um', () => {
    const g = make<Kellner>('kellner', 2, 0);
    const [a, b] = g.state.p;
    g.state.guests = [];
    g.state.puddles = [];
    Object.assign(a, { x: -3, z: 1.9, a: Math.PI / 2, n: 3 });
    Object.assign(b, { x: -1.4, z: 2.1, a: 0, n: 7 });
    let max = 0;
    for (let i = 0; i < 60; i++) {
      g.step(DT, (id) => ({ ...idle(), mx: id === a.id && i < 12 ? 1 : 0, ev: id === a.id && i === 0 ? [{ e: 'a' }] : [] }));
      max = Math.max(max, a.v);
    }
    expect(max).toBeGreaterThan(9);
    expect(Math.hypot(b.x + 1.4, b.z - 2.1)).toBeGreaterThan(0.7);
    expect(a.n).toBe(3);
    expect(b.n).toBeLessThan(7);
  });
});

describe('Kritzelkampf', () => {
  const circle = (r: number, spikes = 0): Pt[] => [...Array(25)].map((_, i) => {
    const w = (i / 24) * Math.PI * 2;
    const k = r * (spikes && i % 2 ? 1 + spikes : 1);
    return [32 + Math.cos(w) * k, 30 + Math.sin(w) * k];
  });
  it('Zeichnungen überstehen Packen und Lesen, Unsinn wird abgelehnt', () => {
    const lines: Pt[][] = [[[1, 2], [30, 40], [63, 0]], [[5, 5], [6, 9]]];
    expect(readLines(packLines(lines))).toEqual(lines);
    expect(cleanSketch(packLines(lines))).toBe(packLines(lines));
    for (const bad of [7, null, '<b>', 'ABC', 'A'.repeat(900)]) expect(cleanSketch(bad)).toBeNull();
    const zigzag = [...Array(12)].map((_, i) => [i % 2 ? 63 : 0, i] as Pt);
    expect(12 * 63).toBeGreaterThan(INK);
    expect(cleanSketch(packLines([zigzag]))).toBeNull();
  });
  it('Zacken stechen, Bauch hält aus, Beine laufen – und die Summe ist immer gleich', () => {
    const legs = [0, 1, 2, 3].map((i) => [[20 + i * 8, 36], [20 + i * 8, 60]] as Pt[]);
    const [fat, spiky, leggy] = [[circle(22)], [circle(12, 0.8)], [circle(8), ...legs]].map(traitsOf);
    expect(fat.speck).toBeGreaterThan(Math.max(spiky.speck, leggy.speck));
    expect(spiky.zacken).toBeGreaterThan(Math.max(fat.zacken, leggy.zacken));
    expect(leggy.beine).toBeGreaterThan(Math.max(fat.beine, spiky.beine));
    let r = 0;
    for (const t of [fat, spiky, leggy, ...[...Array(12)].map(() => traitsOf(readLines(doodle(() => (r = (r + 0.37) % 1)))))]) expect(t.zacken + t.speck + t.beine).toBeCloseTo(12, 0);
  });
  it('alle Bot-Zeichnungen sind erlaubt', () => {
    let r = 0;
    for (let i = 0; i < 40; i++) expect(cleanSketch(doodle(() => (r = (r + 0.31) % 1)))).toBeTruthy();
  });
  it('gemaltes Bild zählt, wer nichts malt bekommt eines, und Rammen tut weh', () => {
    const g = make<Kritzel>('kritzel', 2, 0);
    const [a, b] = g.state.p;
    const bild = packLines([circle(20)]);
    let sent = false;
    run(g, 40, (id) => {
      const i = idle();
      if (id === a.id && !sent) i.ev.push({ e: 'bild', d: bild });
      if (id === a.id) sent = true;
      return i;
    }, 2);
    expect(g.state.phase).toBe('kampf');
    expect(a.bild).toBe(bild);
    expect(b.bild.length).toBeGreaterThan(10);
    g.state.gummi = null;
    Object.assign(a, { x: -1.5, z: 0, a: Math.PI / 2, cd: 0 });
    Object.assign(b, { x: 0.6, z: 0 });
    const before = b.hp;
    g.step(DT, (id) => ({ ...idle(), ev: id === a.id ? [{ e: 'a' }] : [] }));
    for (let i = 0; i < 30; i++) g.step(DT, () => idle());
    expect(b.hp).toBeLessThan(before - 5);
    expect(a.hp).toBe(a.max);
    expect(b.x).toBeGreaterThan(1.2);
  });
});

describe('Angelkönig', () => {
  /** Wirft auf einen Fisch direkt vor sich; `crank` entscheidet, wie gekurbelt wird. */
  const fishing = (crank: (pulls: boolean) => number, kind = 2) => {
    const g = make<Angeln>('angeln', 1, 0, 5);
    const p = g.state.p[0];
    g.state.f = [{ n: 999, k: kind, x: p.x, z: 1, a: 0 }];
    // Sonst kämen neue Fische dazu.
    g.state.f.push(...[...Array(12)].map((_, i) => ({ n: 1000 + i, k: BOOT, x: -8, z: 5.5, a: 0 })));
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 25 && p.st !== 'fang' && !seen.has('pause'); i++) {
      seen.add(p.st);
      const inp = idle();
      if ((p.st === 'ziel' && p.pt > 0.4) || (p.st === 'biss' && p.pt > 0.3)) inp.ev.push({ e: 'swing', v: 0.4 });
      if (p.st === 'drill') inp.ax = crank(p.zieht) * DT;
      g.step(DT, () => inp);
      seen.add(p.st);
    }
    return { p, seen };
  };
  it('auswerfen, Biss abwarten, anreissen, kurbeln – Pausen beim Ziehen bringen den Hecht an Land', () => {
    const { p, seen } = fishing((pulls) => (pulls ? 0 : 11));
    expect([...seen]).toEqual(expect.arrayContaining(['wurf', 'wartet', 'biss', 'drill', 'fang']));
    expect(p.kg).toBe(4);
  });
  it('stur weiterkurbeln zerreisst die Schnur', () => {
    const { p } = fishing(() => 14);
    expect(p.kg).toBe(0);
    expect(p.st).toBe('pause');
  });
  it('wer den Schwimmer auf einen fremden Fisch wirft, klaut ihn', () => {
    const g = make<Angeln>('angeln', 2, 0, 3);
    const [a, b] = g.state.p;
    g.state.f = [{ n: 999, k: 2, x: a.x, z: 1, a: 0 }];
    const fx: string[] = [];
    for (let i = 0; i < 60 * 20 && !fx.includes('geklaut'); i++) {
      g.step(DT, (id) => {
        const inp = idle();
        const p = id === a.id ? a : b;
        if (id === a.id && ((p.st === 'ziel' && p.pt > 0.4) || p.st === 'biss')) inp.ev.push({ e: 'swing', v: 0.4 });
        if (id === b.id && a.st === 'drill' && p.st === 'ziel') {
          p.a = Math.atan2(a.ox - b.x, a.oz - b.z);
          inp.ev.push({ e: 'swing', v: 0.4 });
        }
        return inp;
      });
      g.state.f = g.state.f.filter((f) => f.n === 999);
      fx.push(...g.fx.map((f) => f.k));
      g.fx = [];
    }
    expect(fx).toContain('geklaut');
    expect(b.st).toBe('drill');
  });
});

describe('Tresorknacker', () => {
  /** Dreht nur nach dem, was das Handy anzeigt: wird es kälter, andersherum. */
  const byHeat = (g: Tresor, careful: boolean) => {
    const p = g.state.p[0];
    let last = 0;
    let dir = 1;
    return () => {
      const inp = idle();
      const w = g.warm(p);
      if (w < last - 0.02) dir = -dir;
      if (Math.abs(w - last) > 0.02) last = w;
      if (w < 1 && !(careful && g.state.w.st !== 'geht')) inp.ax = dir * 1.3 * DT;
      return inp;
    };
  };
  it('mit der Anzeige am Handy allein findet man die Zahlen', () => {
    const g = make<Tresor>('tresor', 1, 0, 4);
    const { fx } = run(g, 90, byHeat(g, true), 1);
    expect(g.state.p[0].auf).toBeGreaterThanOrEqual(3);
    expect(fx.erwischt ?? 0).toBe(0);
  });
  it('wer weiterdreht, während der Wächter schaut, fliegt auf', () => {
    const g = make<Tresor>('tresor', 1, 0, 4);
    const { fx } = run(g, 90, byHeat(g, false), 1);
    expect(fx.erwischt).toBeGreaterThan(1);
  });
  it('„Hatschi!“ weckt den Wächter sofort und geht nur mit Vorrat', () => {
    const g = make<Tresor>('tresor', 1, 1, 4);
    g.step(DT, () => ({ ...idle(), ev: [{ e: 'a' }] }));
    expect(g.state.w.st).toBe('stutzt');
    expect(g.state.p.map((p) => p.hat).sort()).toEqual([0, 1]);
  });
});
