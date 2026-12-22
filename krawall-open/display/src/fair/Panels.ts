// Tafeln über dem Bild: Lobby, Spielwahl, Erklärung, Countdown, Rangliste, Siegerehrung.
// Sie werden nur neu gebaut, wenn sich etwas Sichtbares geändert hat.

import { FAIR_COLORS, FAIR_GAMES, FAIR_ROUNDS, FAIR_TITLE, gameInfo } from '@krawall/shared';
import type { FairCommand, FairFx, FairPlayer, FairState } from '@krawall/shared';
import { qrSvg } from '../net/qr';
import { chip, node, setText, symbolSvg } from './views/View';

export interface PanelActions {
  /** Nur am Hauptbildschirm. */
  command?: (c: FairCommand, v?: unknown) => void;
  keyboard?: () => void;
  keyboardOn?: () => boolean;
  /** Beitritts-Adresse für die Handys dieses Bildschirms, ohne Code. */
  phoneUrl: () => string | null;
  /** Adresse, unter der Freunde zu Hause ihren Bildschirm verbinden. */
  screenUrl: () => string | null;
}

export class Panels {
  private key = '';
  private box: HTMLElement | null = null;
  private left: HTMLElement | null = null;
  private count = '';
  private readonly big: HTMLElement;
  private readonly quit: HTMLButtonElement;
  private sure = 0;

  constructor(
    private readonly root: HTMLElement,
    calls: HTMLElement,
    private readonly actions: PanelActions,
  ) {
    this.big = node('div', 'f-gross', calls);
    this.quit = node('button', 'f-ende', calls, 'Zur Lobby');
    this.quit.type = 'button';
    this.quit.hidden = true;
    this.quit.addEventListener('click', () => {
      // Zweimal tippen, damit niemand das Turnier aus Versehen abbricht.
      if (performance.now() - this.sure < 3000) this.actions.command?.('lobby');
      else {
        this.sure = performance.now();
        this.quit.textContent = 'Wirklich abbrechen?';
        setTimeout(() => (this.quit.textContent = 'Zur Lobby'), 3000);
      }
    });
  }

  update(s: FairState, screen: string, fx: FairFx[]): void {
    this.quit.hidden = !this.actions.command || s.phase === 'lobby' || s.phase === 'final';
    const key = JSON.stringify([
      s.phase, s.round, s.rounds, s.bots, s.vip, s.votes, s.game, s.options, s.ready, screen, this.actions.phoneUrl(), this.actions.keyboardOn?.(),
      s.players.map((p) => [p.id, p.name, p.color, p.away, p.bot, p.points, p.screen]),
    ]);
    if (key !== this.key) {
      const fresh = !this.key.startsWith(JSON.stringify([s.phase, s.round]).slice(0, -1));
      this.key = key;
      this.build(s, screen, fresh);
    }
    if (this.left && s.left > 0) setText(this.left, String(Math.ceil(s.left)));
    // Countdown und Ausrufe
    const digit = s.phase === 'count' ? String(Math.max(1, Math.ceil(s.left))) : '';
    if (digit && digit !== this.count) this.call(digit);
    this.count = digit;
    for (const e of fx) {
      if (e.k === 'phase.play') this.call('Los!');
      else if (e.k === 'phase.ende') this.call('Schluss!', 2.2);
    }
  }

  private call(text: string, seconds = 0.9): void {
    this.big.textContent = text;
    this.big.style.animation = 'none';
    void this.big.offsetWidth;
    this.big.style.animation = `f-ruf ${seconds}s both`;
  }

  private build(s: FairState, screen: string, fresh: boolean): void {
    this.root.textContent = '';
    this.left = null;
    this.box = node('div', `f-tafel ${s.phase}${fresh ? ' neu' : ''}`, this.root);
    switch (s.phase) {
      case 'lobby':
        this.lobby(s, screen);
        break;
      case 'wahl':
        this.choice(s, fresh);
        break;
      case 'intro':
        this.intro(s);
        break;
      case 'result':
        this.result(s);
        break;
      case 'final':
        this.final(s);
        break;
      default:
        break;
    }
  }

  private button(parent: HTMLElement, text: string, cls: string, run: () => void): HTMLButtonElement {
    const b = node('button', `f-knopf ${cls}`, parent, text);
    b.type = 'button';
    b.addEventListener('click', run);
    return b;
  }

