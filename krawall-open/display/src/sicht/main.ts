// Fernsicht: ein Bildschirm zu Hause (Laptop, Fernseher, Tablet) zeigt das Bild des grossen Displays live –
// auf Wunsch nur die Kachel des eigenen Golfers, bildschirmfüllend. Gesteuert wird weiter mit dem Handy.
//
// Ablauf: Raum-Code → relay.join als "viewer" → "watch" ans Display → das Display bietet ein WebRTC-Video an
// (Bild + Ton), wir nehmen an. Dazu kommt jede Sekunde `view` mit Uhr, Spielern und Kachel-Aufteilung.

import './sicht.css';
import { GAME_TITLE, PROTOCOL_VERSION, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, WS_PATH } from '@krawall/shared';
import type { IceServer, MsgView, PlayerId, RelaySignal, ServerToViewer, ViewTile } from '@krawall/shared';

/** Aus einem Turnier von Wobble Fair gekommen: gleicher Platz im Raum, danach von selbst zurück. */
const tour = new URLSearchParams(location.search).has('turnier');
const SESSION_KEY = tour ? 'wobble.screen' : 'krawall.sicht';
const FOLLOW_KEY = 'krawall.sicht.follow';
/** So lange (ms) bleiben Leiste und Knöpfe nach einer Bewegung sichtbar. */
const UI_MS = 3500;

const params = new URLSearchParams(location.search);
const root = document.getElementById('sicht') as HTMLElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

function isRoomCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c));
}

function readStore(key: string, store: Storage = localStorage): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function writeStore(key: string, value: string, store: Storage = localStorage): void {
  try {
    store.setItem(key, value);
  } catch {
    // ohne Speicher eben nicht
  }
}

// ── Aufbau der Seite ──

document.title = `${GAME_TITLE} – Fernsicht`;
const stage = el('div', 'stage', root);
const frame = el('div', 'frame', stage);
const video = el('video', 'video', frame);
video.playsInline = true;
video.autoplay = true;

const start = el('form', 'start', root);
el('h1', '', start, GAME_TITLE);
el('p', 'lead', start, '📺 Fernsicht – das Bild vom grossen Bildschirm, live bei dir zu Hause. Gesteuert wird weiter mit dem Handy.');
const roomLabel = el('label', '', start, 'Raum-Code');
const roomInput = el('input', 'room', roomLabel);
roomInput.maxLength = ROOM_CODE_LENGTH;
roomInput.autocomplete = 'off';
roomInput.placeholder = 'ABCD';
roomInput.spellcheck = false;
const initialRoom = (params.get('room') ?? '').toUpperCase();
roomInput.value = isRoomCode(initialRoom) ? initialRoom : '';
roomInput.addEventListener('input', () => {
  roomInput.value = roomInput.value.toUpperCase().replace(/[^A-Z]/g, '');
});
const startMsg = el('div', 'message', start);
const go = el('button', 'go', start, '▶ Zuschauen');
go.type = 'submit';

const bar = el('div', 'bar', root);
const labelNode = el('div', 'label', bar);
const chips = el('div', 'chips', bar);
const tools = el('div', 'tools', bar);
const soundBtn = el('button', 'tool', tools, '🔊');
soundBtn.title = 'Ton an/aus';
const fullBtn = el('button', 'tool', tools, '⛶');
fullBtn.title = 'Vollbild';
const status = el('div', 'status', root);

// ── Zustand ──

let ws: WebSocket | null = null;
let room = '';
let ice: IceServer[] = [];
let pc: RTCPeerConnection | null = null;
let pendingIce: RTCIceCandidateInit[] = [];
let view: MsgView | null = null;
let follow: PlayerId | null = params.get('p') ?? readStore(FOLLOW_KEY);
let retryMs = 1000;
let stopped = false;
/** Beigetreten und das Display ist da – dann soll ein Bild kommen. */
let joined = false;
let hostThere = true;
let lastWatch = 0;

function watchNow(): void {
  lastWatch = performance.now();
  send({ t: 'watch' });
}

// Kommt kein Bild zustande (Angebot verloren, Display lud gerade neu), nach ein paar Sekunden neu anfragen.
window.setInterval(() => {
  const live = pc && (pc.connectionState === 'connected' || pc.connectionState === 'connecting');
  if (joined && hostThere && !live && performance.now() - lastWatch > 6000) watchNow();
}, 2000);

function setStatus(text: string): void {
  status.textContent = text;
  status.hidden = text === '';
}

