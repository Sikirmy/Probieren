// Wer im Raum ist: Spieler und Zuschauer, ihre Profile, Bereit-Status, Verbindung und der VIP.
// Reine Logik ohne Grafik und Netz – das Display ist die Quelle, die Handys bekommen Kopien (LobbyState).

import { CHARACTERS, DEFAULT_SETTINGS, GAME_MODES, HOLE_COUNTS, ITEMS_BY_ID, ITEM_RESPAWNS, MAX_PLAYERS, PLAYER_COLORS, TIME_SCALES, cleanCosmetics, isCourseChoice } from '@krawall/shared';
import type { Cosmetics, LobbyState, MatchSettings, PlayerId, PlayerProfile } from '@krawall/shared';

/** phone = Handy · keyboard = Tastatur am Display (Dev-Hilfe) · gamepad = Controller am Display · bot = vom Display gesteuerter Mitspieler. */
export type SeatKind = 'phone' | 'keyboard' | 'gamepad' | 'bot';

export interface Seat {
  id: PlayerId;
  kind: SeatKind;
  role: 'player' | 'spectator';
  name: string;
  /** Index in PLAYER_COLORS; unter Spielern eindeutig. */
  color: number;
  /** Index in CHARACTERS. */
  character: number;
  ready: boolean;
  connected: boolean;
  /** Zeitpunkt des Verbindungsverlusts (ms) oder null. */
  lostAt: number | null;
  /** Laufende Nummer des Beitritts; die Plätze sind danach sortiert. */
  order: number;
  /** Team (0..3); zählt nur im Modus Teams. */
  team: number;
  cosmetics: Cosmetics;
}

/** So lange darf das Handy des VIP weg sein, bevor ein anderer Spieler die Lobby übernimmt. */
export const VIP_GRACE_MS = 10_000;

/** Name vom Handy: Steuerzeichen raus, kürzen. Wird überall nur als Text eingesetzt. */
export function cleanName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14) : '';
  return name || 'Spieler';
}

function colorIndex(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < PLAYER_COLORS.length ? raw : 0;
}

function characterIndex(raw: unknown): number {
  return Math.max(0, CHARACTERS.findIndex((c) => c.id === raw));
}

export class Roster {
  /** In Beitritts-Reihenfolge. */
  readonly seats: Seat[] = [];
  vipId: PlayerId | null = null;
  /**
   * VIP vor dem Neuladen des Displays: Meldet sich dieses Handy wieder an, bekommt es das Amt zurück,
   * auch wenn sich ein anderes schneller gemeldet hat.
   */
  formerVip: PlayerId | null = null;
  settings: MatchSettings = { ...DEFAULT_SETTINGS };
  private nextOrder = 1;

  /** Nummer für die Beitritts-Reihenfolge ziehen (sobald das Relay ein Handy meldet). */
  ticket(): number {
    return this.nextOrder++;
  }

  get(id: PlayerId): Seat | undefined {
    return this.seats.find((s) => s.id === id);
  }

  get players(): Seat[] {
    return this.seats.filter((s) => s.role === 'player');
  }

  get spectators(): Seat[] {
    return this.seats.filter((s) => s.role === 'spectator');
  }

  get bots(): Seat[] {
    return this.seats.filter((s) => s.kind === 'bot');
  }

  get hasFreeSeat(): boolean {
    return this.players.length < MAX_PLAYERS;
  }

  /**
   * Neuen Platz anlegen. Wer Spieler sein will, aber keinen freien Platz findet, wird Zuschauer.
   * Ist die Wunschfarbe vergeben, gibt es die nächste freie.
   */
  add(
    id: PlayerId,
    kind: SeatKind,
    role: 'player' | 'spectator',
    profile: Partial<PlayerProfile> | undefined,
    now: number,
    order = this.ticket(),
  ): Seat {
    const existing = this.get(id);
    if (existing) return existing;
    const asPlayer = role === 'player' && this.hasFreeSeat;
    const seat: Seat = {
      id,
      kind,
      role: asPlayer ? 'player' : 'spectator',
      name: cleanName(profile?.name),
      color: colorIndex(profile?.color),
      character: characterIndex(profile?.character),
      ready: kind !== 'phone',
      connected: true,
      lostAt: null,
      order,
      team: 0,
      cosmetics: cleanCosmetics(profile?.cosmetics),
    };
    if (asPlayer) seat.color = this.freeColor(seat.color, id);
    seat.team = this.smallestTeam(id);
    // Nach Beitritts-Nummer einsortieren: Stellen sich Handys nach dem Neuladen des Displays in
    // anderer Reihenfolge vor, behalten trotzdem alle ihren Platz in der Reihe.
    const index = this.seats.findIndex((s) => s.order > order);
    if (index < 0) this.seats.push(seat);
    else this.seats.splice(index, 0, seat);
    this.countBots();
    if (id === this.formerVip && kind === 'phone' && seat.role === 'player') {
      this.vipId = id;
      this.formerVip = null;
    }
    this.updateVip(now);
    return seat;
  }

