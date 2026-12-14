import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PLAYERS, MAX_SPECTATORS, PROTOCOL_VERSION } from '@krawall/shared';
import { Relay } from '../src/relay';
import type { RelayConnection } from '../src/relay';

/** Verbindungs-Attrappe: merkt sich alles, was der Server schickt. */
class FakeSocket {
  readonly sent: Record<string, any>[] = [];
  closed = false;
  conn!: RelayConnection;

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }

  close(): void {
    this.closed = true;
  }

  say(message: object): void {
    this.conn.onMessage(JSON.stringify(message));
  }

  /** Verbindung bricht ab (Transport meldet close). */
  drop(): void {
    this.conn.onClose();
  }

  last(t: string): Record<string, any> | undefined {
    return [...this.sent].reverse().find((m) => m.t === t);
  }

  all(t: string): Record<string, any>[] {
    return this.sent.filter((m) => m.t === t);
  }
}

function setup(options = {}) {
  const relay = new Relay({ lanAddresses: () => ['192.168.1.20'], ...options });
  const open = () => {
    const socket = new FakeSocket();
    socket.conn = relay.connect(socket);
    return socket;
  };
  const host = () => {
    const socket = open();
    socket.say({ t: 'relay.create', v: PROTOCOL_VERSION });
    return socket;
  };
  const join = (room: string, extra: object = {}) => {
    const socket = open();
    socket.say({ t: 'relay.join', v: PROTOCOL_VERSION, room, role: 'player', ...extra });
    return socket;
  };
  return { relay, open, host, join };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Raum anlegen', () => {
  it('vergibt einen Code aus 4 Buchstaben und nennt die Adressen im lokalen Netz', () => {
    const { host } = setup();
    const display = host();
    const created = display.last('relay.created')!;
    expect(created.room).toMatch(/^[A-HJ-NP-Z]{4}$/);
    expect(created.hostToken).toBeTruthy();
    expect(created.lanAddresses).toEqual(['192.168.1.20']);
  });

  it('lehnt eine falsche Protokollversion ab', () => {
    const { open } = setup();
    const display = open();
    display.say({ t: 'relay.create', v: PROTOCOL_VERSION + 1 });
    expect(display.last('relay.error')!.code).toBe('BAD_VERSION');
    expect(display.closed).toBe(true);
  });

  it('begrenzt die Zahl der Räume', () => {
    const { host } = setup({ maxRooms: 2 });
    host();
    host();
    expect(host().last('relay.error')!.code).toBe('SERVER_BUSY');
  });

  it('weist Unsinn ab', () => {
    const { open } = setup();
    const a = open();
    a.conn.onMessage('kein json');
    expect(a.last('relay.error')!.code).toBe('BAD_MESSAGE');
    const b = open();
    b.say({ t: 'in', mx: 1 });
    expect(b.last('relay.error')!.code).toBe('BAD_MESSAGE');
    expect(b.closed).toBe(true);
  });
});

describe('Beitreten', () => {
  it('meldet das Handy dem Display und gibt ihm Id und Token', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const phone = join(room.toLowerCase()); // Gross-/Kleinschreibung egal
    const joined = phone.last('relay.joined')!;
    expect(joined).toMatchObject({ role: 'player', room });
    expect(joined.token).toBeTruthy();
    expect(display.last('relay.clientJoined')).toEqual({ t: 'relay.clientJoined', id: joined.id, role: 'player', reconnected: false });
  });

  it('kennt den Raum nicht', () => {
    const { host, join } = setup();
    host();
    const phone = join('QQQQ');
    expect(phone.last('relay.error')!.code).toBe('ROOM_NOT_FOUND');
    expect(phone.closed).toBe(true);
  });

  it(`lässt höchstens ${MAX_PLAYERS} Spieler und ${MAX_SPECTATORS} Zuschauer herein`, () => {
    const { host, join } = setup();
    const room = host().last('relay.created')!.room;
    for (let i = 0; i < MAX_PLAYERS; i++) expect(join(room).last('relay.joined')!.role).toBe('player');
    // Der neunte Spieler schaut zu, statt abgewiesen zu werden.
    expect(join(room).last('relay.joined')!.role).toBe('spectator');
    for (let i = 1; i < MAX_SPECTATORS; i++) {
      expect(join(room, { role: 'spectator' }).last('relay.joined')!.role).toBe('spectator');
    }
    expect(join(room, { role: 'spectator' }).last('relay.error')!.code).toBe('SPECTATORS_FULL');
    expect(join(room).last('relay.error')!.code).toBe('ROOM_FULL');
  });

  it('lässt das Display Zuschauer zu Spielern machen – aber nie mehr als erlaubt', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    display.say({ t: 'relay.lock', locked: true });
    const late = join(room);
    const lateId = late.last('relay.joined')!.id;
    expect(late.last('relay.joined')!.role).toBe('spectator');
    display.say({ t: 'relay.lock', locked: false });
    display.say({ t: 'relay.role', id: lateId, role: 'player' });

    // Gruppen-Nachrichten folgen der neuen Rolle.
    display.say({ t: 'relay.to', to: 'players', m: { t: 'notice', kind: 'info', text: 'an Spieler' } });
    expect(late.last('notice')!.text).toBe('an Spieler');

    // Sieben weitere füllen die Spielerplätze; der nächste Zuschauer kann nicht mehr aufrücken.
    for (let i = 1; i < MAX_PLAYERS; i++) expect(join(room).last('relay.joined')!.role).toBe('player');
    const ninth = join(room);
    expect(ninth.last('relay.joined')!.role).toBe('spectator');
    display.say({ t: 'relay.role', id: ninth.last('relay.joined')!.id, role: 'player' });
    display.say({ t: 'relay.to', to: 'spectators', m: { t: 'notice', kind: 'info', text: 'an Zuschauer' } });
    expect(ninth.last('notice')!.text).toBe('an Zuschauer');
    expect(late.last('notice')!.text).toBe('an Spieler');
  });

  it('macht Neue bei gesperrtem Raum zu Zuschauern', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    display.say({ t: 'relay.lock', locked: true });
    expect(join(room).last('relay.joined')!.role).toBe('spectator');
    display.say({ t: 'relay.lock', locked: false });
    expect(join(room).last('relay.joined')!.role).toBe('player');
  });
});

