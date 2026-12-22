import { beforeEach, describe, expect, it } from 'vitest';
import type { FairPhase, FairToPhone, FairToPhoneState } from '@krawall/shared';
import { Fair } from '../src/fair/Fair';
import { blend } from '../src/fair/blend';
import { groupRanks } from '../src/fair/golf';
import type { FairSave } from '../src/fair/golf';

let fair: Fair;
let mail: Record<string, FairToPhone[]>;
const prof = (name: string, color = 0) => ({ name, color, person: 'lotte' as const });
const state = (id: string) => mail[id].filter((m): m is FairToPhoneState => m.t === 'f.state').at(-1)!;
const until = (phase: FairPhase, limit = 400) => {
  for (let t = 0; t < limit && fair.state.phase !== phase; t += 1 / 30) fair.update(1 / 30);
  expect(fair.state.phase).toBe(phase);
};

beforeEach(() => {
  mail = {};
  fair = new Fair({ toPhone: (id, m) => (mail[id] ??= []).push(m) }, 7);
});

describe('Lobby', () => {
  it('füllt mit Bots auf vier auf und gibt jedem eine eigene Farbe', () => {
    fair.hello('a', prof('Ada', 2), 'host');
    fair.hello('b', prof('Bo', 2), 'host');
    const s = fair.state;
    expect(s.players.map((p) => p.bot)).toEqual([false, false, true, true]);
    expect(new Set(s.players.map((p) => p.color)).size).toBe(4);
    expect(s.players[0].color).toBe(2);
    expect(s.vip).toBe('a');
    fair.command('bots', false);
    expect(s.players.length).toBe(2);
  });

  it('höchstens vier Leute pro Bildschirm, acht insgesamt', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e']) fair.hello(id, prof(id), 'host');
    fair.update(0.1);
    expect(fair.humans.length).toBe(4);
    expect(state('e').full).toBe(true);
    for (const id of ['f', 'g', 'h', 'i', 'j']) fair.hello(id, prof(id), 'v1');
    fair.update(0.1);
    expect(fair.humans.length).toBe(8);
    expect(state('j').full).toBe(true);
  });

  it('nur der Chef darf starten; geht er, übernimmt der Nächste', () => {
    fair.hello('a', prof('A'), 'host');
    fair.hello('b', prof('B'), 'host');
    fair.message('b', { t: 'f.cmd', c: 'start' });
    expect(fair.state.phase).toBe('lobby');
    fair.left('a', false);
    expect(fair.state.vip).toBe('b');
    fair.message('b', { t: 'f.cmd', c: 'start' });
    expect(fair.state.phase).toBe('wahl');
  });
});

