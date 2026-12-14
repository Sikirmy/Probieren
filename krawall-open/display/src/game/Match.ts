// Ablauf eines Matches: mehrere Löcher, pro Loch Countdown -> Spiel -> Schlussphase bzw. Verlängerung
// -> Ergebnis. Reine Logik ohne Grafik und Netz; das Spiel meldet Zeit und Einlochen, der Match sagt,
// was als Nächstes passiert und wer wie viele Punkte bekommt.

import { knockoutLines, scoreLines, sumPoints } from '@krawall/shared';
import type { Balancing, HoleResultRow, PlayerId, ScoreLine } from '@krawall/shared';

/**
 * holeIntro:       Countdown vor dem gemeinsamen Abschlag.
 * playing:         Das Zeitlimit des Lochs läuft.
 * finishCountdown: Der Erste hat eingelocht – alle anderen haben noch eine feste Frist.
 * overtime:        Das Zeitlimit lief ab, ohne dass jemand eingelocht hat: kurze Verlängerung, danach Strafpunkte.
 * holeResult:      Punkte des Lochs; nach kurzer Zeit geht es von selbst weiter.
 * matchResult:     Endstand; wartet auf den VIP.
 */
export type MatchPhaseName = 'holeIntro' | 'playing' | 'finishCountdown' | 'overtime' | 'holeResult' | 'matchResult';

export type MatchEvent =
  /** Ganze Sekunde eines Countdowns: 3-2-1 vor dem Abschlag, die letzten 10 s von Schlussphase und Verlängerung. */
  | { type: 'tick'; left: number }
  | { type: 'go' }
  | { type: 'finishCountdown'; by: PlayerId }
  | { type: 'overtime' }
  | { type: 'holeEnd'; rows: HoleResultRow[] }
  /** Ergebnis-Zeit vorbei: Der Aufrufer lädt das nächste Loch und ruft beginHole(). */
  | { type: 'nextHole' }
  | { type: 'matchEnd' };

export interface Standing {
  id: PlayerId;
  total: number;
}

export interface TeamStanding {
  team: number;
  total: number;
  members: PlayerId[];
}

/** Zeiten und Teams aus den Regeln des Modus (fehlt etwas, gilt das Balancing). */
export interface MatchOptions {
  finishCountdown?: number;
  overtime?: number;
  /** Modus Teams: Team jedes Spielers. Nachzügler meldet das Spiel mit setTeam(). */
  teams?: ReadonlyMap<PlayerId, number>;
}

/** Sekunden, ab denen ein laufender Countdown jede Sekunde meldet. */
const FINAL_SECONDS = 10;

export class Match {
  phase: MatchPhaseName = 'holeIntro';
  /** Restzeit der aktuellen Phase in s (matchResult: 0). */
  phaseLeft = 0;
  /** Index des aktuellen Lochs in holeOrder; -1 vor dem ersten beginHole(). */
  holeIndex = -1;
  /** Sekunden seit dem Abschlag des aktuellen Lochs. */
  holeTime = 0;
  /** Reihenfolge des Einlochens im aktuellen Loch. */
  finishOrder: PlayerId[] = [];
  lastResults: HoleResultRow[] = [];

  /** Punkte aus den abgeschlossenen Löchern. */
  private readonly totals = new Map<PlayerId, number>();
  private players: PlayerId[] = [];
  private readonly holed = new Map<PlayerId, { strokes: number; time: number }>();
  /** Zeitpunkte der Knockouts jedes Spielers in diesem Loch. */
  private readonly knockouts = new Map<PlayerId, number[]>();
  /** Multi-KOs in diesem Loch und wie viele Knockouts dafür schon verrechnet sind. */
  private readonly multiKos = new Map<PlayerId, { count: number; used: number }>();
  private par = 4;
  private timeLimit = 0;
  private wentOvertime = false;
  private lastWhole = 0;
  /** Das Ergebnis ist vorbei, das nächste Loch aber noch nicht geladen. */
  private waitingForNextHole = false;

