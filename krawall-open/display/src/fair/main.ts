// Wobble Fair – Einstieg für den grossen Bildschirm.
//
//   /               Hauptbildschirm: legt den Raum an und rechnet alle Spiele
//   /?room=ABCD     weiterer Bildschirm bei Freunden zu Hause: zeigt dasselbe Turnier mit eigenen Kacheln

import './fair.css';
import '@fontsource/chango/latin-400.css';
import '@fontsource-variable/nunito/wght.css';
import { CONTROLLER_PATH, FAIR_SNAP_RATE, FAIR_TITLE, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@krawall/shared';
import type { FairFromPhone, FairFx } from '@krawall/shared';
import { installFullscreen } from '../fullscreen';
import { publicOrigin } from '../net/address';
import { RelayClient } from '../net/RelayClient';
import { Fair } from './Fair';
import { GOLF_URL, endTrip, packTrip, readTrip } from './golf';
import { KEY_PLAYER, Keys } from './keys';
import { ScreenLink, compact } from './ScreenLink';
import { Show } from './Show';
import { node } from './views/View';

const params = new URLSearchParams(location.search);
const room = (params.get('room') ?? '').toUpperCase();
const isCode = (c: string) => c.length === ROOM_CODE_LENGTH && [...c].every((x) => ROOM_CODE_ALPHABET.includes(x));

const cover = node('div', 'f-laden', document.body);
node('h1', 'f-titel', cover, FAIR_TITLE);
const track = node('div', 'f-ladebalken', cover);
const fill = node('i', '', track);
const note = node('p', '', cover, 'Der Rummel wird aufgebaut …');

async function boot(show: Show): Promise<void> {
  installFullscreen(document.body);
  // Knöpfe im Spiel zeigen sich nur, solange die Maus sich bewegt.
  let rest = 0;
  window.addEventListener('pointermove', () => {
    document.body.classList.add('maus');
    clearTimeout(rest);
    rest = window.setTimeout(() => document.body.classList.remove('maus'), 2500);
  });
  try {
    await show.load((part) => (fill.style.width = `${part * 100}%`));
    cover.remove();
  } catch (e) {
    note.textContent = 'Die Modelle liessen sich nicht laden. Bitte die Seite neu öffnen.';
    throw e;
  }
}

function loop(step: (dt: number) => void): void {
  let last = performance.now();
  const tick = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    step(dt);
  };
  const frame = () => {
    tick();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // Tab im Hintergrund: Das Spiel läuft für die anderen Bildschirme langsam weiter.
  setInterval(() => {
    if (document.hidden) tick();
  }, 50);
}

function host(): void {
  const relay = new RelayClient();
  const fair = new Fair({
    golf: (save) => {
      packTrip({ save });
      // Kurz warten, damit die Bildschirme zu Hause den Wechsel noch mitbekommen.
      setTimeout(() => location.assign(GOLF_URL), 350);
    },
    toPhone: (id, m) => (id === KEY_PLAYER ? void (m.t === 'f.fx' && m.k === 'zieht' && keys?.signal(true)) : relay.send(id, m)),
  });
  let keys: Keys | null = null;
  const base = () => publicOrigin(relay.lanAddresses);
  const show = new Show(() => 'host', {
    command: (c, v) => fair.command(c, v),
    phoneUrl: () => (relay.status === 'online' ? base() + CONTROLLER_PATH : null),
    screenUrl: () => (relay.status === 'online' ? `${base()}/` : null),
    keyboardOn: () => keys !== null,
    keyboard: () => {
      if (keys) {
        keys = null;
        fair.left(KEY_PLAYER, true);
      } else {
        keys = new Keys((m) => keys && fair.message(KEY_PLAYER, m));
        fair.hello(KEY_PLAYER, { name: 'Tastatur', person: 'bruno', color: 1 }, 'host');
      }
    },
  });
  relay.onStatus = () => {
    fair.state.room = relay.room ?? '';
    // Vom Golf herübergekommen, mitten aus einem Match: Der Raum war dort für neue Spieler zu.
    if (relay.status === 'online') relay.lock(false);
  };
  relay.onClientLeft = (id, reason) => fair.left(id, reason !== 'disconnect');
  relay.onMessage = (from, m) => {
    if (m.t.startsWith('f.')) fair.message(from, m as FairFromPhone);
    // Ein Handy auf der Golf-Seite: Jede Nachricht von uns bringt es herüber.
    else if (m.t === 'hello') relay.send(from, { t: 'f.fx', k: 'fair' });
  };
  // Vom Golf zurück: Turnier dort fortsetzen, wo es stand.
  const trip = readTrip();
  endTrip();
  if (trip) {
    fair.restore(trip.save, trip.ranks);
    if (fair.humans.some((p) => p.id === KEY_PLAYER)) {
      keys = new Keys((m) => keys && fair.message(KEY_PLAYER, m));
      fair.hello(KEY_PLAYER, { name: 'Tastatur', person: 'bruno', color: 1 }, 'host');
    }
  }
  relay.connect();

  let clock = 0;
  let snapIn = 0;
  let late: FairFx[] = [];
  const step = (dt: number) => {
    clock += dt;
    const s = fair.state;
    if (keys) {
      if (s.phase !== 'play') keys.signal(false);
      if (s.phase === 'play' && s.game === 'duell' && (s.g as { phase: string }).phase === 'warten') keys.signal(false);
      keys.update(s.phase === 'play' ? s.game : null, dt);
    }
    fair.update(dt);
    const fx = fair.takeFx();
    if (relay.viewers.size > 0) {
      late.push(...fx);
      snapIn -= dt;
      const busy = s.phase === 'play' || s.phase === 'ende' || s.phase === 'count';
      if (snapIn <= 0) {
        snapIn = busy ? 1 / FAIR_SNAP_RATE : 0.2;
        relay.sendViewers({ t: 'f.snap', at: clock, s: compact(s) as typeof s, fx: compact(late) as FairFx[] });
        late = [];
      }
    } else late = [];
    show.frame(s, fx, dt);
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' && !e.repeat && !(e.target instanceof HTMLButtonElement)) {
      const p = fair.state.phase;
      if (p === 'lobby') fair.command('start');
      else if (p === 'intro' || p === 'result') fair.command('next');
    }
  });
  if (params.has('debug')) (window as unknown as { fair: unknown }).fair = { fair, relay, show, skip: (t: number) => { for (let i = 0; i < t; i += 1 / 30) fair.update(1 / 30); } };
  void boot(show).then(() => loop(step));
}

