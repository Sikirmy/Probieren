// HUD als DOM-Overlay über dem Canvas: Lobby, globale Anzeigen und ein Kachel-HUD pro Spieler-Kamera.

import { GAME_TITLE, RAD2DEG } from '@krawall/shared';
import type { ShotAngle, SurfaceType } from '@krawall/shared';
import type { ViewRect } from '../render/layout';
import { JoinCard } from './JoinCard';
import { OverviewHud } from './OverviewHud';
import { LobbyScreen } from './LobbyScreen';

const SURFACE_LABEL: Record<SurfaceType, string> = {
  fairway: 'Fairway',
  green: 'Grün',
  rough: 'Rough',
  sand: 'Sand',
  ice: 'Eis',
  wood: 'Holz',
  rock: 'Fels',
  water: 'Wasser',
};

export interface TileState {
  /** Punktestand im Match. */
  points: number;
  strokes: number;
  /** Distanz Ball -> Loch und Spieler -> Ball in m. */
  holeDistance: number;
  ballDistance: number;
  /** Richtung zu Loch bzw. Ball relativ zur Blickrichtung (rad, + = links). */
  holeBearing: number;
  ballBearing: number;
  inShotRange: boolean;
  /** null = lädt nicht, sonst 0..overchargeMax. */
  charge: number | null;
  angleIndex: number;
  /** Rest-Cooldown des Hechtsprungs in s. */
  diveCooldown: number;
  surface: SurfaceType | null;
  finished: boolean;
  /** Item-Slots (null = leer) und der gewählte Slot. */
  items: (TileItem | null)[];
  /** Item-Roulette: Slot, der sich gerade dreht, und das Icon, das gerade vorbeizieht; null = keins. */
  roulette: { slot: number; icon: string } | null;
  slot: number;
  /** Hinweis, solange die Item-Karte gehalten wird ('' = keiner). */
  aim: string;
  /** Ein Suchdackel hat diesen Spieler erfasst. */
  locked: boolean;
  /** Ein fremder Sniper-Laser liegt auf diesem Spieler. */
  lasered: boolean;
  /** Zielfernrohr: Ladung 0..1, -1 = nicht im Anschlag. `scopeOnTarget` = Fadenkreuz auf einem Gegner. */
  scope: number;
  scopeOnTarget: boolean;
  /** Restzeiten der Effekte in s (0 = aus). */
  stun: number;
  shield: number;
  espresso: number;
  invulnerable: number;
  /** Meilenstein 6. */
  giant: number;
  invisible: number;
  blind: number;
  superShot: boolean;
  /** Text der Kontext-Taste ('' = keine), z. B. "E · Einsteigen". */
  interact: string;
  /** Wind relativ zur Blickrichtung (rad, 0 = Rückenwind) und Stärke 0–3. */
  windBearing: number;
  windStrength: number;
}

/** Ein Item in der Kachel: Icon, was es tut, Farbe der Kategorie, Ladungen. */
export interface TileItem {
  icon: string;
  short: string;
  color: string;
  charges: number;
}

/** Womit die Kachel gesteuert wird – bestimmt Hinweise und die Verbindungsanzeige. */
export type TileLink =
  | { kind: 'keyboard' }
  | { kind: 'gamepad' }
  | { kind: 'bot' }
  | { kind: 'phone'; connected: boolean; rtt: number; /** Restsekunden, die der Platz noch reserviert ist. */ graceLeft: number; /** Eingabe kommt direkt (WebRTC). */ direct?: boolean };

/** Zeile der laufenden Rangliste in der freien Kachel. */
export interface SpareRow {
  name: string;
  colorHex: string;
  info: string;
}

/** Zeile der Ergebnistafel nach einem Loch bzw. am Ende des Matches. */
export interface ResultRow {
  /** Rang nach Gesamtpunkten, z. B. "1." */
  rank: string;
  name: string;
  colorHex: string;
  /** Punkte-Erklärung, z. B. "1. im Loch +100 · Par gespielt +5". */
  detail: string;
  /** Punkte dieses Lochs, z. B. "+105" (leer im Endstand). */
  gain: string;
  total: string;
  highlight: boolean;
  /** Teamfarbe (Modus Teams) – erscheint als Ring um den Farbpunkt. */
  teamHex?: string;
}

