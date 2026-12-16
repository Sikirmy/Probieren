import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '@krawall/shared';
import { Guard, clientAddress } from '../src/guard';
import { Relay } from '../src/relay';

describe('Schutz pro Adresse', () => {
  it('begrenzt offene Verbindungen und gibt sie wieder frei', () => {
    const guard = new Guard({ maxConnections: 2 });
    expect(guard.acquire('1.2.3.4')).toBe(true);
    expect(guard.acquire('1.2.3.4')).toBe(true);
    expect(guard.acquire('1.2.3.4')).toBe(false);
    // Andere Adressen sind davon nicht betroffen.
    expect(guard.acquire('5.6.7.8')).toBe(true);
    guard.release('1.2.3.4');
    expect(guard.acquire('1.2.3.4')).toBe(true);
  });

  it('sperrt nach zu vielen falschen Codes und vergisst sie nach Ablauf des Fensters', () => {
    let now = 0;
    const guard = new Guard({ maxMisses: 3, windowMs: 1000, now: () => now });
    for (let i = 0; i < 3; i++) {
      expect(guard.mayJoin('1.2.3.4')).toBe(true);
      guard.miss('1.2.3.4');
    }
    expect(guard.mayJoin('1.2.3.4')).toBe(false);
    expect(guard.mayJoin('5.6.7.8')).toBe(true);
    now = 1001;
    expect(guard.mayJoin('1.2.3.4')).toBe(true);
  });

  it('nimmt hinter dem eigenen Proxy den letzten Eintrag von X-Forwarded-For', () => {
    expect(clientAddress('172.18.0.3', '6.6.6.6, 9.9.9.9', true)).toBe('9.9.9.9');
    expect(clientAddress('172.18.0.3', ['9.9.9.9'], true)).toBe('9.9.9.9');
    // Ohne TRUST_PROXY zählt der Header nicht – sonst könnte jeder eine Adresse erfinden.
    expect(clientAddress('172.18.0.3', '9.9.9.9', false)).toBe('172.18.0.3');
    expect(clientAddress(undefined, undefined, true)).toBe('unbekannt');
  });
});

describe('Relay mit Schutz', () => {
  function attempt(relay: Relay, address: string, room: string) {
    const sent: Record<string, any>[] = [];
    const conn = relay.connect({ send: (data: string) => void sent.push(JSON.parse(data)), close: () => {} }, address);
    conn.onMessage(JSON.stringify({ t: 'relay.join', v: PROTOCOL_VERSION, room, role: 'player' }));
    return sent;
  }

  it('lässt nach zu vielen falschen Codes auch den richtigen nicht mehr durch – andere Adressen schon', () => {
    const relay = new Relay({ guard: new Guard({ maxMisses: 3 }) });
    const hostSent: Record<string, any>[] = [];
    relay
      .connect({ send: (data: string) => void hostSent.push(JSON.parse(data)), close: () => {} }, '10.0.0.1')
      .onMessage(JSON.stringify({ t: 'relay.create', v: PROTOCOL_VERSION }));
    const room = hostSent.find((m) => m.t === 'relay.created')!.room as string;
    const wrong = room === 'ZZZZ' ? 'YYYY' : 'ZZZZ';

    for (let i = 0; i < 3; i++) expect(attempt(relay, '6.6.6.6', wrong)[0].code).toBe('ROOM_NOT_FOUND');
    const blocked = attempt(relay, '6.6.6.6', room)[0];
    expect(blocked.code).toBe('TOO_MANY_TRIES');
    expect(blocked.message).toContain('Zu viele falsche Raum-Codes');

    expect(attempt(relay, '7.7.7.7', room).find((m) => m.t === 'relay.joined')).toBeTruthy();
  });
});
