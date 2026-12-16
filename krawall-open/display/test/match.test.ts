import { describe, expect, it } from 'vitest';
import { cloneBalancing, scoreLines, sumPoints } from '@krawall/shared';
import { Match, holeOrderFor } from '../src/game/Match';
import type { MatchEvent } from '../src/game/Match';

const DT = 1 / 60;

function setup(players = ['a', 'b', 'c'], holes = ['h1', 'h2', 'h3']) {
  const bal = cloneBalancing();
  const match = new Match(bal, holes);
  const log: MatchEvent[] = [];
  /** Dreht die Zeit um `seconds` weiter und sammelt die Ereignisse. */
  const run = (seconds: number) => {
    const events: MatchEvent[] = [];
    for (let i = 0; i < Math.round(seconds / DT); i++) events.push(...match.update(DT));
    log.push(...events);
    return events;
  };
  const types = (events: MatchEvent[]) => events.map((e) => (e.type === 'tick' ? `tick${e.left}` : e.type));
  match.beginHole(4, bal.match.timeLimitByPar['4'], players);
  return { bal, match, run, types, log };
}

describe('Punkte', () => {
  const s = cloneBalancing().scoring;

  it('vergibt Platzierungspunkte 100/75/60/50/40/30/20/10', () => {
    const points = [1, 2, 3, 4, 5, 6, 7, 8].map((place) => scoreLines({ playerId: 'x', place, strokes: 9 }, 4, s, false)[0].points);
    expect(points).toEqual([100, 75, 60, 50, 40, 30, 20, 10]);
  });

  it('gibt +10 je Schlag unter Par und +5 für Par – mit Erklärung', () => {
    const eagle = scoreLines({ playerId: 'x', place: 2, strokes: 2 }, 4, s, false);
    expect(eagle.map((l) => [l.reason, l.points, l.detail])).toEqual([
      ['placement', 75, '2. im Loch'],
      ['underPar', 20, '2 Schläge unter Par'],
    ]);
    expect(sumPoints(eagle)).toBe(95);
    const par = scoreLines({ playerId: 'x', place: 1, strokes: 4 }, 4, s, false);
    expect(par.map((l) => l.detail)).toEqual(['1. im Loch', 'Par gespielt']);
    expect(sumPoints(par)).toBe(105);
    expect(scoreLines({ playerId: 'x', place: 1, strokes: 3 }, 4, s, false)[1].detail).toBe('1 Schlag unter Par');
    expect(sumPoints(scoreLines({ playerId: 'x', place: 3, strokes: 6 }, 4, s, false))).toBe(60);
  });

  it('gibt 0 fürs Nicht-Einlochen und -20 nach abgelaufener Verlängerung', () => {
    expect(scoreLines({ playerId: 'x', place: null, strokes: 3 }, 4, s, false)).toEqual([
      { reason: 'notHoled', points: 0, detail: 'Nicht eingelocht' },
    ]);
    expect(scoreLines({ playerId: 'x', place: null, strokes: 3 }, 4, s, true)).toEqual([
      { reason: 'overtimeTimeout', points: -20, detail: 'Verlängerung abgelaufen' },
    ]);
  });
});