describe('Turnier', () => {
  it('läuft über drei Runden mit wechselnder Wahl bis zur Siegerehrung', () => {
    fair.hello('a', prof('A'), 'host');
    fair.command('rounds', 3);
    fair.command('start');
    const modes: string[] = [];
    const games: string[] = [];
    for (let r = 1; r <= 3; r++) {
      expect(fair.state.round).toBe(r);
      modes.push(fair.state.choice);
      if (fair.state.choice !== 'rad') fair.message('a', { t: 'f.vote', g: fair.state.options[1] });
      const voted = fair.state.votes.a;
      until('intro');
      games.push(fair.state.game!);
      if (voted) expect(fair.state.game).toBe(voted);
      fair.message('a', { t: 'f.ready' });
      until('play');
      until('result');
      expect(Object.keys(fair.state.result!.gained).length).toBe(4);
      fair.command('next');
    }
    expect(modes).toEqual(['stimmen', 'rad', 'letzter']);
    expect(new Set(games).size).toBe(3);
    expect(fair.state.phase).toBe('final');
    expect(Math.max(...fair.state.players.map((p) => p.points))).toBeGreaterThan(15);
    fair.command('next');
    expect(fair.state.phase).toBe('lobby');
    expect(fair.state.players[0].points).toBe(0);
  });

  it('der Joker verdoppelt einmal und bleibt bis dahin geheim', () => {
    fair.hello('a', prof('A'), 'host');
    fair.hello('b', prof('B', 1), 'host');
    fair.command('start');
    fair.message('a', { t: 'f.joker', on: true });
    fair.update(0.1);
    expect(state('a').joker).toBe(true);
    expect(JSON.stringify(state('b'))).not.toContain('"joker":true,"full"');
    expect(state('b').joker).toBe(false);
    until('result');
    const r = fair.state.result!;
    expect(r.jokers).toEqual(['a']);
    expect(fair.state.players.find((p) => p.id === 'a')!.joker).toBe(false);
    expect(r.gained.a % 2 === 0 || r.prizes.some((p) => p.id === 'a')).toBe(true);
  });

  it('ein getrenntes Handy ersetzt ein Bot, bis es zurück ist; wer später kommt, übernimmt einen Bot', () => {
    fair.hello('a', prof('A'), 'host');
    fair.hello('b', prof('B', 1), 'host');
    fair.command('single', 'kellner');
    until('play');
    fair.left('b', false);
    fair.hello('neu', prof('Neu', 3), 'host');
    fair.update(1);
    expect(fair.state.players.some((p) => p.id === 'neu')).toBe(false);
    until('result');
    // Der Bot hat für b weiter serviert.
    expect(fair.state.result!.gained.b).toBeGreaterThan(0);
    expect(fair.state.players.some((p) => p.id === 'neu')).toBe(true);
    expect(fair.state.players.length).toBe(4);
    fair.hello('b', prof('B', 1), 'host');
    expect(fair.state.players.find((p) => p.id === 'b')!.away).toBe(false);
  });
});

describe('Eingaben', () => {
  it('Zielen kommt vollständig an, auch wenn Pakete doppelt oder verspätet eintreffen', () => {
    fair.hello('a', prof('A'), 'host');
    fair.command('single', 'tomaten');
    until('play');
    const me = () => (fair.state.g as { p: { id: string; a: number }[] }).p.find((p) => p.id === 'a')!;
    const start = me().a;
    const msg = (s: number, ax: number) => fair.message('a', { t: 'f.in', s, mx: 0, my: 0, ax, ay: 0, tx: 0, ty: 0, h: 0 });
    msg(1, 100);
    msg(2, 100.2);
    msg(4, 100.5);
    msg(3, 100.3);
    msg(4, 100.5);
    fair.update(0.2);
    fair.update(0.2);
    expect(Math.atan2(Math.sin(start - me().a), Math.cos(start - me().a))).toBeCloseTo(0.5, 2);
  });

  it('Unsinn vom Handy bringt nichts durcheinander', () => {
    fair.hello('a', { name: '  <b>x</b>  viel zu langer Name ', color: 99, person: 'quatsch' as never }, 'host');
    expect(fair.state.players[0].name.length).toBeLessThanOrEqual(12);
    expect(fair.state.players[0].color).toBe(0);
    fair.command('single', 'sumo');
    until('play');
    fair.message('a', { t: 'f.in', s: 1, mx: NaN, my: 1e9, ax: 'x' as never, ay: null as never, tx: 0, ty: 0, h: 7 });
    fair.message('a', { t: 'f.ev', e: 'a', x: Infinity, v: -4 });
    for (let i = 0; i < 30; i++) fair.update(1 / 30);
    expect(JSON.stringify(fair.state.g)).not.toContain('null,"y"');
  });
});

describe('Überblenden für weitere Bildschirme', () => {
  it('mischt Wege, dreht auf dem kurzen Weg und lässt Punkte springen', () => {
    const m = blend({ p: [{ id: 'q', x: 0, a: 3.1, pts: 1 }] }, { p: [{ id: 'neu', x: 5, a: 0, pts: 0 }, { id: 'q', x: 1, a: -3.1, pts: 2 }] }, 0.5) as { p: { x: number; a: number; pts: number }[] };
    expect(m.p[1].x).toBe(0.5);
    expect(Math.abs(m.p[1].a)).toBeGreaterThan(3.1);
    expect(m.p[1].pts).toBe(2);
    expect(m.p[0].x).toBe(5);
  });
});

