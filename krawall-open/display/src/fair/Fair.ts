// Turnierleitung von Wobble Fair: Lobby, Spielwahl, Erklärung, Spiel, Rangliste, Siegerehrung.
// Reine Logik ohne Bildschirm und Netz – so lässt sie sich im Test im Schnelldurchlauf spielen.

import {
  FAIR_BOT_NAMES, FAIR_COLORS, FAIR_GAMES, FAIR_HELD, FAIR_PEOPLE, FAIR_PER_SCREEN, FAIR_POINTS, FAIR_ROUNDS, mulberry32,
} from '@krawall/shared';
import type {
  ChoiceMode, FairCommand, FairFromPhone, FairFx, FairPhase, FairPlayer, FairProfile, FairState, FairToPhone, GameId, PlayerId,
} from '@krawall/shared';
import { GAMES } from './games';
import { idle } from './games/MiniGame';
import type { FairSave } from './golf';
import type { FairInput, MiniGame } from './games/MiniGame';

const STEP = 1 / 60;
const MAX_PLAYERS = 8;
/** So voll wird die Runde mit Bots aufgefüllt. */
const FILL_TO = 4;
const MODES: ChoiceMode[] = ['stimmen', 'rad', 'letzter'];

/** Zuletzt gemeldete Eingaben eines Handys. */
interface Phone {
  seq: number;
  mx: number;
  my: number;
  /** Aufsummiertes Zielen: gemeldet und schon verbraucht. */
  ax: number;
  ay: number;
  dx: number;
  dy: number;
  tx: number;
  ty: number;
  h: number;
  ev: FairInput['ev'];
  lastPad: string;
}

const freshPhone = (): Phone => ({ seq: -1, mx: 0, my: 0, ax: NaN, ay: NaN, dx: 0, dy: 0, tx: 0, ty: 0, h: 0, ev: [], lastPad: '' });
const num = (v: unknown, lo = -1, hi = 1): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);

export interface FairHooks {
  toPhone(id: PlayerId, message: FairToPhone): void;
  /** Etwas Sichtbares hat sich geändert (Phase, Spieler, Stimmen …). */
  changed?(): void;
  /** Wechsel zur Golf-Seite mitten im Turnier. Ohne diesen Haken steht Golf nicht zur Wahl. */
  golf?(save: FairSave): void;
}

export class Fair {
  readonly state: FairState;
  game: MiniGame | null = null;
  /** Ereignisse seit dem letzten `takeFx()`. */
  private fx: FairFx[] = [];
  private readonly phones = new Map<PlayerId, Phone>();
  /** Will mitspielen, kommt aber erst zwischen zwei Spielen dran. */
  private readonly queue = new Map<PlayerId, { profile: FairProfile; screen: string }>();
  private readonly full = new Set<PlayerId>();
  private readonly jokers = new Set<PlayerId>();
  private played: GameId[] = [];
  /** Chef vor dem Ausflug zum Golf: Kommt dieses Handy zurück, ist es wieder der Chef. */
  private chief: PlayerId | null = null;
  private readonly rnd: () => number;
  private acc = 0;
  private padIn = 0;
  private stateIn = 0;
  private dirty = true;
  private readonly tasks = new Map<PlayerId, FairInput>();

  constructor(
    private readonly hooks: FairHooks,
    seed = Date.now() >>> 0,
  ) {
    this.rnd = mulberry32(seed);
    this.state = {
      room: '', phase: 'lobby', left: 0, round: 0, rounds: 5, bots: true, single: false, vip: null, players: [],
      choice: 'stimmen', options: [], votes: {}, chooser: null, game: null, ready: [], result: null, g: null,
    };
    this.sync();
  }

  get humans(): FairPlayer[] {
    return this.state.players.filter((p) => !p.bot);
  }

  private player(id: PlayerId): FairPlayer | undefined {
    return this.state.players.find((p) => p.id === id);
  }