describe('Ablauf eines Lochs', () => {
  it('zählt 3-2-1 und gibt dann das Zeitlimit nach Par frei', () => {
    const { match, run, types, bal } = setup();
    expect(match.phase).toBe('holeIntro');
    expect(match.active).toBe(false);
    expect(types(run(bal.match.introCountdown + 0.05))).toEqual(['tick3', 'tick2', 'tick1', 'go']);
    expect(match.phase).toBe('playing');
    expect(match.active).toBe(true);
    expect(match.phaseLeft).toBeCloseTo(bal.match.timeLimitByPar['4'], 0);
    expect(match.holeTime).toBeLessThan(0.1);
  });

  it('startet mit dem ersten Einlochen die Schlussphase von 30 s', () => {
    const { match, run, types } = setup();
    run(3.1);
    run(20);
    expect(match.playerHoled('b', 3).map((e) => e.type)).toEqual(['finishCountdown']);
    expect(match.phase).toBe('finishCountdown');
    expect(match.phaseLeft).toBe(30);
    // Sofort Punkte für den Ersten: 100 + 10 (ein Schlag unter Par).
    expect(match.total('b')).toBe(110);
    expect(match.standings()[0]).toEqual({ id: 'b', total: 110 });

    // Die letzten 10 Sekunden werden einzeln gemeldet, danach endet das Loch.
    const events = run(30.1);
    expect(types(events).filter((t) => t.startsWith('tick'))).toEqual(['tick10', 'tick9', 'tick8', 'tick7', 'tick6', 'tick5', 'tick4', 'tick3', 'tick2', 'tick1']);
    const end = events.find((e) => e.type === 'holeEnd');
    expect(end).toBeDefined();
    expect(match.phase).toBe('holeResult');
    expect(match.active).toBe(false);
    if (end?.type !== 'holeEnd') throw new Error('kein Ergebnis');
    expect(end.rows.map((r) => [r.playerId, r.place, r.holePoints, r.totalPoints])).toEqual([
      ['b', 1, 110, 110],
      ['a', null, 0, 0],
      ['c', null, 0, 0],
    ]);
    expect(end.rows[1].lines[0].detail).toBe('Nicht eingelocht');
  });

  it('beendet das Loch sofort, wenn alle eingelocht haben', () => {
    const { match, run } = setup();
    run(3.1);
    run(10);
    match.playerHoled('a', 4);
    run(5);
    expect(match.playerHoled('c', 5)).toEqual([]);
    const end = match.playerHoled('b', 2);
    expect(end.map((e) => e.type)).toEqual(['holeEnd']);
    if (end[0].type !== 'holeEnd') throw new Error('kein Ergebnis');
    expect(end[0].rows.map((r) => [r.playerId, r.place, r.holePoints])).toEqual([
      ['a', 1, 105], // 100 + Par
      ['c', 2, 75],
      ['b', 3, 80], // 60 + 2 unter Par
    ]);
    expect(end[0].rows[0].time).toBeCloseTo(10, 0);
    expect(end[0].rows[1].time).toBeCloseTo(15, 0);
  });

  it('nennt die Punkte fürs Einlochen sofort – auch dem Letzten, der das Loch beendet', () => {
    const { match, run } = setup(['a', 'b']);
    run(3.1);
    expect(match.holeLines('a')).toEqual([]);
    match.playerHoled('a', 3);
    expect(match.holeLines('a').map((l) => l.detail)).toEqual(['1. im Loch', '1 Schlag unter Par']);
    match.playerHoled('b', 4);
    expect(match.phase).toBe('holeResult');
    expect(match.holeLines('b').map((l) => [l.detail, l.points])).toEqual([
      ['2. im Loch', 75],
      ['Par gespielt', 5],
    ]);
    expect(match.total('b')).toBe(80);
  });

  it('gibt nach Ablauf der Zeit keine Punkte fürs Einlochen mehr', () => {
    const { match, run } = setup(['a', 'b']);
    run(3.1);
    match.playerHoled('a', 3);
    run(30.1);
    expect(match.phase).toBe('holeResult');
    expect(match.playerHoled('b', 4)).toEqual([]);
    expect(match.holeLines('b')).toEqual([]);
    expect(match.total('b')).toBe(0);
  });

  it('geht nach Ablauf des Zeitlimits in die Verlängerung und verteilt danach Strafpunkte', () => {
    const { match, run, types, bal } = setup();
    run(3.1);
    const events = run(bal.match.timeLimitByPar['4'] + 0.05);
    expect(types(events)).toEqual(['overtime']);
    expect(match.phase).toBe('overtime');
    expect(match.phaseLeft).toBeCloseTo(20, 0);
    // In der Verlängerung locht einer noch ein: Er punktet, die Frist läuft unverändert weiter.
    run(5);
    expect(match.playerHoled('c', 6)).toEqual([]);
    expect(match.phase).toBe('overtime');
    const end = run(15.1).find((e) => e.type === 'holeEnd');
    if (end?.type !== 'holeEnd') throw new Error('kein Ergebnis');
    expect(end.rows.map((r) => [r.playerId, r.holePoints, r.lines[0].reason])).toEqual([
      ['c', 100, 'placement'],
      ['a', -20, 'overtimeTimeout'],
      ['b', -20, 'overtimeTimeout'],
    ]);
  });

  it('zählt Einlochen nur während des Spiels und nur einmal', () => {
    const { match, run } = setup();
    expect(match.playerHoled('a', 1)).toEqual([]); // Countdown läuft noch
    run(3.1);
    match.playerHoled('a', 3);
    expect(match.playerHoled('a', 3)).toEqual([]);
    expect(match.playerHoled('fremd', 1)).toEqual([]);
    expect(match.finishOrder).toEqual(['a']);
  });

  it('wertet weiter, wenn ein Spieler den Raum verlässt', () => {
    const { match, run } = setup();
    run(3.1);
    match.playerHoled('a', 4);
    match.playerHoled('b', 4);
    // c war der Letzte, der noch spielte: Mit seinem Abgang ist das Loch vorbei.
    const end = match.removePlayer('c');
    expect(end.map((e) => e.type)).toEqual(['holeEnd']);
    if (end[0].type !== 'holeEnd') throw new Error('kein Ergebnis');
    expect(end[0].rows.map((r) => r.playerId)).toEqual(['a', 'b']);
    expect(match.standings().map((s) => s.id)).toEqual(['a', 'b']);
  });
});

