// Controller-Bildschirm: links Joystick, Mitte Minikarte (Wischen = Zielrichtung drehen),
// rechts die Aktions-Buttons bzw. im Schlag-Modus Winkel, Power-Leiste und Schlag-Button.
// Der Joystick-Zustand geht mit 30 Hz raus, Buttons sofort als Ereignis.

import { BALANCING, HELD, INPUT_SEND_RATE, ITEMS, ITEMS_BY_ID, ITEM_CATEGORIES, ITEM_TIER_LABELS, ITEM_USE_HINTS, PLAYER_COLORS, TEAMS } from '@krawall/shared';
import type {
  ButtonId,
  EffectKind,
  InteractKind,
  ItemDef,
  ControllerMode,
  DisplayToController,
  LobbyState,
  MatchPhase,
  MsgHoleResult,
  MsgMatchResult,
  MsgYou,
  RankingRow,
  TeamRow,
} from '@krawall/shared';
import type { Connection } from './connection';
import { buzz } from './device';
import { Joystick } from './joystick';
import { Minimap } from './minimap';
import { renderRanking } from './ranking';
import { EmoteButton } from './emotes';
import { phoneSoundOn, setPhoneSound } from './uisound';
import { GYRO_LABELS, gyro, gyroAvailable, gyroMode, setGyroMode, type GyroMode } from './gyro';

/** Ab so langem Halten (ms) oder so viel Bewegung (px) wird aus dem Tipp auf eine Item-Karte ein Zielen. */
const ITEM_HOLD_MS = 180;
const ITEM_MOVE_PX = 12;
/** Fangbereich um die Felder ✕ (abbrechen) und 🗑 (wegwerfen), in px. */
const ZONE_SLACK_PX = 14;
/** Neigung bzw. Entfernung beim Zielen: rad pro Pixel hoch/runter ziehen. */
const LIFT_SENSITIVITY = 0.006;
/** Wie lange die Erklär-Karte nach dem Einsammeln steht (ms): beim ersten Mal länger. */
const PICKUP_CARD_MS = 3200;
const PICKUP_CARD_NEW_MS = 5500;
/** Welche Items dieses Handy schon kennt (localStorage). */
const KNOWN_ITEMS_KEY = 'krawall.knownItems';

/** Zieldrehung in rad pro Pixel Wischen: zügig beim Laufen, fein im Schlag-Modus. */
const AIM_SENSITIVITY = 0.008;
const AIM_SENSITIVITY_SHOT = 0.0025;
/** Gyro: Anteil der echten Handy-Drehung, der beim Schlag bzw. beim Item-Zielen ankommt (feiner als 1:1). */
const GYRO_GAIN_SHOT = 0.6;
const GYRO_GAIN_ITEM = 1;

/** Beschriftung des Kontext-Knopfs. */
const INTERACT_LABELS: Record<InteractKind, string> = {
  cartEnter: '🛺|Einsteigen',
  cartExit: '🛺|Aussteigen',
};

/** Effekt-Chips unter der Info-Leiste. */
const EFFECT_LABELS: Record<EffectKind, string> = {
  speed: '☕ Tempo',
  shield: '🛡️ Schild',
  giant: '🥨 Riese',
  invisible: '🌫️ Unsichtbar',
  blind: '📸 Geblendet',
  rocketClub: '🚀 Düsen-Schlag bereit',
  invulnerable: '✨ Geschützt',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}

export class Pad {
  readonly root: HTMLDivElement;
  /** Wird gerufen, wenn der Spieler den Raum verlassen will. */
  onLeave: () => void = () => {};

  private readonly joystick: Joystick;
  private readonly minimap: Minimap;
  private readonly nameNode: HTMLElement;
  private readonly rank: HTMLElement;
  private readonly points: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly veilWait: HTMLElement;
  private readonly strokes: HTMLElement;
  private readonly strokesLabel: HTMLElement;
  private readonly dist: HTMLElement;
  private readonly holeName: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly veil: HTMLElement;
  private readonly veilText: HTMLElement;
  private readonly veilSub: HTMLElement;
  private readonly veilRanking: HTMLElement;
  private readonly againButton: HTMLButtonElement;
  private readonly lobbyButton: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly menu: HTMLElement;
  /** ⚡ = Eingabe läuft direkt zum Display (WebRTC). */
  private readonly linkNode: HTMLElement;
  private readonly endRoundButton: HTMLButtonElement;
  private readonly toast: HTMLElement;
  private readonly powerFill: HTMLElement;
  private readonly powerLabel: HTMLElement;
  private readonly angleNodes: HTMLElement[] = [];
  private readonly slotButtons: HTMLButtonElement[] = [];
  private rouletteSlot = -1;
  private rouletteStart = 0;
  private readonly lockAlert: HTMLElement;
  /** Kontext-Knöpfe (Laufen und Cart): Einsteigen, Aussteigen. */
  private readonly interactButtons: HTMLButtonElement[] = [];
  private lastInteract: InteractKind | null = null;
  private readonly effectRow: HTMLElement;
  private lastEffects = '';
  private readonly blindNode: HTMLElement;
  private readonly stickHint: HTMLElement;
  private readonly cartHint: HTMLElement;
  /** Beim Zielen: Felder zum Abbrechen (Item bleibt) und Wegwerfen. */
  private readonly cancelZone: HTMLElement;
  private readonly dropZone: HTMLElement;
  /** Beim Halten einer Item-Karte: was das Item tut, wen es trifft, wie man es einsetzt oder wegwirft. */
  private readonly itemDetail: HTMLElement;
  private readonly detailHead: HTMLElement;
  private readonly detailText: HTMLElement;
  private readonly detailTarget: HTMLElement;
  private readonly detailGesture: HTMLElement;
  /** Erklär-Karte nach dem Einsammeln. */
  private readonly pickupCard: HTMLElement;
  private pickupTimer = 0;
  /** Gehaltene Item-Karte: Slot und was beim Loslassen passiert. */
  private holding: { slot: number; action: 'use' | 'drop' | 'cancel'; aiming: boolean } | null = null;
  private lastItems = '';
  private readonly knownItems: Set<string>;