  takeFx(): FairFx[] {
    const out = this.fx;
    this.fx = [];
    return out;
  }

  // ── Handys ──

  hello(id: PlayerId, raw: FairProfile, screen: string): void {
    const profile = cleanProfile(raw);
    const known = this.player(id);
    const phone = this.phones.get(id) ?? freshPhone();
    this.phones.set(id, phone);
    phone.seq = -1;
    phone.ax = phone.ay = NaN;
    phone.lastPad = '';
    if (known) {
      known.away = false;
      known.screen = screen;
      if (id === this.chief || !this.state.vip) this.state.vip = id;
      this.change();
      return;
    }
    const mates = [...this.humans.map((p) => p.screen), ...[...this.queue.values()].map((q) => q.screen)].filter((s) => s === screen).length;
    const all = this.humans.length + this.queue.size;
    if (!this.queue.has(id) && (mates >= FAIR_PER_SCREEN || all >= MAX_PLAYERS)) {
      this.full.add(id);
      this.change();
      return;
    }
    this.full.delete(id);
    this.queue.set(id, { profile, screen });
    this.sync();
    this.change();
  }

  /** Verbindung weg: `gone` = endgültig, sonst spielt bis zur Rückkehr ein Bot. */
  left(id: PlayerId, gone: boolean): void {
    this.queue.delete(id);
    this.full.delete(id);
    const p = this.player(id);
    if (gone) this.phones.delete(id);
    if (p) {
      p.away = true;
      if (gone && this.state.phase === 'lobby') this.state.players = this.state.players.filter((q) => q !== p);
      // Mitten im Turnier: Der Platz bleibt mit Punkten stehen und wird zum Bot.
      else if (gone) p.bot = true;
    }
    this.sync();
    this.change();
  }

  message(id: PlayerId, m: FairFromPhone): void {
    const s = this.state;
    const phone = this.phones.get(id);
    if (m.t === 'f.hello') {
      this.hello(id, m.profile, typeof m.screen === 'string' && m.screen ? m.screen : 'host');
      return;
    }
    const p = this.player(id);
    if (!phone || !p) return;
    switch (m.t) {
      case 'f.in': {
        // Veraltete Pakete (direkter Kanal liefert nicht immer der Reihe nach) überspringen.
        if (typeof m.s !== 'number' || (m.s <= phone.seq && phone.seq - m.s < 1000)) return;
        phone.seq = m.s;
        phone.mx = num(m.mx);
        phone.my = num(m.my);
        phone.tx = num(m.tx);
        phone.ty = num(m.ty);
        phone.h = num(m.h, 0, 255) | 0;
        const ax = num(m.ax, -1e6, 1e6);
        const ay = num(m.ay, -1e6, 1e6);
        if (Math.abs(ax - phone.ax) < 3 && Math.abs(ay - phone.ay) < 3) {
          phone.dx += ax - phone.ax;
          phone.dy += ay - phone.ay;
        }
        phone.ax = ax;
        phone.ay = ay;
        break;
      }
      case 'f.ev':
        if (phone.ev.length < 8) phone.ev.push({ e: m.e, x: m.x === undefined ? undefined : num(m.x), y: m.y === undefined ? undefined : num(m.y), v: m.v === undefined ? undefined : num(m.v, 0, 10), d: typeof m.d === 'string' && m.d.length < 600 ? m.d : undefined });
        break;
      case 'f.prof':
        if (s.phase === 'lobby' || s.phase === 'final') this.dress(p, cleanProfile(m.profile));
        break;
      case 'f.vote':
        this.vote(id, m.g);
        break;
      case 'f.ready':
        if (s.phase === 'intro' && !s.ready.includes(id)) {
          s.ready.push(id);
          this.fx.push({ k: 'bereit', id });
          this.change();
        }
        break;
      case 'f.joker':
        if ((s.phase === 'wahl' || s.phase === 'intro') && p.joker && !s.single) {
          if (m.on) this.jokers.add(id);
          else this.jokers.delete(id);
          this.change();
        }
        break;
      case 'f.cmd':
        if (id === s.vip) this.command(m.c, m.v);
        break;
    }
  }