describe('Knockouts', () => {
  it('geben sofort 5 Punkte – auch wenn man selbst nicht einlocht', () => {
    const { match, run } = setup();
    expect(match.addKnockout('a')).toBe(false); // im Countdown zählt nichts
    run(3.1);
    expect(match.total('a')).toBe(0);
    match.addKnockout('a');
    run(8);
    match.addKnockout('a');
    expect(match.total('a')).toBe(10);
    expect(match.standings()[0]).toEqual({ id: 'a', total: 10 });
    // b locht ein; a und c schaffen es nicht mehr.
    match.playerHoled('b', 4);
    const end = run(30.1).find((e) => e.type === 'holeEnd');
    if (end?.type !== 'holeEnd') throw new Error('kein Ergebnis');
    const a = end.rows.find((r) => r.playerId === 'a')!;
    expect(a.lines.map((l) => [l.reason, l.points, l.detail])).toEqual([
      ['notHoled', 0, 'Nicht eingelocht'],
      ['knockout', 10, '2 Knockouts'],
    ]);
    expect(a.holePoints).toBe(10);
    expect(match.total('a')).toBe(10);
  });

  it('belohnen drei in fünf Sekunden zusätzlich mit einem Multi-KO', () => {
    const { match, run } = setup();
    run(3.1);
    expect(match.addKnockout('a')).toBe(false);
    run(2);
    expect(match.addKnockout('a')).toBe(false);
    run(2);
    expect(match.addKnockout('a')).toBe(true); // 3 in 4 s
    expect(match.total('a')).toBe(3 * 5 + 15);
    // Der vierte gleich danach zählt als Knockout, aber nicht noch einmal als Multi-KO.
    run(0.5);
    expect(match.addKnockout('a')).toBe(false);
    expect(match.total('a')).toBe(4 * 5 + 15);
    // Drei weitere, aber zu langsam: kein Multi-KO.
    run(6);
    match.addKnockout('a');
    run(3);
    match.addKnockout('a');
    run(3);
    expect(match.addKnockout('a')).toBe(false);
    expect(match.total('a')).toBe(7 * 5 + 15);
    match.playerHoled('a', 4);
    expect(match.holeLines('a').map((l) => [l.detail, l.points])).toEqual([
      ['1. im Loch', 100],
      ['Par gespielt', 5],
      ['7 Knockouts', 35],
      ['Multi-KO (3 in 5 s)', 15],
    ]);
  });

  it('beginnen in jedem Loch bei null', () => {
    const { match, run } = setup(['a', 'b']);
    run(3.1);
    match.addKnockout('a');
    match.playerHoled('a', 4);
    match.playerHoled('b', 4);
    match.skipResult();
    match.beginHole(4, 240, ['a', 'b']);
    run(3.1);
    expect(match.total('a')).toBe(110);
    match.playerHoled('a', 6);
    expect(match.holeLines('a').map((l) => l.detail)).toEqual(['1. im Loch']);
  });
});