/** Für Tests und die Konsole. */
(window as unknown as { sicht: unknown }).sicht = {
  get state() {
    return {
      connection: pc?.connectionState ?? 'none',
      width: video.videoWidth,
      height: video.videoHeight,
      time: video.currentTime,
      audio: (video.srcObject as MediaStream | null)?.getAudioTracks().length ?? 0,
      follow,
      tile: currentTile(),
      label: labelNode.textContent,
      status: status.hidden ? '' : status.textContent,
    };
  },
};

// ── Verbindung ──

function connect(): void {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
  const socket = new WebSocket(url);
  ws = socket;
  socket.onopen = () => {
    let token: string | undefined;
    try {
      const saved = JSON.parse(readStore(SESSION_KEY, sessionStorage) ?? '{}') as { room?: string; token?: string };
      if (saved.room === room) token = saved.token;
    } catch {
      token = undefined;
    }
    socket.send(JSON.stringify({ t: 'relay.join', v: PROTOCOL_VERSION, room, role: 'viewer', token }));
  };
  socket.onmessage = (event) => {
    if (typeof event.data !== 'string') return;
    let msg: ServerToViewer;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handle(msg);
  };
  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    joined = false;
    if (stopped) return;
    setStatus('Verbindung zum Server unterbrochen – verbinde neu …');
    setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 1.6, 5000);
  };
}

function send(message: object): void {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

function handle(msg: ServerToViewer): void {
  if (tour && (msg.t as string) === 'f.snap') {
    // Der letzte Stand vor dem Wechsel kann noch unterwegs sein.
    const s = (msg as unknown as { s: { game: string | null; phase: string } }).s;
    if (s.game !== 'golf' || s.phase !== 'play') location.replace(`/?room=${room}`);
    return;
  }
  switch (msg.t) {
    case 'relay.joined':
      retryMs = 1000;
      ice = Array.isArray(msg.ice) ? msg.ice : [];
      writeStore(SESSION_KEY, JSON.stringify({ room: msg.room, token: msg.token }), sessionStorage);
      joined = true;
      hostThere = true;
      setStatus('Warte auf das Bild vom Display …');
      watchNow();
      break;
    case 'relay.host':
      hostThere = msg.connected;
      if (msg.connected) {
        setStatus('Display wieder da – Bild kommt …');
        watchNow();
      } else {
        closePeer();
        setStatus('Das Display ist gerade getrennt – es geht weiter, sobald es zurück ist.');
      }
      break;
    case 'relay.error':
      stopped = true;
      closePeer();
      showStart(msg.message);
      break;
    case 'relay.closed':
      stopped = true;
      closePeer();
      showStart(msg.reason === 'hostLeft' ? 'Der Raum wurde geschlossen.' : (msg.message ?? 'Die Verbindung wurde beendet.'));
      break;
    case 'relay.signal':
      void onSignal(msg.data);
      break;
    case 'view':
      view = msg;
      paintView();
      break;
    default:
      break;
  }
}

async function onSignal(data: RelaySignal['data']): Promise<void> {
  if (!data || typeof data !== 'object') return;
  if (data.sdp && data.sdp.type === 'offer' && typeof data.sdp.sdp === 'string') {
    closePeer();
    const peer = new RTCPeerConnection({ iceServers: ice });
    pc = peer;
    pendingIce = [];
    peer.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      if (video.srcObject !== stream) video.srcObject = stream;
      void play();
    };
    peer.onicecandidate = (event) => {
      if (event.candidate && pc === peer) send({ t: 'relay.signal', data: { ice: event.candidate.toJSON() } });
    };
    peer.onconnectionstatechange = () => {
      if (pc !== peer) return;
      if (peer.connectionState === 'connected') setStatus('');
      else if (peer.connectionState === 'failed') {
        setStatus('Keine Bild-Verbindung möglich – neuer Versuch …');
        lastWatch = performance.now() - 4000;
      }
    };
    try {
      await peer.setRemoteDescription({ type: 'offer', sdp: data.sdp.sdp });
      for (const candidate of pendingIce.splice(0)) await peer.addIceCandidate(candidate);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      if (pc === peer && peer.localDescription) send({ t: 'relay.signal', data: { sdp: { type: 'answer', sdp: peer.localDescription.sdp } } });
    } catch {
      setStatus('Bild-Verbindung fehlgeschlagen – neuer Versuch …');
      lastWatch = performance.now() - 4000;
    }
  } else if (data.ice && typeof data.ice === 'object') {
    const candidate = data.ice as RTCIceCandidateInit;
    if (pc?.remoteDescription) await pc.addIceCandidate(candidate).catch(() => {});
    else pendingIce.push(candidate);
  }
}