/** Ein Team auf der Ergebnistafel. */
export interface ResultTeam {
  name: string;
  colorHex: string;
  total: string;
  gain: string;
  highlight: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, html = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.innerHTML = html;
  parent.appendChild(node);
  return node;
}

/** HUD einer Kachel: Name + Farbe, Schlag-Anzeige (Power, Winkel), Werte, Hinweise. */
export class TileHud {
  readonly root: HTMLDivElement;
  private readonly stats: HTMLDivElement;
  private readonly shot: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly powerLabel: HTMLDivElement;
  private readonly angleNodes: HTMLDivElement[] = [];
  private readonly toastNode: HTMLDivElement;
  private readonly diveChip: HTMLDivElement;
  private readonly linkChip: HTMLSpanElement;
  private readonly lost: HTMLDivElement;
  private readonly place: HTMLDivElement;
  private readonly slotNodes: HTMLDivElement[] = [];
  private readonly alert: HTMLDivElement;
  private readonly aimNode: HTMLDivElement;
  private readonly effectChip: HTMLDivElement;
  private readonly interactChip: HTMLDivElement;
  private readonly blindNode: HTMLDivElement;
  private readonly scopeNode: HTMLDivElement;
  private readonly scopeRing: HTMLDivElement;
  private lastAlert = '';
  private readonly teamChip: HTMLSpanElement;
  private lastItems = '';
  private toastTimer = 0;
  private lastStats = '';
  /** Hinweis in der leeren Power-Leiste – hängt davon ab, womit der Spieler steuert. */
  private shotHint = '';

  constructor(
    parent: HTMLElement,
    name: string,
    colorHex: string,
    angles: ShotAngle[],
    private readonly overchargeMax: number,
  ) {
    this.root = el('div', 'tile', parent);
    this.root.style.setProperty('--player', colorHex);
    const tag = el('div', 'tag card', this.root, '<span class="dot"></span>');
    // Der Name kommt vom Handy: als Text einsetzen, nie als HTML.
    el('span', 'tag-name', tag).textContent = name;
    this.linkChip = el('span', 'phone', tag);
    this.teamChip = el('span', 'team-chip', tag);
    this.teamChip.hidden = true;
    this.stats = el('div', 'stats card', this.root);
    this.toastNode = el('div', 'toast', this.root);
    this.place = el('div', 'place card', this.root);
    this.lost = el('div', 'lost', this.root);

    this.shot = el('div', 'shot card', this.root);
    const angleRow = el('div', 'angles', this.shot);
    for (const a of angles) {
      this.angleNodes.push(el('div', 'angle', angleRow, `${a.deg}°<small>${a.label}</small>`));
    }
    const power = el('div', 'power', this.shot);
    const full = 100 / overchargeMax;
    const over = el('div', 'over', power);
    over.style.left = `${full}%`;
    this.fill = el('div', 'fill', power);
    const mark = el('div', 'mark', power);
    mark.style.left = `calc(${full}% - 1px)`;
    this.powerLabel = el('div', 'label', power);

    const chips = el('div', 'chips', this.root);
    this.effectChip = el('div', 'chip', chips);
    this.diveChip = el('div', 'chip', chips);

    // Item-Slots am linken Rand, Lock-on-Warnung oben in der Mitte.
    const slots = el('div', 'slots', this.root);
    for (let i = 0; i < 3; i++) this.slotNodes.push(el('div', 'slot', slots));
    this.alert = el('div', 'alert', this.root, '⚠ Suchdackel im Anflug – Hechtsprung!');
    this.aimNode = el('div', 'aim-hint', this.root);
    this.interactChip = el('div', 'interact card', this.root);
    // Zielfernrohr: runder Ausschnitt, Fadenkreuz, Ladering.
    this.scopeNode = el('div', 'scope-overlay', this.root, '<div class="scope-lens"><div class="scope-cross"></div><div class="scope-ring"></div></div><div class="scope-text"></div>');
    this.scopeRing = this.scopeNode.querySelector('.scope-ring') as HTMLDivElement;
    // Blendung (Paparazzo) liegt über der ganzen Kachel.
    this.blindNode = el('div', 'blind-overlay', this.root, '<span>📸 Geblendet!</span>');
  }

