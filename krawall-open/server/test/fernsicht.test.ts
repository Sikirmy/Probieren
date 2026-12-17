import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MAX_VIEWERS, PROTOCOL_VERSION } from '@krawall/shared';
import { TURN_TTL_S, iceServersFromEnv } from '../src/ice';
import { Relay } from '../src/relay';

/** Verbindungs-Attrappe wie in relay.test.ts. */
function setup(options = {}) {
  const relay = new Relay(options);
  const open = () => {
    const sent: Record<string, any>[] = [];
    const conn = relay.connect({ send: (d: string) => void sent.push(JSON.parse(d)), close: () => {} });
    return {
      sent,
      conn,
      say: (m: object) => conn.onMessage(JSON.stringify(m)),
      last: (t: string) => [...sent].reverse().find((m) => m.t === t),
      all: (t: string) => sent.filter((m) => m.t === t),
    };
  };
  const display = open();
  display.say({ t: 'relay.create', v: PROTOCOL_VERSION });
  const room = display.last('relay.created')!.room as string;
  const join = (role: string) => {
    const s = open();
    s.say({ t: 'relay.join', v: PROTOCOL_VERSION, room, role });
    return s;
  };
  return { relay, display, room, join };
}

describe('Fernsicht im Relay', () => {
  it('nimmt Fernsicht-Bildschirme als eigene Rolle auf – auch während eines Matches', () => {
    const { display, join } = setup();
    display.say({ t: 'relay.lock', locked: true });
    const viewer = join('viewer');
    expect(viewer.last('relay.joined')!.role).toBe('viewer');
    expect(display.last('relay.clientJoined')).toMatchObject({ role: 'viewer' });
  });

  it('begrenzt die Zahl der Fernsicht-Bildschirme', () => {
    const { join } = setup();
    for (let i = 0; i < MAX_VIEWERS; i++) expect(join('viewer').last('relay.joined')!.role).toBe('viewer');
    expect(join('viewer').last('relay.error')!.code).toBe('VIEWERS_FULL');
    // Spieler kommen trotzdem noch herein.
    expect(join('player').last('relay.joined')!.role).toBe('player');
  });

  it('schickt "*" nur an Handys, "viewers" nur an die Fernsicht', () => {
    const { display, join } = setup();
    const phone = join('player');
    const watcher = join('spectator');
    const viewer = join('viewer');
    display.say({ t: 'relay.to', to: '*', m: { t: 'notice', kind: 'info', text: 'alle' } });
    display.say({ t: 'relay.to', to: 'spectators', m: { t: 'ranking', rows: [] } });
    display.say({ t: 'relay.to', to: 'viewers', m: { t: 'view', phase: 'lobby', label: '', players: [], tiles: [] } });
    expect(phone.all('notice')).toHaveLength(1);
    expect(watcher.all('notice')).toHaveLength(1);
    expect(viewer.all('notice')).toHaveLength(0);
    expect(viewer.all('ranking')).toHaveLength(0);
    expect(viewer.all('view')).toHaveLength(1);
    expect(phone.all('view')).toHaveLength(0);
    expect(watcher.all('view')).toHaveLength(0);
  });

  it('macht aus einem Fernsicht-Bildschirm keinen Spieler', () => {
    const { display, join } = setup();
    const viewer = join('viewer');
    const id = viewer.last('relay.joined')!.id;
    display.say({ t: 'relay.role', id, role: 'player' });
    display.say({ t: 'relay.to', to: 'players', m: { t: 'notice', kind: 'info', text: 'x' } });
    expect(viewer.all('notice')).toHaveLength(0);
  });

  it('reicht Signaling und Nachrichten der Fernsicht ans Display weiter', () => {
    const { display, join } = setup();
    const viewer = join('viewer');
    const id = viewer.last('relay.joined')!.id;
    viewer.say({ t: 'watch' });
    expect(display.last('relay.from')).toEqual({ t: 'relay.from', from: id, m: { t: 'watch' } });
    display.say({ t: 'relay.signal', to: id, data: { sdp: { type: 'offer', sdp: 'v=0' } } });
    expect(viewer.last('relay.signal')!.data.sdp.type).toBe('offer');
  });

  it('gibt Display und Handys die STUN/TURN-Server mit', () => {
    const ice = [{ urls: 'stun:example.org:3478' }];
    const { display, join } = setup({ iceServers: () => ice });
    expect(display.last('relay.created')!.ice).toEqual(ice);
    expect(join('viewer').last('relay.joined')!.ice).toEqual(ice);
  });
});

describe('TURN-Zugang', () => {
  it('bleibt leer ohne Geheimnis oder Rechnernamen (Heimnetz)', () => {
    expect(iceServersFromEnv({})).toEqual([]);
    expect(iceServersFromEnv({ PUBLIC_URL: 'https://krawall.example.org' })).toEqual([]);
    expect(iceServersFromEnv({ TURN_SECRET: 'geheim' })).toEqual([]);
  });

  it('baut STUN und TURN mit zeitlich begrenztem Zugang (TURN REST)', () => {
    const now = 1_800_000_000_000;
    const ice = iceServersFromEnv({ TURN_SECRET: 'geheim', PUBLIC_URL: 'https://krawall.example.org/' }, now);
    expect(ice[0]).toEqual({ urls: 'stun:krawall.example.org:3478' });
    const turn = ice[1];
    expect(turn.urls).toEqual(['turn:krawall.example.org:3478?transport=udp', 'turn:krawall.example.org:3478?transport=tcp']);
    expect(turn.username).toBe(`${now / 1000 + TURN_TTL_S}:krawall`);
    expect(turn.credential).toBe(createHmac('sha1', 'geheim').update(turn.username!).digest('base64'));
    // Eigener Rechnername und Port haben Vorrang.
    expect(iceServersFromEnv({ TURN_SECRET: 'g', TURN_HOST: 'turn.example.org', TURN_PORT: '5349' }, now)[0].urls).toBe('stun:turn.example.org:5349');
  });
});