  private dress(p: FairPlayer, profile: FairProfile): void {
    p.name = profile.name;
    p.person = profile.person;
    if (!this.state.players.some((q) => q !== p && !q.bot && q.color === profile.color)) {
      const bot = this.state.players.find((q) => q.bot && q.color === profile.color);
      if (bot) bot.color = p.color;
      p.color = profile.color;
    }
    this.change();
  }

  /** Neue aufnehmen, Bots nachfüllen, Chef bestimmen – nur, wenn gerade kein Spiel läuft. */
  private sync(): void {
    const s = this.state;
    const open = s.phase === 'lobby' || s.phase === 'result' || s.phase === 'wahl';
    if (open) {
      for (const [id, q] of this.queue) {
        // Mitten im Turnier übernimmt man den Platz (und die Punkte) eines Bots.
        const bot = s.players.find((p) => p.bot);
        const used = new Set(s.players.filter((p) => p !== bot).map((p) => p.color));
        let color = q.profile.color;
        if (used.has(color)) color = FAIR_COLORS.findIndex((_, i) => !used.has(i));
        const p: FairPlayer = { id, name: q.profile.name, person: q.profile.person, color, bot: false, away: false, screen: q.screen, points: 0, wins: 0, joker: true };
        if (bot) {
          p.points = bot.points;
          p.wins = bot.wins;
          s.players[s.players.indexOf(bot)] = p;
        } else s.players.push(p);
        this.queue.delete(id);
      }
    }
    if (s.phase === 'lobby') {
      const humans = this.humans;
      const want = humans.length === 0 ? 0 : s.bots ? FILL_TO : 2;
      let bots = s.players.filter((p) => p.bot).slice(0, Math.max(0, want - humans.length));
      s.players = humans;
      for (const b of bots) this.addBot(b);
      while (s.players.length < want) this.addBot();
      bots = [];
    }
    const here = this.humans.filter((p) => !p.away);
    if (!here.some((p) => p.id === s.vip)) s.vip = here[0]?.id ?? null;
  }

  private addBot(old?: FairPlayer): void {
    const s = this.state;
    const colors = new Set(s.players.map((p) => p.color));
    const people = new Set(s.players.map((p) => p.person));
    const names = new Set(s.players.map((p) => p.name));
    const free = FAIR_COLORS.findIndex((_, i) => !colors.has(i));
    const color = old && !colors.has(old.color) ? old.color : free;
    const person = (FAIR_PEOPLE.find((q) => !people.has(q.id)) ?? FAIR_PEOPLE[s.players.length % FAIR_PEOPLE.length]).id;
    let n = 1;
    while (s.players.some((p) => p.id === `bot${n}`)) n++;
    s.players.push({
      id: `bot${n}`, name: old?.name ?? FAIR_BOT_NAMES.find((q) => !names.has(q)) ?? `Bot ${n}`, color, person: old && !people.has(old.person) ? old.person : person,
      bot: true, away: false, screen: 'host', points: 0, wins: 0, joker: false,
    });
  }

  // ── Ablauf ──

  /** Vom Chef-Handy oder per Klick am grossen Bildschirm. */
  command(c: FairCommand, v?: unknown): void {
    const s = this.state;
    switch (c) {
      case 'start':
        if ((s.phase === 'lobby' || s.phase === 'final') && s.players.length >= 2) this.startTournament();
        break;
      case 'single':
        if (s.phase === 'lobby' && s.players.length >= 2 && typeof v === 'string' && (v in GAMES || (v === 'golf' && this.hooks.golf))) {
          s.single = true;
          s.round = 1;
          this.intro(v as GameId);
        }
        break;
      case 'rounds':
        if (s.phase === 'lobby' && (FAIR_ROUNDS as readonly unknown[]).includes(v)) s.rounds = v as number;
        break;
      case 'bots':
        if (s.phase === 'lobby') {
          s.bots = v === undefined ? !s.bots : Boolean(v);
          this.sync();
        }
        break;
      case 'next':
        // Weiter, ohne zu warten.
        if (s.phase === 'intro') this.enter('count', 3);
        else if (s.phase === 'result') this.afterResult();
        else if (s.phase === 'final') this.toLobby();
        break;
      case 'lobby':
        this.toLobby();
        break;
    }
    this.change();
  }