  /** Modus Teams: Teamname neben dem Namen. */
  setTeam(team: { name: string; hex: string } | null): void {
    this.teamChip.hidden = !team;
    this.teamChip.textContent = team?.name ?? '';
    this.teamChip.style.background = team?.hex ?? '';
  }

  /**
   * Kachel auf ihren Bildschirmbereich legen; bei mehreren Kacheln mit farbigem Rahmen.
   * `scale` verkleinert die Anzeigen in kleinen Kacheln.
   */
  layout(rect: ViewRect, framed: boolean, scale: number): void {
    const s = this.root.style;
    s.left = `${rect.x * 100}%`;
    s.top = `${rect.y * 100}%`;
    s.width = `${rect.w * 100}%`;
    s.height = `${rect.h * 100}%`;
    s.setProperty('--s', scale.toFixed(3));
    this.root.classList.toggle('framed', framed);
  }

  toast(text: string, seconds = 2.2): void {
    this.toastNode.textContent = text;
    this.toastNode.classList.add('show');
    this.toastTimer = seconds;
  }

  clearToast(): void {
    this.toastTimer = 0;
    this.toastNode.classList.remove('show');
  }

  /** Verbindungsanzeige: Latenz neben dem Namen (nur mit Debug-Overlay), Hinweis bei getrenntem Handy. */
  setLink(link: TileLink, showLatency: boolean): void {
    let chip = '';
    let lost = '';
    if (link.kind === 'keyboard') {
      chip = '⌨';
      this.shotHint = 'F halten = aufladen · loslassen = Schlag';
    } else if (link.kind === 'gamepad') {
      chip = '🎮';
      this.shotHint = 'RT halten = aufladen · loslassen = Schlag';
    } else if (link.kind === 'bot') {
      chip = '🤖';
      this.shotHint = '';
    } else {
      this.shotHint = 'Schlag-Button am Handy halten';
      if (!link.connected) {
        chip = '📵';
        lost = `📵 Handy getrennt\nPlatz bleibt noch ${Math.max(0, Math.ceil(link.graceLeft))} s frei`;
      } else if (showLatency) {
        chip = `${link.direct ? '⚡' : '📱'} ${link.rtt.toFixed(0)} ms`;
      }
    }
    if (this.linkChip.textContent !== chip) this.linkChip.textContent = chip;
    if (this.lost.textContent !== lost) this.lost.textContent = lost;
    this.lost.classList.toggle('show', lost !== '');
  }

  /** Neues Item: Der Slot leuchtet kurz auf. */
  flashSlot(index: number): void {
    const node = this.slotNodes[index];
    if (!node) return;
    node.classList.remove('new');
    void node.offsetWidth;
    node.classList.add('new');
  }

  /** Eingelocht: Platz, Schläge und Zeit bleiben in der Kachel stehen. */
  setPlace(text: string): void {
    if (this.place.textContent !== text) this.place.textContent = text;
    this.place.classList.toggle('show', text !== '');
  }