  private you: MsgYou | null = null;
  private mode: ControllerMode = 'run';
  /** Aufsummierte Zieldrehung in rad; das Display wertet die Differenz aus. */
  private aim = 0;
  /** Aufsummierte Neigung (Zielfernrohr) bzw. Entfernung (Zielkreis) beim Zielen mit einem Item. */
  private lift = 0;
  private held = 0;
  private seq = 0;
  private angleIndex = BALANCING.shot.defaultAngle;
  private angleTouchedAt = 0;
  private shotPressedAt: number | null = null;
  private toastTimer = 0;
  private status = '';
  private sendTimer = 0;
  private frame = 0;
  private myId: string | null = null;
  private isVip = false;
  private vipName = '';
  private phase: MatchPhase = 'playing';
  private phaseLeft = 0;
  /** Kurs-Vorschau am Display läuft. */
  private preview = false;
  private ranking: RankingRow[] = [];
  private teams: TeamRow[] | undefined;
  private holeIndex = 0;
  private holeTotal = 1;
  private holeResult: MsgHoleResult | null = null;
  private matchResult: MsgMatchResult | null = null;

  constructor(
    parent: HTMLElement,
    private readonly conn: Connection,
  ) {
    this.root = el('div', 'pad', parent);
    this.root.hidden = true;

    // ── Info-Leiste ──
    const bar = el('header', 'bar', this.root);
    const who = el('span', 'who', bar);
    el('i', 'dot', who);
    this.nameNode = el('span', '', who);
    this.linkNode = el('span', 'link', who);
    const stats = el('span', 'stats', bar);
    this.rank = el('b', 'rank', stats, '–');
    stats.append(' Platz · ');
    this.points = el('b', '', stats, '0');
    stats.append(' P · ');
    this.strokes = el('b', '', stats, '0');
    this.strokesLabel = el('span', '', stats, ' Schläge');
    stats.append(' · Loch ');
    this.dist = el('b', '', stats, '–');
    stats.append(' m');
    this.clock = el('span', 'clock', bar);
    this.holeName = el('span', 'hole', bar);
    new EmoteButton(bar, this.root, conn);
    const leave = el('button', 'leave', bar, '☰');
    leave.addEventListener('click', () => this.menu.classList.toggle('show'));
    this.effectRow = el('div', 'effects', this.root);

    // ── Links: Joystick ──
    const stickZone = el('section', 'zone stick', this.root);
    this.stickHint = el('div', 'zone-hint', stickZone, 'Laufen');
    this.joystick = new Joystick(stickZone);

    // ── Mitte: Minikarte, Wischen dreht die Zielrichtung ──
    const aimZone = el('section', 'zone aim', this.root);
    // Minikarte: klein in der Ecke, Antippen = gross (nochmal tippen = klein).
    // Beim Zielen mit einem Item, das einen Zielpunkt hat, klappt sie von selbst auf.
    const mapWrap = el('div', 'map-wrap', aimZone);
    const canvas = el('canvas', 'map', mapWrap);
    el('span', 'map-badge', mapWrap, '🗺️');
    this.minimap = new Minimap(canvas);
    mapWrap.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    mapWrap.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      this.root.classList.toggle('map-big');
      buzz('tap');
    });
    this.hint = el('div', 'zone-hint swipe-hint', aimZone, '↔ Wischen = umsehen');
    // Item-Karten: Antippen setzt sofort ein (Zielhilfe), Halten und Ziehen zielt, Loslassen feuert.
    this.cancelZone = el('div', 'item-zone cancel', aimZone, '✕|Abbrechen');
    this.dropZone = el('div', 'item-zone drop', aimZone, '🗑|Wegwerfen');
    for (const zone of [this.cancelZone, this.dropZone]) {
      const [icon, label] = (zone.textContent ?? '').split('|');
      zone.textContent = '';
      el('span', 'zone-icon', zone, icon);
      el('span', 'zone-label', zone, label);
    }
    const slots = el('div', 'slots', aimZone);
    for (let i = 0; i < BALANCING.items.slots; i++) this.slotButtons.push(this.bindSlot(el('button', 'slot', slots), i));
    this.itemDetail = el('div', 'item-detail', aimZone);
    this.detailHead = el('div', 'detail-head', this.itemDetail);
    this.detailText = el('div', 'detail-text', this.itemDetail);
    this.detailTarget = el('div', 'detail-target', this.itemDetail);
    this.detailGesture = el('div', 'detail-gesture', this.itemDetail);
    this.bindAim(aimZone);
    this.knownItems = new Set(readKnownItems());

    // ── Rechts: Aktionen (Laufen) ──
    const run = el('section', 'zone actions run', this.root);
    this.bindAim(run);
    this.button(run, 'btn club', '🏌️|Schläger', () => this.press('club'));
    this.button(run, 'btn dive', '🤸|Hecht', () => this.press('dive'));
    this.button(run, 'btn jump', '⤴|Sprung', () => this.press('jump'));
    this.interactButtons.push(this.button(run, 'btn ctx', '', () => this.press('interact')));

    // ── Rechts: im Golfcart (Fahrer: Gas/Bremse, alle: Aussteigen) ──
    const cart = el('section', 'zone actions cart', this.root);
    this.bindAim(cart);
    this.cartHint = el('div', 'cart-hint', cart, '');
    this.pedal(cart, 'btn pedal brake', '🛑|Bremse', HELD.brake, 'brake');
    this.pedal(cart, 'btn pedal gas', '⏩|Gas', HELD.gas, 'gas');
    this.interactButtons.push(this.button(cart, 'btn ctx', '', () => this.press('interact')));

    // ── Rechts: Schlag-Modus ──
    const shot = el('section', 'zone actions shot', this.root);
    const angles = el('div', 'angles', shot);
    BALANCING.shot.angles.forEach((angle) => {
      const node = el('div', 'angle', angles, `${angle.deg}°`);
      el('small', '', node, angle.label);
      this.angleNodes.push(node);
    });
    this.bindAngles(angles);
    const power = el('div', 'power', shot);
    const over = el('div', 'over', power);
    over.style.left = `${100 / BALANCING.shot.overchargeMax}%`;
    this.powerFill = el('div', 'fill', power);
    const mark = el('div', 'mark', power);
    mark.style.left = `${100 / BALANCING.shot.overchargeMax}%`;
    this.powerLabel = el('div', 'label', power);
    const row = el('div', 'shot-row', shot);
    const side = el('div', 'shot-side', row);
    this.button(side, 'btn mini club', '🏌️|Schläger', () => this.press('club'));
    this.button(side, 'btn mini jump', '⤴|Sprung', () => this.press('jump'));
    this.button(side, 'btn mini dive', '🤸|Hecht', () => this.press('dive'));
    const shotButton = el('button', 'btn shotbtn', row, 'SCHLAG');
    el('small', '', shotButton, 'halten · loslassen');
    this.bindShot(shotButton);

    // ── Überlagerungen ──
    this.veil = el('div', 'veil', this.root);
    this.veilText = el('div', 'veil-text', this.veil);
    this.veilSub = el('div', 'veil-sub', this.veil);
    this.veilRanking = el('div', 'rank-list', this.veil);
    this.veilWait = el('div', 'veil-sub veil-wait', this.veil);
    const veilButtons = el('div', 'veil-buttons', this.veil);
    this.againButton = el('button', 'again', veilButtons, 'Nochmal spielen');
    this.againButton.addEventListener('click', () => this.conn.send({ t: 'vip', action: 'next' }));
    this.lobbyButton = el('button', 'again second', veilButtons, 'Zur Lobby');
    this.lobbyButton.addEventListener('click', () => this.conn.send({ t: 'vip', action: 'backToLobby' }));
    // Countdown vor dem Abschlag: liegt über allem, fängt aber keine Berührung ab (umsehen geht schon).
    this.lockAlert = el('div', 'lock-alert', this.root, '⚠ Suchdackel im Anflug – Hecht!');
    this.count = el('div', 'count', this.root);
    this.toast = el('div', 'toast', this.root);
    this.pickupCard = el('div', 'pickup-card', this.root);
    // Paparazzo: Das Handy wird weiss, solange man geblendet ist.
    this.blindNode = el('div', 'blind-veil', this.root, '📸 Geblendet!');
    // Zielwahl auf der Karte: Hinweis und Abbrechen.


    // ── Menü: Raum verlassen, als VIP die Runde beenden ──
    this.menu = el('div', 'menu', this.root);
    const sheet = el('div', 'menu-sheet', this.menu);
    this.endRoundButton = el('button', 'menu-item end-match', sheet, '👑 Match beenden – zurück zur Lobby');
    this.endRoundButton.addEventListener('click', () => {
      this.menu.classList.remove('show');
      this.conn.send({ t: 'vip', action: 'backToLobby' });
    });
    const soundToggle = el('button', 'menu-item', sheet);
    const paintSound = () => (soundToggle.textContent = phoneSoundOn() ? '🔊 Töne am Handy: an' : '🔇 Töne am Handy: aus');
    paintSound();
    soundToggle.addEventListener('click', () => {
      setPhoneSound(!phoneSoundOn());
      paintSound();
    });
    if (gyroAvailable()) {
      const gyroToggle = el('button', 'menu-item', sheet);
      const paintGyro = () => (gyroToggle.textContent = `📱 Gyro-Zielen: ${GYRO_LABELS[gyroMode()]}`);
      paintGyro();
      gyroToggle.addEventListener('click', () => {
        const next: GyroMode = { off: 'on', on: 'inverted', inverted: 'off' }[gyroMode()] as GyroMode;
        void setGyroMode(next).then(paintGyro);
      });
    }
    const leaveRoom = el('button', 'menu-item danger', sheet, 'Raum verlassen');
    leaveRoom.addEventListener('click', () => {
      this.menu.classList.remove('show');
      this.onLeave();
    });
    const close = el('button', 'menu-item', sheet, 'Weiterspielen');
    close.addEventListener('click', () => this.menu.classList.remove('show'));

    this.setMode('run');
    this.highlightAngle();
  }

  // ───────────────────────── Eingabe ─────────────────────────

  /** Knopf mit Icon und Beschriftung ("🤸|Hecht"); reagiert schon beim Berühren und vibriert kurz. */
  private button(parent: HTMLElement, className: string, label: string, onDown: () => void): HTMLButtonElement {
    const button = el('button', className, parent);
    setLabel(button, label);
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      button.classList.add('down');
      buzz('tap');
      onDown();
    });
    const up = () => button.classList.remove('down');
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('pointerleave', up);
    return button;
  }

  /** Pedal im Cart: gedrückt halten = Gas bzw. Bremse. */
  private pedal(parent: HTMLElement, className: string, label: string, bit: number, id: ButtonId): void {
    const button = el('button', className, parent);
    setLabel(button, label);
    const set = (down: boolean) => {
      if (down === ((this.held & bit) !== 0)) return;
      this.held = down ? this.held | bit : this.held & ~bit;
      button.classList.toggle('down', down);
      this.conn.send({ t: 'btn', b: id, d: down ? 1 : 0 });
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      button.setPointerCapture(e.pointerId);
      buzz('tap');
      set(true);
    });
    const up = () => set(false);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('lostpointercapture', up);
  }

  /** Einmaliger Druck (Sprung, Hechtsprung): sofort als Ereignis senden. */
  private press(button: ButtonId): void {
    this.conn.send({ t: 'btn', b: button, d: 1 });
  }

  /**
   * Item-Karte – für alle Items gleich: Antippen = sofort einsetzen, mit Zielhilfe auf den nächsten Gegner vor
   * dir. Halten und ziehen = zielen (seitlich drehen, hoch/runter: Zielfernrohr neigen bzw. Zielkreis
   * verschieben), Loslassen = feuern. Auf ✕ ziehen bricht ab (das Item bleibt), auf 🗑 wirft es weg.
   * Der Joystick bleibt frei: Beim Zielen läuft man weiter.
   */
  private bindSlot(button: HTMLButtonElement, index: number): HTMLButtonElement {
    let pointer: number | null = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let timer = 0;
    const startAiming = () => {
      const hold = this.holding;
      if (!hold || hold.aiming) return;
      hold.aiming = true;
      this.conn.send({ t: 'item', a: 'aim', slot: index });
      buzz('tap');
      this.paintHolding();
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (pointer !== null || this.holding || !this.you?.items[index]) return;
      pointer = e.pointerId;
      button.setPointerCapture(e.pointerId);
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
      this.holding = { slot: index, action: 'use', aiming: false };
      timer = window.setTimeout(startAiming, ITEM_HOLD_MS);
      this.paintHolding();
    });
    button.addEventListener('pointermove', (e) => {
      const hold = this.holding;
      if (e.pointerId !== pointer || !hold) return;
      if (!hold.aiming && Math.hypot(e.clientX - startX, e.clientY - startY) > ITEM_MOVE_PX) startAiming();
      const action = hold.aiming ? this.zoneAt(e.clientX, e.clientY) : 'use';
      // Zielen nur ausserhalb der Felder – wer zum ✕ zieht, verdreht nicht das Ziel.
      if (hold.aiming && action === 'use') {
        this.aim -= (e.clientX - lastX) * (this.mode === 'shot' ? AIM_SENSITIVITY_SHOT : AIM_SENSITIVITY);
        this.lift -= (e.clientY - lastY) * LIFT_SENSITIVITY;
      }
      lastX = e.clientX;
      lastY = e.clientY;
      if (action !== hold.action) {
        hold.action = action;
        if (action !== 'use') buzz('pickup');
        this.paintHolding();
      }
    });
    const finish = (e: PointerEvent, cancelled: boolean) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      window.clearTimeout(timer);
      const hold = this.holding;
      this.holding = null;
      if (hold) {
        const action = cancelled ? 'cancel' : hold.action;
        if (action === 'use') {
          buzz('tap');
          this.conn.send({ t: 'item', a: 'use', slot: index });
        } else if (action === 'drop') this.conn.send({ t: 'item', a: 'drop', slot: index });
        else if (hold.aiming) this.conn.send({ t: 'item', a: 'cancel', slot: index });
      }
      this.paintHolding();
    };
    button.addEventListener('pointerup', (e) => finish(e, false));
    button.addEventListener('pointercancel', (e) => finish(e, true));
    return button;
  }

  /** Liegt der Finger auf ✕ oder 🗑? */
  private zoneAt(x: number, y: number): 'use' | 'cancel' | 'drop' {
    const inside = (node: HTMLElement) => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && x >= r.left - ZONE_SLACK_PX && x <= r.right + ZONE_SLACK_PX && y >= r.top - ZONE_SLACK_PX && y <= r.bottom + ZONE_SLACK_PX;
    };
    if (inside(this.cancelZone)) return 'cancel';
    if (inside(this.dropZone)) return 'drop';
    return 'use';
  }

  /** Item-Karten neu zeichnen: Icon, Kurzbeschreibung, Ladungen, Farbe der Kategorie. */
  private paintSlots(): void {
    const items = this.you?.items ?? [];
    const charges = this.you?.charges ?? [];
    this.rouletteSlot = -1;
    this.slotButtons.forEach((button, i) => {
      const item = items[i] ? ITEMS_BY_ID.get(items[i] as string) : undefined;
      button.textContent = '';
      if (item) {
        el('span', 'slot-icon', button, item.icon);
        el('span', 'slot-label', button, item.short);
        if ((charges[i] ?? 1) > 1) el('span', 'slot-count', button, `×${charges[i]}`);
        button.style.setProperty('--cat', ITEM_CATEGORIES[item.category].hex);
      } else {
        el('span', 'slot-label', button, 'leer');
      }
      button.classList.toggle('filled', item !== undefined);
      button.classList.remove('spinning');
    });
    this.paintHolding();
  }

  /** Item-Roulette nach einer geplatzten Box: die Karte rattert durch die Icons, bis das Display das Item vergibt. */
  private paintRoulette(): void {
    const slot = this.you?.roulette ?? -1;
    if (slot < 0) {
      if (this.rouletteSlot >= 0) {
        this.rouletteSlot = -1;
        this.paintSlots();
      }
      return;
    }
    const button = this.slotButtons[slot];
    if (!button) return;
    if (this.rouletteSlot !== slot) {
      if (this.rouletteSlot >= 0) this.paintSlots();
      this.rouletteSlot = slot;
      this.rouletteStart = performance.now();
      button.textContent = '';
      button.classList.add('filled');
      button.style.setProperty('--cat', '#ffd23f');
      el('span', 'slot-icon', button, '❓');
      el('span', 'slot-label', button, '…');
    }
    button.classList.add('spinning');
    const t = (performance.now() - this.rouletteStart) / 1000;
    const icons = ITEMS.map((item) => item.icon);
    const icon = icons[Math.floor(t * (14 - Math.min(t, 1) * 7)) % icons.length] ?? '❓';
    const node = button.querySelector('.slot-icon');
    if (node && node.textContent !== icon) node.textContent = icon;
  }

  /** Zustand der gehaltenen Karte und das Detail-Panel darüber. */
  private paintHolding(): void {
    const hold = this.holding;
    const id = hold ? this.you?.items[hold.slot] : null;
    const item = id ? ITEMS_BY_ID.get(id) : undefined;
    this.slotButtons.forEach((button, i) => {
      const mine = hold !== null && hold.slot === i;
      button.classList.toggle('holding', mine);
      button.classList.toggle('dropping', mine && hold.action === 'drop');
      button.classList.toggle('cancelling', mine && hold.action === 'cancel');
    });
    this.root.classList.toggle('item-held', hold !== null);
    this.root.classList.toggle('item-aiming', hold !== null && hold.aiming);
    this.cancelZone.classList.toggle('hot', hold !== null && hold.action === 'cancel');
    this.dropZone.classList.toggle('hot', hold !== null && hold.action === 'drop');
    const show = hold !== null && item !== undefined && hold.aiming;
    this.itemDetail.classList.toggle('show', show);
    if (!show || !hold || !item) return;
    this.itemDetail.style.setProperty('--cat', ITEM_CATEGORIES[item.category].hex);
    this.detailHead.textContent = '';
    el('span', 'detail-icon', this.detailHead, item.icon);
    el('b', '', this.detailHead, item.name);
    el('span', 'detail-cat', this.detailHead, ITEM_CATEGORIES[item.category].label);
    this.detailText.textContent = item.description;
    this.detailTarget.textContent = this.targetLine(item);
    this.detailTarget.classList.toggle('hit', (this.you?.aimTargets.length ?? 0) > 0);
    this.detailGesture.textContent =
      hold.action === 'drop'
        ? '🗑 Loslassen = wegwerfen'
        : hold.action === 'cancel'
          ? '✕ Loslassen = abbrechen – das Item bleibt'
          : item.use === 'scope'
            ? '↔ ↕ Fadenkreuz · loslassen = Schuss (erst wenn geladen) · auf ✕ = abbrechen'
            : item.use === 'area'
              ? '↔ drehen · ↕ Entfernung · loslassen = einsetzen · auf ✕ = abbrechen'
              : item.use === 'self' || item.use === 'place'
                ? 'Loslassen = einsetzen · auf ✕ = abbrechen'
                : item.id === 'bauchklatscher'
                  ? '↔ Richtung · ↕ Weite · loslassen = abheben · auf ✕ = abbrechen'
                  : item.id === 'knallrohr'
                  ? '↔ zielen · ↕ hoch/runter (runter = Raketensprung) · loslassen = Feuer · auf ✕ = abbrechen'
                  : '↔ zielen · loslassen = einsetzen · auf ✕ = abbrechen';
    this.itemDetail.dataset.action = hold.action;
  }

  /** Wen das gehaltene Item treffen würde – kommt vom Display. */
  private targetLine(item: ItemDef): string {
    const targets = this.you?.aimTargets ?? [];
    const scope = this.you?.scope ?? -1;
    if (item.use === 'scope') {
      if (scope < 0) return `🔭 ${ITEM_USE_HINTS.scope}`;
      const state = scope >= 1 ? 'Geladen – loslassen = Schuss!' : `Lädt … ${Math.round(scope * 100)} %`;
      return targets.length > 0 ? `🔭 ${state} · 🎯 ${targets.join(', ')}` : `🔭 ${state}`;
    }
    if (item.use === 'self') return `✨ ${ITEM_USE_HINTS.self}`;
    if (item.use === 'place') return `➜ ${ITEM_USE_HINTS[item.use]}`;
    if (item.id === 'bauchklatscher') return targets.length > 0 ? `🤸 Landet auf: ${targets.join(', ')}` : '🤸 Kreis = Aufprall – niemand drin';
    if (item.use === 'area' && targets.length === 0) return `➜ ${ITEM_USE_HINTS.area}`;
    if (targets.length > 0) return `🎯 Trifft: ${targets.join(', ')}`;
    return item.use === 'auto' ? '🎯 Kein Gegner in Reichweite' : '🎯 Niemand im Visier – mit ↔ zielen';
  }

  /** Neues Item eingesammelt: Karte mit Icon, Name, Wirkung und Bedienung. */
  private showPickup(item: ItemDef): void {
    const fresh = !this.knownItems.has(item.id);
    if (fresh) {
      this.knownItems.add(item.id);
      saveKnownItems(this.knownItems);
    }
    const card = this.pickupCard;
    card.textContent = '';
    card.style.setProperty('--cat', ITEM_CATEGORIES[item.category].hex);
    el('div', 'pickup-icon', card, item.icon);
    const body = el('div', 'pickup-body', card);
    const head = el('div', 'pickup-head', body);
    el('b', '', head, item.name);
    el('span', 'detail-cat', head, `${ITEM_CATEGORIES[item.category].label} · ${ITEM_TIER_LABELS[item.tier]}`);
    if (fresh) el('span', 'pickup-new', head, 'Neu!');
    el('div', 'pickup-text', body, item.description);
    const how =
      item.use === 'scope'
        ? 'Karte halten = Zielfernrohr · nach 0,8 s loslassen = Schuss'
        : item.use === 'self'
          ? 'Karte antippen = einsetzen'
          : 'Antippen = sofort (Zielhilfe) · halten & ziehen = zielen · auf ✕ = abbrechen';
    el('div', 'pickup-how', body, how);
    card.classList.remove('show');
    void card.offsetWidth;
    card.classList.add('show');
    window.clearTimeout(this.pickupTimer);
    this.pickupTimer = window.setTimeout(() => card.classList.remove('show'), fresh ? PICKUP_CARD_NEW_MS : PICKUP_CARD_MS);
  }

  /** Wischen auf freier Fläche dreht Kamera und Zielrichtung. */
  private bindAim(zone: HTMLElement): void {
    let pointer: number | null = null;
    let lastX = 0;
    zone.addEventListener('pointerdown', (e) => {
      if (pointer !== null || (e.target as HTMLElement).closest('button, .angles, .slots, .map-wrap')) return;
      pointer = e.pointerId;
      lastX = e.clientX;
      zone.setPointerCapture(e.pointerId);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointer) return;
      // Nach rechts wischen = nach rechts drehen = Winkel wird kleiner.
      this.aim -= (e.clientX - lastX) * (this.mode === 'shot' ? AIM_SENSITIVITY_SHOT : AIM_SENSITIVITY);
      lastX = e.clientX;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === pointer) pointer = null;
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  /** Winkelstufe: antippen oder mit dem Finger über die Reihe wischen. */
  private bindAngles(row: HTMLElement): void {
    const pick = (e: PointerEvent) => {
      const rect = row.getBoundingClientRect();
      const index = Math.floor(((e.clientX - rect.left) / rect.width) * this.angleNodes.length);
      this.setAngle(Math.min(this.angleNodes.length - 1, Math.max(0, index)));
    };
    let active = false;
    row.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      active = true;
      row.setPointerCapture(e.pointerId);
      pick(e);
    });
    row.addEventListener('pointermove', (e) => {
      if (active) pick(e);
    });
    const end = () => (active = false);
    row.addEventListener('pointerup', end);
    row.addEventListener('pointercancel', end);
  }

  private setAngle(index: number): void {
    this.angleTouchedAt = performance.now();
    if (index === this.angleIndex) return;
    this.angleIndex = index;
    this.highlightAngle();
    this.conn.send({ t: 'angle', i: index });
  }

  private highlightAngle(): void {
    this.angleNodes.forEach((node, i) => node.classList.toggle('active', i === this.angleIndex));
  }

  /** Schlag-Button: gedrückt halten lädt auf, loslassen schlägt. */
  private bindShot(button: HTMLButtonElement): void {
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      button.setPointerCapture(e.pointerId);
      this.setShotHeld(true);
      button.classList.add('down');
    });
    const up = () => {
      this.setShotHeld(false);
      button.classList.remove('down');
    };
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('lostpointercapture', up);
  }

  private setShotHeld(held: boolean): void {
    if (held === ((this.held & HELD.shot) !== 0)) return;
    this.held = held ? this.held | HELD.shot : this.held & ~HELD.shot;
    this.shotPressedAt = held ? performance.now() : null;
    this.conn.send({ t: 'btn', b: 'shot', d: held ? 1 : 0 });
  }

  // ───────────────────────── Nachrichten vom Display ─────────────────────────

  onMessage(msg: DisplayToController): void {
    switch (msg.t) {
      case 'you': {
        const rankChanged = this.you?.rank !== msg.rank;
        const before = this.you?.items;
        this.you = msg;
        // Neu eingesammelt? Dann erklären, was es tut (nur echte Neuzugänge, nicht nach einem Reconnect).
        if (before) {
          msg.items.forEach((id, i) => {
            const item = id && id !== before[i] ? ITEMS_BY_ID.get(id) : undefined;
            if (item) this.showPickup(item);
          });
        }
        if (msg.mode !== this.mode) this.setMode(msg.mode);
        else if (msg.mode === 'spectate' && rankChanged) this.updateVeil();
        // Die Winkelstufe gehört dem Display; kurz nach eigenem Tippen aber nicht zurückspringen.
        if (performance.now() - this.angleTouchedAt > 400 && msg.angle !== this.angleIndex) {
          this.angleIndex = msg.angle;
          this.highlightAngle();
        }
        const items = `${msg.items.join('|')}#${msg.charges.join('|')}`;
        if (items !== this.lastItems) {
          this.lastItems = items;
          this.paintSlots();
        } else if (this.holding) this.paintHolding();
        const warn = msg.lock || msg.laser;
        const alertText = msg.laser ? '🔴 Sniper-Laser auf dir – weg da!' : '⚠ Suchdackel im Anflug – Hecht!';
        if (this.lockAlert.textContent !== alertText) this.lockAlert.textContent = alertText;
        this.lockAlert.classList.toggle('show', warn);
        this.root.classList.toggle('locked', warn);
        this.minimap.target = this.holding?.aiming ? msg.aimAt : null;
        // Bei Zielkreis-Items (Luftschlag, Wolke, Bauchklatscher) klappt die Karte von selbst auf.
        const heldId = this.holding ? msg.items[this.holding.slot] : null;
        const wide = heldId ? ITEMS_BY_ID.get(heldId)?.use === 'area' || heldId === 'bauchklatscher' : false;
        this.root.classList.toggle('map-auto', wide && this.minimap.target != null);
        if (msg.mode === 'stunned' && this.mode === 'stunned') this.veilText.textContent = `💥 Weggeflogen! ${msg.stun.toFixed(1)} s`;
        this.paintInteract(msg.interact);
        this.paintEffects(msg);
        this.blindNode.style.opacity = msg.blind > 0 ? String(Math.min(1, msg.blind / 1.2)) : '0';
        this.rank.textContent = `${msg.rank}.`;
        this.points.textContent = String(msg.score);
        this.setLeft(msg.left);
        this.strokes.textContent = String(msg.strokes);
        this.strokesLabel.textContent = msg.strokes === 1 ? ' Schlag' : ' Schläge';
        this.dist.textContent = msg.dist.toFixed(0);
        break;
      }
      case 'hole':
        this.minimap.setHole(msg);
        this.holeIndex = msg.index;
        this.holeTotal = msg.total;
        this.holeName.textContent = `${msg.index + 1}/${msg.total} ${msg.name} · Par ${msg.par}`;
        this.holeResult = null;
        this.matchResult = null;
        this.updateVeil();
        break;
      case 'holeResult':
        this.holeResult = msg;
        this.updateVeil();
        break;
      case 'matchResult':
        this.matchResult = msg;
        this.updateVeil();
        break;
      case 'fx':
        buzz(msg.k);
        // Aufblitzen für Geräte ohne Vibration (iOS Safari) – und als Bestätigung für alle.
        this.root.classList.remove('flash');
        void this.root.offsetWidth;
        this.root.classList.add('flash');
        break;
      case 'notice':
        this.showToast(msg.text);
        break;
      case 'ranking':
        this.ranking = msg.rows;
        this.teams = msg.teams;
        if (this.veil.classList.contains('show') && this.phase !== 'matchResult') renderRanking(this.veilRanking, this.ranking, this.myId, this.teams);
        break;
      default:
        break;
    }
  }

  /** Kontext-Knopf zeigen, wenn es gerade etwas zu tun gibt. */
  private paintInteract(kind: InteractKind | null): void {
    if (kind === this.lastInteract) return;
    if (kind && !this.lastInteract) buzz('pickup');
    this.lastInteract = kind;
    for (const button of this.interactButtons) {
      button.classList.toggle('show', kind !== null);
      if (kind) setLabel(button, INTERACT_LABELS[kind]);
    }
  }

  /** Laufende Effekte als Chips (mit Restzeit). */
  private paintEffects(msg: MsgYou): void {
    const effects = msg.effects ?? [];
    const key = effects.map((e) => `${e.kind}:${Math.ceil(e.left)}`).join(',');
    if (key === this.lastEffects) return;
    this.lastEffects = key;
    this.effectRow.textContent = '';
    for (const effect of effects) {
      const chip = el('span', `effect ${effect.kind}`, this.effectRow, EFFECT_LABELS[effect.kind]);
      if (effect.left > 0) el('b', '', chip, ` ${Math.ceil(effect.left)} s`);
    }
  }

  /** Wer bin ich, wer ist VIP, in welcher Phase ist die Runde – kommt aus `welcome`, `lobby` und `phase`. */
  setContext(lobby: LobbyState, myId: string | null, phase: MatchPhase, left: number, preview = false): void {
    this.preview = preview;
    const me = lobby.players.find((p) => p.id === myId);
    const vip = lobby.players.find((p) => p.isVip);
    this.myId = myId;
    this.isVip = me?.isVip === true;
    this.vipName = vip?.profile.name ?? '';
    if (phase !== this.phase) {
      // Schlussphase und Verlängerung ansagen – ab jetzt läuft die Zeit gegen einen.
      if (phase === 'finishCountdown') this.showToast(`⏱ Jemand ist im Loch – noch ${left} Sekunden!`);
      if (phase === 'overtime') this.showToast(`⏱ Verlängerung – noch ${left} Sekunden!`);
    }
    this.phase = phase;
    this.setLeft(left);
    if (me) {
      // Name und Farbe so, wie das Display sie vergeben hat (die Wunschfarbe kann belegt gewesen sein).
      const color = PLAYER_COLORS[me.profile.color].hex;
      this.root.style.setProperty('--player', color);
      this.minimap.color = color;
      this.nameNode.textContent = me.profile.name;
    }
    this.endRoundButton.hidden = !this.isVip;
    this.updateVeil();
  }

  /** Restzeit der Phase: Uhr in der Leiste, grosser Countdown vor dem Abschlag und in den letzten Sekunden. */
  private setLeft(left: number): void {
    this.phaseLeft = left;
    const running = this.phase === 'playing' || this.phase === 'finishCountdown' || this.phase === 'overtime';
    const urgent = this.phase === 'finishCountdown' || this.phase === 'overtime';
    this.clock.textContent = running ? `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
    this.clock.classList.toggle('urgent', urgent);
    const big = left > 0 && (this.phase === 'holeIntro' || (urgent && left <= 10 && this.mode !== 'spectate'));
    this.count.textContent = big ? String(left) : '';
    this.count.classList.toggle('show', big);
    this.count.classList.toggle('faint', big && urgent);
    if (this.phase === 'holeResult') this.veilWait.textContent = this.waitText();
  }

  private waitText(): string {
    if (this.phase !== 'holeResult') return '';
    const what = this.holeIndex + 1 >= this.holeTotal ? 'Endstand' : 'Nächstes Loch';
    return `${what} in ${this.phaseLeft} s`;
  }

  /** Verbindungszustand anzeigen (leer = alles in Ordnung). */
  setStatus(text: string): void {
    this.status = text;
    this.updateVeil();
  }

  private setMode(mode: ControllerMode): void {
    this.mode = mode;
    const canItem = mode === 'run' || mode === 'shot' || mode === 'cartDriver' || mode === 'cartPassenger';
    // Gestunnt, eingelocht, Reset: Eine gehaltene Item-Karte gilt als abgebrochen.
    if (!canItem && this.holding) {
      if (this.holding.aiming) this.conn.send({ t: 'item', a: 'cancel', slot: this.holding.slot });
      this.holding = null;
      this.paintHolding();
    }
    this.root.dataset.mode = mode;
    // Ansicht wechselt: Ein noch gehaltener Schlag-Button gilt als losgelassen.
    if (mode !== 'shot') this.setShotHeld(false);
    // Cart verlassen: Pedale loslassen.
    if (mode !== 'cartDriver' && (this.held & (HELD.gas | HELD.brake)) !== 0) {
      this.held &= ~(HELD.gas | HELD.brake);
      this.conn.send({ t: 'btn', b: 'gas', d: 0 });
      this.conn.send({ t: 'btn', b: 'brake', d: 0 });
      this.root.querySelectorAll('.pedal').forEach((node) => node.classList.remove('down'));
    }
    this.hint.textContent = mode === 'shot' ? (gyroMode() !== 'off' ? '📱 Handy drehen · ↔ Wischen = zielen' : '↔ Wischen = fein zielen') : '↔ Wischen = umsehen';
    this.stickHint.textContent = mode === 'cartDriver' ? 'Lenken · ⬆ Gas · ⬇ Rückwärts' : mode === 'cartPassenger' ? 'Du fährst mit' : 'Laufen';
    this.cartHint.textContent = mode === 'cartPassenger' ? '🛺 Du fährst mit – Items gehen!' : '';
    this.updateVeil();
  }

  private updateVeil(): void {
    let text = this.status;
    let sub = '';
    let wait = '';
    let ranking: RankingRow[] | null = null;
    let again = '';
    let toLobby = false;
    if (!text) {
      if (this.phase === 'matchResult' && this.matchResult) {
        // Endstand: wer gewonnen hat, der eigene Platz, und der VIP entscheidet, wie es weitergeht.
        const result = this.matchResult;
        const winners = result.rows.filter((row) => result.winners.includes(row.id)).map((row) => row.name);
        const won = this.myId !== null && result.winners.includes(this.myId);
        const teamNames = (result.winnerTeams ?? []).map((t) => TEAMS[t].name);
        if (teamNames.length > 0) text = won ? `🏆 Dein Team gewinnt!` : `🏆 ${teamNames.join(' und ')} ${teamNames.length === 1 ? 'gewinnt' : 'gewinnen'}!`;
        else text = won ? '🏆 Du gewinnst!' : `🏆 ${winners.join(' und ')} ${winners.length === 1 ? 'gewinnt' : 'gewinnen'}!`;
        const place = result.rows.findIndex((row) => row.id === this.myId);
        if (place >= 0) sub = `Du: ${place + 1}. Platz mit ${result.rows[place].score} Punkten`;
        ranking = result.rows;
        if (this.isVip) {
          again = 'Nochmal spielen';
          toLobby = true;
        } else wait = this.vipName ? `👑 ${this.vipName} entscheidet, wie es weitergeht.` : '';
      } else if (this.phase === 'holeResult' && this.holeResult) {
        // Nach dem Loch: die eigenen Punkte mit Erklärung, darunter der Stand.
        const lines = this.holeResult.you ?? [];
        const sum = lines.reduce((total, line) => total + line.points, 0);
        const signed = (points: number) => (points > 0 ? `+${points}` : points < 0 ? `−${-points}` : '0');
        text = `Loch ${this.holeIndex + 1}/${this.holeTotal}: ${signed(sum)} Punkte`;
        sub = lines.map((line) => `${line.detail} ${signed(line.points)}`).join(' · ');
        ranking = this.ranking;
        wait = this.waitText();
        if (this.isVip) again = 'Weiter';
      } else if (this.phase === 'holeIntro' && this.preview) {
        // Kurs-Vorschau: Blick auf den Fernseher, der VIP kann abkürzen.
        text = '🎬 Kurs-Vorschau';
        sub = 'Schau auf den grossen Bildschirm – gleich geht’s los!';
        if (this.isVip) again = '⏭ Überspringen';
        else wait = this.vipName ? `👑 ${this.vipName} kann die Vorschau überspringen` : '';
      } else if (this.mode === 'respawn') text = '💦 Zurück zum Checkpoint …';
      else if (this.mode === 'stunned') text = '💥 Weggeflogen!';
      else if (this.mode === 'spectate' && this.you) {
        const strokes = `${this.you.strokes} ${this.you.strokes === 1 ? 'Schlag' : 'Schlägen'}`;
        text = `⛳ Eingelocht mit ${strokes}!`;
        sub = `${this.you.score} Punkte · ${this.you.rank}. Platz`;
        ranking = this.ranking;
        wait = 'Die anderen spielen noch …';
      }
    }
    this.veilText.textContent = text;
    this.veilSub.textContent = sub;
    this.veilWait.textContent = wait;
    this.veil.classList.toggle('show', text !== '');
    this.veilRanking.hidden = ranking === null;
    if (ranking) renderRanking(this.veilRanking, ranking, this.myId, this.phase === 'matchResult' ? this.matchResult?.teams : this.teams);
    this.againButton.textContent = again;
    this.againButton.classList.toggle('show', again !== '');
    this.lobbyButton.classList.toggle('show', toLobby);
  }

  private showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 5000);
  }

  // ───────────────────────── Takt ─────────────────────────

  start(): void {
    this.stop();
    gyro.sync();
    this.sendTimer = window.setInterval(() => this.sendState(), 1000 / INPUT_SEND_RATE);
    const loop = () => {
      this.render();
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  stop(): void {
    window.clearInterval(this.sendTimer);
    cancelAnimationFrame(this.frame);
  }

  private sendState(): void {
    // Gyro dreht nur beim Zielen: in Schlaghaltung und beim Halten einer Item-Karte.
    const turn = gyro.take();
    if (this.mode === 'shot') this.aim += turn * GYRO_GAIN_SHOT;
    else if (this.holding?.aiming) this.aim += turn * GYRO_GAIN_ITEM;
    if (!this.conn.ready) return;
    this.conn.send({
      t: 'in',
      s: this.seq++,
      mx: Number(this.joystick.x.toFixed(2)),
      my: Number(this.joystick.y.toFixed(2)),
      ay: Number(this.aim.toFixed(4)),
      ap: Number(this.lift.toFixed(4)),
      h: this.held,
    });
  }

  private render(): void {
    const link = this.conn.transport === 'webrtc' ? '⚡' : '';
    if (this.linkNode.textContent !== link) {
      this.linkNode.textContent = link;
      this.linkNode.title = link ? 'Direkt verbunden (WebRTC)' : '';
    }
    this.minimap.draw(this.you, this.angleIndex);
    this.paintRoulette();
    if (this.mode !== 'shot') return;

    // Power-Leiste: beim Halten lokal mitlaufen lassen (flüssiger als die 10-Hz-Meldungen des Displays).
    const s = BALANCING.shot;
    let charge = this.you && this.you.charge >= 0 ? this.you.charge : 0;
    if (this.shotPressedAt !== null) {
      const t = (performance.now() - this.shotPressedAt) / 1000;
      const local = t <= s.chargeTime ? t / s.chargeTime : Math.min(s.overchargeMax, 1 + ((t - s.chargeTime) / s.overchargeTime) * (s.overchargeMax - 1));
      // Bestätigt das Display das Aufladen nicht (z. B. Ball inzwischen weg), bleibt die Leiste leer.
      charge = t < 0.35 || (this.you && this.you.charge >= 0) ? local : 0;
    }
    this.powerFill.style.setProperty('--p', `${(charge / s.overchargeMax) * 100}%`);
    this.powerLabel.textContent = charge > 0 ? `${Math.round(charge * 100)} %` : '';
  }
}

/** Knopf-Beschriftung "Icon|Text" als zwei Zeilen setzen. */
function setLabel(button: HTMLElement, label: string): void {
  button.textContent = '';
  const [icon, text] = label.includes('|') ? label.split('|') : ['', label];
  if (icon) el('span', 'btn-icon', button, icon);
  el('span', 'btn-label', button, text);
}

function readKnownItems(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KNOWN_ITEMS_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveKnownItems(ids: Set<string>): void {
  try {
    localStorage.setItem(KNOWN_ITEMS_KEY, JSON.stringify([...ids]));
  } catch {
    // privater Modus: dann eben jedes Mal die lange Erklärung
  }
}