  private startTournament(): void {
    const s = this.state;
    s.single = false;
    s.round = 0;
    this.played = [];
    for (const p of s.players) {
      p.points = 0;
      p.wins = 0;
      p.joker = !p.bot;
    }
    this.nextRound();
  }

  private toLobby(): void {
    const s = this.state;
    this.game = null;
    s.players = s.players.filter((p) => !p.bot || this.phones.has(p.id)).filter((p) => this.phones.has(p.id));
    Object.assign(s, { g: null, game: null, result: null, round: 0, single: false, options: [], votes: {}, chooser: null, ready: [] });
    for (const p of s.players) {
      p.points = 0;
      p.wins = 0;
      p.joker = true;
    }
    this.jokers.clear();
    this.enter('lobby', 0);
  }

  private enter(phase: FairPhase, left: number): void {
    // Das Handy baut seine Bedienfläche neu auf und braucht die Anzeige dann noch einmal.
    for (const p of this.phones.values()) p.lastPad = '';
    this.state.phase = phase;
    this.state.left = left;
    this.fx.push({ k: `phase.${phase}` });
    this.sync();
    this.change();
  }

  private nextRound(): void {
    const s = this.state;
    s.round++;
    s.result = null;
    s.g = null;
    this.game = null;
    this.jokers.clear();
    const all = FAIR_GAMES.map((g) => g.id).filter((id) => id !== 'golf' || this.hooks.golf);
    if (this.played.length >= all.length) this.played = this.played.slice(-1);
    const free = all.filter((id) => !this.played.includes(id));
    for (let i = free.length - 1; i > 0; i--) {
      const j = Math.floor(this.rnd() * (i + 1));
      [free[i], free[j]] = [free[j], free[i]];
    }
    s.votes = {};
    s.chooser = null;
    s.game = null;
    s.choice = MODES[(s.round - 1) % MODES.length];
    if (free.length === 1) s.choice = 'rad';
    if (s.choice === 'rad') {
      s.options = free;
      s.game = free[Math.floor(this.rnd() * free.length)];
      this.enter('wahl', 6.5);
      return;
    }
    s.options = free.slice(0, 3);
    if (s.choice === 'letzter') s.chooser = [...s.players].sort((a, b) => a.points - b.points || Number(a.bot) - Number(b.bot))[0].id;
    this.enter('wahl', 14);
  }

  private vote(id: PlayerId, g: GameId): void {
    const s = this.state;
    if (s.phase !== 'wahl' || s.game || !s.options.includes(g) || (s.choice === 'letzter' && s.chooser !== id)) return;
    s.votes[id] = g;
    this.fx.push({ k: 'stimme', id });
    this.change();
  }

  private choose(): void {
    const s = this.state;
    if (s.choice === 'letzter') s.game = s.votes[s.chooser ?? ''] ?? s.options[0];
    else {
      const count = (g: GameId) => Object.values(s.votes).filter((v) => v === g).length;
      const top = Math.max(...s.options.map(count));
      const best = s.options.filter((g) => count(g) === top);
      s.game = best[Math.floor(this.rnd() * best.length)];
    }
    s.left = 2.4;
    this.fx.push({ k: 'gewaehlt' });
    this.change();
  }