describe('Handy weg', () => {
  it('beim Duell zieht ein Bot für die Person, statt sie jede Runde verschlafen zu lassen', () => {
    fair.hello('a', prof('Ada'), 'host');
    fair.hello('b', prof('Bo', 1), 'host');
    fair.command('single', 'duell');
    fair.command('next');
    until('play');
    fair.left('b', false);
    until('result');
    const g = fair.state.g as { p: { id: string; pts: number }[] };
    expect(g.p.find((p) => p.id === 'b')!.pts).toBeGreaterThan(0);
  });

  it('nach dem Neuladen (Zähler beginnt von vorn) zählen die Eingaben wieder', () => {
    fair.hello('a', prof('Ada'), 'host');
    fair.command('single', 'sumo');
    fair.command('next');
    until('play');
    const input = (s: number, mx: number) => fair.message('a', { t: 'f.in', s, mx, my: 0, ax: 0, ay: 0, tx: 0, ty: 0, h: 0 });
    const phone = () => (fair as unknown as { phones: Map<string, { mx: number }> }).phones.get('a')!;
    input(500, 0.5);
    input(1, 0.9);
    expect(phone().mx).toBe(0.5);
    fair.left('a', false);
    fair.hello('a', prof('Ada'), 'host');
    input(1, 0.9);
    expect(phone().mx).toBe(0.9);
  });
});

describe('Golf im Turnier', () => {
  it('steht nur zur Wahl, wenn der Bildschirm wechseln kann', () => {
    fair.hello('a', prof('Ada'), 'host');
    fair.command('single', 'golf');
    expect(fair.state.phase).toBe('lobby');
  });

  it('reicht den Stand weiter und macht danach mit Punkten, Joker und Chef weiter', () => {
    let save: FairSave | null = null;
    const host = new Fair({ toPhone: () => {}, golf: (s) => (save = s) }, 7);
    host.hello('a', prof('Ada'), 'host');
    host.hello('b', prof('Bo', 1), 'v1');
    host.command('start');
    // Als Zweites dran: Beim Glücksrad oder der Wahl gewinnt hier Golf.
    host.message('b', { t: 'f.joker', on: true });
    host.state.players[0].points = 12;
    (host as unknown as { intro(g: string): void }).intro('golf');
    host.command('next');
    for (let i = 0; i < 200 && !save; i++) host.update(1 / 30);
    expect(host.state.phase).toBe('play');
    const trip = JSON.parse(JSON.stringify(save)) as FairSave;

    const next = new Fair({ toPhone: () => {}, golf: () => {} }, 8);
    const ids = trip.state.players.map((p) => p.id);
    next.restore(trip, groupRanks([{ id: 'b', total: 9 }, { id: 'a', total: 4 }], ids));
    expect(next.state.phase).toBe('result');
    const by = (id: string) => next.state.players.find((p) => p.id === id)!;
    expect(by('a').points).toBe(12 + 8);
    expect(by('b').points).toBe(20);
    expect(by('b').joker).toBe(false);
    next.hello('b', prof('Bo', 1), 'v1');
    expect(next.state.vip).toBe('b');
    next.hello('a', prof('Ada'), 'host');
    expect(next.state.vip).toBe('a');
    expect(next.state.players.length).toBe(4);
    expect(by('b').away).toBe(false);
  });

  it('abgebrochen: keine Punkte, das Turnier geht weiter', () => {
    let save: FairSave | null = null;
    const host = new Fair({ toPhone: () => {}, golf: (s) => (save = s) }, 7);
    host.hello('a', prof('Ada'), 'host');
    host.command('start');
    (host as unknown as { intro(g: string): void }).intro('golf');
    host.command('next');
    for (let i = 0; i < 200 && !save; i++) host.update(1 / 30);
    const next = new Fair({ toPhone: () => {} }, 8);
    next.restore(save!);
    expect(next.state.phase).toBe('wahl');
    expect(next.state.round).toBe(2);
    expect(next.state.players.every((p) => p.points === 0)).toBe(true);
  });
});