describe('Weiterleiten', () => {
  it('reicht Spiel-Nachrichten des Handys mit Absender ans Display', () => {
    const { host, join } = setup();
    const display = host();
    const phone = join(display.last('relay.created')!.room);
    const id = phone.last('relay.joined')!.id;
    phone.say({ t: 'in', s: 7, mx: 0.5, my: -1, ay: 0.25, h: 1 });
    expect(display.last('relay.from')).toEqual({ t: 'relay.from', from: id, m: { t: 'in', s: 7, mx: 0.5, my: -1, ay: 0.25, h: 1 } });
  });

  it('stellt Nachrichten des Displays einzeln, gruppenweise oder allen zu', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const a = join(room);
    const b = join(room);
    const watcher = join(room, { role: 'spectator' });
    const idA = a.last('relay.joined')!.id;

    display.say({ t: 'relay.to', to: idA, m: { t: 'fx', k: 'shot' } });
    expect(a.all('fx')).toHaveLength(1);
    expect(b.all('fx')).toHaveLength(0);

    display.say({ t: 'relay.to', to: 'players', m: { t: 'phase', phase: 'playing', left: 0 } });
    expect(a.all('phase')).toHaveLength(1);
    expect(b.all('phase')).toHaveLength(1);
    expect(watcher.all('phase')).toHaveLength(0);

    display.say({ t: 'relay.to', to: 'spectators', m: { t: 'ranking', rows: [] } });
    expect(watcher.all('ranking')).toHaveLength(1);
    expect(a.all('ranking')).toHaveLength(0);

    display.say({ t: 'relay.to', to: '*', m: { t: 'notice', kind: 'info', text: 'hallo' } });
    expect([a, b, watcher].every((s) => s.all('notice').length === 1)).toBe(true);
  });

  it('lässt Handys keine Relay-Befehle des Displays ausführen', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const a = join(room);
    const b = join(room);
    a.say({ t: 'relay.kick', id: b.last('relay.joined')!.id, reason: 'frech' });
    a.say({ t: 'relay.to', to: '*', m: { t: 'notice', kind: 'info', text: 'gefälscht' } });
    expect(b.closed).toBe(false);
    expect(b.all('notice')).toHaveLength(0);
    expect(display.all('relay.from')).toHaveLength(0);
  });

  it('verwirft übergrosse Nachrichten und drosselt Überfluten', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const flooder = join(room);
    for (let i = 0; i < 1000; i++) flooder.say({ t: 'in', s: i, mx: 0, my: 0, ay: 0, h: 0 });
    expect(display.all('relay.from').length).toBeLessThanOrEqual(240);
    const big = join(room);
    big.say({ t: 'emote', id: 'x'.repeat(20_000) });
    expect(big.last('relay.error')!.code).toBe('BAD_MESSAGE');
    expect(big.closed).toBe(true);
  });

  it('vermittelt WebRTC-Signale in beide Richtungen', () => {
    const { host, join } = setup();
    const display = host();
    const phone = join(display.last('relay.created')!.room);
    const id = phone.last('relay.joined')!.id;
    phone.say({ t: 'relay.signal', data: { ice: { candidate: 'a' } } });
    expect(display.last('relay.signal')).toEqual({ t: 'relay.signal', from: id, data: { ice: { candidate: 'a' } } });
    display.say({ t: 'relay.signal', to: id, data: { sdp: { type: 'answer', sdp: 'v=0' } } });
    expect(phone.last('relay.signal')).toEqual({ t: 'relay.signal', data: { sdp: { type: 'answer', sdp: 'v=0' } } });
  });
});