  private intro(id: GameId): void {
    const s = this.state;
    s.game = id;
    s.ready = [];
    s.result = null;
    this.played.push(id);
    this.sync();
    this.game = id === 'golf' ? null : GAMES[id](s.players.map((p) => ({ id: p.id, bot: p.bot, person: p.person })), Math.floor(this.rnd() * 1e9));
    s.g = this.game?.state ?? null;
    this.enter('intro', 40);
  }

  /** Stand für den Ausflug zum Golf. */
  private pack(): FairSave {
    return JSON.parse(JSON.stringify({ state: { ...this.state, g: null }, jokers: [...this.jokers], played: this.played })) as FairSave;
  }

  /** Zurück vom Golf. Ohne Plätze (abgebrochen) geht es ohne Punkte weiter. */
  restore(save: FairSave, ranks?: PlayerId[][]): void {
    const s = this.state;
    const { room } = s;
    Object.assign(s, save.state, { room, g: null, left: 0 });
    this.chief = save.state.vip;
    this.played = [...save.played];
    this.jokers.clear();
    for (const id of save.jokers) this.jokers.add(id);
    // Die Handys melden sich gleich wieder; bis dahin sind sie weg.
    for (const p of s.players) if (!p.bot) p.away = true;
    const known = ranks?.map((g) => g.filter((id) => this.player(id))).filter((g) => g.length > 0);
    if (known?.length) this.finish({ ranks: known, prizes: [] });
    else this.afterResult();
  }

  private finish({ ranks, prizes } = this.game!.result()): void {
    const s = this.state;
    const gained: Record<PlayerId, number> = {};
    const factor = s.round === s.rounds && !s.single ? 2 : 1;
    let place = 0;
    for (const group of ranks) {
      for (const id of group) {
        gained[id] = FAIR_POINTS[Math.min(place, FAIR_POINTS.length - 1)] * factor * (this.jokers.has(id) ? 2 : 1);
        if (place === 0) this.player(id)!.wins++;
      }
      place += group.length;
    }
    for (const q of prizes) gained[q.id] = (gained[q.id] ?? 0) + 1;
    for (const p of s.players) p.points += gained[p.id] ?? 0;
    const jokers = [...this.jokers];
    for (const id of jokers) this.player(id)!.joker = false;
    this.jokers.clear();
    s.result = { ranks, gained, jokers, prizes };
    this.enter('result', 14);
  }

  private afterResult(): void {
    const s = this.state;
    if (s.single) this.toLobby();
    else if (s.round >= s.rounds) {
      this.game = null;
      s.g = null;
      this.enter('final', 0);
    } else this.nextRound();
  }

  /** Eine Bildzeit weiter. Rechnet das Spiel in festen Schritten, damit es überall gleich schnell läuft. */
  update(dt: number): void {
    const s = this.state;
    if (s.left > 0) s.left = Math.max(0, s.left - dt);
    const here = this.humans.filter((p) => !p.away);
    switch (s.phase) {
      case 'wahl':
        if (!s.game) {
          const voters = s.choice === 'letzter' ? s.players.filter((p) => p.id === s.chooser) : here;
          const bot = s.choice === 'letzter' && voters[0] && (voters[0].bot || voters[0].away);
          if (bot && s.left < 11 && !s.votes[voters[0].id]) this.vote(voters[0].id, s.options[Math.floor(this.rnd() * s.options.length)]);
          if (s.left <= 0 || (voters.length > 0 && voters.every((p) => s.votes[p.id]))) this.choose();
        } else if (s.left <= 0) this.intro(s.game);
        break;
      case 'intro':
        if (here.length === 0 ? s.left < 35 : s.left <= 0 || (s.left < 37 && here.every((p) => s.ready.includes(p.id)))) this.enter('count', 3);
        break;
      case 'count':
        if (s.left <= 0) {
          for (const p of this.phones.values()) p.ev = [];
          this.enter('play', 0);
          if (s.game === 'golf') this.hooks.golf?.(this.pack());
        }
        break;
      case 'play':
        this.play(dt);
        break;
      case 'ende':
        if (s.left <= 0) this.finish();
        break;
      case 'result':
        if (s.left <= 0) this.afterResult();
        break;
      default:
        break;
    }
    this.report(dt);
  }