  update(dt: number, state: TileState): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastNode.classList.remove('show');
    }

    // Pfeil dreht sich in die Richtung, in der Loch bzw. Ball relativ zur Kamera liegen.
    const arrow = (bearing: number) =>
      `<span class="arrow" style="transform: rotate(${(-bearing * RAD2DEG).toFixed(0)}deg)">↑</span>`;
    const stats =
      `<div><span class="big">${state.points}</span> ${Math.abs(state.points) === 1 ? 'Punkt' : 'Punkte'}</div>` +
      `<div>${state.strokes} ${state.strokes === 1 ? 'Schlag' : 'Schläge'}</div>` +
      (state.finished
        ? ''
        : `<div>${arrow(state.holeBearing)} Loch ${state.holeDistance.toFixed(0)} m</div>` +
          `<div>${arrow(state.ballBearing)} Ball ${state.ballDistance.toFixed(0)} m</div>` +
          `<div style="opacity:.75">${state.surface ? SURFACE_LABEL[state.surface] : 'in der Luft'}</div>` +
          // Wind: Pfeil zeigt, wohin er weht (nach oben = mit dem Schlag). Auf 10° gerundet, damit das DOM ruhig bleibt.
          (state.windStrength > 0.05
            ? `<div class="wind-line">🌬️ ${arrow(Math.round(state.windBearing / 0.1745) * 0.1745)} Wind ${state.windStrength.toFixed(1)}</div>`
            : ''));
    // Das DOM nur anfassen, wenn sich die Anzeige wirklich ändert.
    if (stats !== this.lastStats) {
      this.stats.innerHTML = stats;
      this.lastStats = stats;
    }

    this.shot.classList.toggle('show', state.inShotRange && !state.finished && state.scope < 0);
    this.angleNodes.forEach((node, i) => node.classList.toggle('active', i === state.angleIndex));
    const charge = state.charge ?? 0;
    this.fill.style.setProperty('--p', `${(charge / this.overchargeMax) * 100}%`);
    const label = state.charge === null ? this.shotHint : `${Math.round(charge * 100)} %`;
    if (this.powerLabel.textContent !== label) this.powerLabel.textContent = label;

    // Items: nur anfassen, wenn sich etwas geändert hat.
    const aiming = state.aim !== '';
    const spin = state.roulette;
    const items = `${state.items.map((item) => (item ? `${item.icon}${item.charges}` : '')).join('|')}#${state.slot}#${aiming}#${spin ? spin.slot + spin.icon : ''}`;
    if (items !== this.lastItems) {
      this.lastItems = items;
      this.slotNodes.forEach((node, i) => {
        const item = state.items[i] ?? null;
        node.textContent = '';
        if (item) {
          el('span', 'slot-icon', node).textContent = item.icon;
          el('span', 'slot-label', node).textContent = item.short;
          if (item.charges > 1) el('span', 'slot-count', node).textContent = `×${item.charges}`;
          node.style.setProperty('--cat', item.color);
        }
        if (spin && spin.slot === i && !item) el('span', 'slot-icon', node).textContent = spin.icon;
        node.classList.toggle('spinning', spin !== null && spin.slot === i && !item);
        node.classList.toggle('filled', item !== null);
        node.classList.toggle('active', i === state.slot && item !== null);
        node.classList.toggle('aiming', i === state.slot && item !== null && aiming);
      });
    }
    if (this.aimNode.textContent !== state.aim) this.aimNode.textContent = state.aim;
    this.aimNode.classList.toggle('show', aiming && !state.finished);
    const warn = (state.locked || state.lasered) && !state.finished;
    const alertText = state.lasered ? '🔴 Sniper-Laser auf dir – weg da!' : '⚠ Suchdackel im Anflug – Hechtsprung!';
    if (alertText !== this.lastAlert) {
      this.alert.textContent = alertText;
      this.lastAlert = alertText;
    }
    this.alert.classList.toggle('show', warn);
    this.root.classList.toggle('locked', warn);

    const scoped = state.scope >= 0 && !state.finished;
    this.scopeNode.classList.toggle('show', scoped);
    if (scoped) {
      const ready = state.scope >= 1;
      this.scopeRing.style.setProperty('--p', `${Math.round(Math.min(1, state.scope) * 100)}%`);
      this.scopeNode.classList.toggle('ready', ready);
      this.scopeNode.classList.toggle('on-target', state.scopeOnTarget);
      const text = ready ? 'Bereit – loslassen = Schuss' : 'Lädt … zu früh loslassen bricht ab';
      const node = this.scopeNode.lastElementChild as HTMLElement;
      if (node.textContent !== text) node.textContent = text;
    }

    const effects: string[] = [];
    if (state.stun > 0) effects.push(`💫 ${state.stun.toFixed(1)} s`);
    if (state.shield > 0) effects.push(`🛡️ ${Math.ceil(state.shield)} s`);
    if (state.espresso > 0) effects.push(`☕ ${Math.ceil(state.espresso)} s`);
    if (state.invulnerable > 0) effects.push(`✨ geschützt ${Math.ceil(state.invulnerable)} s`);
    if (state.giant > 0) effects.push(`🥨 Riese ${Math.ceil(state.giant)} s`);
    if (state.invisible > 0) effects.push(`🌫️ unsichtbar ${Math.ceil(state.invisible)} s`);
    if (state.superShot) effects.push('🚀 Düsen-Schlag bereit');
    const effectText = effects.join(' · ');
    if (this.effectChip.textContent !== effectText) this.effectChip.textContent = effectText;
    this.effectChip.classList.toggle('show', effectText !== '');

    if (this.interactChip.textContent !== state.interact) this.interactChip.textContent = state.interact;
    this.interactChip.classList.toggle('show', state.interact !== '' && !state.finished);
    this.blindNode.style.opacity = state.blind > 0 ? String(Math.min(1, state.blind / 1.2)) : '0';

    this.diveChip.classList.toggle('show', state.diveCooldown > 0);
    if (state.diveCooldown > 0) this.diveChip.textContent = `💨 Hechtsprung ${state.diveCooldown.toFixed(1)} s`;
  }

  dispose(): void {
    this.root.remove();
  }
}

