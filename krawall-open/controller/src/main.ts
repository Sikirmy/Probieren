// Handy-Controller: Beitreten per Raum-Code, Lobby (Farbe, Golfer, Bereit), dann Joystick, Buttons
// und Schlag-Modus. Kein 3D – das Spiel läuft auf dem grossen Bildschirm.

import './style.css';
import type { LobbyState, MatchPhase } from '@krawall/shared';
import { Connection, readSession } from './connection';
import { enterPlayMode, installZoomGuards } from './device';
import { JoinScreen, isRoomCode } from './join';
import { LobbyView } from './lobby';
import { Pad } from './pad';
import { loadProfile, saveProfile } from './profile';
import { WatchView } from './watch';
import { trackStats } from './stats';
import { unlockPhoneSound } from './uisound';

type Screen = 'join' | 'lobby' | 'pad' | 'watch';

const app = document.getElementById('app') as HTMLElement;
const conn = new Connection();
const urlRoom = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase();

let profile = loadProfile();
let lobbyState: LobbyState | null = null;
let phase: MatchPhase = 'lobby';
let phaseLeft = 0;
let phasePreview = false;
let screen: Screen = 'join';
/** Stille Rückkehr nach Neuladen: Scheitert sie, erscheint einfach der Beitritts-Bildschirm. */
let resuming = false;

const join = new JoinScreen(app, profile, urlRoom, (room, chosen) => {
  profile = chosen;
  saveProfile(profile);
  enterPlayMode(); // braucht die Nutzer-Geste dieses Tipps
  resuming = false;
  join.setMessage('');
  join.setBusy(true);
  lobbyState = null;
  conn.join(room, profile);
});
const lobby = new LobbyView(app, conn);
const pad = new Pad(app, conn);
const watch = new WatchView(app, conn);

/** Neu freigeschaltete Kosmetik kurz gross zeigen. */
function announceUnlock(text: string): void {
  const pop = document.createElement('div');
  pop.className = 'unlock-pop';
  pop.textContent = text;
  document.body.appendChild(pop);
  window.setTimeout(() => pop.remove(), 4200);
}

lobby.onLeave = pad.onLeave = watch.onLeave = () => conn.leave();
lobby.onAppearance = (patch) => {
  profile = { ...profile, ...patch };
  saveProfile(profile);
  conn.setProfile(profile);
  conn.send({ t: 'profile', profile });
};

function show(next: Screen): void {
  if (next !== screen) {
    screen = next;
    join.root.hidden = next !== 'join';
    lobby.root.hidden = next !== 'lobby';
    pad.root.hidden = next !== 'pad';
    watch.root.hidden = next !== 'watch';
    if (next === 'pad') pad.start();
    else pad.stop();
  }
  // Beim Spielen und Zuschauen: kein Scrollen, kein Zoomen. Der Controller verlangt zudem Querformat.
  document.body.classList.toggle('playing', next === 'pad' || next === 'watch');
  document.body.classList.toggle('landscape-only', next === 'pad');
}

/** Passenden Bildschirm zur Phase zeigen: Lobby, Controller (Spieler) oder Rangliste (Zuschauer). */
function refresh(): void {
  if (conn.state === 'idle') {
    // Raum verlassen oder Beitritt gescheitert: alles vergessen, zurück zum Beitritts-Bildschirm.
    lobbyState = null;
    phase = 'lobby';
    join.setBusy(false);
    show('join');
    return;
  }
  const me = lobbyState?.players.find((p) => p.id === conn.id);
  if (!lobbyState || !me) {
    // Noch keine Antwort vom grossen Bildschirm.
    show('join');
    join.setBusy(true);
    if (conn.state === 'reconnecting') join.setMessage('Server nicht erreichbar – versuche es weiter …');
    else if (!conn.hostConnected) join.setMessage('Der grosse Bildschirm ist gerade nicht verbunden – warte …');
    return;
  }
  const status =
    conn.state === 'reconnecting'
      ? '📡 Verbindung verloren – verbinde neu …'
      : !conn.hostConnected
        ? '📺 Der grosse Bildschirm ist getrennt – warte …'
        : '';
  lobby.update(lobbyState, conn.id, conn.room);
  lobby.setStatus(status);
  pad.setContext(lobbyState, conn.id, phase, phaseLeft, phasePreview);
  pad.setStatus(status);
  watch.setContext(conn.id, conn.room, phase);
  watch.setStatus(status);
  show(phase === 'lobby' ? 'lobby' : me.role === 'player' ? 'pad' : 'watch');
}

conn.onState = refresh;

conn.onMessage = (message) => {
  // In diesem Raum läuft Wobble Fair: dorthin wechseln, der Platz bleibt.
  if (message.t.startsWith('f.')) {
    location.replace(`/play/?room=${conn.room}`);
    return;
  }
  switch (message.t) {
    case 'welcome':
      resuming = false;
      lobbyState = message.lobby;
      phase = message.phase;
      refresh();
      break;
    case 'lobby':
      lobbyState = message.lobby;
      refresh();
      break;
    case 'phase':
      phase = message.phase;
      phaseLeft = message.left;
      phasePreview = message.preview === true;
      refresh();
      break;
    case 'ping':
      conn.send({ t: 'pong', ts: message.ts });
      break;
    default: {
      const me = lobbyState?.players.find((p) => p.id === conn.id);
      const tracked = trackStats(message, conn.id, me?.role === 'player');
      if (tracked) {
        lobby.refreshStats();
        if (tracked.unlocked.length > 0) {
          announceUnlock(`🎁 Neu freigeschaltet: ${tracked.unlocked.map((c) => `${c.icon} ${c.name}`).join(', ')} – im Reiter „Outfit“`);
        }
      }
      pad.onMessage(message);
      watch.onMessage(message);
    }
  }
};

conn.onEnded = (text) => {
  // Eine stille Rückkehr in einen Raum, den es nicht mehr gibt, braucht keine Fehlermeldung.
  join.setMessage(resuming ? '' : text);
  resuming = false;
};

// Seite neu geladen (oder Handy war lange gesperrt): mit dem gespeicherten Token zurück in den Raum.
const session = readSession();
if (session && profile.name && isRoomCode(session.room) && (!urlRoom || urlRoom === session.room)) {
  resuming = true;
  join.setBusy(true);
  join.setMessage(`Zurück in Raum ${session.room} …`);
  conn.join(session.room, profile);
  // Vollbild und Querformat brauchen eine Berührung – die erste holt es nach.
  document.addEventListener('pointerdown', () => enterPlayMode(), { once: true });
}

// Kein Scrollen, Zoomen oder Kontextmenü während des Spielens.
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerdown', () => unlockPhoneSound());
document.addEventListener(
  'touchmove',
  (e) => {
    if (document.body.classList.contains('landscape-only')) e.preventDefault();
  },
  { passive: false },
);
installZoomGuards();
