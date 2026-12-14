// Verbindet Simulation, Eingabe, Grafik, HUD und das Relay.
// Meilenstein 4: Lobby -> Match aus mehreren Löchern. Pro Loch: Countdown -> Spiel mit Zeitlimit ->
// Schlussphase bzw. Verlängerung -> Ergebnis mit Punkten; am Ende der Endstand. Den Ablauf und die Punkte
// rechnet Match.ts, hier werden sie gezeigt und an die Handys geschickt. Bots füllen freie Plätze.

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
  getCourse,
  getHole,
  lerp,
  mulberry32,
} from '@krawall/shared';
import type {
  ControllerMode,
  ControllerToDisplay,
  EffectKind,
  HoleResultRow,
  MatchPhase,
  MsgFeedback,
  MsgHello,
  PlayerId,
  RankingRow,
  ScoreLine,
} from '@krawall/shared';
import { PhysicsWireframe } from '../debug/PhysicsWireframe';
import { Hud } from '../hud/Hud';
import type { ResultRow, TileHud, TileLink } from '../hud/Hud';
import type { LobbyCard } from '../hud/LobbyScreen';
import { KeyboardInput } from '../input/KeyboardInput';
import type { KeyCommand } from '../input/KeyboardInput';
import { renderMinimap } from '../net/minimap';
import { RelayClient } from '../net/RelayClient';
import { RemoteInput } from '../net/RemoteInput';
import { BallView } from '../render/BallView';
import { BlobShadows } from '../render/BlobShadows';
import { CameraRig } from '../render/CameraRig';
import { CourseView } from '../render/CourseView';
import { disposeObject } from '../render/dispose';
import { GolferView } from '../render/GolferView';
import { ItemViews } from '../render/ItemViews';
import { spareRect, viewLayout } from '../render/layout';
import { LobbyScene } from '../render/LobbyScene';
import { SURFACE_COLORS } from '../render/palette';
import { Particles } from '../render/Particles';
import { ShotPreview } from '../render/ShotPreview';
import { Stage } from '../render/Stage';
import { BotBrain } from '../sim/Bot';
import { NavGrid } from '../sim/NavGrid';
import type { PlayerSim } from '../sim/PlayerSim';
import { SimWorld } from '../sim/SimWorld';
import { idleIntent } from '../sim/types';
import type { PlayerIntent, SimEvent } from '../sim/types';
import { Match, holeOrderFor } from './Match';
import type { MatchEvent } from './Match';
import { formatTime, rankOrder } from './ranking';
import { Roster } from './Roster';
import type { Seat } from './Roster';

/** Icon der Käseglocke – steht im Killfeed, wenn ein Treffer abprallt. */
const SHIELD_ICON = ITEMS_BY_ID.get('kaeseglocke')?.icon ?? '🛡️';

const TICK = 1 / SIM_TICK_RATE;
const MAX_STEPS_PER_FRAME = 5;
/** Simulationsschritte zwischen zwei `you`-Nachrichten bzw. zwei Ranglisten. */
const YOU_EVERY = Math.round(SIM_TICK_RATE / PERSONAL_STATE_RATE);
const RANKING_EVERY = SIM_TICK_RATE / 2;
/** So lange jubelt ein eingelochter Spieler, bevor seine Kamera zum Zuschauen ans Loch wechselt. */
const CELEBRATE_SECONDS = 2.5;
const KEYBOARD_ID: PlayerId = 'tastatur';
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
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));
/** Punkte mit Vorzeichen: +100, 0, −20. */
const signed = (points: number) => (points > 0 ? `+${points}` : points < 0 ? `−${-points}` : '0');
/** Punktestand mit echtem Minuszeichen. */
const total = (points: number) => (points < 0 ? `−${-points}` : String(points));
const describe = (lines: readonly ScoreLine[], separator: string) => lines.map((l) => `${l.detail} ${signed(l.points)}`).join(separator);

