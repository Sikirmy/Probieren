// Wobble Fair am Handy: beitreten, Figur wählen, abstimmen, Joker setzen – und für jedes Spiel eine eigene Bedienung.

import './fair.css';
import '@fontsource/chango/latin-400.css';
import '@fontsource-variable/nunito/wght.css';
import { FAIR_COLORS, FAIR_GAMES, FAIR_PEOPLE, FAIR_ROUNDS, FAIR_TITLE, ROOM_CODE_LENGTH, gameInfo } from '@krawall/shared';
import type { FairCommand, FairProfile, FairToPhone, FairToPhoneState } from '@krawall/shared';
import { Connection, readSession } from '../connection';
import { buzz, enterPlayMode, installMode, installZoomGuards, onInstallChange, promptInstall } from '../device';
import { isRoomCode } from '../join';
import { motion } from './motion';
import { GamePad } from './pads';
import { btn, el, symbol, text } from './ui';

const params = new URLSearchParams(location.search);
const urlRoom = (params.get('room') ?? '').toUpperCase();
const screenId = params.get('s') || 'host';
const app = document.getElementById('app') as HTMLElement;
const conn = new Connection();

const PROFILE = 'wobble.profile';
function loadProfile(): FairProfile {
  const fresh: FairProfile = { name: '', person: FAIR_PEOPLE[Math.floor(Math.random() * FAIR_PEOPLE.length)].id, color: Math.floor(Math.random() * FAIR_COLORS.length) };
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE) ?? 'null') as FairProfile | null;
    if (p && FAIR_PEOPLE.some((q) => q.id === p.person) && FAIR_COLORS[p.color]) return { name: String(p.name).slice(0, 12), person: p.person, color: p.color };
  } catch {
    // kaputter Eintrag
  }
  try {
    // Aus dem Golfspiel ist der Name vielleicht schon bekannt.
    fresh.name = String((JSON.parse(localStorage.getItem('krawall.profile') ?? '{}') as { name?: string }).name ?? '').slice(0, 12);
  } catch {
    // dann eben ohne
  }
  return fresh;
}
const profile = loadProfile();
function saveProfile(): void {
  try {
    localStorage.setItem(PROFILE, JSON.stringify(profile));
  } catch {
    // dann eben nur für diese Sitzung
  }
}

let state: FairToPhoneState | null = null;
let message = '';
let resuming = false;
let pad: GamePad | null = null;
let shown = '';
let leftEnd = 0;
let clock: HTMLElement | null = null;

const page = el('div', 'seite', app);
const bar = el('div', 'meldung', document.body);

conn.introduce = () => ({ t: 'f.hello', profile, screen: screenId });

/** Ausserhalb eines Spiels: Seite neu aufbauen, wenn sich etwas Sichtbares geändert hat. */
function render(): void {
  const s = state?.s;
  const me = s?.players.find((p) => p.id === state!.you);
  const playing = !!s && !!me && !!s.game && (s.phase === 'count' || s.phase === 'play' || s.phase === 'ende');
  const status = conn.state === 'reconnecting' ? 'Verbindung weg – verbinde neu …' : conn.state === 'joined' && !conn.hostConnected ? 'Der grosse Bildschirm ist gerade weg …' : '';
  text(bar, status);
  bar.hidden = status === '';
  document.documentElement.style.setProperty('--c', FAIR_COLORS[me?.color ?? profile.color].hex);

  if (!playing && pad) {
    pad.dispose();
    pad = null;
  }
  document.body.classList.toggle('spielt', playing);
  document.body.classList.toggle('quer', playing && (s!.game === 'rennen' || s!.game === 'tomaten' || s!.game === 'sumo' || s!.game === 'kellner' || s!.game === 'torten' || s!.game === 'dach' || s!.game === 'ball' || s!.game === 'kartoffel'));
  page.hidden = playing;
  if (playing) {
    if (!pad || pad.game !== s!.game) {
      pad?.dispose();
      pad = new GamePad(app, s!.game!, (m) => conn.send(m));
    }
    shown = '';
    return;
  }

  leftEnd = s && s.left > 0 ? performance.now() + s.left * 1000 : 0;
  const key = JSON.stringify([conn.state, message, state?.full, state?.joker, motion.state, installMode(), s && { ...s, left: 0 }, profile.person, profile.color]);
  if (key === shown) return;
  const fresh = !shown || JSON.parse(shown)[6]?.phase !== s?.phase;
  shown = key;
  const typed = document.activeElement instanceof HTMLInputElement ? { cls: document.activeElement.className, value: document.activeElement.value } : null;
  const scroll = page.scrollTop;
  page.textContent = '';
  clock = null;
  page.className = `seite ${s && me ? s.phase : 'beitritt'}${fresh ? ' neu' : ''}`;
  if (!s || !me) join();
  else if (s.phase === 'lobby') lobby();
  else if (s.phase === 'wahl') choice();
  else if (s.phase === 'intro') intro();
  else if (s.phase === 'result') result();
  else if (s.phase === 'final') final();
  page.scrollTop = fresh ? 0 : scroll;
  if (typed) {
    const input = page.querySelector<HTMLInputElement>(`input.${typed.cls}`);
    if (input) {
      input.value = typed.value;
      input.focus();
    }
  }
}