export class Hud {
  readonly lobby: LobbyScreen;
  readonly overview: OverviewHud;
  /** Beitritts-Karte während einer Runde (Taste J), für Nachzügler. */
  readonly join: JoinCard;
  readonly tiles: TileHud[] = [];
  private readonly tileLayer: HTMLDivElement;
  private readonly holeCard: HTMLDivElement;
  private readonly timer: HTMLDivElement;
  private readonly time: HTMLDivElement;
  private readonly timeSub: HTMLDivElement;
  private readonly final: HTMLDivElement;
  private readonly finalNumber: HTMLDivElement;
  private readonly finalLabel: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  /** Kurs-Vorschau: Kino-Balken, Loch-Titel und Fortschritt. */
  private readonly intro: HTMLDivElement;
  private readonly introBar: HTMLElement;
  private readonly result: HTMLDivElement;
  private readonly emoteFeed: HTMLDivElement;
  private readonly note: HTMLDivElement;
  private readonly help: HTMLDivElement;
  private readonly debug: HTMLPreElement;
  private readonly feedBox: HTMLDivElement;
  private readonly spare: HTMLDivElement;
  private readonly spareTitle: HTMLDivElement;
  private readonly spareRows: HTMLDivElement;
  private readonly spareFoot: HTMLDivElement;
  private resultHint: HTMLDivElement | null = null;
  private lastSub = '';
  private lastSpare = '';