export class Game {
  private readonly stage: Stage;
  private readonly hud: Hud;
  private readonly input: KeyboardInput;
  private readonly particles = new Particles();
  private readonly wireframe = new PhysicsWireframe();
  private readonly blobs = new BlobShadows(MAX_PLAYERS * 2);
  private readonly intents = new Map<PlayerId, PlayerIntent>();
  private readonly relay = new RelayClient();
  private readonly roster = new Roster();
  private readonly remotes = new Map<PlayerId, Remote>();
  private readonly bots = new Map<PlayerId, BotBrain>();
  /** Wegenetz je Loch – das Terrain ist bei jedem Laden dasselbe. */
  private readonly navCache = new Map<string, NavGrid>();
  /** Rolle jedes Handys aus Sicht des Relays (Zuschauer rücken in der Lobby und zwischen den Löchern nach). */
  private readonly relayRoles = new Map<PlayerId, 'player' | 'spectator'>();
  /** Beitritts-Nummer jedes Handys, in der Reihenfolge, in der das Relay sie meldet. */
  private readonly joinOrder = new Map<PlayerId, number>();
  private phase: Phase = 'lobby';
  private match: Match | null = null;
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
    this.stage.scene.add(this.particles.points, this.wireframe.lines, this.blobs.mesh);
    this.stage.shadows = this.roster.settings.shadows;