const command = (c: FairCommand, v?: number | string | boolean) => conn.send({ t: 'f.cmd', c, v });

function people(parent: HTMLElement, change: () => void): void {
  const row = el('div', 'figuren', parent);
  for (const p of FAIR_PEOPLE) {
    const b = btn(row, `figur${profile.person === p.id ? ' an' : ''}`, '', () => {
      profile.person = p.id;
      change();
    });
    const img = el('img', '', b);
    img.src = `${import.meta.env.BASE_URL}leute/${p.id}.webp`;
    img.alt = '';
    el('span', '', b, p.name);
  }
}

function colors(parent: HTMLElement, change: () => void, taken: number[]): void {
  const row = el('div', 'farben', parent);
  FAIR_COLORS.forEach((c, i) => {
    const b = btn(row, `farbe${profile.color === i ? ' an' : ''}`, '', () => {
      profile.color = i;
      change();
    });
    b.style.background = c.hex;
    b.innerHTML = symbol(i);
    b.setAttribute('aria-label', c.name);
    b.disabled = taken.includes(i);
  });
}

function join(): void {
  const form = el('form', 'karte', page);
  form.noValidate = true;
  el('h1', '', form, FAIR_TITLE);
  if (state?.full) {
    el('p', '', form, 'An diesem Bildschirm sind schon vier Leute. Öffnet das Spiel auf einem zweiten Bildschirm mit demselben Raum-Code und scannt dort.');
    btn(form, 'knopf', 'Zurück', () => conn.leave());
    return;
  }
  const busy = conn.state !== 'idle';
  const l1 = el('label', '', form, 'Raum-Code');
  const room = el('input', 'raum', l1);
  room.maxLength = ROOM_CODE_LENGTH;
  room.autocomplete = 'off';
  room.autocapitalize = 'characters';
  room.spellcheck = false;
  room.placeholder = 'ABCD';
  room.value = conn.room || (isRoomCode(urlRoom) ? urlRoom : '');
  room.addEventListener('input', () => (room.value = room.value.toUpperCase().replace(/[^A-Z]/g, '')));
  const l2 = el('label', '', form, 'Dein Name');
  const name = el('input', 'name', l2);
  name.maxLength = 12;
  name.setAttribute('autocomplete', 'nickname');
  name.value = profile.name;
  name.addEventListener('input', () => (profile.name = name.value));
  people(form, render);
  colors(form, render, []);
  if (message) el('p', 'fehler', form, message).setAttribute('role', 'alert');
  const go = btn(form, 'knopf los', busy ? 'Verbinde …' : 'Mitspielen');
  go.type = 'submit';
  go.disabled = busy;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = room.value.trim().toUpperCase();
    if (!isRoomCode(code)) {
      message = `Der Raum-Code hat ${ROOM_CODE_LENGTH} Buchstaben. Er steht auf dem grossen Bildschirm.`;
      render();
      return;
    }
    profile.name = name.value.trim() || FAIR_PEOPLE.find((p) => p.id === profile.person)!.name;
    saveProfile();
    message = '';
    // Beides braucht diesen Tipp: Bewegungssensoren (iPhone fragt nach) und Vollbild.
    if (motion.wish) void motion.enable();
    enterPlayMode();
    conn.join(code);
  });
  install(form);
}

/** "Als App installieren": Knopf auf Android, kurze Anleitung auf dem iPhone. */
function install(parent: HTMLElement): void {
  const mode = installMode();
  if (mode === 'button') btn(parent, 'knopf klein', 'Als App installieren', () => void promptInstall());
  else if (mode === 'ios') el('p', 'leise', parent, 'Tipp fürs iPhone: Unten auf „Teilen“, dann „Zum Home-Bildschirm“. Von dort gestartet läuft das Spiel im Vollbild.');
}

