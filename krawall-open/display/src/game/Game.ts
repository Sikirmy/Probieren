// Verbindet Simulation, Eingabe, Grafik, HUD und das Relay.
// Meilenstein 4: Lobby -> Match aus mehreren Löchern. Pro Loch: Countdown -> Spiel mit Zeitlimit ->
// Schlussphase bzw. Verlängerung -> Ergebnis mit Punkten; am Ende der Endstand. Den Ablauf und die Punkte
// rechnet Match.ts, hier werden sie gezeigt und an die Handys geschickt. Bots füllen freie Plätze.

import * as THREE from 'three';
import {
  BALANCING,
  BOT_NAMES,
  CHARACTERS,
  ITEMS_BY_ID,
  ITEM_CATEGORIES,
  MAX_PLAYERS,
  PERSONAL_STATE_RATE,
  PLAYER_COLORS,
  RECONNECT_GRACE_MS,
  SIM_TICK_RATE,
  angleDiff,
  courseChoiceName,
  courseHoleIds,
  courseOfHole,
  getHole,
  COSMETICS,
  COSMETIC_SLOTS,
  EMOTES_BY_ID,
  EMOTE_COOLDOWN_MS,
  TEAMS,
  describeSettings,
  lerp,
  mulberry32,
  rulesFor,
  HOLES,
} from '@krawall/shared';
import type {
  ControllerMode,
  ControllerToDisplay,
  Cosmetics,
  EffectKind,
  HoleResultRow,
  MatchPhase,
  MsgFeedback,
  MsgHello,
  PlayerId,
  MatchRules,
  RankingRow,
  ScoreLine,
  TeamRow,
} from '@krawall/shared';
import { Sound } from '../audio/Sound';
import { PhysicsWireframe } from '../debug/PhysicsWireframe';
import { Hud } from '../hud/Hud';
import type { ResultRow, ResultTeam, TileHud, TileLink } from '../hud/Hud';
import type { OverviewPlayer } from '../hud/OverviewHud';
import type { LobbyCard } from '../hud/LobbyScreen';
import { KeyboardInput } from '../input/KeyboardInput';
import type { KeyCommand } from '../input/KeyboardInput';
import { Gamepads } from '../input/GamepadInput';
import type { PadCommand } from '../input/GamepadInput';
import { renderMinimap } from '../net/minimap';
import { RelayClient } from '../net/RelayClient';
import { RemoteInput } from '../net/RemoteInput';
import { BallView } from '../render/BallView';
import { BlobShadows } from '../render/BlobShadows';
import { CameraRig } from '../render/CameraRig';
import { CourseFlyover } from '../render/CourseFlyover';
import { CourseView } from '../render/CourseView';
import { disposeObject } from '../render/dispose';
import { GolferView } from '../render/GolferView';
import { ItemViews } from '../render/ItemViews';
import { spareRect, viewLayout } from '../render/layout';
import { ViewerHub } from '../net/ViewerHub';
import { LobbyScene } from '../render/LobbyScene';
import { OverviewCamera } from '../render/OverviewCamera';
import { Particles } from '../render/Particles';
import { ShotPreview } from '../render/ShotPreview';
import { Stage } from '../render/Stage';
import { BotBrain } from '../sim/Bot';
import { NavGrid } from '../sim/NavGrid';
import { SCOPE_EYE, SCOPE_SHOULDER } from '../sim/ItemSystem';
import type { PlayerSim } from '../sim/PlayerSim';
import { SimWorld } from '../sim/SimWorld';
import { idleIntent } from '../sim/types';
import type { PlayerIntent, SimEvent } from '../sim/types';
import { golfProfile, groupRanks, packTrip } from '../fair/golf';
import type { GolfTrip } from '../fair/golf';
import { Match, holeOrderFor } from './Match';
import type { MatchEvent } from './Match';
import { formatTime, rankOrder } from './ranking';
import { Roster } from './Roster';
import type { Seat } from './Roster';

/** Ball-Spuren (Kosmetik): Partikel pro Sekunde, Farben, Streuung. */
const TRAILS: Record<string, { rate: number; colors: number[] | 'player'; spread: number; up: number; life: number; gravity: number }> = {
  funken: { rate: 60, colors: [0xffe14a, 0xffffff, 0xff8a1f], spread: 1.2, up: 1.2, life: 0.45, gravity: 6 },
  blasen: { rate: 30, colors: [0xdff6ff, 0xb8e8ff, 0xffffff], spread: 0.4, up: 1.4, life: 1.1, gravity: -1 },
  herzen: { rate: 35, colors: [0xff5fb7, 0xff2a6a, 0xffc2de], spread: 0.5, up: 0.8, life: 0.8, gravity: 1 },
  regenbogen: { rate: 80, colors: [0xff4b4b, 0xff8a1f, 0xffd53b, 0x3bd16f, 0x3b8cff, 0xa35bff], spread: 0.15, up: 0.1, life: 0.9, gravity: 0 },
  feuer: { rate: 70, colors: [0xff3b00, 0xff8a1f, 0xffd53b], spread: 0.6, up: 2.2, life: 0.4, gravity: -2 },
  konfetti: { rate: 45, colors: 'player', spread: 1.6, up: 1.5, life: 0.9, gravity: 5 },
};

/** Icon der Käseglocke – steht im Killfeed, wenn ein Treffer abprallt. */
const SHIELD_ICON = ITEMS_BY_ID.get('kaeseglocke')?.icon ?? '🛡️';

const TICK = 1 / SIM_TICK_RATE;
const MAX_STEPS_PER_FRAME = 8;
/** Simulationsschritte zwischen zwei `you`-Nachrichten bzw. zwei Ranglisten. */
const YOU_EVERY = Math.round(SIM_TICK_RATE / PERSONAL_STATE_RATE);
const RANKING_EVERY = SIM_TICK_RATE / 2;
/** So lange jubelt ein eingelochter Spieler, bevor seine Kamera zum Zuschauen ans Loch wechselt. */
const CELEBRATE_SECONDS = 2.5;
const KEYBOARD_ID: PlayerId = 'tastatur';
const padId = (index: number): PlayerId => `gamepad-${index}`;
const padIndex = (id: PlayerId): number => Number(id.slice('gamepad-'.length));
/** sessionStorage-Schlüssel für den VIP (überlebt das Neuladen des Displays). */
const VIP_KEY = 'krawall.vip';
const CONFETTI = [0xff4b4b, 0x3b8cff, 0xffd53b, 0xff8a1f, 0xa35bff, 0xff5fb7, 0x19d3c5, 0xffffff];
const CAMERA_NOWHERE = { x: 0, y: 0, z: 0 };

/** lobby: Spieler treten bei und melden sich bereit · match: Es wird gespielt (Phasen siehe Match.ts). */
type Phase = 'lobby' | 'match';

/** Laufzeit-Zustand eines Handys (das Profil steht im Roster). */
interface Remote {
  input: RemoteInput;
  /** Geglättete Umlaufzeit Display -> Handy -> Display in ms. */
  rtt: number;
  lastMode: ControllerMode | null;
}

interface PlayerView {
  seat: Seat;
  player: PlayerSim;
  golfer: GolferView;
  ball: BallView;
  preview: ShotPreview;
  /** Kamera und Kachel; Bots haben keine, solange Menschen mitspielen. */
  rig: CameraRig | null;
  tile: TileHud | null;
  /** Aktueller Rang nach Punkten (1 = vorn). */
  rank: number;
  /** Takt der Ball-Spur (Partikel-Rest). */
  trailClock: number;
  /** Zielfernrohr: 0 = aus, 1 = lädt, 2 = bereit (für Ton und Vibration beim Wechsel). */
  scopeState: number;
  /** Ein fremder Laser lag im letzten Bild auf dem Spieler (Warnung nur beim Wechsel). */
  laserWarned: boolean;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));
/** Ausruf in der Kachel je Knockout-Stufe. */
const KO_WORDS: Record<number, string> = { 1: 'Plopp!', 2: 'Wumms!', 3: 'KAWUMM!' };
const KO_COLORS: Record<number, string> = { 1: '#ffd23a', 2: '#ff9a3c', 3: '#ff4a5a' };
/** Plakettenfarbe des Item-Symbols nach Seltenheit. */
const TIER_COLORS: Record<string, string> = { common: '#8fd16a', rare: '#59b8ff', epic: '#c77dff' };
/** Punkte mit Vorzeichen: +100, 0, −20. */
const signed = (points: number) => (points > 0 ? `+${points}` : points < 0 ? `−${-points}` : '0');
/** Punktestand mit echtem Minuszeichen. */
const total = (points: number) => (points < 0 ? `−${-points}` : String(points));
const describe = (lines: readonly ScoreLine[], separator: string) => lines.map((l) => `${l.detail} ${signed(l.points)}`).join(separator);

