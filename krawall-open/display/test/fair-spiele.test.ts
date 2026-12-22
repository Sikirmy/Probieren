import { describe, expect, it } from 'vitest';
import type { GameId } from '@krawall/shared';
import { GAMES } from '../src/fair/games';
import { idle } from '../src/fair/games/MiniGame';
import type { FairInput, MiniGame } from '../src/fair/games/MiniGame';
import { EDGE, FINISH, LAP, LAPS, ROAD, START, TRACK, onTrack } from '../src/fair/games/track';
import type { Sumo } from '../src/fair/games/sumo';
import type { Tennis } from '../src/fair/games/tennis';
import type { Tomaten } from '../src/fair/games/tomaten';
import type { Rennen } from '../src/fair/games/rennen';
import type { Duell } from '../src/fair/games/duell';
import type { Kellner } from '../src/fair/games/kellner';

const DT = 1 / 60;
const make = <T extends MiniGame>(id: GameId, humans: number, bots: number, seed = 1): T =>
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
  const max: Record<GameId, number> = { sumo: 190, tennis: 240, tomaten: 125, rennen: 201, duell: 130, kellner: 96 };
  for (const id of Object.keys(GAMES) as GameId[]) {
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

describe('Tomatenschlacht', () => {
  it('teilt gerade Zahlen in zwei Teams, bei drei spielt jeder für sich', () => {
    expect(make<Tomaten>('tomaten', 4, 0).state.score.length).toBe(2);
    expect(make<Tomaten>('tomaten', 3, 0).state.score.length).toBe(3);
  });
  it('das Fadenkreuz trifft: drei Tomaten setzen einen Gegner ausser Gefecht', () => {
    const g = make<Tomaten>('tomaten', 2, 0);
    const [a, b] = g.state.p;
    Object.assign(a, { x: 0, z: 9.6, a: Math.PI / 2, pit: -0.1, safe: 0 });
    Object.assign(b, { x: 7, z: 9.6, safe: 0 });
    run(g, 2, (id) => ({ ...idle(), a: id === a.id }), 2);
    expect(g.state.score[a.team]).toBe(1);
    expect(b.d).toBe(1);
  });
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
  it('im Drift lenkt Gegensteuern wirklich nach aussen', () => {
    const turn = (mx: number) => {
      const g = make<Rennen>('rennen', 1, 0);
      for (let i = 0; i < 600 && g.state.p[0].v < 14; i++) g.step(DT, () => idle());
      const k = g.state.p[0];
      for (let i = 0; i < 12; i++) g.step(DT, () => ({ ...idle(), mx: 1, a: true }));
      expect(k.drift).toBe(1);
      const from = k.a;
      for (let i = 0; i < 24; i++) g.step(DT, () => ({ ...idle(), mx, a: true }));
      expect(k.drift, 'der Drift reisst nicht ab').toBe(1);
      return k.a - from;
    };
    expect(turn(1)).toBeGreaterThan(0.3);
    expect(turn(-1)).toBeLessThan(-0.05);
    expect(turn(0)).toBeGreaterThan(0.05);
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
});