  private play(dt: number): void {
    const { game } = this;
    if (!game) return;
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= STEP && !game.over) {
      this.acc -= STEP;
      this.tasks.clear();
      game.step(STEP, (id) => this.input(id));
      for (const f of game.fx) this.fx.push(f);
      game.fx.length = 0;
      for (const b of game.buzz) this.hooks.toPhone(b.id, { t: 'f.fx', k: b.k });
      game.buzz.length = 0;
    }
    if (game.over) this.enter('ende', 2.6);
  }

  /** Eingabe für einen Rechenschritt: vom Handy, sonst vom Bot. Mehrfaches Fragen liefert dasselbe. */
  private input(id: PlayerId): FairInput {
    const cached = this.tasks.get(id);
    if (cached) return cached;
    const p = this.player(id);
    const phone = this.phones.get(id);
    let out: FairInput;
    if (!p || p.bot || p.away || !phone) out = this.game!.bot(id, STEP);
    else {
      // Das Zielen weich verteilen: Nachrichten kommen seltener als Rechenschritte.
      const ax = Math.abs(phone.dx) < 0.0005 ? phone.dx : phone.dx * 0.45;
      const ay = Math.abs(phone.dy) < 0.0005 ? phone.dy : phone.dy * 0.45;
      phone.dx -= ax;
      phone.dy -= ay;
      out = {
        ...idle(), mx: phone.mx, my: phone.my, ax, ay, tx: phone.tx, ty: phone.ty,
        a: (phone.h & FAIR_HELD.a) !== 0, b: (phone.h & FAIR_HELD.b) !== 0, c: (phone.h & FAIR_HELD.c) !== 0, sensor: (phone.h & FAIR_HELD.sensor) !== 0, ev: phone.ev,
      };
      phone.ev = [];
    }
    this.tasks.set(id, out);
    return out;
  }

  // ── Anzeige am Handy ──

  private change(): void {
    this.dirty = true;
  }

  private report(dt: number): void {
    this.stateIn -= dt;
    this.padIn -= dt;
    if (this.dirty || this.stateIn <= 0) {
      if (this.dirty) this.hooks.changed?.();
      this.dirty = false;
      this.stateIn = 1;
      const { g: _g, ...s } = this.state;
      // Wer den Joker setzt, bleibt bis zur Rangliste geheim.
      for (const id of this.phones.keys()) {
        this.hooks.toPhone(id, { t: 'f.state', you: id, s, joker: this.jokers.has(id), ...(this.full.has(id) ? { full: true } : {}) });
      }
    }
    if (this.padIn <= 0 && this.game && (this.state.phase === 'play' || this.state.phase === 'count')) {
      this.padIn = 0.1;
      for (const [id, phone] of this.phones) {
        const p = this.player(id);
        if (!p) continue;
        const pad: Record<string, unknown> = { t: 'f.pad', ...this.game.pad(id) };
        for (const k of ['a', 'b']) if (typeof pad[k] === 'number') pad[k] = Math.round(Math.min(1, Math.max(0, pad[k] as number)) * 20) / 20;
        const text = JSON.stringify(pad);
        if (text === phone.lastPad) continue;
        phone.lastPad = text;
        this.hooks.toPhone(id, pad as unknown as FairToPhone);
      }
    }
  }
}

function cleanProfile(raw: FairProfile | undefined): FairProfile {
  const name = typeof raw?.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 12) : '';
  return {
    name: name || 'Gast',
    person: FAIR_PEOPLE.some((p) => p.id === raw?.person) ? raw!.person : FAIR_PEOPLE[0].id,
    color: Number.isInteger(raw?.color) && raw!.color >= 0 && raw!.color < FAIR_COLORS.length ? raw!.color : 0,
  };
}