  private readonly teamOf = new Map<PlayerId, number>();
  private readonly finishCountdownTime: number;
  private readonly overtimeTime: number;

  constructor(
    private readonly bal: Balancing,
    /** Loch-Ids in Spielreihenfolge (ein Kurs kann mehrmals hintereinander vorkommen). */
    readonly holeOrder: readonly string[],
    options: MatchOptions = {},
  ) {
    this.finishCountdownTime = options.finishCountdown ?? bal.match.finishCountdown;
    this.overtimeTime = options.overtime ?? bal.match.overtime;
    for (const [id, team] of options.teams ?? []) this.teamOf.set(id, team);
  }

  /** Wird im Modus Teams gespielt? */
  get teamMode(): boolean {
    return this.teamOf.size > 0;
  }

  teamOfPlayer(id: PlayerId): number | null {
    return this.teamOf.get(id) ?? null;
  }

  /** Nachzügler im Modus Teams einem Team zuordnen. */
  setTeam(id: PlayerId, team: number): void {
    if (this.teamMode) this.teamOf.set(id, team);
  }

  get holeId(): string {
    return this.holeOrder[this.holeIndex];
  }

  get nextHoleId(): string | undefined {
    return this.holeOrder[this.holeIndex + 1];
  }

  get isLastHole(): boolean {
    return this.holeIndex >= this.holeOrder.length - 1;
  }

  /** Dürfen die Spieler gerade laufen und schlagen? */
  get active(): boolean {
    return this.phase === 'playing' || this.phase === 'finishCountdown' || this.phase === 'overtime';
  }

  /** Nächstes Loch beginnen. Neue Spieler (Nachzügler) starten mit 0 Punkten. */
  beginHole(par: number, timeLimit: number, playerIds: readonly PlayerId[]): void {
    this.holeIndex++;
    this.par = par;
    this.timeLimit = timeLimit;
    this.players = [...playerIds];
    for (const id of playerIds) if (!this.totals.has(id)) this.totals.set(id, 0);
    this.holed.clear();
    this.knockouts.clear();
    this.multiKos.clear();
    this.finishOrder = [];
    this.wentOvertime = false;
    this.waitingForNextHole = false;
    this.holeTime = 0;
    this.phase = 'holeIntro';
    this.phaseLeft = this.bal.match.introCountdown;
    this.lastWhole = 0;
  }

  /** Zeit weiterdrehen. Liefert, was in diesem Schritt passiert ist. */
  update(dt: number): MatchEvent[] {
    const events: MatchEvent[] = [];
    switch (this.phase) {
      case 'holeIntro':
        this.phaseLeft -= dt;
        this.tick(events, Infinity);
        if (this.phaseLeft <= 0) {
          this.phase = 'playing';
          this.phaseLeft = this.timeLimit;
          this.holeTime = 0;
          this.lastWhole = 0;
          events.push({ type: 'go' });
        }
        break;
      case 'playing':
        this.holeTime += dt;
        this.phaseLeft -= dt;
        if (this.phaseLeft <= 0) {
          this.phase = 'overtime';
          this.phaseLeft = this.overtimeTime;
          this.wentOvertime = true;
          this.lastWhole = 0;
          events.push({ type: 'overtime' });
        }
        break;
      case 'finishCountdown':
      case 'overtime':
        this.holeTime += dt;
        this.phaseLeft -= dt;
        this.tick(events, FINAL_SECONDS);
        if (this.phaseLeft <= 0) this.endHole(events);
        break;
      case 'holeResult':
        this.phaseLeft -= dt;
        if (this.phaseLeft <= 0) this.leaveResult(events);
        break;
      case 'matchResult':
        break;
    }
    return events;
  }