describe('Ablauf eines Matches', () => {
  it('spielt drei Löcher, summiert die Punkte und nennt den Sieger', () => {
    const { match, run, types, bal } = setup(['a', 'b']);
    const playHole = (first: string, second: string) => {
      run(3.1);
      match.playerHoled(first, 4);
      match.playerHoled(second, 5);
      expect(match.phase).toBe('holeResult');
      return run(bal.match.resultDuration + 0.05);
    };
    expect(types(playHole('a', 'b'))).toEqual(['nextHole']);
    expect(match.isLastHole).toBe(false);
    match.beginHole(3, 180, ['a', 'b']);
    expect(match.holeId).toBe('h2');
    expect(match.total('a')).toBe(105);
    expect(types(playHole('b', 'a'))).toEqual(['nextHole']);
    match.beginHole(5, 300, ['a', 'b']);
    expect(match.isLastHole).toBe(true);
    expect(types(playHole('b', 'a'))).toEqual(['matchEnd']);
    expect(match.phase).toBe('matchResult');
    // a: 105 (1., Par) + 75 + 80 (2., Par) = 260 · b: 75 + 100 + 110 (1., einer unter Par) = 285
    expect(match.standings()).toEqual([
      { id: 'b', total: 285 },
      { id: 'a', total: 260 },
    ]);
    expect(match.winners()).toEqual(['b']);
    expect(run(60)).toEqual([]); // der Endstand wartet auf den VIP
  });

  it('lässt den VIP das Ergebnis überspringen', () => {
    const { match, run } = setup(['a']);
    run(3.1);
    match.playerHoled('a', 4);
    expect(match.skipResult().map((e) => e.type)).toEqual(['nextHole']);
    // Nur einmal – auch wenn der VIP zweimal tippt oder die Zeit inzwischen abläuft.
    expect(match.skipResult()).toEqual([]);
    expect(run(20)).toEqual([]);
  });

  it('nimmt Nachzügler ab dem nächsten Loch mit 0 Punkten auf', () => {
    const { match, run } = setup(['a']);
    run(3.1);
    match.playerHoled('a', 4);
    match.skipResult();
    match.beginHole(4, 240, ['a', 'neu']);
    expect(match.standings()).toEqual([
      { id: 'a', total: 105 },
      { id: 'neu', total: 0 },
    ]);
  });

  it('teilt sich den Sieg bei Punktgleichheit', () => {
    const { match, run, bal } = setup(['a', 'b'], ['h1']);
    run(3.1);
    run(bal.match.timeLimitByPar['4'] + 0.1 + 20.1);
    expect(match.phase).toBe('holeResult');
    expect(match.winners()).toEqual(['a', 'b']);
  });

  it('wiederholt den Kurs, bis die gewünschte Lochzahl erreicht ist', () => {
    expect(holeOrderFor(['x', 'y', 'z'], 3)).toEqual(['x', 'y', 'z']);
    expect(holeOrderFor(['x', 'y', 'z'], 6)).toEqual(['x', 'y', 'z', 'x', 'y', 'z']);
    expect(holeOrderFor(['x'], 3)).toEqual(['x', 'x', 'x']);
  });
});