  constructor(private readonly root: HTMLElement) {
    this.tileLayer = el('div', 'tiles', root);
    this.overview = new OverviewHud(root);
    this.feedBox = el('div', 'feed', root);
    this.spare = el('div', 'spare hidden', root);
    this.spareTitle = el('div', 'spare-title', this.spare);
    this.spareRows = el('div', 'spare-rows', this.spare);
    this.spareFoot = el('div', 'spare-foot', this.spare);
    this.holeCard = el('div', 'hole-card card', root);
    const timer = (this.timer = el('div', 'timer card', root));
    this.time = el('div', 'time', timer, '0:00');
    this.timeSub = el('div', 'sub', timer);
    this.final = el('div', 'final', root);
    this.finalNumber = el('div', 'final-number', this.final);
    this.finalLabel = el('div', 'final-label', this.final);
    this.help = el(
      'div',
      'help card hidden',
      root,
      [
        ['W A S D', 'laufen'],
        ['← → / Maus', 'zielen (Klick fängt die Maus)'],
        ['Leertaste', 'springen'],
        ['Shift', 'Hechtsprung'],
        ['F / Mausklick', 'Schlag: halten & loslassen'],
        ['↑ ↓ / 1–5', 'Schlagwinkel'],
        ['V', 'Schläger (Nahkampf)'],
        ['X · Tab · Z', 'Item: halten = zielen, loslassen = einsetzen · wechseln · wegwerfen'],
        ['E', 'Cart ein-/aussteigen'],
        ['R', 'zurück zum Checkpoint'],
        ['⌫ · Esc', 'Runde neu starten · zur Lobby'],
        ['B · N · M', 'Debug · Physik-Linien · Schatten'],
        ['J', 'Beitritts-Karte ein/aus'],
        ['K · L', 'Musik · alle Töne an/aus'],
        ['O', 'Übersichtskamera ↔ Splitscreen'],
        ['H', 'diese Hilfe aus/ein'],
      ]
        .map(([key, text]) => `<div><b>${key}</b>${text}</div>`)
        .join(''),
    );
    this.lobby = new LobbyScreen(root);
    this.banner = el('div', 'banner card', root);
    this.intro = el('div', 'intro', root);
    this.introBar = document.createElement('i');
    this.result = el('div', 'result card', root);
    this.join = new JoinCard(root, 'join-overlay hidden', 'Wer jetzt beitritt, schaut zu und spielt ab der nächsten Lobby mit · J blendet aus');
    this.debug = el('pre', 'debug card', root);
    this.emoteFeed = el('div', 'emote-feed', root);
    this.note = el('div', 'flash-note card', root);
  }

  /** Lobby oder Runde: schaltet die passenden Anzeigen ein. */
  setPhase(phase: 'lobby' | 'round'): void {
    this.root.dataset.phase = phase;
    this.lobby.setVisible(phase === 'lobby');
    if (phase === 'lobby') {
      this.join.setVisible(false);
      this.spare.classList.add('hidden');
      this.setFinal(null);
    }
  }

  setHole(index: number, total: number, name: string, par: number): void {
    this.holeCard.innerHTML =
      `<div class="title">${GAME_TITLE} · Loch ${index + 1}/${total}</div>` +
      `<div class="name">${name}</div><div class="par">Par ${par}</div>`;
  }

  addTile(name: string, colorHex: string, angles: ShotAngle[], overchargeMax: number): TileHud {
    const tile = new TileHud(this.tileLayer, name, colorHex, angles, overchargeMax);
    this.tiles.push(tile);
    return tile;
  }

  removeTile(tile: TileHud): void {
    const index = this.tiles.indexOf(tile);
    if (index >= 0) this.tiles.splice(index, 1);
    tile.dispose();
  }

  clearTiles(): void {
    this.tiles.forEach((t) => t.dispose());
    this.tiles.length = 0;
  }

  /**
   * Kacheln auf die Splitscreen-Aufteilung legen; kleine Kacheln bekommen kleinere Anzeigen.
   * `spare` ist die freie Kachel bei ungerader Spielerzahl – dort steht die Rangliste.
   */
  layout(rects: ViewRect[], spare: ViewRect | null): void {
    const width = this.root.clientWidth || window.innerWidth;
    const height = this.root.clientHeight || window.innerHeight;
    const scaleOf = (rect: ViewRect) => Math.max(0.5, Math.min(1, (rect.w * width) / 620, (rect.h * height) / 400));
    this.root.dataset.views = String(this.tiles.length);
    this.tiles.forEach((tile, i) => {
      const rect = rects[i];
      if (rect) tile.layout(rect, rects.length > 1, scaleOf(rect));
    });
    this.spare.classList.toggle('hidden', !spare);
    if (spare) {
      const s = this.spare.style;
      s.left = `${spare.x * 100}%`;
      s.top = `${spare.y * 100}%`;
      s.width = `${spare.w * 100}%`;
      s.height = `${spare.h * 100}%`;
      s.setProperty('--s', scaleOf(spare).toFixed(3));
    }
  }