  /** Jede volle Sekunde einmal melden (nur, solange höchstens `below` Sekunden übrig sind). */
  private tick(events: MatchEvent[], below: number): void {
    const whole = Math.ceil(this.phaseLeft);
    if (whole > 0 && whole !== this.lastWhole && whole <= below) events.push({ type: 'tick', left: whole });
    this.lastWhole = whole;
  }

  /** Ein Spieler hat eingelocht. Der Erste löst die Schlussphase aus; haben alle eingelocht, endet das Loch. */
  playerHoled(id: PlayerId, strokes: number): MatchEvent[] {
    const events: MatchEvent[] = [];
    if (!this.active || this.holed.has(id) || !this.players.includes(id)) return events;
    this.holed.set(id, { strokes, time: this.holeTime });
    this.finishOrder.push(id);
    if (this.allHoled) {
      this.endHole(events);
    } else if (this.phase === 'playing') {
      this.phase = 'finishCountdown';
      this.phaseLeft = this.finishCountdownTime;
      this.lastWhole = 0;
      events.push({ type: 'finishCountdown', by: id });
    }
    return events;
  }

  /**
   * Ein Spieler hat einen anderen gestunnt. Jeder Knockout zählt; drei innerhalb des Zeitfensters
   * (balancing.scoring) geben zusätzlich einen Multi-KO. Liefert true, wenn dieser Knockout den Multi-KO auslöst.
   */
  addKnockout(attacker: PlayerId): boolean {
    if (!this.active || !this.players.includes(attacker)) return false;
    const s = this.bal.scoring;
    const times = this.knockouts.get(attacker) ?? [];
    times.push(this.holeTime);
    this.knockouts.set(attacker, times);
    const multi = this.multiKos.get(attacker) ?? { count: 0, used: 0 };
    // Die letzten drei noch nicht verrechneten Knockouts liegen im Zeitfenster?
    const fresh = times.length - multi.used;
    if (fresh >= s.multiKoCount && times[times.length - 1] - times[times.length - s.multiKoCount] <= s.multiKoWindow) {
      multi.count++;
      multi.used = times.length;
      this.multiKos.set(attacker, multi);
      return true;
    }
    return false;
  }

  /** Spieler hat den Raum verlassen: Er fällt aus der Wertung. */
  removePlayer(id: PlayerId): MatchEvent[] {
    const events: MatchEvent[] = [];
    this.players = this.players.filter((p) => p !== id);
    this.totals.delete(id);
    this.holed.delete(id);
    this.knockouts.delete(id);
    this.multiKos.delete(id);
    this.finishOrder = this.finishOrder.filter((p) => p !== id);
    if (this.active && this.players.length > 0 && this.allHoled) this.endHole(events);
    return events;
  }

  /** VIP will nicht warten: Ergebnis sofort verlassen. */
  skipResult(): MatchEvent[] {
    const events: MatchEvent[] = [];
    if (this.phase === 'holeResult') this.leaveResult(events);
    return events;
  }

  private get allHoled(): boolean {
    return this.players.length > 0 && this.players.every((id) => this.holed.has(id));
  }

  private linesFor(id: PlayerId, final: boolean): ScoreLine[] {
    const done = this.holed.get(id);
    const knockouts = this.knockouts.get(id)?.length ?? 0;
    const multiKos = this.multiKos.get(id)?.count ?? 0;
    // Noch unterwegs: Sicher sind bisher nur die Punkte für Knockouts.
    if (!done && !final) return knockoutLines(knockouts, multiKos, this.bal.scoring);
    const place = done ? this.finishOrder.indexOf(id) + 1 : null;
    return scoreLines({ playerId: id, place, strokes: done?.strokes ?? 0, knockouts, multiKos }, this.par, this.bal.scoring, this.wentOvertime);
  }