function motionLine(parent: HTMLElement): void {
  const st = motion.state;
  if (st === 'fehlt') {
    el('p', 'leise', parent, location.protocol === 'https:' ? 'Dieses Gerät hat keine Bewegungssensoren. Alles geht auch mit Tippen.' : 'Bewegungssteuerung braucht eine https-Adresse. Alles geht auch mit Tippen.');
    return;
  }
  const b = btn(parent, `knopf klein${st === 'an' ? ' an' : ''}`, st === 'an' ? 'Bewegungssteuerung an' : st === 'aus' ? 'Bewegungssteuerung aus' : 'Bewegungssteuerung einschalten', () => void motion.enable(st !== 'an'));
  b.dataset.motion = st;
}

function joker(parent: HTMLElement): void {
  const { s, you } = state!;
  const me = s.players.find((p) => p.id === you)!;
  if (s.single || !me.joker) return;
  btn(parent, `knopf joker${state!.joker ? ' an' : ''}`, state!.joker ? 'Joker gesetzt: doppelte Punkte!' : 'Joker setzen (einmal pro Turnier)', () => {
    buzz('tap');
    conn.send({ t: 'f.joker', on: !state!.joker });
  });
}

function head(title: string, small = ''): HTMLElement {
  const h = el('header', 'kopf', page);
  if (small) el('p', 'runde', h, small);
  el('h1', '', h, title);
  return h;
}

const isVip = () => state!.s.vip === state!.you;

function lobby(): void {
  const { s, you } = state!;
  const box = el('section', 'karte', page);
  const me = s.players.find((p) => p.id === you)!;
  el('h1', '', box, `Hallo ${me.name}!`);
  const change = () => {
    saveProfile();
    conn.send({ t: 'f.prof', profile });
    render();
  };
  people(box, change);
  colors(box, change, s.players.filter((p) => p.id !== you && !p.bot).map((p) => p.color));
  motionLine(box);

  const boss = el('section', 'karte', page);
  if (isVip()) {
    el('h2', '', boss, 'Du bist der Chef');
    const rounds = el('div', 'reihe', boss);
    for (const n of FAIR_ROUNDS) btn(rounds, `knopf klein${s.rounds === n ? ' an' : ''}`, `${n} Spiele`, () => command('rounds', n));
    btn(rounds, `knopf klein${s.bots ? ' an' : ''}`, s.bots ? 'Mit Bots' : 'Ohne Bots', () => command('bots'));
    const start = btn(boss, 'knopf los', 'Turnier starten', () => command('start'));
    start.disabled = s.players.length < 2;
    el('h2', '', boss, 'Oder ein einzelnes Spiel');
    const games = el('div', 'spiele', boss);
    for (const g of FAIR_GAMES) btn(games, 'knopf spiel', g.name, () => command('single', g.id)).style.setProperty('--t', g.tint);
  } else {
    const vip = s.players.find((p) => p.id === s.vip);
    el('h2', '', boss, `${s.rounds} Spiele`);
    el('p', '', boss, `${vip?.name ?? 'Der Chef'} startet das Turnier. Schau auf den grossen Bildschirm.`);
  }
  const foot = el('div', 'reihe', boss);
  btn(foot, 'knopf klein', 'Raum verlassen', () => conn.leave());
  install(boss);
}

function choice(): void {
  const { s, you } = state!;
  const small = `Spiel ${s.round} von ${s.rounds}`;
  const chooser = s.players.find((p) => p.id === s.chooser);
  if (s.game && s.choice !== 'rad') head(gameInfo(s.game).name, small);
  else if (s.choice === 'rad') head('Das Glücksrad dreht sich', small);
  else if (s.choice === 'letzter' && s.chooser !== you) head(`${chooser?.name ?? 'Jemand'} sucht aus`, small);
  else {
    const h = head(s.choice === 'letzter' ? 'Du darfst aussuchen!' : 'Was spielen wir?', small);
    clock = el('p', 'zeit', h);
    const list = el('div', 'karten', page);
    for (const id of s.options) {
      const g = gameInfo(id);
      const b = btn(list, `spielkarte${s.votes[you] === id ? ' an' : ''}`, '', () => {
        buzz('tap');
        conn.send({ t: 'f.vote', g: id });
      });
      b.style.setProperty('--t', g.tint);
      el('b', '', b, g.name);
      el('span', '', b, g.goal);
    }
  }
  joker(page);
}