  /** Meldung im Killfeed (wer wen womit erwischt hat); verschwindet nach ein paar Sekunden. */
  feed(text: string): void {
    const entry = el('div', 'feed-entry', this.feedBox);
    entry.textContent = text;
    while (this.feedBox.children.length > 5) this.feedBox.firstElementChild?.remove();
    window.setTimeout(() => entry.remove(), 5000);
  }

  clearFeed(): void {
    this.feedBox.textContent = '';
  }

  /** Laufende Rangliste für die freie Kachel. */
  setRanking(title: string, rows: SpareRow[], foot: string): void {
    const key = `${title}|${foot}|${rows.map((r) => `${r.name}:${r.colorHex}:${r.info}`).join('|')}`;
    if (key === this.lastSpare) return;
    this.lastSpare = key;
    this.spareTitle.textContent = title;
    this.spareFoot.textContent = foot;
    this.spareRows.textContent = '';
    rows.forEach((row, i) => {
      const line = el('div', 'spare-row', this.spareRows);
      line.style.setProperty('--player', row.colorHex);
      el('span', 'sr-place', line).textContent = `${i + 1}.`;
      el('span', 'rr-dot', line);
      el('span', 'sr-name', line).textContent = row.name;
      el('span', 'sr-info', line).textContent = row.info;
    });
  }

  /** Zeit des Lochs; `urgent` färbt sie rot (Schlussphase, Verlängerung). */
  setTime(text: string, sub: string, urgent = false): void {
    if (this.time.textContent !== text) this.time.textContent = text;
    if (sub !== this.lastSub) {
      this.timeSub.textContent = sub;
      this.lastSub = sub;
    }
    this.timer.classList.toggle('urgent', urgent);
  }

  /** Die letzten Sekunden gross in der Bildmitte; null blendet sie aus. */
  setFinal(seconds: number | null, label = ''): void {
    this.final.classList.toggle('show', seconds !== null);
    if (seconds === null) return;
    const text = String(seconds);
    if (this.finalNumber.textContent !== text) {
      this.finalNumber.textContent = text;
      // Bei jeder neuen Sekunde kurz aufpumpen.
      this.finalNumber.classList.remove('pulse');
      void this.finalNumber.offsetWidth;
      this.finalNumber.classList.add('pulse');
    }
    if (this.finalLabel.textContent !== label) this.finalLabel.textContent = label;
  }

  showBanner(big: string, sub = '', hint = ''): void {
    this.banner.innerHTML = '<div class="big"></div><div class="sub"></div><div class="hint"></div>';
    (this.banner.children[0] as HTMLElement).textContent = big;
    (this.banner.children[1] as HTMLElement).textContent = sub;
    (this.banner.children[2] as HTMLElement).textContent = hint;
    this.banner.classList.add('show');
  }

  hideBanner(): void {
    this.banner.classList.remove('show');
  }

  /** Kurs-Vorschau einblenden: Kino-Balken oben und unten, unten links der Titel des Lochs. */
  showIntro(info: { top: string; name: string; sub: string; skip: string }): void {
    this.intro.innerHTML =
      '<div class="intro-fade"></div><div class="lb lb-top"></div><div class="lb lb-bottom"></div>' +
      '<div class="intro-card"><div class="intro-top"></div><div class="intro-name"></div><div class="intro-sub"></div></div>' +
      '<div class="intro-skip"></div><div class="intro-progress"></div>';
    const card = this.intro.querySelector('.intro-card') as HTMLElement;
    (card.children[0] as HTMLElement).textContent = info.top;
    (card.children[1] as HTMLElement).textContent = info.name;
    (card.children[2] as HTMLElement).textContent = info.sub;
    (this.intro.querySelector('.intro-skip') as HTMLElement).textContent = info.skip;
    this.introBar.style.width = '0%';
    this.intro.querySelector('.intro-progress')?.appendChild(this.introBar);
    this.root.dataset.intro = '1';
    // Erst im nächsten Frame einblenden, damit die Übergänge greifen.
    requestAnimationFrame(() => this.intro.classList.add('show'));
  }