describe('Reconnect', () => {
  it('hält den Platz 60 s frei und gibt ihn mit dem Token zurück', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const phone = join(room);
    const { id, token } = phone.last('relay.joined')!;

    phone.drop();
    expect(display.last('relay.clientLeft')).toEqual({ t: 'relay.clientLeft', id, reason: 'disconnect' });

    vi.advanceTimersByTime(59_000);
    const back = join(room, { token });
    expect(back.last('relay.joined')).toMatchObject({ id, token });
    expect(display.last('relay.clientJoined')).toEqual({ t: 'relay.clientJoined', id, role: 'player', reconnected: true });

    vi.advanceTimersByTime(120_000);
    expect(display.all('relay.clientLeft')).toHaveLength(1); // kein "expired" mehr
    back.say({ t: 'btn', b: 'jump', d: 1 });
    expect(display.last('relay.from')!.from).toBe(id);
  });

  it('gibt den Platz nach 60 s frei', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const phone = join(room);
    const { id, token } = phone.last('relay.joined')!;
    phone.drop();
    vi.advanceTimersByTime(60_001);
    expect(display.last('relay.clientLeft')).toEqual({ t: 'relay.clientLeft', id, reason: 'expired' });
    // Der alte Token gilt nicht mehr: Es entsteht ein neuer Spieler.
    const again = join(room, { token });
    expect(again.last('relay.joined')!.id).not.toBe(id);
  });

  it('ersetzt eine noch offene alte Verbindung desselben Handys', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const first = join(room);
    const { id, token } = first.last('relay.joined')!;
    const second = join(room, { token }); // z. B. Seite neu geladen, alter Socket noch nicht zu
    expect(first.closed).toBe(true);
    first.drop(); // spätes close der alten Verbindung darf nichts auslösen
    expect(display.all('relay.clientLeft')).toHaveLength(0);
    second.say({ t: 'ready', ready: true });
    expect(display.last('relay.from')!.from).toBe(id);
  });

  it('gibt den Platz bei relay.leave sofort frei und bei kick mit Begründung', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const a = join(room);
    const b = join(room);
    a.say({ t: 'relay.leave' });
    expect(display.last('relay.clientLeft')).toMatchObject({ id: a.last('relay.joined')!.id, reason: 'leave' });
    expect(a.closed).toBe(true);
    display.say({ t: 'relay.kick', id: b.last('relay.joined')!.id, reason: 'Platz wird gebraucht' });
    expect(b.last('relay.closed')).toEqual({ t: 'relay.closed', reason: 'kicked', message: 'Platz wird gebraucht' });
    expect(b.closed).toBe(true);
    expect(display.last('relay.clientLeft')).toMatchObject({ id: b.last('relay.joined')!.id, reason: 'kicked' });
  });
});

describe('Display getrennt', () => {
  it('sagt es den Handys und gibt dem neu geladenen Display den Raum zurück', () => {
    const { host, join, open } = setup();
    const display = host();
    const { room, hostToken } = display.last('relay.created')!;
    const phone = join(room);
    const id = phone.last('relay.joined')!.id;

    display.drop();
    expect(phone.last('relay.host')).toEqual({ t: 'relay.host', connected: false });
    phone.say({ t: 'in', s: 1, mx: 0, my: 0, ay: 0, h: 0 }); // geht ins Leere, kein Fehler

    const reloaded = open();
    reloaded.say({ t: 'relay.create', v: PROTOCOL_VERSION, room, hostToken });
    expect(reloaded.last('relay.created')).toMatchObject({ room, hostToken });
    expect(reloaded.last('relay.clientJoined')).toEqual({ t: 'relay.clientJoined', id, role: 'player', reconnected: false });
    expect(phone.last('relay.host')).toEqual({ t: 'relay.host', connected: true });
  });

  it('gibt den Raum nicht ohne passenden Token heraus', () => {
    const { host, open } = setup();
    const display = host();
    const { room } = display.last('relay.created')!;
    const stranger = open();
    stranger.say({ t: 'relay.create', v: PROTOCOL_VERSION, room, hostToken: 'geraten' });
    expect(stranger.last('relay.created')!.room).not.toBe(room);
    expect(display.closed).toBe(false);
  });

  it('schliesst den Raum, wenn das Display nicht zurückkommt', () => {
    const { relay, host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    const phone = join(room);
    display.drop();
    vi.advanceTimersByTime(120_001);
    expect(phone.last('relay.closed')).toEqual({ t: 'relay.closed', reason: 'hostLeft' });
    expect(phone.closed).toBe(true);
    expect(relay.rooms.size).toBe(0);
    expect(join(room).last('relay.error')!.code).toBe('ROOM_NOT_FOUND');
  });

  it('meldet einem Handy, das während der Pause beitritt, dass das Display fehlt', () => {
    const { host, join } = setup();
    const display = host();
    const room = display.last('relay.created')!.room;
    display.drop();
    const phone = join(room);
    expect(phone.last('relay.joined')).toBeDefined();
    expect(phone.last('relay.host')).toEqual({ t: 'relay.host', connected: false });
  });
});
