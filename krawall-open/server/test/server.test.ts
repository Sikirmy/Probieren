// Startet den echten Server und spricht per WebSocket mit ihm:
// prüft die Verdrahtung (Upgrade nur unter /ws, Weiterleitung in beide Richtungen, Health).

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION } from '@krawall/shared';

const PORT = 18000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
let child: ChildProcess;

/** Verbindung, die eingehende Nachrichten sammelt und auf eine bestimmte warten kann. */
function open(path = '/ws') {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}${path}`);
  const inbox: Record<string, any>[] = [];
  const waiters: { t: string; resolve: (m: Record<string, any>) => void }[] = [];
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    const i = waiters.findIndex((w) => w.t === msg.t);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    else inbox.push(msg);
  });
  return {
    ws,
    ready: new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    }),
    say: (message: object) => ws.send(JSON.stringify(message)),
    next: (t: string) =>
      new Promise<Record<string, any>>((resolve, reject) => {
        const i = inbox.findIndex((m) => m.t === t);
        if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
        waiters.push({ t, resolve });
        setTimeout(() => reject(new Error(`keine Nachricht "${t}" erhalten`)), 4000);
      }),
  };
}

beforeAll(async () => {
  const tsx = createRequire(import.meta.url).resolve('tsx/cli');
  child = spawn(process.execPath, [tsx, 'src/index.ts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {
      // noch nicht bereit
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server ist nicht gestartet');
}, 20_000);

afterAll(() => {
  child?.kill();
});

describe('Server', () => {
  it('meldet sich unter /health', async () => {
    const health = await (await fetch(`${BASE}/health`)).json();
    expect(health).toMatchObject({ ok: true, protocol: PROTOCOL_VERSION, rooms: 0, clients: 0 });
  });

  it('nimmt WebSockets nur unter /ws an', async () => {
    const wrong = open('/anderswo');
    await expect(wrong.ready).rejects.toBeDefined();
  });

  it('leitet zwischen Handy und Display in beide Richtungen weiter', async () => {
    const display = open();
    await display.ready;
    display.say({ t: 'relay.create', v: PROTOCOL_VERSION });
    const { room } = await display.next('relay.created');

    const phone = open();
    await phone.ready;
    phone.say({ t: 'relay.join', v: PROTOCOL_VERSION, room, role: 'player' });
    const joined = await phone.next('relay.joined');
    expect((await display.next('relay.clientJoined')).id).toBe(joined.id);

    phone.say({ t: 'btn', b: 'jump', d: 1 });
    expect(await display.next('relay.from')).toEqual({ t: 'relay.from', from: joined.id, m: { t: 'btn', b: 'jump', d: 1 } });

    display.say({ t: 'relay.to', to: joined.id, m: { t: 'fx', k: 'holeIn' } });
    expect(await phone.next('fx')).toEqual({ t: 'fx', k: 'holeIn' });

    const health = await (await fetch(`${BASE}/health`)).json();
    expect(health).toMatchObject({ rooms: 1, clients: 1 });

    // Handy weg: Das Display erfährt es sofort.
    phone.ws.close();
    expect(await display.next('relay.clientLeft')).toEqual({ t: 'relay.clientLeft', id: joined.id, reason: 'disconnect' });
    display.ws.close();
  });
});