  remove(id: PlayerId, now: number): Seat | undefined {
    const index = this.seats.findIndex((s) => s.id === id);
    if (index < 0) return undefined;
    const [seat] = this.seats.splice(index, 1);
    this.updateVip(now);
    this.countBots();
    return seat;
  }

  /** Alle Handys vergessen (Server neu gestartet: Sie können nicht in diesen Raum zurückkehren). */
  removePhones(now: number): Seat[] {
    const gone = this.seats.filter((s) => s.kind === 'phone');
    for (const seat of gone) this.seats.splice(this.seats.indexOf(seat), 1);
    this.updateVip(now);
    return gone;
  }

  /** Die Zahl der Bots steht auch in den Einstellungen, damit die Handys sie anzeigen können. */
  private countBots(): void {
    const bots = this.bots.length;
    if (bots !== this.settings.bots) this.settings = { ...this.settings, bots };
  }

  /** Die Farbe, falls unter den Spielern noch frei – sonst die nächste freie. */
  freeColor(wanted: number, exceptId: PlayerId): number {
    const taken = new Set(this.players.filter((s) => s.id !== exceptId).map((s) => s.color));
    for (let i = 0; i < PLAYER_COLORS.length; i++) {
      const candidate = (wanted + i) % PLAYER_COLORS.length;
      if (!taken.has(candidate)) return candidate;
    }
    return wanted;
  }

  /**
   * Profil-Änderung vom Handy. Eine vergebene Farbe wird abgelehnt (die bisherige bleibt).
   * `appearance: false` (Runde läuft): Farbe und Charakter bleiben, wie sie sind.
   */
  setProfile(id: PlayerId, profile: Partial<PlayerProfile> | undefined, appearance: boolean): boolean {
    const seat = this.get(id);
    if (!seat || !profile) return false;
    const before = `${seat.name}|${seat.color}|${seat.character}|${JSON.stringify(seat.cosmetics)}`;
    if (profile.name !== undefined) seat.name = cleanName(profile.name);
    if (appearance && profile.cosmetics !== undefined) seat.cosmetics = cleanCosmetics(profile.cosmetics);
    if (appearance) {
      if (profile.character !== undefined) seat.character = characterIndex(profile.character);
      if (profile.color !== undefined) {
        const wanted = colorIndex(profile.color);
        if (seat.role !== 'player' || this.freeColor(wanted, id) === wanted) seat.color = wanted;
      }
    }
    return before !== `${seat.name}|${seat.color}|${seat.character}|${JSON.stringify(seat.cosmetics)}`;
  }

  /** Team mit den wenigsten Spielern (bei Gleichstand das erste). */
  smallestTeam(exceptId: PlayerId | null = null): number {
    const count = this.settings.teamCount;
    const sizes = new Array<number>(count).fill(0);
    for (const s of this.players) if (s.id !== exceptId && s.team < count) sizes[s.team]++;
    return sizes.indexOf(Math.min(...sizes));
  }

  /** Spieler wählt ein Team (nur in der Lobby, nur im Modus Teams). */
  setTeam(id: PlayerId, team: unknown): boolean {
    const seat = this.get(id);
    if (!seat || this.settings.mode !== 'teams' || typeof team !== 'number' || !Number.isInteger(team)) return false;
    if (team < 0 || team >= this.settings.teamCount || team === seat.team) return false;
    seat.team = team;
    return true;
  }

  /** Nach einer Änderung der Teamzahl: Wer in einem Team ist, das es nicht mehr gibt, wechselt ins kleinste. */
  balanceTeams(): void {
    for (const seat of this.players) if (seat.team >= this.settings.teamCount) seat.team = this.smallestTeam(seat.id);
  }

  /** Teams neu mischen: reihum verteilen, Bots zuletzt (VIP-Knopf "Mischen"). */
  shuffleTeams(random: () => number = Math.random): void {
    const humans = this.players.filter((s) => s.kind !== 'bot');
    const bots = this.players.filter((s) => s.kind === 'bot');
    for (let i = humans.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [humans[i], humans[j]] = [humans[j], humans[i]];
    }
    [...humans, ...bots].forEach((seat, i) => (seat.team = i % this.settings.teamCount));
  }

  setReady(id: PlayerId, ready: boolean): boolean {
    const seat = this.get(id);
    if (!seat || seat.role !== 'player' || seat.ready === ready) return false;
    seat.ready = ready;
    return true;
  }

  /** Nach einer Runde: Alle Handys bestätigen in der Lobby neu. */
  resetReady(): void {
    for (const seat of this.seats) seat.ready = seat.kind !== 'phone';
  }

  setConnected(id: PlayerId, connected: boolean, now: number): boolean {
    const seat = this.get(id);
    if (!seat || seat.connected === connected) return false;
    seat.connected = connected;
    seat.lostAt = connected ? null : now;
    this.updateVip(now);
    return true;
  }