  /** Fortschritt der Vorschau und Abblende zwischen zwei Kamerafahrten (0 = klar, 1 = schwarz). */
  setIntroProgress(progress: number, fade = 0): void {
    this.introBar.style.width = `${Math.round(progress * 1000) / 10}%`;
    const shade = this.intro.firstElementChild as HTMLElement | null;
    if (shade) shade.style.opacity = fade.toFixed(3);
  }

  hideIntro(): void {
    this.intro.classList.remove('show');
    delete this.root.dataset.intro;
  }

  /** Ergebnistafel: nach jedem Loch mit der Erklärung jedes Punkts, am Ende mit dem Endstand. */
  showResult(title: string, rows: ResultRow[], hint: string, teams: ResultTeam[] = []): void {
    this.result.innerHTML = '';
    el('div', 'result-title', this.result).textContent = title;
    if (teams.length > 0) {
      const bar = el('div', 'result-teams', this.result);
      for (const team of teams) {
        const card = el('div', `result-team${team.highlight ? ' top' : ''}`, bar);
        card.style.setProperty('--team', team.colorHex);
        el('span', 'rt-name', card).textContent = team.name;
        el('span', 'rt-total', card).textContent = team.total;
        if (team.gain) el('span', 'rt-gain', card).textContent = team.gain;
      }
    }
    const table = el('div', 'result-rows', this.result);
    for (const row of rows) {
      const line = el('div', `result-row${row.highlight ? ' top' : ''}`, table);
      line.style.setProperty('--player', row.colorHex);
      el('span', 'rr-place', line).textContent = row.rank;
      const dot = el('span', 'rr-dot', line);
      if (row.teamHex) dot.style.boxShadow = `0 0 0 3px ${row.teamHex}`;
      el('span', 'rr-name', line).textContent = row.name;
      el('span', 'rr-detail', line).textContent = row.detail;
      el('span', 'rr-gain', line).textContent = row.gain;
      el('span', 'rr-total', line).textContent = row.total;
    }
    this.resultHint = el('div', 'result-hint', this.result);
    this.resultHint.textContent = hint;
    this.result.classList.add('show');
  }

  /** Nur die Zeile unter der Tafel ändern (z. B. "Weiter in 5 s"). */
  setResultHint(hint: string): void {
    if (this.resultHint && this.resultHint.textContent !== hint) this.resultHint.textContent = hint;
  }

  /** Kurzer Hinweis oben in der Mitte (Tastenkürzel am Display). */
  flashNote(text: string): void {
    this.note.textContent = text;
    this.note.classList.remove('show');
    void this.note.offsetWidth;
    this.note.classList.add('show');
  }

  /** Emote von Zuschauern (oder Spielern ohne Golfer im Bild): Blase, die unten links aufsteigt. */
  showEmote(name: string, icon: string, colorHex: string): void {
    const bubble = el('div', 'emote-bubble', this.emoteFeed);
    bubble.style.setProperty('--player', colorHex);
    el('span', 'eb-icon', bubble).textContent = icon;
    el('span', 'eb-name', bubble).textContent = name;
    while (this.emoteFeed.children.length > 6) this.emoteFeed.firstElementChild?.remove();
    window.setTimeout(() => bubble.remove(), 3200);
  }

  hideResult(): void {
    this.result.classList.remove('show');
  }

  toggleHelp(): void {
    this.help.classList.toggle('hidden');
  }

  setHelpVisible(visible: boolean): void {
    this.help.classList.toggle('hidden', !visible);
  }

  toggleDebug(): boolean {
    return this.debug.classList.toggle('show');
  }

  get debugVisible(): boolean {
    return this.debug.classList.contains('show');
  }

  setDebug(text: string): void {
    this.debug.textContent = text;
  }
}
