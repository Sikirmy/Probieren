// Relay-Server. Enthält bewusst keine Spiellogik – die Simulation läuft auf dem Display.
//
// - WebSocket-Relay unter /ws: Räume, Beitritt, Reconnect, Weiterleitung (siehe relay.ts und shared/src/protocol.ts)
// - Health-Check unter /health
// - liefert in Produktion die gebauten Clients aus (Display unter /, Controller unter /play)

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { CONTROLLER_PATH, DEV_PORTS, GAME_TITLE, PROTOCOL_VERSION, WS_PATH } from '@krawall/shared';
import { Relay } from './relay';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
const DISPLAY_DIST = join(ROOT, 'display', 'dist');
const CONTROLLER_DIST = join(ROOT, 'controller', 'dist');
const PORT = Number(process.env.PORT ?? DEV_PORTS.server);
const DEV = process.argv.includes('--dev');
/** `npm run dev:https`: Der Display-Server läuft mit Zertifikat – die Adressen beginnen mit https. */
const HTTPS = process.argv.includes('--https');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res: ServerResponse, status: number, body: string | Buffer, type = 'text/plain; charset=utf-8'): void {
  res.writeHead(status, { 'content-type': type });
  res.end(body);
}

/**
 * Liefert eine Datei aus `dir`. Pfade ohne Dateiendung fallen auf index.html zurück,
 * fehlende Dateien (z. B. alte Asset-Namen) ergeben 404.
 */
async function serveStatic(res: ServerResponse, dir: string, relative: string): Promise<void> {
  const index = join(dir, 'index.html');
  const file = resolve(dir, `.${relative === '/' || relative === '' ? '/index.html' : relative}`);
  // Nichts ausserhalb des Build-Ordners ausliefern.
  const inside = file.startsWith(dir + sep);
  const candidates = inside ? [file] : [];
  if (!inside || extname(file) === '') candidates.push(index);

  for (const candidate of candidates) {
    try {
      const data = await readFile(candidate);
      const hashed = candidate.includes(`${sep}assets${sep}`);
      res.writeHead(200, {
        'content-type': MIME[extname(candidate)] ?? 'application/octet-stream',
        'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      res.end(data);
      return;
    } catch {
      // nächster Kandidat
    }
  }

  const built = await readFile(index).then(
    () => true,
    () => false,
  );
  send(
    res,
    404,
    built
      ? 'Nicht gefunden'
      : `${GAME_TITLE}: Die Clients sind noch nicht gebaut.\n` +
          `Entwicklung: "npm run dev" und http://localhost:${DEV_PORTS.display} öffnen.\n` +
          `Produktion:  "npm run build", dann "npm start".\n`,
  );
}

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n!.address);
}

const relay = new Relay({ lanAddresses });

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    send(res, 400, 'Ungültiger Pfad');
    return;
  }

  if (path === '/health') {
    send(res, 200, JSON.stringify({ ok: true, game: GAME_TITLE, protocol: PROTOCOL_VERSION, ...relay.stats }), MIME['.json']);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'Nur GET');
    return;
  }
  if (path === CONTROLLER_PATH || path.startsWith(`${CONTROLLER_PATH}/`)) {
    void serveStatic(res, CONTROLLER_DIST, path.slice(CONTROLLER_PATH.length) || '/');
  } else {
    void serveStatic(res, DISPLAY_DIST, path);
  }
});

// ── WebSocket-Relay ──

/** Alle 15 s ein Ping; wer bis zum nächsten nicht antwortet, gilt als getrennt (Handy im Standby, WLAN weg). */
const HEARTBEAT_MS = 15_000;

const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
const alive = new WeakSet<WebSocket>();

wss.on('connection', (ws) => {
  const conn = relay.connect({
    send: (data) => {
      if (ws.readyState === ws.OPEN) ws.send(data);
    },
    close: () => ws.close(),
  });
  alive.add(ws);
  ws.on('pong', () => alive.add(ws));
  ws.on('message', (data, isBinary) => {
    if (!isBinary) conn.onMessage(data.toString());
  });
  ws.on('close', () => conn.onClose());
  ws.on('error', () => ws.terminate());
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) {
      ws.terminate();
      continue;
    }
    alive.delete(ws);
    ws.ping();
  }
}, HEARTBEAT_MS).unref();

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname !== WS_PATH) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

server.listen(PORT, () => {
  // In der Entwicklung ist der Vite-Server des Displays die gemeinsame Adresse (er leitet /play und /ws weiter).
  const port = DEV ? DEV_PORTS.display : PORT;
  const lan = lanAddresses()[0];
  console.log(`\n  ${GAME_TITLE} – Relay-Server auf Port ${PORT}${DEV ? ' (Entwicklung)' : ''}`);
  const scheme = HTTPS ? 'https' : 'http';
  console.log(`  Display (PC/TV):  ${scheme}://localhost:${port}/`);
  console.log(`  Handy im WLAN:    ${scheme}://${lan ?? '<IP-dieses-Rechners>'}:${port}${CONTROLLER_PATH}\n`);
});