  /** Zuschauer rücken in Beitritts-Reihenfolge auf freie Spielerplätze nach (nur in der Lobby aufrufen). */
  promote(now: number): Seat[] {
    const promoted: Seat[] = [];
    for (const seat of this.seats) {
      if (!this.hasFreeSeat) break;
      if (seat.role !== 'spectator' || !seat.connected) continue;
      seat.role = 'player';
      seat.color = this.freeColor(seat.color, seat.id);
      seat.ready = seat.kind !== 'phone';
      seat.team = this.smallestTeam(seat.id);
      promoted.push(seat);
    }
    if (promoted.length > 0) this.updateVip(now);
    return promoted;
  }

  /**
   * VIP ist der erste Handy-Spieler. Er bleibt es, solange sein Handy da ist; ist es länger als
   * VIP_GRACE_MS weg (oder er verlässt den Raum), übernimmt der nächste verbundene Handy-Spieler.
   * Liefert true, wenn der VIP gewechselt hat.
   */
  updateVip(now: number): boolean {
    const current = this.vipId ? this.get(this.vipId) : undefined;
    const holds =
      current !== undefined &&
      current.kind === 'phone' &&
      current.role === 'player' &&
      (current.connected || (current.lostAt !== null && now - current.lostAt < VIP_GRACE_MS));
    if (holds) return false;
    const next = this.seats.find((s) => s.kind === 'phone' && s.role === 'player' && s.connected);
    // Niemand da, der übernehmen könnte: Der bisherige VIP behält sein Amt, falls er zurückkommt.
    const nextId = next ? next.id : current && current.kind === 'phone' && current.role === 'player' ? current.id : null;
    if (nextId === this.vipId) return false;
    this.vipId = nextId;
    return true;
  }

  isVip(id: PlayerId): boolean {
    return this.vipId !== null && this.vipId === id;
  }

  /** Start möglich: mindestens ein verbundener Spieler, und alle verbundenen Spieler sind bereit. */
  get canStart(): boolean {
    const present = this.players.filter((s) => s.connected);
    return present.length > 0 && present.every((s) => s.ready);
  }

  /** Nur der VIP ändert Einstellungen; es zählen nur bekannte Felder mit gültigem Wert. */
  patchSettings(id: PlayerId, patch: unknown): boolean {
    if (!this.isVip(id) || typeof patch !== 'object' || patch === null) return false;
    const p = patch as Record<string, unknown>;
    const next: MatchSettings = { ...this.settings, items: { ...this.settings.items } };
    const bool = (key: 'shadows' | 'wind' | 'melee' | 'friendlyFire' | 'music') => {
      if (typeof p[key] === 'boolean') next[key] = p[key] as boolean;
    };
    bool('shadows');
    bool('wind');
    bool('melee');
    bool('friendlyFire');
    bool('music');
    if ((HOLE_COUNTS as readonly unknown[]).includes(p.holes)) next.holes = p.holes as MatchSettings['holes'];
    if (GAME_MODES.some((m) => m.id === p.mode)) next.mode = p.mode as MatchSettings['mode'];
    if (p.camera === 'split' || p.camera === 'overview') next.camera = p.camera;
    if (isCourseChoice(p.courseId)) next.courseId = p.courseId;
    if (p.teamCount === 2 || p.teamCount === 3 || p.teamCount === 4) next.teamCount = p.teamCount;
    if ((ITEM_RESPAWNS as readonly unknown[]).includes(p.itemRespawn)) next.itemRespawn = p.itemRespawn as number;
    if ((TIME_SCALES as readonly unknown[]).includes(p.timeScale)) next.timeScale = p.timeScale as number;
    if (typeof p.items === 'object' && p.items !== null) {
      for (const [itemId, on] of Object.entries(p.items as Record<string, unknown>)) {
        if (ITEMS_BY_ID.has(itemId) && typeof on === 'boolean') next.items[itemId] = on;
      }
    }
    if (JSON.stringify(next) === JSON.stringify(this.settings)) return false;
    const teamsChanged = next.teamCount !== this.settings.teamCount || (next.mode === 'teams' && this.settings.mode !== 'teams');
    this.settings = next;
    if (teamsChanged) this.balanceTeams();
    return true;
  }

  lobbyState(): LobbyState {
    return {
      players: this.seats.map((seat) => ({
        id: seat.id,
        profile: {
          name: seat.name,
          color: seat.color,
          character: CHARACTERS[seat.character].id,
          cosmetics: seat.cosmetics,
        },
        role: seat.role,
        ready: seat.ready,
        isVip: this.isVip(seat.id),
        isBot: seat.kind === 'bot',
        connected: seat.connected,
        team: this.settings.mode === 'teams' ? seat.team : null,
      })),
      settings: this.settings,
      vipId: this.vipId,
      canStart: this.canStart,
    };
  }
}