export class Game {
  private readonly stage: Stage;
  private readonly hud: Hud;
  private readonly input: KeyboardInput;
  private readonly gamepads = new Gamepads(BALANCING.shot.angles.length, BALANCING.shot.defaultAngle);
  private readonly particles = new Particles();
  private readonly sound = new Sound();
  private readonly wireframe = new PhysicsWireframe();
  private readonly blobs = new BlobShadows(MAX_PLAYERS * 2);
  private readonly intents = new Map<PlayerId, PlayerIntent>();
  private readonly relay = new RelayClient();
  /** Fernsicht: Bild und Ton an Bildschirme zu Hause. */
  private readonly viewerHub: ViewerHub;
  /** Zuletzt an die Fernsicht gemeldete Kachel-Aufteilung (bei Änderung sofort neu schicken). */
  private viewKey = '';
  private readonly roster = new Roster();
  private readonly remotes = new Map<PlayerId, Remote>();
  private readonly bots = new Map<PlayerId, BotBrain>();
  /** Wegenetz je Loch – das Terrain ist bei jedem Laden dasselbe. */
  private readonly navCache = new Map<string, NavGrid>();
  /** Rolle jedes Handys aus Sicht des Relays (Zuschauer rücken in der Lobby und zwischen den Löchern nach). */
  private readonly relayRoles = new Map<PlayerId, 'player' | 'spectator'>();
  /** Beitritts-Nummer jedes Handys, in der Reihenfolge, in der das Relay sie meldet. */
  private readonly joinOrder = new Map<PlayerId, number>();
  /** Zeitpunkt des letzten Emotes je Handy (gegen Dauerfeuer). */
  private readonly lastEmote = new Map<PlayerId, number>();
  /** Letzte Emotes (für automatisierte Tests). */
  readonly emoteLog: { from: PlayerId; id: string }[] = [];
  private phase: Phase = 'lobby';
  private match: Match | null = null;
  /** Regeln, die beim Start des Matches galten (Änderungen in der Lobby wirken erst beim nächsten). */
  private matchRules: MatchRules | null = null;
  /** Übersichtskamera des aktuellen Lochs (nur im Kamera-Modus "Übersicht"). */
  private overviewCam: OverviewCamera | null = null;
  private readonly projected = new THREE.Vector3();
  private lastRoom: string | null = null;
  private minimap: { holeId: string; image: string } | null = null;
  private tick = 0;
  private sim!: SimWorld;
  private course!: CourseView;
  private lobbyScene: LobbyScene | null = null;
  private itemViews: ItemViews | null = null;
  private views: PlayerView[] = [];
  private holeId = '';
  /** Dev-Hilfe ?hole=<id>: Der Kurs beginnt mit diesem Loch. */
  private firstHole: string | null = null;
  /** Dev-Hilfe ?botviews: Auch Bots bekommen eine Kachel. */
  private botViews = false;
  private timeLimit = 0;
  /** Restzeit des "Los!"-Banners bzw. eines Hinweis-Banners. */
  private bannerLeft = 0;
  /** In diesem Bild wurde die Welt neu gebaut: Simulationsschleife verlassen. */
  private rebuilt = false;
  private slowTimer = 0;
  private layoutKey = '';
  private accumulator = 0;
  /** Stand der Golfer im letzten Bild (für Lande-Staub). */
  private readonly wasGrounded = new WeakMap<PlayerSim, boolean>();
  /** Hitstop: so lange (s) steht die Simulation kurz still, damit ein Treffer "sitzt". */
  private hitstop = 0;
  /** Kurs-Vorschau vor dem Countdown (null = keine). Solange sie läuft, steht die Simulation. */
  private flyover: CourseFlyover | null = null;
  /** Kurs-Vorschau vor jedem Loch zeigen (?nointro schaltet sie ab, z. B. für Tests). */
  introEnabled = true;
  private last = 0;
  private fps = 60;
  private simMs = 0;
  private running = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    hudRoot: HTMLElement,
  ) {
    this.stage = new Stage(canvas);
    this.hud = new Hud(hudRoot);
    this.input = new KeyboardInput(canvas, BALANCING.shot.angles.length, BALANCING.shot.defaultAngle);
    this.input.onCommand = (command) => this.onCommand(command);
    this.gamepads.onCommand = (index, command) => this.onPadCommand(index, command);
    this.gamepads.onDisconnect = (index) => this.onPadDisconnect(index);
    this.stage.scene.add(this.particles.points, this.wireframe.lines, this.blobs.mesh);
    this.stage.shadows = this.roster.settings.shadows;

    // Ton braucht eine Berührung oder einen Tastendruck am Display.
    const unlock = () => this.sound.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    this.sound.setMusicSetting(this.roster.settings.music);

    this.relay.onStatus = () => this.onRelayStatus();
    this.relay.onClientJoined = (id, role) => {
      this.relayRoles.set(id, role);
      if (!this.joinOrder.has(id)) this.joinOrder.set(id, this.roster.ticket());
    };
    this.relay.onClientLeft = (id, reason) => this.onPhoneLeft(id, reason);
    this.relay.onMessage = (from, message) => this.onPhoneMessage(from, message);
    this.viewerHub = new ViewerHub(this.relay, canvas, () => this.sound.streamTrack());
    const watch = this.relay.onViewerWatch;
    this.relay.onViewerWatch = (id) => {
      watch(id);
      this.viewKey = '';
    };
    try {
      // Neu geladenes Display: Der bisherige VIP soll sein Amt behalten.
      this.roster.formerVip = sessionStorage.getItem(VIP_KEY);
    } catch {
      // ohne Speicher wird der erste Spieler VIP, der sich meldet
    }
    this.relay.connect();
  }

  // ───────────────────────── Zugriff für Konsole und automatisierte Tests ─────────────────────────

  /** Fernsicht: Verbindungszustand je Bildschirm zu Hause (Konsole, Tests). */
  get viewerStates(): Record<string, string> {
    return this.viewerHub.states();
  }

  /** Simulation des aktuellen Lochs. */
  get world(): SimWorld {
    return this.sim;
  }

  /** Sichtfeld der ersten Kamera in Grad (für Tests: Fernrohr-Zoom). */
  debugFov(): number | null {
    return this.views.find((v) => v.rig)?.rig?.camera.fov ?? null;
  }

  /** "lobby" oder die Phase des laufenden Matches (holeIntro, playing, finishCountdown, overtime, holeResult, matchResult). */
  /** Musik-Stimmung (für automatisierte Tests). */
  get musicMood(): string {
    return this.sound.mood;
  }

  get stageViewCount(): number {
    return this.stage.views.length;
  }

  get phaseName(): MatchPhase {
    return this.matchPhase();
  }

  get lobby(): Roster {
    return this.roster;
  }

  get currentMatch(): Match | null {
    return this.match;
  }

  // ───────────────────────── Ein Loch im Turnier von Wobble Fair ─────────────────────────

  tour: GolfTrip | null = null;
  private tourWait = 0;
  private tourDone = false;

  /** Alle aus dem Turnier bekommen sofort ihren Platz; die Handys melden sich in den nächsten Sekunden. */
  private seatTour(trip: GolfTrip): void {
    const now = performance.now();
    this.roster.formerVip = trip.save.state.vip;
    this.roster.settings = { ...this.roster.settings, mode: 'ffa' };
    for (const p of trip.save.state.players) {
      const keyboard = p.id === 'tasten';
      this.roster.add(keyboard ? KEYBOARD_ID : p.id, keyboard ? 'keyboard' : p.bot ? 'bot' : 'phone', 'player', golfProfile(p), now);
      if (p.bot || keyboard) continue;
      this.roster.setConnected(p.id, false, now);
      this.remotes.set(p.id, { input: new RemoteInput(BALANCING.shot.angles.length, BALANCING.shot.defaultAngle), rtt: 0, lastMode: null });
    }
    if (!this.firstHole) {
      // Kurze Löcher, damit das Turnier in Schwung bleibt.
      const holes = [...HOLES.values()].filter((h) => h.par <= 4).map((h) => h.id);
      this.firstHole = holes[Math.floor(Math.random() * holes.length)];
      const course = courseOfHole(this.firstHole);
      if (course) this.roster.settings = { ...this.roster.settings, courseId: course.id };
      this.showLobbyCourse();
    }
    this.broadcastLobby();
    this.tourWait = 14;
    this.hud.showBanner('Ein Loch Golf!', 'Die Handys kommen herüber …');
    this.bannerLeft = 0;
  }

  /** Alle da (oder lange genug gewartet): abschlagen. */
  private waitTour(dt: number): void {
    if (this.tourWait <= 0) return;
    this.tourWait -= dt;
    if (this.tourWait > 0 && (this.tourWait > 11.5 || this.roster.players.some((s) => !s.connected))) return;
    this.tourWait = 0;
    this.startMatch();
  }

  /** Mit den Plätzen zurück zu Wobble Fair. */
  private endTour(): void {
    const { tour, match } = this;
    if (!tour || !match || this.tourDone) return;
    this.tourDone = true;
    const ids = tour.save.state.players.map((p) => p.id);
    const rows = match.standings().map((s) => ({ id: s.id === KEYBOARD_ID ? 'tasten' : s.id, total: s.total }));
    packTrip({ save: tour.save, ranks: groupRanks(rows, ids) });
    window.setTimeout(() => location.assign('/'), 6500);
  }

  // ───────────────────────── Start ─────────────────────────

  /**
   * Dev-Hilfen: `firstHole` lässt den Kurs mit einem bestimmten Loch beginnen, `solo` startet ohne Lobby
   * sofort mit einem Tastatur-Spieler, `botViews` gibt auch Bots eine Kachel.
   */
  boot(firstHole: string | null, solo: boolean, botViews: boolean): void {
    this.firstHole = firstHole;
    this.botViews = botViews;
    this.enterLobby(false);
    if (this.tour) this.seatTour(this.tour);
    else if (solo) {
      this.toggleKeyboardSeat();
      this.startMatch();
    }
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  /** Löcher des gewählten Kurses in Spielreihenfolge (mit ?hole=<id> beginnt er dort). */
  private courseHoles(): string[] {
    let holes = courseHoleIds(this.roster.settings.courseId);
    // Ein Loch aus einem anderen Kurs: dann eben dieser Kurs.
    if (this.firstHole && !holes.includes(this.firstHole)) holes = [...(courseOfHole(this.firstHole)?.holes ?? holes)];
    const start = this.firstHole ? holes.indexOf(this.firstHole) : -1;
    return start > 0 ? [...holes.slice(start), ...holes.slice(0, start)] : holes;
  }

  // ───────────────────────── Welt ─────────────────────────

  private buildWorld(): void {
    this.unloadWorld();
    this.sim = new SimWorld(getHole(this.holeId), BALANCING, (Math.random() * 0x7fffffff) | 0);
    this.course = new CourseView(this.sim);
    this.stage.scene.add(this.course.root);
    this.stage.setTheme(this.course.theme);
    this.stage.sky.setCenter((this.sim.terrain.minX + this.sim.terrain.maxX) / 2, (this.sim.terrain.minZ + this.sim.terrain.maxZ) / 2);
    // Regeln des Modus: Nahkampf, Items, Respawn der Boxen, Teams und Eigenbeschuss.
    const rules = this.rules;
    this.sim.meleeEnabled = rules.melee;
    this.sim.items.enabled = this.sim.items.enabled.filter((id) => rules.items.includes(id));
    this.sim.items.respawnTime = rules.itemRespawn;
    this.sim.friendlyFire = rules.teams === 0 || rules.friendlyFire;
    // Wind: Stärke aus dem Bereich des Lochs, Richtung zufällig. Lobby-Option schaltet ihn ab.
    const wind = this.sim.hole.wind;
    if (rules.wind && wind.max > 0) {
      const strength = wind.min + Math.random() * (wind.max - wind.min);
      this.sim.wind = { dir: Math.random() * Math.PI * 2, strength: Math.round(strength * 10) / 10 };
    }
    this.itemViews = new ItemViews(this.sim.items);
    this.stage.scene.add(this.itemViews.root);
    this.accumulator = 0;
    this.tick = 0;
    this.rebuilt = true;
  }

  /** Lobby-Option "Übersichtskamera": eine Kamera für alle statt Splitscreen. */
  private get overviewMode(): boolean {
    return this.roster.settings.camera === 'overview';
  }

  /** Regeln des Matches: in der Lobby aus den aktuellen Einstellungen, im Match fest ab dem Start. */
  private get rules(): MatchRules {
    return this.matchRules ?? rulesFor(this.roster.settings, BALANCING);
  }

  private unloadWorld(): void {
    if (!this.sim) return;
    for (const view of this.views) this.disposeView(view);
    this.views = [];
    this.bots.clear();
    this.hud.clearTiles();
    if (this.lobbyScene) {
      this.stage.scene.remove(this.lobbyScene.root);
      this.lobbyScene.dispose();
      this.lobbyScene = null;
    }
    if (this.itemViews) {
      this.stage.scene.remove(this.itemViews.root);
      this.itemViews.dispose();
      this.itemViews = null;
    }
    this.stage.scene.remove(this.course.root);
    this.course.dispose();
    this.sim.dispose();
    this.intents.clear();
  }

  private disposeView(view: PlayerView): void {
    for (const object of [view.golfer.root, view.ball.root, view.preview.mesh]) {
      this.stage.scene.remove(object);
      disposeObject(object);
    }
    if (view.tile) this.hud.removeTile(view.tile);
  }

  private navFor(holeId: string): NavGrid {
    let nav = this.navCache.get(holeId);
    if (!nav) {
      nav = new NavGrid(this.sim);
      this.navCache.set(holeId, nav);
    }
    return nav;
  }

  // ───────────────────────── Lobby ─────────────────────────

  private enterLobby(resetReady: boolean): void {
    this.phase = 'lobby';
    this.match = null;
    this.flyover = null;
    this.hud.hideIntro();
    this.matchRules = null;
    this.overviewCam = null;
    this.hud.overview.clear();
    this.showLobbyCourse();
    this.bannerLeft = 0;
    this.relay.lock(false);
    if (resetReady) this.roster.resetReady();
    this.sound.setMood('lobby');
    this.hud.setPhase('lobby');
    this.hud.hideBanner();
    this.hud.hideResult();
    this.promoteSpectators();
    this.relay.send('*', { t: 'phase', phase: 'lobby', left: 0 });
    this.broadcastLobby();
    this.updateLobby(0); // Karten sofort auf den neuen Stand bringen, nicht erst im nächsten Bild
  }

  /** Zuschauer rücken auf freie Spielerplätze nach: in der Lobby und vor jedem neuen Loch, nie mitten im Loch. */
  private promoteSpectators(betweenHoles = false): void {
    if (this.phase !== 'lobby' && !betweenHoles) return;
    for (const seat of this.roster.promote(performance.now())) {
      if (seat.kind !== 'phone') continue;
      this.relay.role(seat.id, 'player');
      this.relayRoles.set(seat.id, 'player');
    }
  }

  private broadcastLobby(): void {
    this.relay.send('*', { t: 'lobby', lobby: this.roster.lobbyState() });
    try {
      if (this.roster.vipId) sessionStorage.setItem(VIP_KEY, this.roster.vipId);
    } catch {
      // egal
    }
  }

  /** Nach jeder Änderung an den Plätzen: nachrücken lassen und allen Handys den neuen Stand schicken. */
  private rosterChanged(): void {
    this.promoteSpectators();
    this.broadcastLobby();
  }

  private toggleKeyboardSeat(): void {
    if (this.phase !== 'lobby') return;
    if (this.roster.get(KEYBOARD_ID)) {
      this.roster.remove(KEYBOARD_ID, performance.now());
    } else {
      const seat = this.roster.add(KEYBOARD_ID, 'keyboard', 'player', { name: 'Tastatur', color: 0, character: CHARACTERS[0].id }, performance.now());
      if (seat.role !== 'player') this.roster.remove(KEYBOARD_ID, performance.now()); // alle Plätze belegt
    }
    this.rosterChanged();
  }

  /** Bot auf einen freien Platz setzen (VIP am Handy oder Taste G). */
  private addBot(): void {
    if (this.phase !== 'lobby' || !this.roster.hasFreeSeat) return;
    let n = 1;
    while (this.roster.get(`bot-${n}`)) n++;
    this.roster.add(
      `bot-${n}`,
      'bot',
      'player',
      {
        name: BOT_NAMES[(n - 1) % BOT_NAMES.length],
        color: (n * 3) % PLAYER_COLORS.length,
        character: CHARACTERS[(n + 2) % CHARACTERS.length].id,
        // Bots tragen zufällige Kosmetik – so sieht man gleich, was es gibt.
        cosmetics: Object.fromEntries(COSMETIC_SLOTS.map(({ slot }) => [slot, COSMETICS[slot][Math.floor(Math.random() * COSMETICS[slot].length)].id])) as unknown as Cosmetics,
      },
      performance.now(),
    );
    this.rosterChanged();
  }

  private removeBot(): void {
    const bots = this.roster.bots;
    if (this.phase === 'lobby' && bots.length > 0) this.removeSeat(bots[bots.length - 1].id);
  }

  /** Platz freigeben (verlassen, entfernt, Reconnect-Fenster abgelaufen). */
  private removeSeat(id: PlayerId): void {
    if (!this.roster.remove(id, performance.now())) return;
    this.remotes.delete(id);
    if (this.phase === 'match') this.dropPlayer(id);
    this.rosterChanged();
  }

  /** Lobby-Bild am ersten Loch der Kurswahl – wechselt der VIP den Kurs, wechselt die Landschaft mit. */
  private showLobbyCourse(): void {
    this.holeId = this.courseHoles()[0];
    this.buildWorld();
    const scene = (this.lobbyScene = new LobbyScene(this.sim));
    this.stage.scene.add(scene.root);
    this.stage.views = [{ camera: scene.camera, focus: () => scene.focus }];
    this.layoutKey = '';
  }

  private updateLobby(dt: number): void {
    const scene = this.lobbyScene;
    if (!scene) return;
    const now = performance.now();
    const players = this.roster.players;
    scene.sync(
      players.map((seat) => ({
        id: seat.id,
        colorHex: PLAYER_COLORS[seat.color].hex,
        character: CHARACTERS[seat.character],
        cosmetics: seat.cosmetics,
        teamHex: this.roster.settings.mode === 'teams' ? TEAMS[seat.team].hex : null,
        ready: seat.ready,
        connected: seat.connected,
      })),
    );
    scene.update(dt, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));

    const settings = this.roster.settings;
    const cards: (LobbyCard | null)[] = [];
    const positions: { x: number; y: number }[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      positions.push(scene.slotScreen(i));
      const seat = players[i];
      if (!seat) {
        cards.push(null);
        continue;
      }
      let status = seat.ready ? '✔ Bereit' : 'wählt noch …';
      let state: LobbyCard['state'] = seat.ready ? 'ready' : 'waiting';
      if (seat.kind === 'keyboard') status = '⌨ Tastatur';
      else if (seat.kind === 'gamepad') status = this.gamepads.pads.has(padIndex(seat.id)) ? '🎮 Start = los · ◀▶ Golfer' : '🎮 getrennt';
      else if (seat.kind === 'bot') status = '🤖 Bot';
      else if (!seat.connected) {
        status = `📵 getrennt · ${this.graceLeft(seat, now)} s`;
        state = 'lost';
      }
      cards.push({
        name: seat.name,
        colorHex: PLAYER_COLORS[seat.color].hex,
        character: CHARACTERS[seat.character].name,
        vip: this.roster.isVip(seat.id),
        status,
        state,
        team: settings.mode === 'teams' ? { name: TEAMS[seat.team].name, hex: TEAMS[seat.team].hex } : undefined,
      });
    }
    const lobby = this.hud.lobby;
    lobby.setCards(cards, positions);
    lobby.join.update(this.relay.status, this.relay.room, this.relay.lanAddresses);
    lobby.setSpectators(this.roster.spectators.length);
    lobby.setInfo(
      [`Kurs ${courseChoiceName(settings.courseId)}`, ...describeSettings(settings, BALANCING)].join(' · ') +
        (settings.bots > 0 ? ` · ${settings.bots} ${settings.bots === 1 ? 'Bot' : 'Bots'}` : ''),
    );

    const present = players.filter((s) => s.connected);
    const vip = this.vipSeat();
    let status: string;
    if (players.length === 0) status = 'Warte auf Spieler – jetzt den QR-Code scannen!';
    else if (!this.roster.canStart) status = `${present.filter((s) => s.ready).length} von ${present.length} bereit`;
    else status = vip ? `Alle bereit – 👑 ${vip.name} startet am Handy` : 'Alle bereit – Enter startet';
    lobby.setStatus(status);
  }

  private vipSeat(): Seat | undefined {
    return this.roster.vipId ? this.roster.get(this.roster.vipId) : undefined;
  }

  /** Restsekunden, die der Platz eines getrennten Handys noch reserviert ist. */
  private graceLeft(seat: Seat, now: number): number {
    if (seat.lostAt === null) return 0;
    return Math.max(0, Math.ceil((RECONNECT_GRACE_MS - (now - seat.lostAt)) / 1000));
  }

  // ───────────────────────── Match ─────────────────────────

  private startMatch(): void {
    if (this.roster.players.length === 0) return;
    const rules = (this.matchRules = rulesFor(this.roster.settings, BALANCING));
    const teams = new Map<PlayerId, number>();
    if (rules.teams > 0) for (const seat of this.roster.players) teams.set(seat.id, seat.team);
    this.match = new Match(BALANCING, this.tour ? this.courseHoles().slice(0, 1) : holeOrderFor(this.courseHoles(), this.roster.settings.holes), {
      finishCountdown: rules.finishCountdown,
      overtime: rules.overtime,
      teams,
    });
    this.phase = 'match';
    this.startHole();
  }

  /** Nächstes Loch laden und alle an den Abschlag stellen. Nachzügler steigen hier ein. */
  private startHole(): void {
    const match = this.match;
    const next = match?.nextHoleId;
    if (!match || !next) return;
    this.promoteSpectators(true);
    const seats = this.roster.players;
    if (seats.length === 0) {
      this.enterLobby(true);
      return;
    }
    this.holeId = next;
    this.buildWorld();
    this.layoutKey = '';
    this.bannerLeft = 0;

    const hole = this.sim.hole;
    this.sim.slotCount = seats.length;
    const humans = seats.some((s) => s.kind !== 'bot');
    this.sim.teamOf.clear();
    if (match.teamMode) {
      for (const seat of seats) {
        if (match.teamOfPlayer(seat.id) === null) match.setTeam(seat.id, seat.team); // Nachzügler
        this.sim.teamOf.set(seat.id, match.teamOfPlayer(seat.id) ?? seat.team);
      }
    }
    seats.forEach((seat, i) => {
      const player = this.sim.addPlayer(seat.id, i);
      this.addPlayerView(seat, player, seat.kind !== 'bot' || !humans || this.botViews);
      if (seat.kind === 'bot') {
        this.bots.set(seat.id, new BotBrain(this.sim, this.navFor(hole.id), player, mulberry32((Math.random() * 0x7fffffff) | 0)));
      }
    });
    this.overviewCam = new OverviewCamera(hole.tee, hole.hole);
    this.hud.overview.clear();
    this.refreshStageViews();
    this.timeLimit = this.rules.timeLimit(hole.par, hole.timeLimit);
    // Zwischen zwei Minispielen darf ein Loch nicht ewig dauern.
    if (this.tour) this.timeLimit = Math.min(this.timeLimit, 170);
    match.beginHole(
      hole.par,
      this.timeLimit,
      seats.map((s) => s.id),
    );
    this.relay.lock(true);

    this.sound.setMood('play');
    this.hud.setPhase('round');
    this.hud.hideResult();
    this.hud.hideBanner();
    this.hud.setFinal(null);
    this.hud.clearFeed();
    this.hud.setHole(match.holeIndex, match.holeOrder.length, hole.name, hole.par);
    // Die Tastatur-Hilfe steht nur von selbst da, wenn die Tastatur allein spielt – sonst verdeckt sie eine Kachel (H blendet sie ein).
    this.hud.setHelpVisible(this.stage.views.length === 1 && seats.some((s) => s.kind === 'keyboard'));
    this.input.angleIndex = BALANCING.shot.defaultAngle;
    for (const remote of this.remotes.values()) {
      remote.input.reset();
      remote.input.angleIndex = BALANCING.shot.defaultAngle;
      remote.lastMode = null;
    }
    this.flyover = null;
    this.hud.hideIntro();
    if (this.introEnabled) this.beginFlyover(match.holeIndex, match.holeOrder.length);
    this.broadcastLobby();
    this.sendHole('*');
    this.sendPhase('*');
    this.sendRanking();
  }

  /** Kurs-Vorschau: eine Kamera über das ganze Bild, Titel des Lochs, Countdown erst danach. */
  private beginFlyover(index: number, total: number): void {
    const hole = this.sim.hole;
    const water = hole.waterLevel;
    const flyover = new CourseFlyover(hole, (x, z) => Math.max(this.sim.terrain.heightAt(x, z), water ?? -Infinity));
    this.flyover = flyover;
    this.stage.views = [
      {
        camera: flyover.camera,
        focus: () => flyover.focus,
        prepare: () => {
          this.course.setActiveCheckpoint(-1);
          for (const other of this.views) {
            other.ball.showMarker(false);
            other.preview.show(false);
            other.golfer.setViewer(false, other.player.hidden);
          }
        },
      },
    ];
    this.layoutKey = '';
    // Shader jetzt übersetzen, nicht mitten in der Fahrt (sonst stockt das erste Bild).
    flyover.camera.aspect = this.stage.width / Math.max(1, this.stage.height);
    flyover.camera.updateProjectionMatrix();
    this.stage.renderer.compile(this.stage.scene, flyover.camera);
    const length = Math.round(Math.hypot(hole.hole.x - hole.tee.x, hole.hole.z - hole.tee.z));
    this.hud.showIntro({
      top: `${courseChoiceName(this.roster.settings.courseId)} · Loch ${index + 1}/${total}`,
      name: hole.name,
      sub: `Par ${hole.par} · ${length} m bis zur Fahne`,
      skip: '⏎ Enter · ▶ Start · 👑 am Handy = überspringen',
    });
    this.sound.whoosh();
  }

  /** Vorschau vorbei oder übersprungen: zurück zu den Spieler-Kameras, der Countdown beginnt. */
  private endFlyover(): void {
    if (!this.flyover) return;
    this.flyover = null;
    this.hud.hideIntro();
    this.refreshStageViews();
    this.sendPhase('*');
  }

  private addPlayerView(seat: Seat, player: PlayerSim, watched: boolean): void {
    const color = PLAYER_COLORS[seat.color].hex;
    const view: PlayerView = {
      seat,
      player,
      golfer: new GolferView(color, CHARACTERS[seat.character], seat.cosmetics),
      ball: new BallView(color, this.sim.bal.ball.radius),
      preview: new ShotPreview(color),
      rig: watched && !this.overviewMode ? new CameraRig(this.sim.terrain, this.sim.hole.waterLevel) : null,
      tile: watched && !this.overviewMode ? this.hud.addTile(seat.name, color, this.sim.bal.shot.angles, this.sim.bal.shot.overchargeMax) : null,
      rank: this.views.length + 1,
      trailClock: 0,
      scopeState: 0,
      laserWarned: false,
    };
    const team = this.match?.teamOfPlayer(seat.id);
    if (team !== null && team !== undefined) {
      view.tile?.setTeam(TEAMS[team]);
      view.golfer.setTeam(TEAMS[team].hex);
    }
    this.stage.scene.add(view.golfer.root, view.ball.root, view.preview.mesh);
    this.views.push(view);
  }

  /** Eine Kamera pro Spieler mit Kachel. Vor jeder Kachel wird eingestellt, was nur dieser Spieler sieht. */
  private refreshStageViews(): void {
    const overview = this.overviewCam;
    this.hud.overview.setVisible(this.overviewMode && overview !== null);
    if (this.overviewMode && overview) {
      this.stage.views = [
        {
          camera: overview.camera,
          focus: () => overview.focus,
          prepare: () => {
            this.course.setActiveCheckpoint(-1);
            for (const other of this.views) {
              other.ball.showMarker(false);
              other.preview.show(other.player.charge !== null);
              other.golfer.setViewer(false, other.player.hidden);
            }
          },
        },
      ];
      this.layoutKey = '';
      return;
    }
    this.stage.views = this.views
      .filter((view) => view.rig !== null)
      .map((view) => ({
        camera: (view.rig as CameraRig).camera,
        playerId: view.seat.id,
        focus: () => view.player.pos,
        prepare: () => {
          this.course.setActiveCheckpoint(view.player.checkpoint);
          for (const other of this.views) {
            other.ball.showMarker(other === view);
            other.preview.show(other === view);
            other.golfer.setViewer(other === view, other.player.hidden);
          }
        },
      }));
    this.layoutKey = '';
  }

  /** Golfer eines Spielers, der den Raum verlassen hat, aus dem laufenden Loch und der Wertung nehmen. */
  private dropPlayer(id: PlayerId): void {
    const index = this.views.findIndex((v) => v.seat.id === id);
    const events = this.match ? this.match.removePlayer(id) : [];
    if (index >= 0) {
      const [view] = this.views.splice(index, 1);
      this.disposeView(view);
      this.sim.removePlayer(id);
      this.intents.delete(id);
      this.bots.delete(id);
    }
    if (this.roster.players.length === 0) {
      this.enterLobby(true);
      return;
    }
    // Sind nur noch Bots übrig, bekommen sie die Kacheln.
    if (index >= 0 && !this.overviewMode && !this.views.some((v) => v.rig)) {
      for (const view of this.views) {
        const color = PLAYER_COLORS[view.seat.color].hex;
        view.rig = new CameraRig(this.sim.terrain, this.sim.hole.waterLevel);
        view.tile = this.hud.addTile(view.seat.name, color, this.sim.bal.shot.angles, this.sim.bal.shot.overchargeMax);
      }
    }
    this.refreshStageViews();
    this.handleMatchEvents(events);
  }

  /** Was der Match-Ablauf meldet, zeigen und an die Handys weitergeben. */
  private handleMatchEvents(events: MatchEvent[]): void {
    const match = this.match;
    if (!match) return;
    for (const e of events) {
      switch (e.type) {
        case 'tick':
          if (match.phase === 'holeIntro') {
            this.sound.countdown();
            this.hud.showBanner(String(e.left), 'Gleich schlagen alle gleichzeitig ab');
            this.bannerLeft = 0;
            this.relay.send('players', { t: 'fx', k: 'countdown' });
            this.sendPhase('*');
          } else if (e.left <= 5) {
            this.sound.countdown(true);
            // Die letzten Sekunden spürt jeder, der noch unterwegs ist.
            for (const view of this.views) if (view.player.mode !== 'finished') this.sendFeedback(view.seat.id, 'countdown');
          }
          break;
        case 'go':
          this.sound.go();
          this.sim.time = 0;
          this.hud.showBanner('Los!');
          this.bannerLeft = 0.9;
          this.relay.send('players', { t: 'fx', k: 'countdown' });
          this.sendPhase('*');
          break;
        case 'finishCountdown': {
          this.sound.alarm();
          this.sound.setMood('final');
          const name = this.roster.get(e.by)?.name ?? 'Jemand';
          this.hud.showBanner(`Noch ${Math.ceil(match.phaseLeft)} Sekunden!`, `${name} ist im Loch – alle anderen müssen sich beeilen`);
          this.bannerLeft = 3;
          for (const view of this.views) if (view.player.mode !== 'finished') this.sendFeedback(view.seat.id, 'countdown');
          this.sendPhase('*');
          break;
        }
        case 'overtime':
          this.sound.alarm();
          this.sound.setMood('final');
          this.hud.showBanner('Verlängerung!', `Noch ${Math.ceil(match.phaseLeft)} Sekunden – wer dann nicht im Loch ist, verliert Punkte`);
          this.bannerLeft = 3;
          this.relay.send('players', { t: 'fx', k: 'countdown' });
          this.sendPhase('*');
          break;
        case 'holeEnd':
          this.showHoleResult(e.rows);
          this.endTour();
          break;
        case 'nextHole':
          this.startHole();
          return; // die Welt ist neu: restliche Ereignisse gehören zum alten Loch
        case 'matchEnd':
          // Im Turnier zeigt Wobble Fair das Ergebnis.
          if (!this.tour) this.showMatchResult();
          break;
      }
    }
  }

  /** Punkte des Lochs: auf dem Display für alle, auf jedem Handy die eigenen Zeilen. */
  private showHoleResult(rows: HoleResultRow[]): void {
    const match = this.match;
    if (!match) return;
    this.sound.setMood('result');
    if (!match.isLastHole) this.sound.fanfare();
    this.hud.hideBanner();
    this.hud.setFinal(null);
    const board: ResultRow[] = match.standings().map((standing, i) => {
      const row = rows.find((r) => r.playerId === standing.id);
      const seat = this.roster.get(standing.id);
      return {
        rank: `${i + 1}.`,
        name: seat?.name ?? '?',
        colorHex: PLAYER_COLORS[seat?.color ?? 0].hex,
        detail: row ? describe(row.lines, ' · ') : '',
        gain: row ? signed(row.holePoints) : '',
        total: total(standing.total),
        highlight: i === 0 && !match.teamMode,
        teamHex: this.teamHex(standing.id),
      };
    });
    const teams: ResultTeam[] = match.teamStandings().map((team, i) => ({
      name: TEAMS[team.team].name,
      colorHex: TEAMS[team.team].hex,
      total: total(team.total),
      gain: signed(rows.filter((r) => team.members.includes(r.playerId)).reduce((sum, r) => sum + r.holePoints, 0)),
      highlight: i === 0,
    }));
    this.hud.showResult(`Loch ${match.holeIndex + 1}/${match.holeOrder.length} · ${this.sim.hole.name}`, board, '', teams);
    this.sendRanking();
    this.sendHoleResult('*');
    this.sendPhase('*');
  }

  private showMatchResult(): void {
    const match = this.match;
    if (!match) return;
    this.sound.setMood('result');
    this.sound.victory();
    for (const id of match.winners()) this.botEmote(id, 'jubel', 1);
    const winners = match.winners();
    const board: ResultRow[] = match.standings().map((standing, i) => {
      const seat = this.roster.get(standing.id);
      return {
        rank: `${i + 1}.`,
        name: seat?.name ?? '?',
        colorHex: PLAYER_COLORS[seat?.color ?? 0].hex,
        detail: winners.includes(standing.id) ? '🏆 Sieg' : '',
        gain: '',
        total: total(standing.total),
        highlight: winners.includes(standing.id),
        teamHex: this.teamHex(standing.id),
      };
    });
    const winnerTeams = match.winnerTeams();
    const teams: ResultTeam[] = match.teamStandings().map((team) => ({
      name: `${winnerTeams.includes(team.team) ? '🏆 ' : ''}${TEAMS[team.team].name}`,
      colorHex: TEAMS[team.team].hex,
      total: total(team.total),
      gain: '',
      highlight: winnerTeams.includes(team.team),
    }));
    const names = match.teamMode ? winnerTeams.map((t) => TEAMS[t].name) : winners.map((id) => this.roster.get(id)?.name ?? '?');
    this.hud.showResult(`Endstand – ${names.join(' und ')} ${names.length === 1 ? 'gewinnt' : 'gewinnen'}!`, board, '', teams);
    const hole = this.sim.holePos;
    for (let i = 0; i < 3; i++) {
      this.particles.burst(hole.x + (i - 1) * 3, hole.y + 1, hole.z, { count: 160, colors: CONFETTI, speed: 7, up: 13, life: 2.6, gravity: 9 });
    }
    this.sendRanking();
    this.relay.send('*', {
      t: 'matchResult',
      rows: this.rankingRows(),
      winners,
      ...(match.teamMode ? { teams: this.teamRows(), winnerTeams } : {}),
    });
    this.sendPhase('*');
  }

  // ───────────────────────── Schleife ─────────────────────────

  private frame = (now: number): void => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (dt > 0) this.fps = lerp(this.fps, 1 / dt, 0.05);

    // Simulation mit festem Zeitschritt; die Grafik interpoliert zwischen den letzten zwei Schritten.
    // Auch die Uhr des Matches läuft in diesen Schritten – Zeit und Spiel bleiben so immer beisammen.
    const t0 = performance.now();
    this.gamepads.poll();
    if (this.phase === 'lobby') {
      // In der Lobby gelten die Tasten der Lobby, nicht dem Golfer.
      for (const pad of this.gamepads.pads.values()) pad.clearEdges();
      this.accumulator = 0;
    } else if (this.flyover) {
      // Kurs-Vorschau: Die Simulation und die Uhr des Matches stehen still.
      for (const pad of this.gamepads.pads.values()) pad.clearEdges();
      this.accumulator = 0;
      this.flyover.update(dt);
      this.hud.setIntroProgress(this.flyover.progress, this.flyover.fade);
      // Die Kamera fliegt auf die Golfer zu: alle winken.
      if (!this.flyover.waved && this.flyover.progress > 0.78) {
        this.flyover.waved = true;
        for (const view of this.views) view.golfer.showEmote(view.seat.kind === 'bot' && Math.random() < 0.4 ? '😎' : '👋');
      }
      if (this.flyover.done) this.endFlyover();
    } else {
      if (this.hitstop > 0) this.hitstop -= dt;
      else this.accumulator += dt;
      this.rebuilt = false;
      let steps = 0;
      while (this.accumulator >= TICK && steps < MAX_STEPS_PER_FRAME) {
        this.sampleIntents();
        this.sim.step(TICK, this.intents);
        this.handleEvents(this.sim.drainEvents());
        if (this.match) this.handleMatchEvents(this.match.update(TICK));
        // Neues Loch geladen oder zurück in der Lobby: von vorn anfangen.
        if (this.rebuilt || this.phase !== 'match') {
          this.accumulator = 0;
          break;
        }
        this.afterTick();
        this.accumulator -= TICK;
        steps++;
      }
      if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0; // nach einem Hänger nicht aufholen
    }
    this.simMs = lerp(this.simMs, performance.now() - t0, 0.1);

    if (this.bannerLeft > 0) {
      this.bannerLeft -= dt;
      if (this.bannerLeft <= 0) this.hud.hideBanner();
    }
    this.slowTimer += dt;
    if (this.slowTimer >= 1) {
      this.slowTimer = 0;
      this.everySecond();
      this.viewKey = '';
    }
    this.sendView();

    if (this.tour && this.phase === 'lobby') this.waitTour(dt);
    if (this.phase === 'lobby') this.updateLobby(dt);
    else this.updateViews(dt, this.accumulator / TICK);
    this.course.update(dt, this.accumulator / TICK);
    this.stage.sky.update(dt);
    this.itemViews?.update(dt, this.particles, this.accumulator / TICK);
    if (this.phase !== 'lobby') this.itemViews?.updatePreviews(this.sim.players);
    this.particles.update(dt);
    this.wireframe.update(this.sim);
    if (this.hud.debugVisible) this.hud.setDebug(this.debugText());
    this.stage.governQuality(dt, this.fps);
    this.course.setDetail(this.stage.views.length <= 4 && this.stage.quality >= 2);
    this.stage.render();
    requestAnimationFrame(this.frame);
  };

  /** Eingabe pro Spieler: Handy (getrennt = stehen bleiben), Tastatur oder Bot. */
  private sampleIntents(): void {
    const active = this.match?.active === true;
    for (const view of this.views) {
      const seat = view.seat;
      const remote = this.remotes.get(seat.id);
      const bot = this.bots.get(seat.id);
      let intent: PlayerIntent;
      const pad = seat.kind === 'gamepad' ? this.gamepads.pads.get(padIndex(seat.id)) : undefined;
      if (seat.kind === 'keyboard') intent = this.input.sample(TICK, view.player.inShotRange);
      else if (pad) intent = pad.sample(TICK, view.player.inShotRange);
      else if (bot) intent = bot.step(TICK);
      else if (remote && seat.connected) intent = remote.input.sample();
      else intent = idleIntent(view.player.angleIndex);
      if (!active) {
        // Countdown und Ergebnis: umsehen und Winkel wählen geht, laufen und schlagen nicht.
        intent.moveX = intent.moveY = 0;
        intent.jump = intent.dive = false;
        intent.shotHeld = false;
        intent.melee = intent.useItem = intent.dropItem = false;
        intent.interact = intent.gas = intent.brake = false;
      }
      this.intents.set(seat.id, intent);
    }
  }

  /** Nach jedem Simulationsschritt: persönlicher Zustand an die Handys und die Rangliste. */
  private afterTick(): void {
    this.tick++;
    if (this.tick % RANKING_EVERY === 0) this.sendRanking();
    this.views.forEach((view, i) => {
      const remote = this.remotes.get(view.seat.id);
      if (!remote || !view.seat.connected) return;
      const mode = this.controllerMode(view);
      // Moduswechsel sofort melden (das Handy schaltet die Ansicht um), sonst mit 10 Hz – pro Handy versetzt.
      if (mode !== remote.lastMode || (this.tick + i) % YOU_EVERY === 0) this.sendYou(view, remote, mode);
    });
  }

  /** Langsamer Takt: Latenz messen, VIP-Wechsel prüfen. */
  private everySecond(): void {
    for (const seat of this.roster.seats) {
      if (seat.kind === 'phone' && seat.connected) this.relay.send(seat.id, { t: 'ping', ts: performance.now() });
    }
    if (this.roster.updateVip(performance.now())) this.rosterChanged();
  }

  /** Kosmetik: Spur hinter einem fliegenden oder schnell rollenden Ball. */
  private ballTrail(view: PlayerView, x: number, y: number, z: number, dt: number): void {
    const trail = TRAILS[view.seat.cosmetics.ballTrail];
    const b = view.player.ball;
    if (!trail || b.phase !== 'moving' || b.speed < 4) return;
    view.trailClock += dt * trail.rate;
    const count = Math.floor(view.trailClock);
    if (count <= 0) return;
    view.trailClock -= count;
    const colors = trail.colors === 'player' ? [new THREE.Color(PLAYER_COLORS[view.seat.color].hex).getHex(), 0xffffff] : trail.colors;
    this.particles.burst(x, y, z, { count, colors, speed: trail.spread, up: trail.up, life: trail.life, gravity: trail.gravity });
  }

  private updateViews(dt: number, alpha: number): void {
    const match = this.match;
    if (!match) return;
    const now = performance.now();
    const hp = this.sim.holePos;
    const showLatency = this.hud.debugVisible;
    const blobs = !this.stage.realShadows;
    this.blobs.begin();

    for (const view of this.views) {
      const p = view.player;
      const b = p.ball;
      const x = lerp(p.prevPos.x, p.pos.x, alpha);
      const y = lerp(p.prevPos.y, p.pos.y, alpha);
      const z = lerp(p.prevPos.z, p.pos.z, alpha);
      const yaw = p.prevYaw + angleDiff(p.prevYaw, p.yaw) * alpha;
      const aimYaw = p.prevAimYaw + angleDiff(p.prevAimYaw, p.aimYaw) * alpha;
      const bx = lerp(b.prevPos.x, b.pos.x, alpha);
      const by = lerp(b.prevPos.y, b.pos.y, alpha);
      const bz = lerp(b.prevPos.z, b.pos.z, alpha);
      const finished = p.mode === 'finished';

      view.golfer.update(dt, p, x, y, z, yaw);
      this.scopeFeedback(view);
      // Ausgeknockt im Flug: Farbschweif in der Spielerfarbe, dazu Sternchen.
      if (p.koPhase === 'fly') {
        const color = new THREE.Color(PLAYER_COLORS[view.seat.color].hex).getHex();
        this.particles.burst(x, y + 0.9, z, { count: Math.max(1, Math.round(dt * 70)), colors: [color, color, 0xffffff, 0xffe14a], speed: 0.6, up: 0.3, life: 0.55, gravity: 0 });
      }
      // Landen und scharfes Anlaufen: kleine Staubwolken an den Füssen.
      const wasGrounded = this.wasGrounded.get(p) ?? true;
      if (p.grounded && !wasGrounded && p.mode === 'normal') {
        this.particles.burst(x, y + 0.1, z, { count: 10, colors: [0xffffff, 0xf2ead8, 0xe9dcc0], speed: 2.6, up: 0.8, life: 0.45, gravity: 1 });
      }
      this.wasGrounded.set(p, p.grounded);
      const runSpeed = Math.hypot(p.vel.x, p.vel.z);
      if (p.grounded && p.mode === 'normal' && runSpeed > 7 && Math.random() < dt * 7) {
        this.particles.burst(x, y + 0.1, z, { count: 1, colors: [0xffffff, 0xf2ead8], speed: 0.8, up: 1, life: 0.35 });
      }
      // Wer mit Tempo-Schub rennt (Espresso, Nahkampf-Treffer), zieht eine Staubfahne hinter sich her.
      if (p.speedMul > 1 && p.grounded && Math.hypot(p.vel.x, p.vel.z) > 4 && Math.random() < dt * 20) {
        this.particles.burst(x, y + 0.15, z, { count: 2, colors: [0xffffff, 0xe9dcc0], speed: 1.2, up: 1.6, life: 0.4 });
      }
      this.ballTrail(view, bx, by, bz, dt);
      if (blobs) {
        if (p.mode !== 'respawning') this.addBlob(x, y, z, 0.5);
        if (b.phase !== 'respawning' && b.phase !== 'holed') this.addBlob(bx, by, bz, 0.24);
      }
      if (!view.rig || !view.tile) {
        // Bot ohne Kachel (oder Übersichtskamera): kein Wegweiser; Vorschau nur in der Übersicht beim Aufladen.
        view.ball.update(dt, b, bx, by, bz, CAMERA_NOWHERE, true);
        if (this.overviewMode) view.preview.update(this.sim, p);
        view.preview.show(this.overviewMode && p.charge !== null);
        continue;
      }
      if (finished && p.holedAt !== null && this.sim.time - p.holedAt > CELEBRATE_SECONDS) {
        view.rig.updateOrbit(dt, hp.x, hp.y, hp.z);
      } else {
        const sniper = p.scoped;
        view.rig.update(dt, {
          x,
          y,
          z,
          aimYaw,
          shotMode: p.inShotRange,
          ballX: bx,
          ballY: by,
          ballZ: bz,
          scale: p.giantScale,
          cart: p.riding,
          flying: p.koPhase === 'fly',
          zoom: sniper ? (ITEMS_BY_ID.get('adlerauge')?.params.zoom ?? 3) : 1,
          scope: sniper
            ? {
                x: x - Math.cos(aimYaw) * SCOPE_SHOULDER * p.giantScale,
                y: y + SCOPE_EYE * p.giantScale,
                z: z + Math.sin(aimYaw) * SCOPE_SHOULDER * p.giantScale,
                pitch: p.aimPitch,
              }
            : null,
        });
      }
      view.ball.update(dt, b, bx, by, bz, view.rig.camera.position, p.inShotRange);
      view.preview.update(this.sim, p);

      view.tile.setLink(this.tileLink(view.seat, now), showLatency);
      view.tile.update(dt, {
        points: match.total(view.seat.id),
        strokes: p.strokes,
        holeDistance: Math.hypot(hp.x - bx, hp.z - bz),
        ballDistance: Math.hypot(bx - x, bz - z),
        holeBearing: angleDiff(aimYaw, Math.atan2(hp.x - x, hp.z - z)),
        ballBearing: angleDiff(aimYaw, Math.atan2(bx - x, bz - z)),
        inShotRange: p.inShotRange && match.phase !== 'holeResult' && match.phase !== 'matchResult',
        charge: p.charge,
        angleIndex: p.angleIndex,
        diveCooldown: Math.max(0, p.diveCooldown),
        surface: p.surface,
        finished,
        items: p.items.map((item) => {
          const def = item ? ITEMS_BY_ID.get(item.id) : undefined;
          return def && item ? { icon: def.icon, short: def.short, color: ITEM_CATEGORIES[def.category].hex, charges: item.charges } : null;
        }),
        slot: p.selected,
        roulette: p.roulette ? { slot: p.roulette.slot, icon: this.rouletteIcon(p) } : null,
        aim: p.aimingItem && !finished && p.itemAimTime >= this.sim.bal.items.tapHoldTime ? this.aimText(p) : '',
        lasered: p.lasered,
        scope: this.scopeCharge(p),
        scopeOnTarget: p.scoped && this.sim.items.lasers.some((l) => l.playerId === p.id && l.targetId !== null),
        stun: p.mode === 'stunned' ? p.stunLeft : 0,
        shield: p.shieldLeft,
        espresso: p.espressoLeft,
        invulnerable: p.invulnerableLeft,
        giant: p.giantLeft,
        invisible: p.invisibleLeft,
        blind: p.blindLeft,
        superShot: p.superShot !== null || p.fireClubLeft > 0,
        interact: this.interactText(view),
        windBearing: angleDiff(aimYaw, this.sim.wind.dir),
        windStrength: this.sim.wind.strength,
      });
    }
    this.blobs.end();
    if (this.overviewMode) this.updateOverview(dt, alpha, match);

    const tiles = this.stage.views.length;
    const key = `${tiles}|${this.canvas.clientWidth}x${this.canvas.clientHeight}`;
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.hud.layout(viewLayout(tiles), spareRect(tiles));
    }
    this.updateClock(match);
    this.hud.join.update(this.relay.status, this.relay.room, this.relay.lanAddresses);
  }

  /** Übersichtskamera nachführen und Namensschilder samt Spielerleiste aktualisieren. */
  private updateOverview(dt: number, alpha: number, match: Match): void {
    const cam = this.overviewCam;
    if (!cam) return;
    const hp = this.sim.holePos;
    const points: { x: number; y: number; z: number }[] = [{ x: hp.x, y: hp.y, z: hp.z }];
    for (const view of this.views) {
      const p = view.player;
      if (p.mode === 'finished' || p.mode === 'respawning') continue;
      points.push(p.pos);
      if (p.ball.phase !== 'respawning' && p.ball.phase !== 'holed') points.push(p.ball.pos);
    }
    if (points.length === 1) for (const view of this.views) points.push(view.player.pos);
    cam.update(dt, points, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    cam.camera.updateMatrixWorld();

    const players: OverviewPlayer[] = this.views.map((view) => {
      const p = view.player;
      const x = lerp(p.prevPos.x, p.pos.x, alpha);
      const y = lerp(p.prevPos.y, p.pos.y, alpha);
      const z = lerp(p.prevPos.z, p.pos.z, alpha);
      const v = this.projected.set(x, y + 2.3 * p.giantScale + 0.3, z).project(cam.camera);
      const onScreen = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && p.mode !== 'respawning';
      let status = '';
      if (p.mode === 'finished') status = `🏁 ${match.finishOrder.indexOf(view.seat.id) + 1}.`;
      else if (p.lasered) status = '🔴 Laser!';
      else if (p.mode === 'stunned') status = `💫 ${p.stunLeft.toFixed(1)} s`;
      else if (p.shieldLeft > 0) status = '🛡️';
      else if (p.giantLeft > 0) status = '🥨';
      const team = match.teamOfPlayer(view.seat.id);
      return {
        id: view.seat.id,
        name: view.seat.name,
        colorHex: PLAYER_COLORS[view.seat.color].hex,
        teamHex: team === null ? null : TEAMS[team].hex,
        screen: onScreen ? { x: (v.x + 1) / 2, y: (1 - v.y) / 2 } : null,
        charge: p.charge,
        status,
        alert: p.lasered,
        hidden: p.hidden,
        points: match.total(view.seat.id),
        strokes: p.strokes,
        dist: Math.round(Math.hypot(hp.x - p.ball.pos.x, hp.z - p.ball.pos.z)),
        items: p.items.map((item) => (item ? (ITEMS_BY_ID.get(item.id)?.icon ?? '') : '')).filter(Boolean),
        finished: p.mode === 'finished',
      };
    });
    this.hud.overview.update(players);
  }

  /** Kamera-Modus umschalten (Taste O) – auch mitten im Loch. */
  private applyCamera(): void {
    if (!this.match || this.views.length === 0) return;
    const humans = this.views.some((v) => v.seat.kind !== 'bot');
    for (const view of this.views) {
      if (this.overviewMode) {
        if (view.tile) this.hud.removeTile(view.tile);
        view.tile = null;
        view.rig = null;
      } else if (!view.rig && (view.seat.kind !== 'bot' || !humans || this.botViews)) {
        const color = PLAYER_COLORS[view.seat.color].hex;
        view.rig = new CameraRig(this.sim.terrain, this.sim.hole.waterLevel);
        view.tile = this.hud.addTile(view.seat.name, color, this.sim.bal.shot.angles, this.sim.bal.shot.overchargeMax);
        const team = this.match.teamOfPlayer(view.seat.id);
        if (team !== null) view.tile.setTeam(TEAMS[team]);
      }
    }
    this.hud.overview.clear();
    this.refreshStageViews();
  }

  /** Uhr des Lochs, die letzten Sekunden gross in der Mitte, Hinweis unter der Ergebnistafel. */
  private updateClock(match: Match): void {
    const left = Math.max(0, Math.ceil(match.phaseLeft));
    const hole = this.sim.hole;
    const sub = `Loch ${match.holeIndex + 1}/${match.holeOrder.length} · Par ${hole.par}${this.relay.room ? ` · Raum ${this.relay.room}` : ''}`;
    const vip = this.vipSeat();
    let final: number | null = null;
    let label = '';
    switch (match.phase) {
      case 'holeIntro':
        this.hud.setTime(formatTime(this.timeLimit), sub);
        break;
      case 'playing':
        this.hud.setTime(formatTime(left), sub);
        break;
      case 'finishCountdown':
      case 'overtime':
        this.hud.setTime(formatTime(left), sub, true);
        if (left <= 10 && left > 0) {
          final = left;
          label = match.phase === 'overtime' ? 'Verlängerung' : 'Schlussphase';
        }
        break;
      case 'holeResult':
        this.hud.setTime('0:00', sub);
        this.hud.setResultHint(
          `${match.isLastHole ? 'Endstand' : 'Nächstes Loch'} in ${left} s` + (vip ? ` · 👑 ${vip.name} kann am Handy überspringen` : ' · Enter überspringt'),
        );
        break;
      case 'matchResult':
        this.hud.setTime('Ende', sub);
        this.hud.setResultHint(vip ? `👑 ${vip.name} wählt am Handy: „Nochmal“ oder „Zur Lobby“` : 'Enter = nochmal · Esc = zur Lobby');
        break;
    }
    this.hud.setFinal(final, label);
  }

  /**
   * Fernsicht: Phase, Uhr, Spieler und Kachel-Aufteilung – jede Sekunde und sofort, wenn sich die Aufteilung
   * ändert (Vorschau vorbei, Spieler eingelocht, Kamera umgeschaltet).
   */
  private sendView(): void {
    if (this.relay.viewers.size === 0) return;
    const views = this.stage.views;
    const key = `${this.matchPhase()}|${views.map((v) => v.playerId ?? '-').join(',')}`;
    if (key === this.viewKey) return;
    this.viewKey = key;
    const rects = viewLayout(views.length);
    const round3 = (v: number) => Math.round(v * 1000) / 1000;
    const tiles = views.map((view, i) => ({
      id: view.playerId ?? null,
      x: round3(rects[i]?.x ?? 0),
      y: round3(rects[i]?.y ?? 0),
      w: round3(rects[i]?.w ?? 1),
      h: round3(rects[i]?.h ?? 1),
    }));
    const match = this.match;
    let label = 'Lobby – gleich geht es los';
    if (match) {
      const hole = `Loch ${match.holeIndex + 1}/${match.holeOrder.length} · Par ${this.sim.hole.par}`;
      label =
        match.phase === 'matchResult'
          ? 'Endstand'
          : match.phase === 'holeResult'
            ? `${hole} · Ergebnis`
            : this.flyover
              ? `${hole} · Vorschau`
              : `${hole} · ${formatTime(match.phase === 'holeIntro' ? this.timeLimit : this.phaseLeft())}`;
    }
    const players = this.roster.seats.map((seat) => ({
      id: seat.id,
      name: seat.name,
      hex: PLAYER_COLORS[seat.color].hex,
      points: match ? match.total(seat.id) : 0,
    }));
    this.relay.sendViewers({ t: 'view', phase: this.matchPhase(), label, players, tiles });
  }

  /** Schatten-Klecks auf den Boden unter einem Golfer oder Ball legen. */
  private addBlob(x: number, y: number, z: number, radius: number): void {
    const hit = this.sim.probeGround(x, y + 1, z, 40);
    if (!hit) return;
    const height = Math.max(0, hit.dist - 1);
    this.blobs.add(x, y + 1 - hit.dist, z, radius * Math.max(0.45, 1 - height / 10), hit.normal);
  }

  private tileLink(seat: Seat, now: number): TileLink {
    if (seat.kind === 'keyboard') return { kind: 'keyboard' };
    if (seat.kind === 'gamepad') return { kind: 'gamepad' };
    if (seat.kind === 'bot') return { kind: 'bot' };
    return { kind: 'phone', connected: seat.connected, rtt: this.remotes.get(seat.id)?.rtt ?? 0, graceLeft: this.graceLeft(seat, now), direct: this.relay.transport(seat.id) === 'webrtc' };
  }

  private handleEvents(events: SimEvent[]): void {
    for (const e of events) {
      const view = 'playerId' in e ? this.views.find((v) => v.player.id === e.playerId) : undefined;
      const tile = view?.tile;
      switch (e.type) {
        case 'shot':
          this.sound.shot(e.power, e.boosted);
          this.sendFeedback(e.playerId, 'shot');
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, {
            count: 6 + Math.round(e.power * 10),
            colors: [0xffffff, 0xe8ffd0],
            speed: 3,
            up: 3,
            life: 0.5,
          });
          if (e.highTee) {
            // Hochabschlag von einer schwebenden Insel.
            this.itemViews?.addPop('HOCHABSCHLAG!', e.pos.x, e.pos.y + 1.6, e.pos.z, { color: '#59b8ff', size: 1.3, life: 1 });
            this.views.find((v) => v.player.id === e.playerId)?.tile?.toast('🏝️ Hochabschlag: +25 % Weite', 1.6);
          }
          break;
        case 'gate': {
          this.course.flashGate(e.index, e.action === 'block');
          if (e.action === 'block') {
            this.sound.bounce(8);
            this.itemViews?.addPop('KLONK!', e.pos.x, e.pos.y + 0.6, e.pos.z, { color: '#ff4a3d', size: 1.1, life: 0.7 });
            break;
          }
          this.sound.boing(false);
          this.sound.whoosh();
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, { count: 40, colors: [0xffc533, 0xff4f7b, 0x4fd1ff, 0xffffff], speed: 7, up: 4, life: 0.9 });
          this.itemViews?.addPop(e.who === 'ball' ? 'TRICKSCHUSS!' : 'KANONE!', e.pos.x, e.pos.y + 1.2, e.pos.z, { color: '#ffc533', size: 1.7, life: 1.1 });
          const view = this.views.find((v) => v.player.id === e.playerId);
          view?.tile?.toast(e.who === 'ball' ? '🎯 Trickschuss – ab zur Fahne!' : '🎯 Durchs Tor – ab zur Fahne!', 2);
          this.sendFeedback(e.playerId, 'checkpoint');
          break;
        }
        case 'bounce':
          this.sound.bounce(e.speed);
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, {
            count: Math.min(14, 3 + Math.round(e.speed)),
            colors: [this.course.theme.surfaces[e.surface], 0xffffff],
            speed: 2.5,
            up: Math.min(5, e.speed * 0.3),
            life: 0.6,
          });
          break;
        case 'lipOut':
          this.sound.lipOut();
          this.sendFeedback(e.playerId, 'lipOut');
          tile?.toast('Lip-out! Zu schnell.');
          break;
        case 'holeIn': {
          this.sound.holeIn((this.match?.finishOrder.length ?? 0) === 0);
          this.sendFeedback(e.playerId, 'holeIn');
          this.botEmote(e.playerId, 'jubel', 0.7);
          this.particles.burst(e.pos.x, e.pos.y + 0.5, e.pos.z, {
            count: 160,
            colors: CONFETTI,
            speed: 6,
            up: 12,
            life: 2.4,
            gravity: 9,
          });
          const match = this.match;
          if (!match) break;
          const matchEvents = match.playerHoled(e.playerId, e.strokes);
          const lines = match.holeLines(e.playerId);
          tile?.clearToast();
          // Die Punkte stehen sofort in der Kachel – mit Erklärung. Nach Ablauf der Zeit zählt Einlochen nicht mehr.
          tile?.setPlace(lines.length > 0 ? `🏁 ${describe(lines, '\n')}` : '🏁 Zu spät – das Loch war schon vorbei');
          this.sendRanking();
          this.handleMatchEvents(matchEvents);
          break;
        }
        case 'hazard': {
          if (e.reason === 'water') this.sound.splash();
          else if (e.reason !== 'manual') this.sound.fall();
          this.sendFeedback(e.playerId, 'respawn');
          if (e.reason === 'water') {
            this.particles.burst(e.pos.x, (this.sim.hole.waterLevel ?? e.pos.y) + 0.1, e.pos.z, {
              count: 40,
              colors: [0xffffff, 0xbdefff, 0x7fdcff],
              speed: 3.5,
              up: 8,
              life: 0.9,
            });
          }
          const where = view && view.player.checkpoint >= 0 ? 'zum Checkpoint' : 'zum Abschlag';
          const what = { water: 'Platsch!', abyss: 'Abgestürzt!', outOfBounds: 'Aus!', manual: 'Reset:' }[e.reason];
          tile?.toast(`${what} Zurück ${where} …`, this.sim.bal.respawn.delay);
          break;
        }
        case 'respawn':
          this.sound.respawn();
          view?.rig?.snap();
          break;
        case 'checkpoint':
          this.sound.checkpoint();
          this.sendFeedback(e.playerId, 'checkpoint');
          tile?.toast('✔ Checkpoint aktiviert', 1.6);
          break;
        case 'hit':
          this.onHit(e, tile ?? null);
          break;
        case 'koWall':
          this.sound.koBonk(e.speed);
          this.particles.burst(e.pos.x, e.pos.y + 1, e.pos.z, { count: 16, colors: [0xffffff, 0xffe14a], speed: 3, up: 2, life: 0.45 });
          break;
        case 'koLand':
          this.sound.koLand(e.speed, e.bounce);
          if (e.speed > 7) this.itemViews?.addShockwave(e.pos.x, e.pos.y, e.pos.z, 1 + e.speed * 0.12, 0xfff3dc, 0.4);
          // Staubwolke beim Aufschlag.
          this.particles.burst(e.pos.x, e.pos.y + 0.2, e.pos.z, { count: Math.round(10 + e.speed * 2), colors: [0xe9dcc0, 0xffffff, 0xc9b28a], speed: 2 + e.speed * 0.25, up: 2.5, life: 0.7, gravity: 3 });
          break;
        case 'jump':
          this.sound.jump();
          break;
        case 'dive':
          this.sound.dive();
          break;
        case 'melee': {
          this.sound.swing();
          if (e.fire) {
            // Feuerschläger: Flammenbogen vor dem Golfer.
            const p = this.sim.getPlayer(e.playerId);
            if (p) {
              const fx = p.pos.x + Math.sin(p.yaw) * 1.4;
              const fz = p.pos.z + Math.cos(p.yaw) * 1.4;
              this.particles.burst(fx, p.pos.y + 1, fz, { count: 28, colors: [0xff3d00, 0xff6a00, 0xffd53b], speed: 5, up: 3, life: 0.5, gravity: -1 });
              this.itemViews?.addShockwave(fx, p.pos.y + 0.1, fz, 2.6, 0xff6a00, 0.35);
              if (e.hits > 0) this.sound.boom(0.8);
            }
          }
          break;
        }
        case 'pad':
          this.sound.boing(e.who === 'ball');
          this.course.bumpPad(e.index);
          this.particles.burst(e.pos.x, e.pos.y + 0.2, e.pos.z, { count: e.who === 'ball' ? 8 : 16, colors: [0xff4f7b, 0xffffff, 0xffe14d], speed: 3, up: 5, life: 0.6 });
          if (e.who === 'player') this.sendFeedback(e.playerId, 'checkpoint');
          break;
        case 'crateBreak':
          // Box platzt: Scherben in Würfelfarben, Glitzer, dann das Roulette.
          this.sound.boxPop();
          this.sound.roulette(this.sim.bal.items.rouletteTime);
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, { count: 30, colors: [0xffc533, 0xff7ab8, 0xffe14a, 0xffffff], speed: 5, up: 4, life: 0.7 });
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, { count: 14, colors: [0xffffff, 0xfff6d8], speed: 2, up: 2, life: 1, gravity: 0 });
          this.sendFeedback(e.playerId, 'checkpoint');
          break;
        case 'pickup': {
          this.sound.pickup();
          const item = ITEMS_BY_ID.get(e.itemId);
          this.particles.burst(e.pos.x, e.pos.y + 2, e.pos.z, { count: 16, colors: [0xffc533, 0xffe14a, 0xffffff], speed: 2, up: 3, life: 0.6 });
          if (!item) break;
          tile?.toast(`${item.icon} ${item.name}: ${item.short}`, 2.2);
          if (view) this.itemViews?.addPop(item.icon, view.player.pos.x, view.player.pos.y + 2.3, view.player.pos.z, { burst: false, color: TIER_COLORS[item.tier] ?? '#ffffff', size: 0.9, life: 1.3, rise: 0.9, spin: 0 });
          tile?.flashSlot(view?.player.items.findIndex((slot) => slot?.id === e.itemId) ?? -1);
          // Das Handy erkennt das neue Item selbst und erklärt es auf einer Karte.
          this.sendFeedback(e.playerId, 'pickup');
          break;
        }
        case 'itemUse': {
          this.itemSound(e.itemId);
          const colors: Record<string, number[]> = {
            espresso: [0x6b4226, 0xffffff],
            kaeseglocke: [0xffe066, 0xffffff],
            bauchklatscher: [0xffffff, 0xffb347],
            knallrohr: [0xff4a3d, 0xffffff],
            korkenknaller: [0xfff2a8, 0xffffff],
            donnerbuechse: [0xffd53b, 0x555555],
            adlerauge: [0xfff2a8, 0xffffff],
            xxlbrezel: [0xd9a35b, 0xffffff],
            duesendriver: [0xff6a00, 0xffd53b],
            paparazzo: [0xffffff],
            caddykarre: [0x2f8f5b, 0xffffff],
          };
          const used = ITEMS_BY_ID.get(e.itemId);
          const tint = colors[e.itemId]?.[0] ?? 0xffffff;
          if (used) this.itemViews?.addPop(used.icon, e.pos.x, e.pos.y + 2.4, e.pos.z, { burst: false, color: `#${tint.toString(16).padStart(6, '0')}`, size: 0.75, life: 0.8, rise: 0.8, spin: 0 });
          this.itemViews?.addShockwave(e.pos.x, e.pos.y, e.pos.z, 2.4, tint, 0.4);
          if (e.itemId === 'nebelkerze') {
            // Rauchwolke, in der der Spieler verschwindet.
            this.particles.burst(e.pos.x, e.pos.y + 1, e.pos.z, { count: 60, colors: [0xcfd6de, 0xa0a8b2, 0xffffff], speed: 2.5, up: 2.5, life: 1.4, gravity: -0.5 });
          }
          this.particles.burst(e.pos.x, e.pos.y + (e.itemId === 'bauchklatscher' ? 0.1 : 1.2), e.pos.z, {
            count: e.itemId === 'bauchklatscher' ? 40 : 14,
            colors: colors[e.itemId] ?? [0xffffff],
            speed: e.itemId === 'bauchklatscher' ? 5 : 2.5,
            up: 3,
            life: 0.6,
          });
          break;
        }
        case 'tracer': {
          const sniper = e.itemId === 'adlerauge';
          this.itemViews?.addTracer(e.from, e.to, e.hit, sniper);
          this.particles.burst(e.to.x, e.to.y, e.to.z, { count: sniper ? 26 : 10, colors: [0xfff2a8, 0xffffff], speed: sniper ? 5 : 3, up: 3, life: 0.4 });
          if (sniper) {
            this.particles.burst(e.from.x, e.from.y, e.from.z, { count: 10, colors: [0xdddddd, 0xffffff], speed: 1.2, up: 0.6, life: 0.6, gravity: -0.5 });
            this.viewOf(e.playerId)?.rig?.shake(0.35);
          }
          break;
        }
        case 'scopeCancel':
          this.sound.scopeCancel();
          this.viewOf(e.playerId)?.tile?.toast('🔭 Zu früh losgelassen – kein Schuss, Munition bleibt', 1.6);
          break;
        case 'rocketFire': {
          // Mündungsfeuer vorn, Rückstrahl und Rauch hinten aus dem Rohr.
          this.sound.rocket();
          const sin = Math.sin(e.yaw);
          const cos = Math.cos(e.yaw);
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, { count: 18, colors: [0xffffff, 0xffe14a, 0xff9a3c], speed: 4, up: 1, life: 0.2, gravity: 0 });
          this.particles.burst(e.pos.x - sin * 1.6, e.pos.y, e.pos.z - cos * 1.6, { count: 26, colors: [0xdedede, 0xbdbdbd, 0xffffff], speed: 2.4, up: 1, life: 1.1, gravity: -0.6 });
          this.viewOf(e.playerId)?.rig?.shake(0.3);
          break;
        }
        case 'explosion': {
          this.sound.boom(1.1);
          this.itemViews?.addExplosion(e.pos.x, e.pos.y, e.pos.z, e.radius);
          if (e.fire) {
            // Feuerball: Feuerring am Boden, Flammen-Funken.
            this.itemViews?.addShockwave(e.pos.x, e.pos.y, e.pos.z, e.radius, 0xff6a00, 0.6);
            this.itemViews?.addShockwave(e.pos.x, e.pos.y, e.pos.z, e.radius * 0.6, 0xffd53b, 0.45);
            this.particles.burst(e.pos.x, e.pos.y + 0.3, e.pos.z, { count: 60, colors: [0xff3d00, 0xff6a00, 0xffd53b], speed: 7, up: 9, life: 0.9, gravity: 6 });
            this.itemViews?.addPop('FEUERBALL!', e.pos.x, e.pos.y + 2, e.pos.z, { color: '#ff6a00', size: 1.6, life: 1 });
          }
          this.particles.burst(e.pos.x, e.pos.y + 0.4, e.pos.z, { count: 70, colors: [0xff9a3c, 0xffd53b, 0xffffff, 0xff5a3c], speed: 8, up: 8, life: 0.8 });
          this.particles.burst(e.pos.x, e.pos.y + 0.6, e.pos.z, { count: 30, colors: [0x6b6b6b, 0x8a8a8a, 0xa5a5a5], speed: 2.5, up: 3, life: 1.6, gravity: -0.8 });
          this.shakeNear(e.pos, 14, 0.7);
          if (e.victims.length === 0) this.itemViews?.addPop('BUMM!', e.pos.x, e.pos.y + 1.5, e.pos.z, { color: '#ff9a3c', size: 1.5, life: 0.8 });
          break;
        }
        case 'slam':
          if (e.action === 'start') {
            this.sound.jump();
            this.sound.rocket();
            this.particles.burst(e.pos.x, e.pos.y + 0.1, e.pos.z, { count: 30, colors: [0xffffff, 0xf2ead8], speed: 4, up: 1.5, life: 0.5 });
            // Wer im Zielkreis steht, wird gewarnt.
            const me = this.sim.getPlayer(e.playerId);
            const at = me?.slamAt;
            if (at) {
              for (const v of this.views) {
                if (v.player.id === e.playerId || Math.hypot(v.player.pos.x - at.x, v.player.pos.z - at.z) > e.radius + 3) continue;
                v.tile?.toast('🤸 Bauchklatscher im Anflug – weg da!', 1.6);
                this.sendFeedback(v.seat.id, 'warn');
              }
            }
          } else {
            this.sound.boom(1.5);
            this.itemViews?.addShockwave(e.pos.x, e.pos.y - 0.2, e.pos.z, e.radius, 0xffffff, 0.55);
            this.itemViews?.addShockwave(e.pos.x, e.pos.y - 0.2, e.pos.z, e.radius * 0.7, 0xffb347, 0.4);
            this.itemViews?.addDustDome(e.pos.x, e.pos.y - 0.3, e.pos.z, e.radius * 0.8);
            this.particles.burst(e.pos.x, e.pos.y, e.pos.z, { count: 80, colors: [0xfff3dc, 0xe9dcc0, 0xffffff, 0xc9b28a], speed: 9, up: 4, life: 0.9, gravity: 4 });
            this.particles.burst(e.pos.x, e.pos.y + 0.5, e.pos.z, { count: 26, colors: [0xffe14a, 0xffffff], speed: 4, up: 7, life: 0.7 });
            this.shakeNear(e.pos, 22, 1);
            this.itemViews?.addPop('KLATSCH!', e.pos.x, e.pos.y + 1.8, e.pos.z, { color: '#ffb347', size: 2.2, life: 1.1, rise: 1.5 });
            const who = this.roster.get(e.playerId);
            if (who && e.victims.length > 0) this.hud.feed(`🤸 ${who.name} klatscht ${e.victims.map((id) => this.roster.get(id)?.name ?? '?').join(', ')} weg`);
          }
          break;
        case 'rocketEnd':
          if (e.reason !== 'expired') {
            this.sound.boom(0.6);
            this.itemViews?.addExplosion(e.pos.x, e.pos.y, e.pos.z, 2.6);
          }
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, {
            count: e.reason === 'expired' ? 12 : 50,
            colors: [0xff9a3c, 0xffd53b, 0xffffff, 0x9a5a2c],
            speed: 6,
            up: 7,
            life: 0.8,
          });
          break;
        case 'strike':
          if (e.action === 'warn') {
            this.sound.incoming(2.4);
            // Alle in der Nähe werden gewarnt.
            for (const v of this.views) {
              if (Math.hypot(v.player.pos.x - e.pos.x, v.player.pos.z - e.pos.z) > e.radius + 6) continue;
              v.tile?.toast('📦 Luftschlag! Raus aus dem roten Kreis!', 2.2);
              this.sendFeedback(v.seat.id, 'warn');
            }
          } else {
            this.sound.boom(1.4);
            this.itemViews?.addBeam(e.pos.x, e.pos.y, e.pos.z, e.pos.y + 60, 0xffe9a8, 1.2);
            this.itemViews?.addExplosion(e.pos.x, e.pos.y, e.pos.z, e.radius);
            this.itemViews?.addDustDome(e.pos.x, e.pos.y - 0.2, e.pos.z, e.radius * 0.9);
            this.shakeNear(e.pos, e.radius * 3, 0.9);
            this.particles.burst(e.pos.x, e.pos.y + 0.5, e.pos.z, { count: 90, colors: [0xff9a3c, 0xffd53b, 0xffffff, 0x6b4a2b], speed: 9, up: 10, life: 1.1 });
          }
          break;
        case 'bolt':
          this.sound.thunder();
          this.itemViews?.addBeam(e.pos.x, e.pos.y, e.pos.z, e.from.y, 0xfff7a8, 0.18);
          this.itemViews?.flashCloud(e.from.x, e.from.z);
          this.itemViews?.addShockwave(e.pos.x, e.pos.y, e.pos.z, e.radius, 0xfff7a8, 0.3);
          this.particles.burst(e.pos.x, e.pos.y + 0.2, e.pos.z, { count: 20, colors: [0xfff7a8, 0xffffff], speed: 4, up: 4, life: 0.4 });
          break;
        case 'flash': {
          this.sound.flash();
          this.particles.burst(e.pos.x + Math.sin(e.yaw), e.pos.y + 1.5, e.pos.z + Math.cos(e.yaw), { count: 30, colors: [0xffffff, 0xfff6d8], speed: 6, up: 1, life: 0.25, gravity: 0 });
          for (const id of e.victims) this.sendFeedback(id, 'hit');
          const who = this.roster.get(e.playerId);
          if (who && e.victims.length > 0) this.hud.feed(`📸 ${who.name} blendet ${e.victims.map((id) => this.roster.get(id)?.name ?? '?').join(', ')}`);
          break;
        }
        case 'blastCone': {
          // Mündungsfeuer, Schrot im Kegel, dicker Rauch an der Mündung.
          const sin = Math.sin(e.yaw);
          const cos = Math.cos(e.yaw);
          const mx = e.pos.x + sin * 0.9;
          const mz = e.pos.z + cos * 0.9;
          this.particles.burst(mx, e.pos.y, mz, { count: 24, colors: [0xffffff, 0xffe14a, 0xff9a3c], speed: 5, up: 1.5, life: 0.18, gravity: 0 });
          this.particles.burst(mx, e.pos.y, mz, { count: 22, colors: [0x8a8a8a, 0xb5b5b5, 0x6b6b6b], speed: 1.6, up: 1.2, life: 1.3, gravity: -0.6 });
          for (let d = 2; d <= e.range; d += 2) {
            this.particles.burst(e.pos.x + sin * d, e.pos.y, e.pos.z + cos * d, { count: 7, colors: [0xffd53b, 0xff9a3c, 0x555555], speed: 1 + d * 0.35, up: 1, life: 0.3, gravity: 1 });
          }
          if (e.air) this.particles.burst(e.pos.x, e.pos.y - 0.8, e.pos.z, { count: 16, colors: [0xffffff, 0xdddddd], speed: 3, up: -2, life: 0.5 });
          this.sendFeedback(e.playerId, 'boom');
          // Wackeln: der Schütze stark, wer in der Nähe steht etwas.
          for (const view of this.views) {
            if (!view.rig) continue;
            const d = Math.hypot(view.player.pos.x - e.pos.x, view.player.pos.z - e.pos.z);
            if (view.seat.id === e.playerId) view.rig.shake(e.hits > 0 ? 0.75 : 0.55);
            else if (d < e.range * 1.5) view.rig.shake(0.35 * (1 - d / (e.range * 1.5)));
          }
          // Hitstop: Ein Treffer lässt die Welt einen Wimpernschlag lang stehen.
          if (e.hits > 0) this.hitstop = Math.max(this.hitstop, ITEMS_BY_ID.get('donnerbuechse')?.params.hitstop ?? 0.06);
          break;
        }
        case 'cart':
          if (e.action === 'spawn') this.sound.cartHorn();
          else if (e.action === 'sink') this.sound.splash();
          if (e.action === 'spawn') this.particles.burst(e.pos.x, e.pos.y + 0.5, e.pos.z, { count: 30, colors: [0xffffff, 0x2f8f5b], speed: 4, up: 4, life: 0.6 });
          else if (e.action === 'ram' && e.playerId) this.sendFeedback(e.playerId, 'hit');
          else if (e.action === 'sink') this.particles.burst(e.pos.x, (this.sim.hole.waterLevel ?? e.pos.y) + 0.2, e.pos.z, { count: 60, colors: [0xffffff, 0x7fdcff], speed: 4, up: 9, life: 1 });
          else if (e.action === 'gone') this.particles.burst(e.pos.x, e.pos.y + 0.8, e.pos.z, { count: 30, colors: [0xdddddd, 0xffffff], speed: 3, up: 3, life: 0.8 });
          break;
        case 'shove':
          this.sound.shove();
          this.particles.burst(e.pos.x, e.pos.y + 1, e.pos.z, { count: 12, colors: [0xd9a35b, 0xffffff], speed: 3, up: 3, life: 0.4 });
          tile?.toast('🥨 Vom Riesen umgerannt!', 1.4);
          this.sendFeedback(e.playerId, 'hit');
          break;
        case 'reveal':
          if (view) this.particles.burst(view.player.pos.x, view.player.pos.y + 1, view.player.pos.z, { count: 20, colors: [0xcfd6de, 0xffffff], speed: 2, up: 2, life: 0.6 });
          tile?.toast('🌫️ Wieder sichtbar', 1.2);
          break;
        default:
          break;
      }
    }
  }

  /** Klang beim Einsetzen eines Items (die Wirkung selbst klingt bei ihrem eigenen Ereignis). */
  private itemSound(itemId: string): void {
    switch (itemId) {
      case 'korkenknaller':
        this.sound.gunshot();
        break;
      case 'donnerbuechse':
        this.sound.shotgun();
        break;
      case 'adlerauge':
        this.sound.sniper();
        break;
      case 'xxlbrezel':
        this.sound.grow();
        break;
      case 'nebelkerze':
        this.sound.smoke();
        break;
      case 'duesendriver':
        this.sound.rocket();
        break;
      case 'knallrohr':
      case 'bauchklatscher':
        // klingen bei rocketFire bzw. slam
        break;
      default:
        this.sound.itemUse(ITEMS_BY_ID.get(itemId)?.category ?? '');
    }
  }

  /** Kamerastoss für alle Kacheln, deren Golfer nah genug dran ist – stärker, je näher. */
  private shakeNear(pos: { x: number; z: number }, range: number, amount: number): void {
    for (const v of this.views) {
      const d = Math.hypot(v.player.pos.x - pos.x, v.player.pos.z - pos.z);
      if (d < range) v.rig?.shake(amount * (1 - d / range) + 0.1);
    }
  }

  /** Bots zeigen manchmal Gefühle (Jubel beim Einlochen, Lachen nach einem Treffer). */
  private botEmote(id: PlayerId, emoteId: string, chance: number): void {
    if (this.roster.get(id)?.kind === 'bot' && Math.random() < chance) this.playEmote(id, emoteId);
  }

  /** Ein Spieler wurde getroffen: Effekte, Killfeed, Handy-Feedback und Punkte für den Knockout. */
  private onHit(e: Extract<SimEvent, { type: 'hit' }>, tile: TileHud | null): void {
    const victim = this.roster.get(e.playerId);
    const attacker = e.by && e.by !== e.playerId ? this.roster.get(e.by) : undefined;
    const icon = e.cause === 'melee' ? '🏌️' : e.cause === 'ball' ? '⚪' : (ITEMS_BY_ID.get(e.cause)?.icon ?? '💥');
    const at = { x: e.pos.x, y: e.pos.y + 1.4, z: e.pos.z };
    switch (e.result) {
      case 'knocked': {
        this.sound.hit(true);
        this.sound.koFly(e.ko);
        if (attacker) {
          this.botEmote(attacker.id, 'lachen', 0.35);
          this.botEmote(e.playerId, 'wut', 0.3);
        }
        this.particles.burst(at.x, at.y, at.z, { count: 16 + e.ko * 12, colors: [0xffe14a, 0xffffff, 0xff8a1f], speed: 3 + e.ko * 1.5, up: 5, life: 0.7 });
        const word = KO_WORDS[e.ko] ?? 'Bumm!';
        // Comic-Wort über dem Opfer, Druckring, kurzer Hitstop – je härter, desto grösser.
        this.itemViews?.addPop(word.toUpperCase(), at.x, at.y + 0.5, at.z, { color: KO_COLORS[e.ko] ?? '#ffd23a', size: 1.1 + e.ko * 0.35, life: 0.9 + e.ko * 0.15 });
        this.itemViews?.addShockwave(e.pos.x, e.pos.y + 0.9, e.pos.z, 1.4 + e.ko * 0.8, 0xffffff, 0.35);
        this.hitstop = Math.max(this.hitstop, 0.02 + e.ko * 0.017);
        this.viewOf(e.playerId)?.rig?.shake(0.25 + e.ko * 0.15);
        tile?.toast(attacker ? `💥 ${word} ${attacker.name} hat dich erwischt!` : `💥 ${word}`, 1.6);
        this.sendFeedback(e.playerId, 'stun');
        this.hud.feed(attacker ? `${icon} ${attacker.name} → ${victim?.name ?? '?'}` : `${icon} ${victim?.name ?? '?'} erwischt sich selbst`);
        // Knockout: Punkte für den, der den Stun ausgelöst hat – sie zählen sofort.
        if (attacker && this.match) {
          const multi = this.match.addKnockout(attacker.id);
          const s = BALANCING.scoring;
          this.views.find((v) => v.seat.id === attacker.id)?.tile?.toast(multi ? `Multi-KO! +${s.knockout + s.multiKo}` : `Knockout! +${s.knockout}`, 1.4);
          this.sendFeedback(attacker.id, 'hit');
          if (multi) this.hud.feed(`🔥 Multi-KO für ${attacker.name}`);
          this.sendRanking();
        }
        break;
      }
      case 'blocked':
        this.sound.block();
        this.particles.burst(at.x, at.y, at.z, { count: 18, colors: [0xffe066, 0xffffff], speed: 5, up: 2, life: 0.5 });
        tile?.toast(`${SHIELD_ICON} Abgeprallt!`, 1.2);
        this.itemViews?.addPop('ABGEPRALLT!', at.x, at.y + 0.5, at.z, { color: '#ffe066', size: 1.1, life: 0.8 });
        this.itemViews?.addShockwave(e.pos.x, e.pos.y + 1, e.pos.z, 2.2, 0xffe066, 0.35);
        this.hud.feed(`${SHIELD_ICON} ${victim?.name ?? '?'} lässt ${attacker ? attacker.name : 'den Treffer'} abprallen`);
        break;
      case 'dodged':
        tile?.toast('💨 Ausgewichen!', 1.2);
        this.itemViews?.addPop('HUI!', at.x, at.y + 0.4, at.z, { color: '#7fdcff', size: 0.9, life: 0.7 });
        break;
      case 'immune':
        break;
    }
  }

  // ───────────────────────── Gamepads am Display ─────────────────────────

  /**
   * Gamepad-Tasten ausserhalb des Golfers: Start tritt bei bzw. bestätigt (Match starten, Ergebnis weiter),
   * Back verlässt die Lobby, das Steuerkreuz wählt in der Lobby Golfer (◀▶) und Farbe (▲▼).
   */
  private onPadCommand(index: number, command: PadCommand): void {
    const id = padId(index);
    const seat = this.roster.get(id);
    const match = this.match;
    if (!seat) {
      if (this.phase === 'lobby' && (command === 'start' || command === 'a')) this.joinGamepad(index);
      return;
    }
    if (command === 'start') {
      if (this.flyover) this.endFlyover();
      else if (!match) {
        if (this.roster.canStart) this.startMatch();
      } else if (match.phase === 'holeResult') this.handleMatchEvents(match.skipResult());
      else if (match.phase === 'matchResult') this.startMatch();
      return;
    }
    if (this.phase !== 'lobby') return;
    if (command === 'back') {
      this.roster.remove(id, performance.now());
      this.rosterChanged();
    } else if (command === 'left' || command === 'right') {
      const step = command === 'right' ? 1 : -1;
      const character = CHARACTERS[(seat.character + step + CHARACTERS.length) % CHARACTERS.length].id;
      if (this.roster.setProfile(id, { character }, true)) this.rosterChanged();
    } else if (command === 'up' || command === 'down') {
      // Nächste freie Farbe in diese Richtung.
      const step = command === 'up' ? 1 : -1;
      for (let k = 1; k < PLAYER_COLORS.length; k++) {
        const color = (seat.color + step * k + PLAYER_COLORS.length * 2) % PLAYER_COLORS.length;
        if (this.roster.setProfile(id, { color }, true)) break;
      }
      this.rosterChanged();
    }
  }

  private joinGamepad(index: number): void {
    if (!this.roster.hasFreeSeat) return;
    const taken = new Set(this.roster.players.map((s) => s.character));
    const character = CHARACTERS.findIndex((_, i) => !taken.has(i));
    this.roster.add(padId(index), 'gamepad', 'player', { name: `Gamepad ${index + 1}`, color: index * 2, character: CHARACTERS[Math.max(0, character)].id }, performance.now());
    this.sound.readyBlip();
    this.rosterChanged();
  }

  /** Abgezogenes Gamepad: In der Lobby ist der Platz frei, im Match bleibt der Golfer stehen. */
  private onPadDisconnect(index: number): void {
    if (this.phase === 'lobby' && this.roster.get(padId(index))) {
      this.roster.remove(padId(index), performance.now());
      this.rosterChanged();
    }
  }

  // ───────────────────────── Tastatur am Display ─────────────────────────

  private onCommand(command: KeyCommand): void {
    const match = this.match;
    switch (command) {
      case 'confirm':
        if (this.flyover) this.endFlyover();
        else if (!match) {
          if (this.roster.canStart) this.startMatch();
        } else if (match.phase === 'holeResult') this.handleMatchEvents(match.skipResult());
        else if (match.phase === 'matchResult') this.startMatch();
        break;
      case 'back':
        if (!match) this.removeBot();
        else if (match.phase !== 'holeResult' && match.phase !== 'matchResult') {
          // Dev-Hilfe: dasselbe Loch noch einmal von vorn.
          match.holeIndex--;
          this.startHole();
        }
        break;
      case 'lobby':
        if (this.tour) location.assign('/');
        else if (match) this.enterLobby(true);
        break;
      case 'respawn':
        if (match?.active) this.sim.onHazard(KEYBOARD_ID, 'manual', 'ball');
        break;
      case 'keyboardPlayer':
        this.toggleKeyboardSeat();
        break;
      case 'bot':
        this.addBot();
        break;
      case 'debug':
        this.hud.toggleDebug();
        break;
      case 'wireframe':
        this.wireframe.lines.visible = !this.wireframe.lines.visible;
        break;
      case 'shadows':
        this.roster.settings = { ...this.roster.settings, shadows: !this.roster.settings.shadows };
        this.applySettings();
        this.broadcastLobby();
        break;
      case 'music':
        this.hud.flashNote(this.sound.toggleMusic() ? '🎵 Musik an' : '🎵 Musik aus');
        break;
      case 'sound':
        this.hud.flashNote(this.sound.toggleEnabled() ? '🔊 Ton an' : '🔇 Ton aus');
        break;
      case 'camera':
        this.roster.settings = { ...this.roster.settings, camera: this.roster.settings.camera === 'overview' ? 'split' : 'overview' };
        this.hud.flashNote(this.roster.settings.camera === 'overview' ? '🎥 Übersichtskamera' : '🎥 Splitscreen');
        this.applyCamera();
        this.broadcastLobby();
        break;
      case 'help':
        if (match) this.hud.toggleHelp();
        break;
      case 'join':
        if (match) this.hud.join.setVisible(!this.hud.join.visible);
        break;
    }
  }

  private applySettings(): void {
    this.stage.shadows = this.roster.settings.shadows;
    this.sound.setMusicSetting(this.roster.settings.music);
  }

  // ───────────────────────── Handys ─────────────────────────

  private onRelayStatus(): void {
    const now = performance.now();
    if (this.relay.status === 'online') {
      const room = this.relay.room;
      if (this.lastRoom && room !== this.lastRoom) {
        // Neuer Raum-Code = Server wurde neu gestartet: Die bisherigen Handys können nicht zurückkehren.
        const gone = this.roster.removePhones(now);
        this.remotes.clear();
        this.relayRoles.clear();
        this.joinOrder.clear();
        for (const seat of gone) if (this.phase === 'match') this.dropPlayer(seat.id);
        this.rosterChanged();
      }
      this.lastRoom = room;
      this.relay.lock(this.phase !== 'lobby');
    } else {
      // Ohne Relay erreicht kein Handy das Display: Alle Golfer bleiben stehen.
      for (const seat of this.roster.seats) {
        if (seat.kind !== 'phone' || !seat.connected) continue;
        this.roster.setConnected(seat.id, false, now);
        this.remotes.get(seat.id)?.input.reset();
      }
    }
  }

  private onPhoneMessage(from: PlayerId, message: ControllerToDisplay): void {
    const remote = this.remotes.get(from);
    const match = this.match;
    switch (message.t) {
      case 'f.hello':
        // Das Handy ist auf der Seite von Wobble Fair gelandet: hinüber zur Golf-Seite schicken.
        this.relay.send(from, { t: 'f.fx', k: 'golf' });
        break;
      case 'hello':
        this.onHello(from, message);
        break;
      case 'in':
      case 'btn':
      case 'angle':
      case 'item':
        if (remote && match) remote.input.handle(message);
        break;
      case 'pong':
        if (remote && typeof message.ts === 'number') {
          const rtt = Math.max(0, performance.now() - message.ts);
          remote.rtt = remote.rtt === 0 ? rtt : lerp(remote.rtt, rtt, 0.3);
        }
        break;
      case 'profile':
        // Farbe und Golfer stehen nur in der Lobby zur Wahl.
        if (this.roster.setProfile(from, message.profile, this.phase === 'lobby')) this.rosterChanged();
        else this.relay.send(from, { t: 'lobby', lobby: this.roster.lobbyState() }); // abgelehnt: Handy zurücksetzen
        break;
      case 'ready':
        if (this.phase === 'lobby' && this.roster.setReady(from, message.ready === true)) {
          if (message.ready === true) this.sound.readyBlip();
          this.rosterChanged();
        }
        break;
      case 'settings':
        // Regeln lassen sich nur in der Lobby ändern; Schatten und Musik jederzeit.
        const course = this.roster.settings.courseId;
        if (this.roster.patchSettings(from, this.phase === 'lobby' ? message.patch : { shadows: message.patch?.shadows, music: message.patch?.music })) {
          this.applySettings();
          if (this.phase === 'lobby' && this.roster.settings.courseId !== course) this.showLobbyCourse();
          this.broadcastLobby();
        }
        break;
      case 'emote':
        this.playEmote(from, message.id);
        break;
      case 'team':
        if (this.phase !== 'lobby') break;
        if (message.shuffle === true) {
          if (this.roster.isVip(from) && this.roster.settings.mode === 'teams') {
            this.roster.shuffleTeams();
            this.broadcastLobby();
          }
        } else if (this.roster.setTeam(from, message.team)) {
          this.broadcastLobby();
        }
        break;
      case 'kick':
        if (this.roster.isVip(from) && typeof message.id === 'string' && message.id !== from) this.kick(message.id);
        break;
      case 'vip':
        if (!this.roster.isVip(from) || (this.tour && !this.flyover && message.action !== 'backToLobby')) break;
        switch (message.action) {
          case 'start':
            if (!match && this.roster.canStart) this.startMatch();
            break;
          case 'next':
            // Nach einem Loch: nicht warten. Nach dem Match: gleich noch eins mit denselben Leuten.
            if (this.flyover) this.endFlyover();
            else if (match?.phase === 'holeResult') this.handleMatchEvents(match.skipResult());
            else if (match?.phase === 'matchResult') this.startMatch();
            break;
          case 'backToLobby':
            // Aus dem Turnier heraus: ohne Wertung zurück.
            if (this.tour) location.assign('/');
            else if (match) this.enterLobby(true);
            break;
          case 'addBot':
            this.addBot();
            break;
          case 'removeBot':
            this.removeBot();
            break;
          default:
            break;
        }
        break;
      default:
        break;
    }
  }

  /**
   * Emote von einem Handy (Spieler oder Zuschauer) oder einem Bot: Blase über dem Golfer, bei Zuschauern
   * (und Spielern ohne Golfer im Bild) unten links. Zuschauer-Handys sehen alle Emotes auf ihrer Rangliste.
   */
  private playEmote(from: PlayerId, emoteId: unknown): void {
    const emote = typeof emoteId === 'string' ? EMOTES_BY_ID.get(emoteId) : undefined;
    const seat = this.roster.get(from);
    if (!emote || !seat) return;
    const now = performance.now();
    if (now - (this.lastEmote.get(from) ?? -Infinity) < EMOTE_COOLDOWN_MS) return;
    this.lastEmote.set(from, now);
    this.emoteLog.push({ from, id: emote.id });
    if (this.emoteLog.length > 20) this.emoteLog.shift();
    const view = this.views.find((v) => v.seat.id === from);
    if (this.phase === 'lobby' && seat.role === 'player') this.lobbyScene?.emote(from, emote.icon);
    else if (view && this.match) view.golfer.showEmote(emote.icon);
    else this.hud.showEmote(seat.name, emote.icon, seat.role === 'player' ? PLAYER_COLORS[seat.color].hex : '#9fb3c8');
    this.sound.emote();
    this.relay.send('spectators', { t: 'emote', from, name: seat.name, id: emote.id });
  }

  /** Ein Handy stellt sich vor (nach dem Beitritt, nach einem Reconnect oder nach Neuladen des Displays). */
  private onHello(from: PlayerId, message: MsgHello): void {
    const now = performance.now();
    const known = this.roster.get(from);
    if (known) {
      // Rückkehr in den bestehenden Platz – und mitten in einem Loch in denselben Golfer.
      this.roster.setConnected(from, true, now);
      const remote = this.remotes.get(from);
      if (remote) {
        remote.input.reset();
        remote.lastMode = null;
      }
      this.views.find((v) => v.seat.id === from)?.tile?.toast('📱 Handy ist zurück', 1.6);
    } else {
      // Mitten in einem Loch kommt niemand mehr aufs Feld: zuschauen bis zum nächsten Loch.
      const relayRole = this.relayRoles.get(from) ?? 'player';
      const seat = this.roster.add(from, 'phone', this.phase === 'lobby' ? relayRole : 'spectator', message.profile, now, this.joinOrder.get(from));
      this.remotes.set(from, {
        input: new RemoteInput(BALANCING.shot.angles.length, BALANCING.shot.defaultAngle),
        rtt: 0,
        lastMode: null,
      });
      if (this.phase === 'lobby') this.sound.join();
      if (seat.role !== relayRole) {
        this.relay.role(from, seat.role);
        this.relayRoles.set(from, seat.role);
      }
    }
    this.promoteSpectators();
    this.relay.send(from, { t: 'welcome', id: from, resumed: known !== undefined, phase: this.matchPhase(), lobby: this.roster.lobbyState() });
    this.broadcastLobby();
    const match = this.match;
    if (match) {
      this.sendHole(from);
      this.sendPhase(from);
      this.sendRanking();
      if (match.phase === 'holeResult') this.sendHoleResult(from);
      if (match.phase === 'matchResult') this.relay.send(from, { t: 'matchResult', rows: this.rankingRows(), winners: match.winners() });
    }
  }

  private onPhoneLeft(id: PlayerId, reason: 'disconnect' | 'expired' | 'leave' | 'kicked'): void {
    if (reason === 'disconnect') {
      // Reconnect-Fenster läuft: Der Platz bleibt reserviert, der Golfer bleibt stehen.
      if (!this.roster.setConnected(id, false, performance.now())) return;
      this.remotes.get(id)?.input.reset();
      this.views.find((v) => v.seat.id === id)?.tile?.toast('📵 Handy getrennt – der Golfer wartet', 3);
      this.broadcastLobby();
      return;
    }
    this.relayRoles.delete(id);
    this.joinOrder.delete(id);
    this.removeSeat(id);
  }

  private kick(id: PlayerId): void {
    const seat = this.roster.get(id);
    if (!seat) return;
    // Handys trennt das Relay; es meldet danach `clientLeft` und der Platz wird frei.
    if (seat.kind === 'phone') this.relay.kick(id, 'Der VIP hat dich aus dem Raum entfernt.');
    else this.removeSeat(id);
  }

  private matchPhase(): MatchPhase {
    return this.match ? this.match.phase : 'lobby';
  }

  private controllerMode(view: PlayerView): ControllerMode {
    const player = view.player;
    if (player.mode === 'finished') return 'spectate';
    if (player.mode === 'respawning') return 'respawn';
    if (player.mode === 'stunned') return 'stunned';
    if (player.mode === 'driving') return 'cartDriver';
    if (player.mode === 'passenger') return 'cartPassenger';
    return player.inShotRange ? 'shot' : 'run';
  }

  private phaseLeft(): number {
    return this.match ? Math.max(0, Math.ceil(this.match.phaseLeft)) : 0;
  }

  private sendPhase(to: PlayerId | '*'): void {
    this.relay.send(to, { t: 'phase', phase: this.matchPhase(), left: this.flyover ? 0 : this.phaseLeft(), ...(this.flyover ? { preview: true } : {}) });
  }

  /** Loch-Infos samt Minikarte; das Bild wird pro Loch einmal erzeugt. */
  private sendHole(to: PlayerId | '*'): void {
    const hole = this.sim.hole;
    if (this.minimap?.holeId !== hole.id) this.minimap = { holeId: hole.id, image: renderMinimap(this.sim) };
    const tee = this.sim.spawnPoint(-1, (this.sim.slotCount - 1) / 2);
    this.relay.send(to, {
      t: 'hole',
      index: this.match?.holeIndex ?? 0,
      total: this.match?.holeOrder.length ?? 1,
      id: hole.id,
      name: hole.name,
      par: hole.par,
      timeLimit: this.timeLimit,
      bounds: hole.bounds,
      minimap: this.minimap.image,
      hole: hole.hole,
      tee: { x: tee.x, z: tee.z },
      wind: { dir: round(this.sim.wind.dir, 3), strength: this.sim.wind.strength },
    });
  }

  /** Ergebnis des Lochs: alle Zeilen, dazu für jedes Handy die eigene Erklärung. */
  private sendHoleResult(to: PlayerId | '*'): void {
    const rows = this.match?.lastResults ?? [];
    if (to !== '*') {
      this.relay.send(to, { t: 'holeResult', rows, you: rows.find((r) => r.playerId === to)?.lines });
      return;
    }
    for (const seat of this.roster.seats) {
      if (seat.kind !== 'phone' || !seat.connected) continue;
      this.relay.send(seat.id, { t: 'holeResult', rows, you: rows.find((r) => r.playerId === seat.id)?.lines });
    }
  }

  private sendYou(view: PlayerView, remote: Remote, mode: ControllerMode): void {
    remote.lastMode = mode;
    const p = view.player;
    const b = p.ball;
    const hp = this.sim.holePos;
    this.relay.send(view.seat.id, {
      t: 'you',
      mode,
      rank: view.rank,
      score: this.match?.total(view.seat.id) ?? 0,
      strokes: p.strokes,
      dist: round(Math.hypot(hp.x - b.pos.x, hp.z - b.pos.z), 1),
      stun: p.mode === 'stunned' ? round(p.stunLeft, 1) : 0,
      charge: p.charge === null ? -1 : round(p.charge, 3),
      angle: p.angleIndex,
      items: p.items.map((item) => (item ? item.id : null)),
      charges: p.items.map((item) => (item ? item.charges : 0)),
      slot: p.selected,
      aimTargets: p.aimingItem ? this.aimTargetNames(p) : [],
      interact: this.sim.interactKind(p),
      x: round(p.pos.x, 1),
      z: round(p.pos.z, 1),
      yaw: round(p.aimYaw, 3),
      bx: round(b.pos.x, 1),
      bz: round(b.pos.z, 1),
      laser: p.lasered,
      scope: round(this.scopeCharge(p), 2),
      aimAt: this.aimPoint(p),
      roulette: p.roulette ? p.roulette.slot : -1,
      blind: round(Math.max(0, p.blindLeft), 1),
      effects: this.effectsOf(p),
      left: this.phaseLeft(),
    });
  }

  /** Hinweis für die Kontext-Taste in der Kachel: Taste je nach Eingabegerät. */
  private interactText(view: PlayerView): string {
    const kind = this.sim.interactKind(view.player);
    if (!kind) return '';
    const key = view.seat.kind === 'keyboard' ? 'E' : view.seat.kind === 'gamepad' ? 'Y' : '📱';
    return `${key} · ${{ cartEnter: '🛺 Einsteigen', cartExit: '🛺 Aussteigen' }[kind]}`;
  }

  /** Laufende Effekte eines Spielers für die Chips am Handy und auf der Kachel. */
  private effectsOf(p: PlayerSim): { kind: EffectKind; left: number }[] {
    const out: { kind: EffectKind; left: number }[] = [];
    const add = (kind: EffectKind, left: number) => {
      if (left > 0) out.push({ kind, left: round(left, 1) });
    };
    add('shield', p.shieldLeft);
    add('speed', Math.max(p.espressoLeft, p.meleeBoostLeft));
    add('giant', p.giantLeft);
    add('invisible', p.invisibleLeft);
    add('blind', p.blindLeft);
    add('invulnerable', p.invulnerableLeft);
    if (p.superShot || p.fireClubLeft > 0) out.push({ kind: 'rocketClub', left: round(Math.max(0, p.fireClubLeft), 1) });
    return out;
  }

  /** Icon, das im Roulette gerade vorbeizieht: erst schnell, gegen Ende langsamer; ganz am Ende das echte Item. */
  private rouletteIcon(p: PlayerSim): string {
    const spin = p.roulette;
    if (!spin) return '';
    const pool = this.sim.items.enabled;
    if (spin.left < 0.18 || pool.length === 0) return ITEMS_BY_ID.get(spin.itemId)?.icon ?? '❓';
    const total = this.sim.bal.items.rouletteTime;
    const t = total - spin.left;
    const step = Math.floor(t * (14 - t * 7));
    return ITEMS_BY_ID.get(pool[(step * 7 + p.slot) % pool.length])?.icon ?? '❓';
  }

  private viewOf(id: PlayerId): PlayerView | undefined {
    return this.views.find((v) => v.seat.id === id);
  }

  /** Zielfernrohr: Ladung 0..1, -1 = nicht im Anschlag. */
  private scopeCharge(p: PlayerSim): number {
    if (!p.scoped) return -1;
    const charge = ITEMS_BY_ID.get('adlerauge')?.params.charge ?? 0.8;
    return Math.min(1, p.itemAimTime / charge);
  }

  /** Ton und Vibration, wenn das Zielfernrohr angelegt bzw. geladen ist und wenn ein Laser einen trifft. */
  private scopeFeedback(view: PlayerView): void {
    const p = view.player;
    const charge = this.scopeCharge(p);
    const state = charge < 0 ? 0 : charge >= 1 ? 2 : 1;
    if (state !== view.scopeState) {
      if (state === 1 && view.scopeState === 0) this.sound.scopeIn();
      if (state === 2) {
        this.sound.scopeReady();
        this.sendFeedback(view.seat.id, 'checkpoint');
      }
      view.scopeState = state;
    }
    if (p.lasered !== view.laserWarned) {
      view.laserWarned = p.lasered;
      if (p.lasered) {
        this.sound.laserWarn();
        this.sendFeedback(view.seat.id, 'warn');
      }
    }
  }

  /** Zielpunkt des gehaltenen Items (Zielkreis, Landepunkt) für die Minikarte am Handy. */
  private aimPoint(p: PlayerSim): { x: number; z: number } | null {
    if (!p.aimingItem) return null;
    const at = this.sim.items.preview(p)?.at;
    return at ? { x: round(at.x, 1), z: round(at.z, 1) } : null;
  }

  /** Namen derer, die das gehaltene Item gerade treffen würde. */
  private aimTargetNames(p: PlayerSim): string[] {
    const preview = this.sim.items.preview(p);
    return preview ? preview.targets.map((id) => this.roster.get(id)?.name ?? '?') : [];
  }

  /** Hinweis in der Kachel, solange die Item-Karte gehalten wird. */
  private aimText(p: PlayerSim): string {
    const preview = this.sim.items.preview(p);
    const def = preview ? ITEMS_BY_ID.get(preview.itemId) : undefined;
    if (!preview || !def) return '';
    const names = preview.targets.map((id) => this.roster.get(id)?.name ?? '?');
    if (preview.shape === 'scope') return '';
    if (preview.shape === 'self' || preview.shape === 'arc' || preview.shape === 'place') return `${def.icon} ${def.name} – loslassen = einsetzen`;
    return names.length > 0 ? `${def.icon} 🎯 ${names.join(', ')}` : `${def.icon} kein Ziel in Reichweite (${preview.range} m)`;
  }

  /**
   * Rangliste: nach Punkten (samt dem, was im laufenden Loch schon sicher ist). Bei Gleichstand liegt vorn,
   * wer im Loch weiter ist: eingelocht nach Zeit, sonst nach Distanz zum Loch.
   */
  private rankingRows(): RankingRow[] {
    const match = this.match;
    if (!match) return [];
    const hp = this.sim.holePos;
    const progress = rankOrder(
      this.views.map((view) => ({
        id: view.seat.id,
        holedAt: view.player.holedAt,
        strokes: view.player.strokes,
        dist: Math.hypot(hp.x - view.player.ball.pos.x, hp.z - view.player.ball.pos.z),
      })),
    );
    const rows: RankingRow[] = [];
    for (const entry of progress) {
      const view = this.views.find((v) => v.seat.id === entry.id);
      if (!view) continue;
      rows.push({
        id: entry.id,
        name: view.seat.name,
        color: view.seat.color,
        score: match.total(entry.id),
        holed: entry.holedAt !== null,
        strokes: entry.strokes,
        dist: entry.holedAt !== null ? 0 : round(entry.dist, 0),
        time: entry.holedAt === null ? null : round(entry.holedAt, 1),
        team: match.teamOfPlayer(entry.id),
      });
    }
    // Stabil sortieren: Die Reihenfolge nach Fortschritt bleibt bei gleichen Punkten erhalten.
    return rows.map((row, i) => ({ row, i })).sort((a, b) => b.row.score - a.row.score || a.i - b.i).map((x) => x.row);
  }

  /** Rangliste an alle Handys (auch Zuschauer) und in die freie Kachel. */
  private sendRanking(): void {
    const rows = this.rankingRows();
    rows.forEach((row, i) => {
      const view = this.views.find((v) => v.seat.id === row.id);
      if (view) view.rank = i + 1;
    });
    const teams = this.match?.teamMode ? this.teamRows() : undefined;
    this.relay.send('*', { t: 'ranking', rows, ...(teams ? { teams } : {}) });
    this.hud.setRanking(
      `${this.sim.hole.name} · Par ${this.sim.hole.par}`,
      rows.map((row) => ({
        name: row.name,
        colorHex: PLAYER_COLORS[row.color].hex,
        info: `${row.score} P · ${row.holed ? `⛳ ${formatTime(row.time ?? 0)}` : `${row.dist} m`}`,
      })),
      this.relay.room ? `Mitmachen: Taste J zeigt den QR-Code · Raum ${this.relay.room}` : '',
    );
  }

  private teamRows(): TeamRow[] {
    return this.match?.teamStandings().map((t) => ({ team: t.team, score: t.total })) ?? [];
  }

  /** Teamfarbe eines Spielers im Modus Teams, sonst undefined. */
  private teamHex(id: PlayerId): string | undefined {
    const team = this.match?.teamOfPlayer(id);
    return team === null || team === undefined ? undefined : TEAMS[team].hex;
  }

  private sendFeedback(id: PlayerId, kind: MsgFeedback['k']): void {
    const seat = this.roster.get(id);
    if (seat && seat.kind === 'phone' && seat.connected) this.relay.send(id, { t: 'fx', k: kind });
  }

  private debugText(): string {
    const info = this.stage.renderer.info.render;
    const match = this.match;
    const lines = [
      `FPS ${this.fps.toFixed(0)} · Sim ${this.simMs.toFixed(2)} ms/Frame · ${info.calls} Draws · ${(info.triangles / 1000).toFixed(0)}k Dreiecke`,
      `${this.stage.views.length} Kachel(n) · Qualität ${['niedrig', 'mittel', 'hoch'][this.stage.quality]} · Schatten ${this.stage.realShadows ? 'echt' : this.stage.shadows ? 'Kleckse (mehr als 2 Kacheln)' : 'aus'}`,
      match
        ? `Match: Loch ${match.holeIndex + 1}/${match.holeOrder.length} (${this.holeId}) · Phase ${match.phase} · noch ${match.phaseLeft.toFixed(0)} s · ${this.bots.size} Bots`
        : 'Lobby',
      `Relay ${this.relay.status}${this.relay.room ? ` · Raum ${this.relay.room}` : ''} · ${this.roster.players.length} Spieler, ${this.roster.spectators.length} Zuschauer`,
    ];
    for (const seat of this.roster.seats) {
      if (seat.kind !== 'phone') continue;
      const rtt = this.remotes.get(seat.id)?.rtt ?? 0;
      lines.push(
        `Handy ${seat.name}${this.roster.isVip(seat.id) ? ' 👑' : ''}${seat.role === 'spectator' ? ' (Zuschauer)' : ''}: ` +
          (seat.connected ? `Umlauf ${rtt.toFixed(0)} ms (Eingabe ca. ${(rtt / 2).toFixed(0)} ms) · ${this.relay.transport(seat.id) === 'webrtc' ? '⚡ direkt (WebRTC)' : '📶 über den Server'}` : 'getrennt'),
      );
    }
    if (this.views.length <= 2) {
      for (const { player: p } of this.views) {
        const b = p.ball;
        lines.push(
          `${p.id}: ${p.mode}${p.grounded ? '' : ' (Luft)'} · ${Math.hypot(p.vel.x, p.vel.z).toFixed(1)} m/s · ` +
            `(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) · CP ${p.checkpoint}`,
          `  Ball: ${b.phase} · ${b.speed.toFixed(1)} m/s · ${b.surface ?? 'Luft'} · ` +
            `(${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)})`,
        );
      }
    }
    return lines.join('\n');
  }
}