function guest(code: string): void {
  const link = new ScreenLink(code);
  const base = () => publicOrigin([]);
  const show = new Show(() => link.id ?? '', { phoneUrl: () => (link.id ? base() + CONTROLLER_PATH : null), screenUrl: () => null });
  const status = node('div', 'f-status', document.body);
  link.onEnded = (text) => ask(text);
  if (params.has('debug')) (window as unknown as { fair: unknown }).fair = { link, show };
  void boot(show).then(() => loop((dt) => {
    const now = link.sample();
    status.textContent = link.status;
    status.hidden = link.status === '';
    if (!now) return;
    // Golf kommt als Live-Bild vom Hauptbildschirm; die Fernsicht bringt uns danach wieder zurück.
    if (now.state.game === 'golf' && now.state.phase === 'play') {
      const mine = now.state.players.find((p) => p.screen === link.id);
      location.replace(`/sicht?room=${code}&turnier${mine ? `&p=${mine.id}` : ''}`);
      return;
    }
    show.frame(now.state, now.fx, dt);
  }));
}

/** Raum-Code falsch oder Raum geschlossen. */
function ask(text: string): void {
  document.querySelector('.f-frage')?.remove();
  const form = node('form', 'f-frage', document.body);
  const card = node('div', 'f-karte', form);
  node('h2', 'f-gross2', card, 'Bildschirm verbinden');
  node('p', '', card, text);
  const label = node('label', '', card, 'Raum-Code');
  const input = node('input', '', label);
  input.maxLength = ROOM_CODE_LENGTH;
  input.autocomplete = 'off';
  input.value = isCode(room) ? '' : room;
  input.addEventListener('input', () => (input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '')));
  node('button', 'f-knopf los', card, 'Verbinden').type = 'submit';
  const own = node('a', 'f-knopf', card, 'Eigenes Turnier öffnen');
  own.href = '/';
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (isCode(input.value)) location.search = `?room=${input.value}`;
  });
  input.focus();
}

if (!params.has('room')) host();
else if (isCode(room)) guest(room);
else {
  cover.remove();
  ask(`Der Raum-Code hat ${ROOM_CODE_LENGTH} Buchstaben. Er steht auf dem Hauptbildschirm.`);
}