    this.relay.onStatus = () => this.onRelayStatus();
    this.relay.onClientJoined = (id, role) => {
      this.relayRoles.set(id, role);
      if (!this.joinOrder.has(id)) this.joinOrder.set(id, this.roster.ticket());
    };
    this.relay.onClientLeft = (id, reason) => this.onPhoneLeft(id, reason);
    this.relay.onMessage = (from, message) => this.onPhoneMessage(from, message);
    try {
      // Neu geladenes Display: Der bisherige VIP soll sein Amt behalten.
      this.roster.formerVip = sessionStorage.getItem(VIP_KEY);
    } catch {
      // ohne Speicher wird der erste Spieler VIP, der sich meldet
    }
    this.relay.connect();
  }

  // ───────────────────────── Zugriff für Konsole und automatisierte Tests ─────────────────────────

  /** Simulation des aktuellen Lochs. */
  get world(): SimWorld {
    return this.sim;
  }

  /** Sichtfeld der ersten Kamera in Grad (für Tests: Fernrohr-Zoom). */
  debugFov(): number | null {
    return this.views.find((v) => v.rig)?.rig?.camera.fov ?? null;
  }

  /** "lobby" oder die Phase des laufenden Matches (holeIntro, playing, finishCountdown, overtime, holeResult, matchResult). */
  get phaseName(): MatchPhase {
    return this.matchPhase();
  }

  get lobby(): Roster {
    return this.roster;
  }

  get currentMatch(): Match | null {
    return this.match;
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
    if (solo) {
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
    const holes = [...getCourse(this.roster.settings.courseId).holes];
    const start = this.firstHole ? holes.indexOf(this.firstHole) : -1;
    return start > 0 ? [...holes.slice(start), ...holes.slice(0, start)] : holes;
  }

  // ───────────────────────── Welt ─────────────────────────

  private buildWorld(): void {
    this.unloadWorld();
    this.sim = new SimWorld(getHole(this.holeId), BALANCING, (Math.random() * 0x7fffffff) | 0);
    this.course = new CourseView(this.sim);
    this.stage.scene.add(this.course.root);
    // Lobby-Optionen: Nahkampf an/aus, einzelne Items an/aus (fehlt eine Id, gilt sie als an).
    const settings = this.roster.settings;
    this.sim.meleeEnabled = settings.melee;
    this.sim.items.enabled = this.sim.items.enabled.filter((id) => settings.items[id] !== false);
    // Wind: Stärke aus dem Bereich des Lochs, Richtung zufällig. Lobby-Option schaltet ihn ab.
    const wind = this.sim.hole.wind;
    if (settings.wind && wind.max > 0) {
      const strength = wind.min + Math.random() * (wind.max - wind.min);
      this.sim.wind = { dir: Math.random() * Math.PI * 2, strength: Math.round(strength * 10) / 10 };
    }
    this.itemViews = new ItemViews(this.sim.items);
    this.stage.scene.add(this.itemViews.root);
    this.accumulator = 0;
    this.tick = 0;
    this.rebuilt = true;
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
    this.holeId = this.courseHoles()[0];
    this.buildWorld();
    const scene = (this.lobbyScene = new LobbyScene(this.sim));
    this.stage.scene.add(scene.root);
    this.stage.views = [{ camera: scene.camera, focus: () => scene.focus }];
    this.layoutKey = '';
    this.bannerLeft = 0;
    this.relay.lock(false);
    if (resetReady) this.roster.resetReady();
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
      { name: BOT_NAMES[(n - 1) % BOT_NAMES.length], color: (n * 3) % PLAYER_COLORS.length, character: CHARACTERS[(n + 2) % CHARACTERS.length].id },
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
        ready: seat.ready,
        connected: seat.connected,
      })),
    );
    scene.update(dt, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));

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
      });
    }
    const lobby = this.hud.lobby;
    lobby.setCards(cards, positions);
    lobby.join.update(this.relay.status, this.relay.room, this.relay.lanAddresses);
    lobby.setSpectators(this.roster.spectators.length);
    const settings = this.roster.settings;
    lobby.setInfo(
      `Kurs ${getCourse(settings.courseId).name} · ${settings.holes} Löcher` +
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
    this.match = new Match(BALANCING, holeOrderFor(this.courseHoles(), this.roster.settings.holes));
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
    seats.forEach((seat, i) => {
      const player = this.sim.addPlayer(seat.id, i);
      this.addPlayerView(seat, player, seat.kind !== 'bot' || !humans || this.botViews);
      if (seat.kind === 'bot') {
        this.bots.set(seat.id, new BotBrain(this.sim, this.navFor(hole.id), player, mulberry32((Math.random() * 0x7fffffff) | 0)));
      }
    });
    this.refreshStageViews();
    this.timeLimit = hole.timeLimit ?? BALANCING.match.timeLimitByPar[String(hole.par)] ?? 240;
    match.beginHole(
      hole.par,
      this.timeLimit,
      seats.map((s) => s.id),
    );
    this.relay.lock(true);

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
    this.broadcastLobby();
    this.sendHole('*');
    this.sendPhase('*');
    this.sendRanking();
  }

  private addPlayerView(seat: Seat, player: PlayerSim, watched: boolean): void {
    const color = PLAYER_COLORS[seat.color].hex;
    const view: PlayerView = {
      seat,
      player,
      golfer: new GolferView(color, CHARACTERS[seat.character]),
      ball: new BallView(color, this.sim.bal.ball.radius),
      preview: new ShotPreview(color),
      rig: watched ? new CameraRig(this.sim.terrain, this.sim.hole.waterLevel) : null,
      tile: watched ? this.hud.addTile(seat.name, color, this.sim.bal.shot.angles, this.sim.bal.shot.overchargeMax) : null,
      rank: this.views.length + 1,
    };
    this.stage.scene.add(view.golfer.root, view.ball.root, view.preview.mesh);
    this.views.push(view);
  }

  /** Eine Kamera pro Spieler mit Kachel. Vor jeder Kachel wird eingestellt, was nur dieser Spieler sieht. */
  private refreshStageViews(): void {
    this.stage.views = this.views
      .filter((view) => view.rig !== null)
      .map((view) => ({
        camera: (view.rig as CameraRig).camera,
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
    if (index >= 0 && !this.views.some((v) => v.rig)) {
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
            this.hud.showBanner(String(e.left), 'Gleich schlagen alle gleichzeitig ab');
            this.bannerLeft = 0;
            this.relay.send('players', { t: 'fx', k: 'countdown' });
            this.sendPhase('*');
          } else if (e.left <= 5) {
            // Die letzten Sekunden spürt jeder, der noch unterwegs ist.
            for (const view of this.views) if (view.player.mode !== 'finished') this.sendFeedback(view.seat.id, 'countdown');
          }
          break;
        case 'go':
          this.sim.time = 0;
          this.hud.showBanner('Los!');
          this.bannerLeft = 0.9;
          this.relay.send('players', { t: 'fx', k: 'countdown' });
          this.sendPhase('*');
          break;
        case 'finishCountdown': {
          const name = this.roster.get(e.by)?.name ?? 'Jemand';
          this.hud.showBanner(`Noch ${Math.ceil(match.phaseLeft)} Sekunden!`, `${name} ist im Loch – alle anderen müssen sich beeilen`);
          this.bannerLeft = 3;
          for (const view of this.views) if (view.player.mode !== 'finished') this.sendFeedback(view.seat.id, 'countdown');
          this.sendPhase('*');
          break;
        }
        case 'overtime':
          this.hud.showBanner('Verlängerung!', `Noch ${Math.ceil(match.phaseLeft)} Sekunden – wer dann nicht im Loch ist, verliert Punkte`);
          this.bannerLeft = 3;
          this.relay.send('players', { t: 'fx', k: 'countdown' });
          this.sendPhase('*');
          break;
        case 'holeEnd':
          this.showHoleResult(e.rows);
          break;
        case 'nextHole':
          this.startHole();
          return; // die Welt ist neu: restliche Ereignisse gehören zum alten Loch
        case 'matchEnd':
          this.showMatchResult();
          break;
      }
    }
  }

  /** Punkte des Lochs: auf dem Display für alle, auf jedem Handy die eigenen Zeilen. */
  private showHoleResult(rows: HoleResultRow[]): void {
    const match = this.match;
    if (!match) return;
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
        highlight: i === 0,
      };
    });
    this.hud.showResult(`Loch ${match.holeIndex + 1}/${match.holeOrder.length} · ${this.sim.hole.name}`, board, '');
    this.sendRanking();
    this.sendHoleResult('*');
    this.sendPhase('*');
  }

  private showMatchResult(): void {
    const match = this.match;
    if (!match) return;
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
      };
    });
    const names = winners.map((id) => this.roster.get(id)?.name ?? '?');
    this.hud.showResult(`Endstand – ${names.join(' und ')} ${names.length === 1 ? 'gewinnt' : 'gewinnen'}!`, board, '');
    const hole = this.sim.holePos;
    for (let i = 0; i < 3; i++) {
      this.particles.burst(hole.x + (i - 1) * 3, hole.y + 1, hole.z, { count: 160, colors: CONFETTI, speed: 7, up: 13, life: 2.6, gravity: 9 });
    }
    this.sendRanking();
    this.relay.send('*', { t: 'matchResult', rows: this.rankingRows(), winners });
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
    if (this.phase === 'lobby') {
      this.accumulator = 0;
    } else {
      this.accumulator += dt;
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
    }

    if (this.phase === 'lobby') this.updateLobby(dt);
    else this.updateViews(dt, this.accumulator / TICK);
    this.course.update(dt);
    this.itemViews?.update(dt, this.particles, this.accumulator / TICK);
    if (this.phase !== 'lobby') this.itemViews?.updatePreviews(this.sim.players);
    this.particles.update(dt);
    this.wireframe.update(this.sim);
    if (this.hud.debugVisible) this.hud.setDebug(this.debugText());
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
      if (seat.kind === 'keyboard') intent = this.input.sample(TICK, view.player.inShotRange);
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
      // Wer mit Tempo-Schub rennt (Espresso, Nahkampf-Treffer), zieht eine Staubfahne hinter sich her.
      if (p.speedMul > 1 && p.grounded && Math.hypot(p.vel.x, p.vel.z) > 4 && Math.random() < dt * 20) {
        this.particles.burst(x, y + 0.15, z, { count: 2, colors: [0xffffff, 0xe9dcc0], speed: 1.2, up: 1.6, life: 0.4 });
      }
      if (blobs) {
        if (p.mode !== 'respawning') this.addBlob(x, y, z, 0.5);
        if (b.phase !== 'respawning' && b.phase !== 'holed') this.addBlob(bx, by, bz, 0.24);
      }
      if (!view.rig || !view.tile) {
        // Bot ohne Kachel: kein Wegweiser, keine Flugbahn-Vorschau.
        view.ball.update(dt, b, bx, by, bz, CAMERA_NOWHERE, true);
        view.preview.show(false);
        continue;
      }
      if (finished && p.holedAt !== null && this.sim.time - p.holedAt > CELEBRATE_SECONDS) {
        view.rig.updateOrbit(dt, hp.x, hp.y, hp.z);
      } else {
        const sniper = p.aimingItem && p.items[p.selected]?.id === 'adlerauge';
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
          zoom: sniper ? (ITEMS_BY_ID.get('adlerauge')?.params.zoom ?? 3) : 1,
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
        sneaking: p.sneaking,
        diveCooldown: Math.max(0, p.diveCooldown),
        surface: p.surface,
        finished,
        items: p.items.map((item) => {
          const def = item ? ITEMS_BY_ID.get(item.id) : undefined;
          return def && item ? { icon: def.icon, short: def.short, color: ITEM_CATEGORIES[def.category].hex, charges: item.charges } : null;
        }),
        slot: p.selected,
        aim: p.aimingItem && !finished ? this.aimText(p) : '',
        locked: p.locked,
        stun: p.mode === 'stunned' ? p.stunLeft : 0,
        shield: p.shieldLeft,
        espresso: p.espressoLeft,
        invulnerable: p.invulnerableLeft,
        frozen: p.mode === 'frozen' ? p.frozenLeft : 0,
        giant: p.giantLeft,
        invisible: p.invisibleLeft,
        blind: p.blindLeft,
        superShot: p.superShot !== null,
        interact: this.interactText(view),
        windBearing: angleDiff(aimYaw, this.sim.wind.dir),
        windStrength: this.sim.wind.strength,
      });
    }
    this.blobs.end();

    const tiles = this.stage.views.length;
    const key = `${tiles}|${this.canvas.clientWidth}x${this.canvas.clientHeight}`;
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.hud.layout(viewLayout(tiles), spareRect(tiles));
    }
    this.updateClock(match);
    this.hud.join.update(this.relay.status, this.relay.room, this.relay.lanAddresses);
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

  /** Schatten-Klecks auf den Boden unter einem Golfer oder Ball legen. */
  private addBlob(x: number, y: number, z: number, radius: number): void {
    const hit = this.sim.probeGround(x, y + 1, z, 40);
    if (!hit) return;
    const height = Math.max(0, hit.dist - 1);
    this.blobs.add(x, y + 1 - hit.dist, z, radius * Math.max(0.45, 1 - height / 10), hit.normal);
  }

  private tileLink(seat: Seat, now: number): TileLink {
    if (seat.kind === 'keyboard') return { kind: 'keyboard' };
    if (seat.kind === 'bot') return { kind: 'bot' };
    return { kind: 'phone', connected: seat.connected, rtt: this.remotes.get(seat.id)?.rtt ?? 0, graceLeft: this.graceLeft(seat, now) };
  }

  private handleEvents(events: SimEvent[]): void {
    for (const e of events) {
      const view = 'playerId' in e ? this.views.find((v) => v.player.id === e.playerId) : undefined;
      const tile = view?.tile;
      switch (e.type) {
        case 'shot':
          this.sendFeedback(e.playerId, 'shot');
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, {
            count: 6 + Math.round(e.power * 10),
            colors: [0xffffff, 0xe8ffd0],
            speed: 3,
            up: 3,
            life: 0.5,
          });
          break;
        case 'bounce':
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, {
            count: Math.min(14, 3 + Math.round(e.speed)),
            colors: [SURFACE_COLORS[e.surface], 0xffffff],
            speed: 2.5,
            up: Math.min(5, e.speed * 0.3),
            life: 0.6,
          });
          break;
        case 'lipOut':
          this.sendFeedback(e.playerId, 'lipOut');
          tile?.toast('Lip-out! Zu schnell.');
          break;
        case 'holeIn': {
          this.sendFeedback(e.playerId, 'holeIn');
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
          view?.rig?.snap();
          break;
        case 'checkpoint':
          this.sendFeedback(e.playerId, 'checkpoint');
          tile?.toast('✔ Checkpoint aktiviert', 1.6);
          break;
        case 'hit':
          this.onHit(e, tile ?? null);
          break;
        case 'pickup': {
          const item = ITEMS_BY_ID.get(e.itemId);
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, { count: 24, colors: [0xffc533, 0x7a3df0, 0xffffff], speed: 3, up: 5, life: 0.7 });
          if (!item) break;
          tile?.toast(`${item.icon} ${item.name}: ${item.short}`, 2.2);
          tile?.flashSlot(view?.player.items.findIndex((slot) => slot?.id === e.itemId) ?? -1);
          // Das Handy erkennt das neue Item selbst und erklärt es auf einer Karte.
          this.sendFeedback(e.playerId, 'pickup');
          break;
        }
        case 'itemUse': {
          const colors: Record<string, number[]> = {
            espresso: [0x6b4226, 0xffffff],
            kaeseglocke: [0xffe066, 0xffffff],
            flummitreter: [0xffffff, 0xd9c9a0],
            suchdackel: [0xff9a3c, 0xffffff],
            troeoete: [0xffd53b, 0xffffff],
            korkenknaller: [0xfff2a8, 0xffffff],
            donnerbuechse: [0xffd53b, 0x555555],
            adlerauge: [0xfff2a8, 0xffffff],
            xxlbrezel: [0xd9a35b, 0xffffff],
            duesendriver: [0xff6a00, 0xffd53b],
            paparazzo: [0xffffff],
            caddykarre: [0x2f8f5b, 0xffffff],
          };
          if (e.itemId === 'nebelkerze') {
            // Rauchwolke, in der der Spieler verschwindet.
            this.particles.burst(e.pos.x, e.pos.y + 1, e.pos.z, { count: 60, colors: [0xcfd6de, 0xa0a8b2, 0xffffff], speed: 2.5, up: 2.5, life: 1.4, gravity: -0.5 });
          }
          this.particles.burst(e.pos.x, e.pos.y + (e.itemId === 'flummitreter' ? 0.1 : 1.2), e.pos.z, {
            count: e.itemId === 'flummitreter' ? 40 : 14,
            colors: colors[e.itemId] ?? [0xffffff],
            speed: e.itemId === 'flummitreter' ? 5 : 2.5,
            up: 3,
            life: 0.6,
          });
          break;
        }
        case 'tracer':
          this.itemViews?.addTracer(e.from, e.to, e.hit);
          this.particles.burst(e.to.x, e.to.y, e.to.z, { count: 10, colors: [0xfff2a8, 0xffffff], speed: 3, up: 3, life: 0.4 });
          break;
        case 'lockOn':
          this.sendFeedback(e.playerId, 'lockOn');
          break;
        case 'rocketEnd':
          this.particles.burst(e.pos.x, e.pos.y, e.pos.z, {
            count: e.reason === 'expired' ? 12 : 50,
            colors: [0xff9a3c, 0xffd53b, 0xffffff, 0x9a5a2c],
            speed: 6,
            up: 7,
            life: 0.8,
          });
          break;
        case 'horn': {
          // Schallkegel: Wölkchen entlang der Zielrichtung.
          for (let d = 2; d <= 14; d += 3) {
            this.particles.burst(e.pos.x + Math.sin(e.yaw) * d, e.pos.y + 1.3, e.pos.z + Math.cos(e.yaw) * d, {
              count: 8,
              colors: [0xffd53b, 0xffffff],
              speed: 1 + d * 0.35,
              up: 2,
              life: 0.5,
              gravity: 2,
            });
          }
          for (const id of e.victims) {
            this.views.find((v) => v.seat.id === id)?.tile?.toast('📯 Erschreckt – Schlag verzogen!', 1.8);
            this.sendFeedback(id, 'hit');
          }
          const horn = this.roster.get(e.playerId);
          if (horn && e.victims.length > 0) {
            this.hud.feed(`📯 ${horn.name} erschreckt ${e.victims.map((id) => this.roster.get(id)?.name ?? '?').join(', ')}`);
          }
          break;
        }
        case 'mine':
          this.onMine(e);
          break;
        case 'frost':
          this.particles.burst(e.pos.x, e.pos.y + 0.5, e.pos.z, { count: 70, colors: [0xffffff, 0xbfeaff, 0x7fdcff], speed: e.radius * 1.1, up: 3, life: 0.9, gravity: 2 });
          break;
        case 'freeze':
          tile?.toast('🧊 Eingefroren!', Math.min(2, e.seconds));
          break;
        case 'strike':
          if (e.action === 'warn') {
            // Alle in der Nähe werden gewarnt.
            for (const v of this.views) {
              if (Math.hypot(v.player.pos.x - e.pos.x, v.player.pos.z - e.pos.z) > e.radius + 6) continue;
              v.tile?.toast('📦 Luftschlag! Raus aus dem roten Kreis!', 2.2);
              this.sendFeedback(v.seat.id, 'warn');
            }
          } else {
            this.itemViews?.addBeam(e.pos.x, e.pos.y, e.pos.z, e.pos.y + 60, 0xffe9a8, 1.2);
            this.particles.burst(e.pos.x, e.pos.y + 0.5, e.pos.z, { count: 90, colors: [0xff9a3c, 0xffd53b, 0xffffff, 0x6b4a2b], speed: 9, up: 10, life: 1.1 });
          }
          break;
        case 'bolt':
          this.itemViews?.addBeam(e.pos.x, e.pos.y, e.pos.z, e.from.y, 0xfff7a8, 0.18);
          this.itemViews?.flashCloud(e.from.x, e.from.z);
          this.particles.burst(e.pos.x, e.pos.y + 0.2, e.pos.z, { count: 20, colors: [0xfff7a8, 0xffffff], speed: 4, up: 4, life: 0.4 });
          break;
        case 'flash': {
          this.particles.burst(e.pos.x + Math.sin(e.yaw), e.pos.y + 1.5, e.pos.z + Math.cos(e.yaw), { count: 30, colors: [0xffffff, 0xfff6d8], speed: 6, up: 1, life: 0.25, gravity: 0 });
          for (const id of e.victims) this.sendFeedback(id, 'hit');
          const who = this.roster.get(e.playerId);
          if (who && e.victims.length > 0) this.hud.feed(`📸 ${who.name} blendet ${e.victims.map((id) => this.roster.get(id)?.name ?? '?').join(', ')}`);
          break;
        }
        case 'blastCone':
          for (let d = 2; d <= e.range; d += 3) {
            this.particles.burst(e.pos.x + Math.sin(e.yaw) * d, e.pos.y, e.pos.z + Math.cos(e.yaw) * d, { count: 6, colors: [0xffd53b, 0xff9a3c, 0x555555], speed: 1 + d * 0.3, up: 1, life: 0.35, gravity: 1 });
          }
          break;
        case 'cart':
          if (e.action === 'spawn') this.particles.burst(e.pos.x, e.pos.y + 0.5, e.pos.z, { count: 30, colors: [0xffffff, 0x2f8f5b], speed: 4, up: 4, life: 0.6 });
          else if (e.action === 'ram' && e.playerId) this.sendFeedback(e.playerId, 'hit');
          else if (e.action === 'sink') this.particles.burst(e.pos.x, (this.sim.hole.waterLevel ?? e.pos.y) + 0.2, e.pos.z, { count: 60, colors: [0xffffff, 0x7fdcff], speed: 4, up: 9, life: 1 });
          else if (e.action === 'gone') this.particles.burst(e.pos.x, e.pos.y + 0.8, e.pos.z, { count: 30, colors: [0xdddddd, 0xffffff], speed: 3, up: 3, life: 0.8 });
          break;
        case 'shove':
          this.particles.burst(e.pos.x, e.pos.y + 1, e.pos.z, { count: 12, colors: [0xd9a35b, 0xffffff], speed: 3, up: 3, life: 0.4 });
          tile?.toast('🥨 Vom Riesen geschubst!', 1.4);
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

  /** Minen: Ablegen, scharf, Explosion, Entschärfen. */
  private onMine(e: Extract<SimEvent, { type: 'mine' }>): void {
    const tileOf = (id: PlayerId | null) => (id ? this.views.find((v) => v.seat.id === id)?.tile : undefined);
    switch (e.action) {
      case 'placed':
        this.particles.burst(e.pos.x, e.pos.y + 0.2, e.pos.z, { count: 14, colors: [0x6b4a2b, 0x8a6a45], speed: 2, up: 3, life: 0.5 });
        break;
      case 'armed':
        tileOf(e.playerId)?.toast('🕳️ Mine scharf', 1);
        break;
      case 'boom':
        this.particles.burst(e.pos.x, e.pos.y + 0.3, e.pos.z, { count: 60, colors: [0x6b4a2b, 0xff9a3c, 0xffd53b, 0xffffff], speed: 7, up: 9, life: 0.9 });
        if (e.playerId) this.sendFeedback(e.playerId, 'boom');
        break;
      case 'defused': {
        tileOf(e.playerId)?.toast('🔧 Mine entschärft!', 1.4);
        const who = e.playerId ? this.roster.get(e.playerId) : undefined;
        if (who) this.hud.feed(`🔧 ${who.name} entschärft eine Mine`);
        break;
      }
    }
  }

  /** Ein Spieler wurde getroffen: Effekte, Killfeed, Handy-Feedback und Punkte für den Knockout. */
  private onHit(e: Extract<SimEvent, { type: 'hit' }>, tile: TileHud | null): void {
    const victim = this.roster.get(e.playerId);
    const attacker = e.by && e.by !== e.playerId ? this.roster.get(e.by) : undefined;
    const icon = e.cause === 'melee' ? '🏌️' : e.cause === 'ball' ? '⚪' : (ITEMS_BY_ID.get(e.cause)?.icon ?? '💥');
    const at = { x: e.pos.x, y: e.pos.y + 1.4, z: e.pos.z };
    switch (e.result) {
      case 'stunned': {
        this.particles.burst(at.x, at.y, at.z, { count: 26, colors: [0xffe14a, 0xffffff, 0xff8a1f], speed: 4, up: 5, life: 0.7 });
        tile?.toast(attacker ? `💫 ${attacker.name} hat dich erwischt!` : '💫 Getroffen!', Math.max(1, e.stun));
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
        this.particles.burst(at.x, at.y, at.z, { count: 18, colors: [0xffe066, 0xffffff], speed: 5, up: 2, life: 0.5 });
        tile?.toast(`${SHIELD_ICON} Abgeprallt!`, 1.2);
        this.hud.feed(`${SHIELD_ICON} ${victim?.name ?? '?'} lässt ${attacker ? attacker.name : 'den Treffer'} abprallen`);
        break;
      case 'protected':
        tile?.toast('✨ Dritter Treffer – kurz unverwundbar', 1.8);
        break;
      case 'dodged':
        tile?.toast('💨 Ausgewichen!', 1.2);
        break;
      case 'immune':
        break;
    }
  }

  // ───────────────────────── Tastatur am Display ─────────────────────────

  private onCommand(command: KeyCommand): void {
    const match = this.match;
    switch (command) {
      case 'confirm':
        if (!match) {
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
        if (match) this.enterLobby(true);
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
        if (this.phase === 'lobby' && this.roster.setReady(from, message.ready === true)) this.rosterChanged();
        break;
      case 'settings':
        // Die Länge des Matches lässt sich nur in der Lobby ändern, Schatten jederzeit.
        if (this.roster.patchSettings(from, this.phase === 'lobby' ? message.patch : { shadows: message.patch?.shadows })) {
          this.applySettings();
          this.broadcastLobby();
        }
        break;
      case 'kick':
        if (this.roster.isVip(from) && typeof message.id === 'string' && message.id !== from) this.kick(message.id);
        break;
      case 'vip':
        if (!this.roster.isVip(from)) break;
        switch (message.action) {
          case 'start':
            if (!match && this.roster.canStart) this.startMatch();
            break;
          case 'next':
            // Nach einem Loch: nicht warten. Nach dem Match: gleich noch eins mit denselben Leuten.
            if (match?.phase === 'holeResult') this.handleMatchEvents(match.skipResult());
            else if (match?.phase === 'matchResult') this.startMatch();
            break;
          case 'backToLobby':
            if (match) this.enterLobby(true);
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
    if (player.mode === 'stunned' || player.mode === 'frozen') return 'stunned';
    if (player.mode === 'driving') return 'cartDriver';
    if (player.mode === 'passenger') return 'cartPassenger';
    return player.inShotRange ? 'shot' : 'run';
  }

  private phaseLeft(): number {
    return this.match ? Math.max(0, Math.ceil(this.match.phaseLeft)) : 0;
  }

  private sendPhase(to: PlayerId | '*'): void {
    this.relay.send(to, { t: 'phase', phase: this.matchPhase(), left: this.phaseLeft() });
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
      stun: p.mode === 'stunned' ? round(p.stunLeft, 1) : p.mode === 'frozen' ? round(p.frozenLeft, 1) : 0,
      charge: p.charge === null ? -1 : round(p.charge, 3),
      angle: p.angleIndex,
      items: p.items.map((item) => (item ? item.id : null)),
      charges: p.items.map((item) => (item ? item.charges : 0)),
      slot: p.selected,
      aimTargets: p.aimingItem ? this.aimTargetNames(p) : [],
      interact: this.sim.interactKind(p),
      sneak: p.sneaking,
      x: round(p.pos.x, 1),
      z: round(p.pos.z, 1),
      yaw: round(p.aimYaw, 3),
      bx: round(b.pos.x, 1),
      bz: round(b.pos.z, 1),
      lock: p.locked,
      blind: round(Math.max(0, p.blindLeft), 1),
      effects: this.effectsOf(p),
      left: this.phaseLeft(),
    });
  }

  /** Hinweis für die Kontext-Taste in der Kachel: Taste je nach Eingabegerät. */
  private interactText(view: PlayerView): string {
    const kind = this.sim.interactKind(view.player);
    if (!kind) return '';
    const key = view.seat.kind === 'keyboard' ? 'E' : '📱';
    return `${key} · ${{ cartEnter: '🛺 Einsteigen', cartExit: '🛺 Aussteigen', defuse: '🔧 Mine entschärfen' }[kind]}`;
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
    add('frozen', p.mode === 'frozen' ? p.frozenLeft : 0);
    add('invulnerable', p.invulnerableLeft);
    if (p.superShot) out.push({ kind: 'rocketClub', left: 0 });
    return out;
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
    if (preview.shape === 'self' || preview.shape === 'jump') return `${def.icon} ${def.name} – loslassen = einsetzen`;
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
    this.relay.send('*', { t: 'ranking', rows });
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

  private sendFeedback(id: PlayerId, kind: MsgFeedback['k']): void {
    const seat = this.roster.get(id);
    if (seat && seat.kind === 'phone' && seat.connected) this.relay.send(id, { t: 'fx', k: kind });
  }

  private debugText(): string {
    const info = this.stage.renderer.info.render;
    const match = this.match;
    const lines = [
      `FPS ${this.fps.toFixed(0)} · Sim ${this.simMs.toFixed(2)} ms/Frame · ${info.calls} Draws · ${(info.triangles / 1000).toFixed(0)}k Dreiecke`,
      `${this.stage.views.length} Kachel(n) · Schatten ${this.stage.realShadows ? 'echt' : this.stage.shadows ? 'Kleckse (mehr als 2 Kacheln)' : 'aus'}`,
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
          (seat.connected ? `Umlauf ${rtt.toFixed(0)} ms (Eingabe ca. ${(rtt / 2).toFixed(0)} ms)` : 'getrennt'),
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