  private lobby(s: FairState, screen: string): void {
    const box = this.box!;
    const { command } = this.actions;
    const join = node('section', 'f-karte beitritt', box);
    node('h1', 'f-titel', join, FAIR_TITLE);
    const url = this.actions.phoneUrl();
    if (url && s.room) {
      const qr = node('div', 'f-qr', join);
      const suffix = screen === 'host' ? '' : `&s=${screen}`;
      qr.innerHTML = qrSvg(`${url}?room=${s.room}${suffix}`);
      node('p', 'f-hinweis', join, 'Handy-Kamera draufhalten und mitspielen');
      const code = node('p', 'f-code', join, s.room);
      code.title = 'Raum-Code';
      node('p', 'f-adresse', join, url.replace(/^https?:\/\//, ''));
    } else node('p', 'f-hinweis', join, 'Verbinde mit dem Server …');

    const side = node('section', 'f-karte wahl', box);
    if (command) {
      node('h2', '', side, 'Turnier');
      const rounds = node('div', 'f-reihe', side);
      for (const n of FAIR_ROUNDS) this.button(rounds, `${n} Spiele`, s.rounds === n ? 'an' : '', () => command('rounds', n));
      const extra = node('div', 'f-reihe', side);
      this.button(extra, s.bots ? 'Bots füllen auf 4 auf' : 'Ohne Bots', s.bots ? 'an' : '', () => command('bots'));
      if (this.actions.keyboard) this.button(extra, this.actions.keyboardOn?.() ? 'Tastatur spielt mit' : 'Mit Tastatur mitspielen', this.actions.keyboardOn?.() ? 'an' : '', this.actions.keyboard);
      const start = this.button(side, 'Turnier starten', 'los', () => command('start'));
      start.disabled = s.players.length < 2;
      node('h2', '', side, 'Oder ein einzelnes Spiel');
      const games = node('div', 'f-spiele', side);
      for (const g of FAIR_GAMES) {
        const b = this.button(games, g.name, 'spiel', () => command('single', g.id));
        b.style.setProperty('--t', g.tint);
        b.disabled = s.players.length < 2;
      }
      const golf = node('a', 'f-knopf spiel golf', games, 'Krawall-Golf: ganze Kurse');
      golf.href = '/golf';
      golf.style.setProperty('--t', '#3f8f4a');
      const far = this.actions.screenUrl();
      if (far && s.room) node('p', 'f-fern', side, `Freunde zu Hause öffnen am Computer oder Fernseher ${far.replace(/^https?:\/\//, '')}?room=${s.room}`);
    } else {
      node('h2', '', side, 'Verbunden');
      node('p', '', side, 'Dieser Bildschirm zeigt das Spiel für alle, die sich hier mit dem Handy anmelden. Höchstens vier Leute.');
      node('p', '', side, 'Der Chef startet das Turnier am Handy oder am Hauptbildschirm.');
    }

    const crew = node('div', 'f-leute', box);
    for (const p of s.players) {
      const c = chip(p, p.bot ? 'Bot' : p.away ? 'weg' : p.id === s.vip ? 'Chef' : p.screen === 'host' ? '' : 'online');
      crew.appendChild(c);
    }
    if (s.players.length === 0) node('p', 'f-leer', crew, 'Noch niemand da. Wer zuerst kommt, ist der Chef.');
  }

  private choice(s: FairState, fresh: boolean): void {
    const box = this.box!;
    const head = node('div', 'f-kopf', box);
    node('p', 'f-runde', head, `Spiel ${s.round} von ${s.rounds}${s.round === s.rounds ? ' – doppelte Punkte!' : ''}`);
    const who = s.players.find((p) => p.id === s.chooser);
    node('h2', 'f-gross2', head, s.choice === 'rad' ? 'Das Glücksrad entscheidet' : s.choice === 'letzter' ? `${who?.name ?? 'Jemand'} darf aussuchen` : 'Was spielen wir?');
    if (s.choice === 'rad') {
      const wrap = node('div', 'f-rad', box);
      const disc = node('div', 'f-scheibe', wrap);
      const n = s.options.length;
      const seg = 360 / n;
      disc.style.background = `conic-gradient(${s.options.map((g, i) => `${gameInfo(g).tint} ${i * seg}deg ${(i + 1) * seg}deg`).join(',')})`;
      s.options.forEach((g, i) => {
        const t = node('span', '', disc, gameInfo(g).name);
        t.style.transform = `rotate(${(i + 0.5) * seg - 90}deg) translateX(var(--weg))`;
      });
      node('i', 'f-zeiger', wrap);
      const at = s.options.indexOf(s.game!);
      const end = 360 * 5 - (at + 0.5) * seg;
      disc.style.transform = fresh ? 'rotate(0deg)' : `rotate(${end}deg)`;
      if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => (disc.style.transform = `rotate(${end}deg)`)));
      return;
    }
    if (!s.game) this.left = node('p', 'f-zeit', head);
    const cards = node('div', 'f-karten', box);
    for (const id of s.options) {
      const g = gameInfo(id);
      const c = node('article', `f-spielkarte${s.game === id ? ' sieger' : s.game ? ' raus' : ''}`, cards);
      c.style.setProperty('--t', g.tint);
      c.dataset.game = id;
      node('h3', '', c, g.name);
      node('p', '', c, g.goal);
      const votes = node('div', 'f-stimmen', c);
      for (const [p, v] of Object.entries(s.votes)) {
        const q = s.players.find((o) => o.id === p);
        if (v !== id || !q) continue;
        const m = node('i', '', votes);
        m.style.setProperty('--c', FAIR_COLORS[q.color].hex);
        m.innerHTML = symbolSvg(q.color);
      }
    }
    node('p', 'f-hinweis hell', box, s.game ? '' : s.choice === 'letzter' ? 'Wer hinten liegt, wählt am Handy' : 'Stimmt am Handy ab');
  }