function intro(): void {
  const { s, you } = state!;
  const g = gameInfo(s.game!);
  const box = el('section', 'karte erklaerung', page);
  box.style.setProperty('--t', g.tint);
  el('h1', '', box, g.name);
  el('p', 'wie', box, motion.state === 'an' ? g.how : g.howTouch);
  motionLine(box);
  const ready = s.ready.includes(you);
  const b = btn(box, 'knopf los', ready ? 'Bereit! Warte auf die anderen …' : 'Bereit', () => {
    buzz('tap');
    enterPlayMode();
    conn.send({ t: 'f.ready' });
  });
  b.disabled = ready;
  joker(box);
}

function standing(): { place: number; list: FairToPhoneState['s']['players'] } {
  const { s, you } = state!;
  const list = [...s.players].sort((a, b) => b.points - a.points);
  const mine = s.players.find((p) => p.id === you)!.points;
  return { place: list.filter((p) => p.points > mine).length + 1, list };
}

function result(): void {
  const { s, you } = state!;
  const r = s.result!;
  const rank = r.ranks.findIndex((g) => g.includes(you));
  const before = r.ranks.slice(0, rank).reduce((n, g) => n + g.length, 0);
  const box = el('section', 'karte mitte', page);
  el('p', 'runde', box, gameInfo(s.game!).name);
  el('h1', '', box, rank === 0 ? 'Gewonnen!' : `Platz ${before + 1}`);
  el('p', 'plus', box, `+${r.gained[you] ?? 0} Punkte${r.jokers.includes(you) ? ' mit Joker' : ''}`);
  for (const p of r.prizes) if (p.id === you) el('p', 'preis', box, p.text);
  if (!s.single) el('p', '', box, `Im Turnier: Platz ${standing().place} mit ${s.players.find((p) => p.id === you)!.points} Punkten`);
  if (isVip()) btn(box, 'knopf los', 'Weiter', () => command('next'));
}

function final(): void {
  const { place, list } = standing();
  const box = el('section', 'karte mitte', page);
  el('h1', '', box, place === 1 ? 'Du hast gewonnen!' : `Platz ${place}`);
  const ol = el('ol', 'stand', box);
  for (const p of list) {
    const li = el('li', p.id === state!.you ? 'ich' : '', ol);
    li.style.setProperty('--c', FAIR_COLORS[p.color].hex);
    const n = el('span', '', li);
    n.innerHTML = symbol(p.color);
    n.append(p.name);
    el('b', '', li, String(p.points));
  }
  if (isVip()) {
    btn(box, 'knopf los', 'Noch ein Turnier', () => command('start'));
    btn(box, 'knopf klein', 'Zur Lobby', () => command('lobby'));
  }
}

// ── Nachrichten ──

conn.onState = render;
conn.onEnded = (why) => {
  state = null;
  message = resuming ? '' : why;
  resuming = false;
  render();
};
conn.onMessage = (m) => {
  if (m.t === 'ping') {
    conn.send({ t: 'pong', ts: m.ts });
    return;
  }
  if (!m.t.startsWith('f.')) return;
  const f = m as FairToPhone;
  if (f.t === 'f.state') {
    resuming = false;
    state = f;
    render();
  } else if (f.t === 'f.pad') pad?.update(f);
  else if (f.k === 'golf') location.replace(`${import.meta.env.BASE_URL}golf.html?room=${conn.room}`);
  else {
    if (f.k === 'zieht') pad?.signal();
    if (!buzz(f.k)) {
      // iPhone vibriert im Browser nicht: kurz aufblitzen.
      document.body.classList.remove('blitz');
      void document.body.offsetWidth;
      document.body.classList.add('blitz');
    }
  }
};
motion.onChange = render;
onInstallChange(render);
setInterval(() => {
  if (clock) text(clock, leftEnd ? String(Math.max(0, Math.ceil((leftEnd - performance.now()) / 1000))) : '');
}, 200);

// Neu geladen: mit dem gespeicherten Platz zurück in den Raum.
const session = readSession();
if (session && profile.name && isRoomCode(session.room) && (!urlRoom || urlRoom === session.room)) {
  resuming = true;
  conn.join(session.room);
  document.addEventListener('pointerup', () => {
    enterPlayMode();
    if (motion.state === 'frage') void motion.enable();
  }, { once: true });
}
render();

document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => {
  if (document.body.classList.contains('spielt')) e.preventDefault();
}, { passive: false });
installZoomGuards();
if (params.has('debug')) (window as unknown as { handy: unknown }).handy = { conn, get state() { return state; }, get pad() { return pad; }, motion };
