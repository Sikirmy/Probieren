// Relay-Logik: Räume, Beitritt, Reconnect und Weiterleitung – unabhängig vom Transport.
// Der Server versteht nur Nachrichten der Relay-Ebene ("relay.*"). Alles andere reicht er
// ungelesen zwischen Handy und Display durch. Hier gibt es keine Spiellogik.

import { randomUUID } from 'node:crypto';
import {
  HOST_RECONNECT_GRACE_MS,
  MAX_PLAYERS,
  MAX_SPECTATORS,
  MAX_VIEWERS,
  PROTOCOL_VERSION,
  RECONNECT_GRACE_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from '@krawall/shared';
import type { IceServer, RelayErrorCode, ServerToController, ServerToDisplay, ServerToViewer } from '@krawall/shared';
import type { Guard } from './guard';

/** Was die Relay-Logik von einer Verbindung braucht (WebSocket oder Test-Attrappe). */
export interface RelaySocket {
  send(data: string): void;
  close(): void;
}

export interface RelayOptions {
  /** IPv4-Adressen im lokalen Netz, für den Beitritts-Link des Displays. */
  lanAddresses?: () => string[];
  graceMs?: number;
  hostGraceMs?: number;
  maxRooms?: number;
  /** Zufallsquelle für Raum-Codes (Tests). */
  random?: () => number;
  /** Bremse gegen das Durchprobieren von Raum-Codes (online). */
  guard?: Guard;
  /** STUN/TURN-Server für WebRTC, bei jedem Beitritt neu (TURN-Zugänge laufen ab). */
  iceServers?: () => IceServer[];
}

interface Member {
  id: string;
  token: string;
  role: 'player' | 'spectator' | 'viewer';
  /** null = getrennt, Reconnect-Fenster läuft. */
  conn: RelayConnection | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

interface Room {
  code: string;
  hostToken: string;
  host: RelayConnection | null;
  hostTimer: ReturnType<typeof setTimeout> | null;
  members: Map<string, Member>;
  /** Läuft ein Match, kommen Neue nur noch als Zuschauer herein. */
  locked: boolean;
}

/** Grösste Nachricht eines Handys bzw. des Displays (das Display schickt u. a. die Minikarte). */
const MAX_MEMBER_MESSAGE = 8 * 1024;
const MAX_HOST_MESSAGE = 512 * 1024;
/** Mehr Nachrichten pro Sekunde von einem Handy werden verworfen (normal sind rund 35). */
const MAX_MEMBER_RATE = 240;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class Relay {
  readonly rooms = new Map<string, Room>();
  private readonly graceMs: number;
  private readonly hostGraceMs: number;
  private readonly maxRooms: number;
  private readonly random: () => number;
  private readonly lanAddresses: () => string[];
  private readonly guard: Guard | null;
  private readonly iceServers: () => IceServer[];

  constructor(options: RelayOptions = {}) {
    this.graceMs = options.graceMs ?? RECONNECT_GRACE_MS;
    this.hostGraceMs = options.hostGraceMs ?? HOST_RECONNECT_GRACE_MS;
    this.maxRooms = options.maxRooms ?? 1000;
    this.random = options.random ?? Math.random;
    this.lanAddresses = options.lanAddresses ?? (() => []);
    this.guard = options.guard ?? null;
    this.iceServers = options.iceServers ?? (() => []);
  }

  /**
   * Neue Verbindung anmelden. Der Aufrufer reicht Nachrichten und das Schliessen weiter.
   * `address` ist die Adresse des Gegenübers (für die Bremse gegen falsche Raum-Codes).
   */
  connect(socket: RelaySocket, address = 'lokal'): RelayConnection {
    return new RelayConnection(this, socket, address);
  }

  get stats(): { rooms: number; clients: number } {
    let clients = 0;
    for (const room of this.rooms.values()) {
      for (const member of room.members.values()) if (member.conn) clients++;
    }
    return { rooms: this.rooms.size, clients };
  }

  // ── Display ──

  /** @internal */
  createRoom(conn: RelayConnection, wanted: unknown, hostToken: unknown): Room | null {
    // Ein neu geladenes Display holt sich seinen Raum mit Code + Token zurück.
    const existing = typeof wanted === 'string' ? this.rooms.get(wanted.toUpperCase()) : undefined;
    if (existing && existing.hostToken === hostToken) {
      if (existing.hostTimer) clearTimeout(existing.hostTimer);
      existing.hostTimer = null;
      const previous = existing.host;
      existing.host = conn;
      previous?.detach();
      this.announceRoom(existing);
      return existing;
    }

    if (this.rooms.size >= this.maxRooms) {
      conn.fail('SERVER_BUSY', 'Zu viele offene Räume. Bitte später noch einmal versuchen.');
      return null;
    }
    let code: string;
    do {
      code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[Math.floor(this.random() * ROOM_CODE_ALPHABET.length)];
      }
    } while (this.rooms.has(code));

    const room: Room = { code, hostToken: randomUUID(), host: conn, hostTimer: null, members: new Map(), locked: false };
    this.rooms.set(code, room);
    this.announceRoom(room);
    return room;
  }

  private announceRoom(room: Room): void {
    this.toHost(room, { t: 'relay.created', room: room.code, hostToken: room.hostToken, lanAddresses: this.lanAddresses(), ice: this.iceServers() });
    // Bereits verbundene Handys dem (neuen) Display melden; sie stellen sich daraufhin erneut vor.
    for (const member of room.members.values()) {
      if (!member.conn) continue;
      this.toHost(room, { t: 'relay.clientJoined', id: member.id, role: member.role, reconnected: false });
      member.conn.sendMessage({ t: 'relay.host', connected: true });
    }
  }

  /** @internal */
  hostClosed(room: Room): void {
    room.host = null;
    for (const member of room.members.values()) member.conn?.sendMessage({ t: 'relay.host', connected: false });
    room.hostTimer = setTimeout(() => this.closeRoom(room), this.hostGraceMs);
    room.hostTimer.unref?.();
  }

  private closeRoom(room: Room): void {
    this.rooms.delete(room.code);
    if (room.hostTimer) clearTimeout(room.hostTimer);
    for (const member of room.members.values()) {
      if (member.graceTimer) clearTimeout(member.graceTimer);
      if (member.conn) {
        member.conn.sendMessage({ t: 'relay.closed', reason: 'hostLeft' });
        member.conn.detach();
      }
    }
    room.members.clear();
  }

  /** @internal */
  toHost(room: Room, message: ServerToDisplay): void {
    room.host?.sendRaw(JSON.stringify(message));
  }

  // ── Handys ──

  /** @internal */
  joinRoom(conn: RelayConnection, code: unknown, wantedRole: unknown, token: unknown): { room: Room; member: Member } | null {
    if (this.guard && !this.guard.mayJoin(conn.address)) {
      conn.fail('TOO_MANY_TRIES', 'Zu viele falsche Raum-Codes. Bitte in ein paar Minuten noch einmal versuchen.');
      return null;
    }
    const room = typeof code === 'string' ? this.rooms.get(code.trim().toUpperCase()) : undefined;
    if (!room) {
      this.guard?.miss(conn.address);
      conn.fail('ROOM_NOT_FOUND', 'Diesen Raum gibt es nicht. Stimmt der Code?');
      return null;
    }

    // Bekannter Token: Der Spieler kehrt in seinen Platz zurück.
    if (typeof token === 'string') {
      for (const member of room.members.values()) {
        if (member.token !== token) continue;
        if (member.graceTimer) clearTimeout(member.graceTimer);
        member.graceTimer = null;
        const previous = member.conn;
        member.conn = conn;
        previous?.detach();
        this.welcome(room, member, true);
        return { room, member };
      }
    }

    // Fernsicht: eigene Rolle mit eigener Grenze, unabhängig von Match und Spielerplätzen.
    let role: Member['role'];
    if (wantedRole === 'viewer') {
      if (this.countRole(room, 'viewer') >= MAX_VIEWERS) {
        conn.fail('VIEWERS_FULL', `Es schauen schon ${MAX_VIEWERS} Bildschirme zu – mehr schafft das Display nicht.`);
        return null;
      }
      role = 'viewer';
    } else {
      // Läuft ein Match oder sind alle Spielerplätze belegt, kommt man als Zuschauer herein;
      // das Display holt Zuschauer in der nächsten Lobby auf freie Plätze nach (relay.role).
      role = wantedRole === 'spectator' ? 'spectator' : 'player';
    }
    if (role === 'player' && (room.locked || this.countRole(room, 'player') >= MAX_PLAYERS)) role = 'spectator';
    if (role === 'spectator' && this.countRole(room, 'spectator') >= MAX_SPECTATORS) {
      conn.fail(
        wantedRole === 'spectator' ? 'SPECTATORS_FULL' : 'ROOM_FULL',
        `Der Raum ist voll (${MAX_PLAYERS} Spieler, ${MAX_SPECTATORS} Zuschauer).`,
      );
      return null;
    }

    let id: string;
    do {
      id = `p${Math.floor(this.random() * 36 ** 6)
        .toString(36)
        .padStart(6, '0')}`;
    } while (room.members.has(id));
    const member: Member = { id, token: randomUUID(), role, conn, graceTimer: null };
    room.members.set(id, member);
    this.welcome(room, member, false);
    return { room, member };
  }

  private countRole(room: Room, role: Member['role']): number {
    let count = 0;
    for (const member of room.members.values()) if (member.role === role) count++;
    return count;
  }

  /** @internal Rollenwechsel durch das Display; nie mehr als 8 Spieler. */
  setRole(room: Room, id: unknown, role: unknown): void {
    const member = typeof id === 'string' ? room.members.get(id) : undefined;
    if (!member || member.role === 'viewer' || (role !== 'player' && role !== 'spectator') || member.role === role) return;
    if (this.countRole(room, role) >= (role === 'player' ? MAX_PLAYERS : MAX_SPECTATORS)) return;
    member.role = role;
  }

  private welcome(room: Room, member: Member, reconnected: boolean): void {
    member.conn?.sendMessage({ t: 'relay.joined', id: member.id, token: member.token, role: member.role, room: room.code, ice: this.iceServers() });
    if (!room.host) member.conn?.sendMessage({ t: 'relay.host', connected: false });
    this.toHost(room, { t: 'relay.clientJoined', id: member.id, role: member.role, reconnected });
  }

  /** @internal Verbindung weg: Platz für das Reconnect-Fenster freihalten. */
  memberClosed(room: Room, member: Member): void {
    member.conn = null;
    this.toHost(room, { t: 'relay.clientLeft', id: member.id, reason: 'disconnect' });
    member.graceTimer = setTimeout(() => this.removeMember(room, member, 'expired'), this.graceMs);
    member.graceTimer.unref?.();
  }

  /** @internal */
  removeMember(room: Room, member: Member, reason: 'expired' | 'leave' | 'kicked'): void {
    if (room.members.get(member.id) !== member) return;
    room.members.delete(member.id);
    if (member.graceTimer) clearTimeout(member.graceTimer);
    member.graceTimer = null;
    member.conn?.detach();
    member.conn = null;
    this.toHost(room, { t: 'relay.clientLeft', id: member.id, reason });
  }
}

/** Eine Verbindung: zuerst unbekannt, nach der ersten Nachricht Display (Host) oder Handy (Mitglied). */
export class RelayConnection {
  private room: Room | null = null;
  private member: Member | null = null;
  private isHost = false;
  private closed = false;
  private windowStart = 0;
  private windowCount = 0;

  constructor(
    private readonly relay: Relay,
    private readonly socket: RelaySocket,
    /** @internal Adresse des Gegenübers. */
    readonly address: string,
  ) {}

  /** @internal */
  sendRaw(data: string): void {
    if (this.closed) return;
    try {
      this.socket.send(data);
    } catch {
      // Verbindung bricht gerade ab; onClose räumt auf.
    }
  }

  /** @internal */
  sendMessage(message: ServerToController | ServerToDisplay | ServerToViewer): void {
    this.sendRaw(JSON.stringify(message));
  }

  /** @internal Fehler melden und Verbindung beenden. */
  fail(code: RelayErrorCode, message: string): void {
    this.sendMessage({ t: 'relay.error', code, message });
    this.detach();
  }

  /** @internal Verbindung von Raum und Platz lösen und schliessen (ersetzt, entfernt, Fehler). */
  detach(): void {
    if (this.closed) return;
    this.closed = true;
    this.room = null;
    this.member = null;
    try {
      this.socket.close();
    } catch {
      // schon zu
    }
  }

  /** Vom Transport aufzurufen, wenn die Verbindung endet. */
  onClose(): void {
    if (this.closed) return;
    this.closed = true;
    const room = this.room;
    if (!room) return;
    if (this.isHost) {
      if (room.host === this) this.relay.hostClosed(room);
    } else if (this.member && this.member.conn === this) {
      this.relay.memberClosed(room, this.member);
    }
  }

  /** Vom Transport aufzurufen für jede Text-Nachricht. */
  onMessage(raw: string): void {
    if (this.closed) return;
    if (raw.length > (this.isHost ? MAX_HOST_MESSAGE : MAX_MEMBER_MESSAGE)) {
      // Vor der Anmeldung gilt das kleine Limit; relay.create ist winzig.
      this.fail('BAD_MESSAGE', 'Nachricht zu gross.');
      return;
    }
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      this.fail('BAD_MESSAGE', 'Kein gültiges JSON.');
      return;
    }
    if (!isObject(msg) || typeof msg.t !== 'string') {
      this.fail('BAD_MESSAGE', 'Feld "t" fehlt.');
      return;
    }

    if (!this.room) this.handleFirst(msg);
    else if (this.isHost) this.handleHost(this.room, msg);
    else if (this.member) this.handleMember(this.room, this.member, msg);
  }

  private handleFirst(msg: Record<string, unknown>): void {
    if (msg.t !== 'relay.create' && msg.t !== 'relay.join') {
      this.fail('BAD_MESSAGE', 'Zuerst relay.create oder relay.join senden.');
      return;
    }
    if (msg.v !== PROTOCOL_VERSION) {
      this.fail('BAD_VERSION', 'Display und Handy passen nicht zum Server. Bitte die Seite neu laden.');
      return;
    }
    if (msg.t === 'relay.create') {
      this.isHost = true;
      this.room = this.relay.createRoom(this, msg.room, msg.hostToken);
    } else {
      const joined = this.relay.joinRoom(this, msg.room, msg.role, msg.token);
      if (joined) {
        this.room = joined.room;
        this.member = joined.member;
      }
    }
  }

  private handleHost(room: Room, msg: Record<string, unknown>): void {
    switch (msg.t) {
      case 'relay.to': {
        if (!isObject(msg.m) || typeof msg.to !== 'string') return;
        const payload = JSON.stringify(msg.m);
        if (msg.to === '*' || msg.to === 'players' || msg.to === 'spectators' || msg.to === 'viewers') {
          for (const member of room.members.values()) {
            // '*' meint alle Handys; die Fernsicht bekommt nur, was ausdrücklich an 'viewers' geht.
            const hit =
              msg.to === '*' ? member.role !== 'viewer' : member.role === (msg.to === 'players' ? 'player' : msg.to === 'spectators' ? 'spectator' : 'viewer');
            if (hit) member.conn?.sendRaw(payload);
          }
        } else {
          room.members.get(msg.to)?.conn?.sendRaw(payload);
        }
        return;
      }
      case 'relay.kick': {
        const member = typeof msg.id === 'string' ? room.members.get(msg.id) : undefined;
        if (!member) return;
        member.conn?.sendMessage({
          t: 'relay.closed',
          reason: 'kicked',
          message: typeof msg.reason === 'string' ? msg.reason.slice(0, 200) : undefined,
        });
        this.relay.removeMember(room, member, 'kicked');
        return;
      }
      case 'relay.lock':
        room.locked = msg.locked === true;
        return;
      case 'relay.role':
        this.relay.setRole(room, msg.id, msg.role);
        return;
      case 'relay.signal': {
        if (typeof msg.to !== 'string' || !isObject(msg.data)) return;
        room.members.get(msg.to)?.conn?.sendRaw(JSON.stringify({ t: 'relay.signal', data: msg.data }));
        return;
      }
      default:
        return; // Unbekanntes vom Display ignorieren
    }
  }

  private handleMember(room: Room, member: Member, msg: Record<string, unknown>): void {
    // Einfache Drossel gegen Überfluten.
    const now = Date.now();
    if (now - this.windowStart >= 1000) {
      this.windowStart = now;
      this.windowCount = 0;
    }
    if (++this.windowCount > MAX_MEMBER_RATE) return;

    const t = msg.t as string;
    if (t === 'relay.leave') {
      this.relay.removeMember(room, member, 'leave');
      return;
    }
    if (t === 'relay.signal') {
      if (isObject(msg.data)) room.host?.sendRaw(JSON.stringify({ t: 'relay.signal', from: member.id, data: msg.data }));
      return;
    }
    if (t.startsWith('relay.')) return; // andere Relay-Nachrichten stehen einem Handy nicht zu

    // Spiel-Nachricht: unverändert ans Display, mit Absender.
    room.host?.sendRaw(JSON.stringify({ t: 'relay.from', from: member.id, m: msg }));
  }
}