  private endHole(events: MatchEvent[]): void {
    const rows: HoleResultRow[] = this.players.map((id) => {
      const done = this.holed.get(id);
      const lines = this.linesFor(id, true);
      const holePoints = sumPoints(lines);
      const totalPoints = (this.totals.get(id) ?? 0) + holePoints;
      this.totals.set(id, totalPoints);
      return {
        playerId: id,
        place: done ? this.finishOrder.indexOf(id) + 1 : null,
        strokes: done?.strokes ?? 0,
        time: done ? done.time : null,
        lines,
        holePoints,
        totalPoints,
      };
    });
    // Eingelochte in ihrer Reihenfolge, danach der Rest.
    rows.sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity));
    this.lastResults = rows;
    this.holed.clear(); // die Punkte stehen jetzt in totals
    this.knockouts.clear();
    this.multiKos.clear();
    this.phase = 'holeResult';
    this.phaseLeft = this.bal.match.resultDuration;
    events.push({ type: 'holeEnd', rows });
  }

  private leaveResult(events: MatchEvent[]): void {
    if (this.waitingForNextHole) return;
    if (this.isLastHole) {
      this.phase = 'matchResult';
      this.phaseLeft = 0;
      events.push({ type: 'matchEnd' });
    } else {
      this.phaseLeft = 0;
      this.waitingForNextHole = true;
      events.push({ type: 'nextHole' });
    }
  }

  /** Punktestand eines Spielers: abgeschlossene Löcher plus das, was er im laufenden Loch schon sicher hat. */
  total(id: PlayerId): number {
    return (this.totals.get(id) ?? 0) + sumPoints(this.linesFor(id, false));
  }

  /**
   * Was der Spieler mit dem Einlochen in diesem Loch verdient hat (für die Anzeige in seiner Kachel).
   * Gilt auch für den Letzten, dessen Einlochen das Loch beendet. Leer, wenn er (noch) nicht eingelocht hat.
   */
  holeLines(id: PlayerId): ScoreLine[] {
    if (this.active) return this.holed.has(id) ? this.linesFor(id, false) : [];
    const row = this.lastResults.find((r) => r.playerId === id);
    return row && row.place !== null ? row.lines : [];
  }

  /** Rangfolge nach Punkten (bei Gleichstand in Beitritts-Reihenfolge). */
  standings(): Standing[] {
    return this.players.map((id) => ({ id, total: this.total(id) })).sort((a, b) => b.total - a.total);
  }

  /**
   * Modus Teams: Jeder Punkt eines Spielers zählt fürs Team. Teams ohne Spieler fehlen.
   * Sortiert nach Punkten (bei Gleichstand nach Team-Nummer).
   */
  teamStandings(): TeamStanding[] {
    const byTeam = new Map<number, TeamStanding>();
    for (const id of this.players) {
      const team = this.teamOf.get(id);
      if (team === undefined) continue;
      const entry = byTeam.get(team) ?? { team, total: 0, members: [] };
      entry.total += this.total(id);
      entry.members.push(id);
      byTeam.set(team, entry);
    }
    return [...byTeam.values()].sort((a, b) => b.total - a.total || a.team - b.team);
  }

  /** Modus Teams: Siegerteam(s). */
  winnerTeams(): number[] {
    const teams = this.teamStandings();
    return teams.filter((t) => t.total === teams[0]?.total).map((t) => t.team);
  }

  /** Sieger: alle mit dem höchsten Punktestand – im Modus Teams alle Spieler der Siegerteams. */
  winners(): PlayerId[] {
    if (this.teamMode) {
      const teams = this.winnerTeams();
      return this.players.filter((id) => teams.includes(this.teamOf.get(id) ?? -1));
    }
    const standings = this.standings();
    return standings.filter((s) => s.total === standings[0].total).map((s) => s.id);
  }
}

/** Loch-Reihenfolge eines Matches: Der Kurs wird so oft wiederholt, bis die gewünschte Zahl erreicht ist. */
export function holeOrderFor(courseHoles: readonly string[], count: number): string[] {
  const order: string[] = [];
  for (let i = 0; i < count; i++) order.push(courseHoles[i % courseHoles.length]);
  return order;
}
