// Punktevergabe für ein Loch. Reine Funktion: Jede Zeile erklärt einen vergebenen Punkt.

import type { Balancing } from './balancing';
import type { PlayerId, ScoreLine } from './models';

export interface HoleOutcome {
  playerId: PlayerId;
  /** Platz beim Einlochen (1 = Erster) oder null, wenn nicht eingelocht. */
  place: number | null;
  strokes: number;
  /** Stuns, die dieser Spieler in diesem Loch bei anderen ausgelöst hat. */
  knockouts?: number;
  /** Wie oft ihm dabei drei Knockouts in kurzer Folge gelungen sind. */
  multiKos?: number;
}

/**
 * Punkte eines Spielers für ein Loch.
 * `overtime`: Das Loch ging in die Verlängerung (Zeitlimit lief ab, ohne dass jemand eingelocht hatte) –
 * wer dann immer noch nicht eingelocht hat, bekommt Strafpunkte statt 0.
 */
export function scoreLines(outcome: HoleOutcome, par: number, scoring: Balancing['scoring'], overtime: boolean): ScoreLine[] {
  const lines: ScoreLine[] = [];
  if (outcome.place === null) {
    lines.push(
      overtime
        ? { reason: 'overtimeTimeout', points: scoring.overtimeTimeout, detail: 'Verlängerung abgelaufen' }
        : { reason: 'notHoled', points: scoring.notHoled, detail: 'Nicht eingelocht' },
    );
  } else {
    lines.push({ reason: 'placement', points: scoring.placement[outcome.place - 1] ?? 0, detail: `${outcome.place}. im Loch` });
    const under = par - outcome.strokes;
    if (under > 0) {
      lines.push({
        reason: 'underPar',
        points: under * scoring.underParPerStroke,
        detail: `${under} ${under === 1 ? 'Schlag' : 'Schläge'} unter Par`,
      });
    } else if (under === 0) {
      lines.push({ reason: 'par', points: scoring.par, detail: 'Par gespielt' });
    }
  }
  lines.push(...knockoutLines(outcome.knockouts ?? 0, outcome.multiKos ?? 0, scoring));
  return lines;
}

/** Punkte für Knockouts – zählen sofort und unabhängig davon, ob man selbst einlocht. */
export function knockoutLines(knockouts: number, multiKos: number, scoring: Balancing['scoring']): ScoreLine[] {
  const lines: ScoreLine[] = [];
  if (knockouts > 0) {
    lines.push({ reason: 'knockout', points: knockouts * scoring.knockout, detail: `${knockouts} ${knockouts === 1 ? 'Knockout' : 'Knockouts'}` });
  }
  if (multiKos > 0) {
    lines.push({
      reason: 'multiKo',
      points: multiKos * scoring.multiKo,
      detail: `${multiKos > 1 ? `${multiKos}× ` : ''}Multi-KO (${scoring.multiKoCount} in ${scoring.multiKoWindow} s)`,
    });
  }
  return lines;
}

export function sumPoints(lines: readonly ScoreLine[]): number {
  return lines.reduce((sum, line) => sum + line.points, 0);
}