  private intro(s: FairState): void {
    const g = gameInfo(s.game!);
    const card = node('section', 'f-karte erklaerung', this.box!);
    card.style.setProperty('--t', g.tint);
    if (!s.single) node('p', 'f-runde', card, `Spiel ${s.round} von ${s.rounds}${s.round === s.rounds ? ' – doppelte Punkte!' : ''}`);
    node('h2', 'f-gross2', card, g.name);
    node('p', 'f-ziel', card, g.goal);
    const how = node('dl', '', card);
    node('dt', '', how, 'Mit Bewegung');
    node('dd', '', how, g.how);
    node('dt', '', how, 'Nur mit Tippen');
    node('dd', '', how, g.howTouch);
    const ready = node('div', 'f-bereit', card);
    for (const p of s.players.filter((q) => !q.bot && !q.away)) {
      const c = chip(p, s.ready.includes(p.id) ? 'bereit' : '…');
      c.classList.toggle('off', !s.ready.includes(p.id));
      ready.appendChild(c);
    }
    if (this.actions.command) this.button(card, 'Alle bereit? Los!', 'los', () => this.actions.command!('next'));
  }

  private rows(parent: HTMLElement, s: FairState, list: FairPlayer[], withGain: boolean): void {
    const top = Math.max(1, ...list.map((p) => p.points));
    list.forEach((p, i) => {
      const row = node('li', '', parent);
      row.style.setProperty('--c', FAIR_COLORS[p.color].hex);
      row.style.setProperty('--i', String(i));
      const place = list.findIndex((q) => q.points === p.points) + 1;
      node('b', 'platz', row, `${place}.`);
      const name = node('span', 'name', row);
      name.innerHTML = symbolSvg(p.color);
      name.append(p.name);
      const bar = node('span', 'balken', row);
      const fill = node('i', '', bar);
      fill.style.width = `${(p.points / top) * 100}%`;
      if (withGain) {
        const gain = s.result?.gained[p.id] ?? 0;
        node('span', 'plus', row, `+${gain}${s.result?.jokers.includes(p.id) ? ' Joker!' : ''}`);
      }
      node('b', 'punkte', row, String(p.points));
    });
  }

  private result(s: FairState): void {
    const card = node('section', 'f-karte rangliste', this.box!);
    const r = s.result!;
    const names = (ids: string[]) => ids.map((id) => s.players.find((p) => p.id === id)?.name ?? '').join(' & ');
    node('p', 'f-runde', card, gameInfo(s.game!).name);
    const winners = r.ranks[0] ?? [];
    node('h2', 'f-gross2', card, winners.length > 1 ? `${names(winners)} gewinnen!` : `${names(winners)} gewinnt!`);
    const list = node('ol', 'f-liste', card);
    this.rows(list, s, [...s.players].sort((a, b) => b.points - a.points), true);
    for (const q of r.prizes) node('p', 'f-preis', card, `${names([q.id])}: ${q.text} (+1)`);
    if (this.actions.command) this.button(card, s.single ? 'Zur Lobby' : s.round >= s.rounds ? 'Zur Siegerehrung' : 'Weiter', 'los', () => this.actions.command!('next'));
  }

  private final(s: FairState): void {
    const list = [...s.players].sort((a, b) => b.points - a.points);
    const best = list.filter((p) => p.points === list[0].points);
    const head = node('div', 'f-kopf', this.box!);
    node('p', 'f-runde', head, 'Das Turnier ist vorbei');
    node('h2', 'f-gross2 sieger', head, best.length > 1 ? `${best.map((p) => p.name).join(' & ')} teilen sich den Pokal!` : `${best[0].name} gewinnt Wobble Fair!`);
    const card = node('section', 'f-karte schluss', this.box!);
    this.rows(node('ol', 'f-liste', card), s, list, false);
    if (this.actions.command) {
      const row = node('div', 'f-reihe', card);
      this.button(row, 'Noch ein Turnier', 'los', () => this.actions.command!('start'));
      this.button(row, 'Zur Lobby', '', () => this.actions.command!('lobby'));
    }
  }
}