function closePeer(): void {
  pc?.close();
  pc = null;
}

/** Mit Ton abspielen; verweigert der Browser das (Safari), stumm starten und den Ton-Knopf anbieten. */
async function play(): Promise<void> {
  try {
    await video.play();
  } catch {
    video.muted = true;
    await video.play().catch(() => {});
  }
  paintSound();
}

// ── Anzeige ──

function currentTile(): ViewTile | null {
  if (!view || !follow) return null;
  return view.tiles.find((t) => t.id === follow) ?? null;
}

/** Ausschnitt: die Kachel des verfolgten Spielers bildschirmfüllend – sonst das ganze Bild. */
function layout(): void {
  const W = stage.clientWidth;
  const H = stage.clientHeight;
  const vw = video.videoWidth || 16;
  const vh = video.videoHeight || 9;
  const t = currentTile() ?? { x: 0, y: 0, w: 1, h: 1 };
  const sw = t.w * vw;
  const sh = t.h * vh;
  const k = Math.min(W / sw, H / sh);
  frame.style.width = `${sw * k}px`;
  frame.style.height = `${sh * k}px`;
  frame.style.left = `${(W - sw * k) / 2}px`;
  frame.style.top = `${(H - sh * k) / 2}px`;
  video.style.width = `${vw * k}px`;
  video.style.height = `${vh * k}px`;
  video.style.transform = `translate(${-t.x * vw * k}px, ${-t.y * vh * k}px)`;
}

function paintView(): void {
  if (!view) return;
  const me = view.players.find((p) => p.id === follow);
  labelNode.textContent = me ? `${view.label} · ${me.name}: ${me.points} P` : view.label;
  chips.textContent = '';
  const chip = (id: PlayerId | null, text: string, hex?: string) => {
    const button = el('button', 'chip', chips, text);
    if (hex) button.style.setProperty('--c', hex);
    button.classList.toggle('active', follow === id);
    button.addEventListener('click', () => {
      follow = id;
      writeStore(FOLLOW_KEY, id ?? '');
      paintView();
    });
  };
  chip(null, '🖥️ Alles');
  for (const p of view.players) chip(p.id, p.name, p.hex);
  layout();
}

function paintSound(): void {
  soundBtn.textContent = video.muted ? '🔇' : '🔊';
  soundBtn.classList.toggle('off', video.muted);
}

function showStart(message = ''): void {
  start.hidden = false;
  bar.hidden = true;
  startMsg.textContent = message;
  setStatus('');
}

// ── Bedienung ──

start.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = roomInput.value.trim().toUpperCase();
  if (!isRoomCode(code)) {
    startMsg.textContent = `Der Raum-Code hat ${ROOM_CODE_LENGTH} Buchstaben – er steht auf dem grossen Bildschirm.`;
    return;
  }
  room = code;
  stopped = false;
  start.hidden = true;
  bar.hidden = false;
  // Dieser Klick erlaubt dem Browser, das Video mit Ton abzuspielen.
  video.muted = false;
  void video.play().catch(() => {});
  history.replaceState(null, '', `?room=${code}${tour ? '&turnier' : ''}${follow ? `&p=${encodeURIComponent(follow)}` : ''}`);
  setStatus('Verbinde …');
  connect();
});

soundBtn.addEventListener('click', () => {
  video.muted = !video.muted;
  void video.play().catch(() => {});
  paintSound();
});

fullBtn.addEventListener('click', () => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
});
stage.addEventListener('dblclick', () => fullBtn.click());

let uiTimer = 0;
const wake = () => {
  root.classList.add('ui');
  window.clearTimeout(uiTimer);
  uiTimer = window.setTimeout(() => root.classList.remove('ui'), UI_MS);
};
window.addEventListener('pointermove', wake);
window.addEventListener('pointerdown', wake);
window.addEventListener('keydown', wake);
wake();

window.addEventListener('resize', layout);
video.addEventListener('resize', layout);
video.addEventListener('loadedmetadata', layout);
new ResizeObserver(layout).observe(stage);

bar.hidden = true;
setStatus('');
paintSound();
if (tour && isRoomCode(initialRoom)) start.requestSubmit();
else roomInput.focus();
