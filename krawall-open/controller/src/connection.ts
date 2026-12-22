// Verbindung des Handys zum Relay: Beitreten, Senden, automatischer Reconnect mit Token.

import { PROTOCOL_VERSION, RTC_UP, WS_PATH } from '@krawall/shared';
import type { Transport } from '@krawall/shared';
import { PeerLink } from './rtc';
import { gyroAvailable } from './gyro';
import type { ControllerToDisplay, ControllerToServer, DisplayToController, PlayerProfile, ServerToController } from '@krawall/shared';

export type ConnectionState = 'idle' | 'connecting' | 'joined' | 'reconnecting';

const SESSION_KEY = 'krawall.session';
const RETRY_MS = 1000;

interface Session {
  room: string;
  token: string;
}

/** Gespeicherte Sitzung: Raum und Token der letzten Verbindung (für die Rückkehr nach Neuladen). */
export function readSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return s && typeof s.room === 'string' && typeof s.token === 'string' ? s : null;
  } catch {
    return null;
  }
}

export class Connection {
  state: ConnectionState = 'idle';
  id: string | null = null;
  room = '';
  /** false = das Display ist gerade nicht verbunden. */
  hostConnected = true;

  onState: () => void = () => {};
  onMessage: (message: DisplayToController) => void = () => {};
  /** Beitritt gescheitert oder Raum geschlossen: zurück zum Beitritts-Bildschirm. */
  onEnded: (text: string, code: string) => void = () => {};

  /** Wobble Fair stellt sich mit einer eigenen Nachricht vor. */
  introduce: (() => ControllerToDisplay) | null = null;

  private ws: WebSocket | null = null;
  private profile: PlayerProfile | null = null;
  private retryTimer: number | null = null;
  /** Direkter Kanal zum Display (WebRTC), falls er zustande kommt. */
  private readonly peer = new PeerLink((data) => this.sendRaw({ t: 'relay.signal', data }));

  constructor() {
    this.peer.onMessage = (message) => this.onMessage(message);
    this.peer.onChange = () => this.onState();
    // Handy war gesperrt oder im Hintergrund: sofort neu verbinden, statt auf den Timer zu warten.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.state === 'reconnecting') this.open();
    });
  }

  join(room: string, profile?: PlayerProfile): void {
    this.room = room.toUpperCase();
    this.profile = profile ?? null;
    this.setState('connecting');
    this.open();
  }

  /** Platz freigeben und Verbindung beenden. */
  leave(): void {
    this.sendRaw({ t: 'relay.leave' });
    this.forget();
    this.shutdown();
  }

  send(message: ControllerToDisplay): void {
    if (RTC_UP.has(message.t) && this.state === 'joined' && this.peer.send(JSON.stringify(message))) return;
    this.sendRaw(message);
  }

  /** Läuft die Eingabe gerade direkt (WebRTC) oder über den Server? */
  get transport(): Transport {
    return this.peer.open ? 'webrtc' : 'ws';
  }

  /** Geändertes Profil merken, damit es nach einem Reconnect wieder mitgeschickt wird. */
  setProfile(profile: PlayerProfile): void {
    this.profile = profile;
  }

  /** Verbunden und im Raum: Eingaben können gesendet werden. */
  get ready(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.state === 'joined';
  }

  private open(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;

    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`);
    this.ws = ws;

    ws.onopen = () => {
      // Mit dem Token aus einer früheren Verbindung kehrt der Spieler in seinen Golfer zurück.
      const session = readSession();
      this.sendRaw({
        t: 'relay.join',
        v: PROTOCOL_VERSION,
        room: this.room,
        role: 'player',
        token: session && session.room === this.room ? session.token : undefined,
      });
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let msg: ServerToController;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      this.handle(msg);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.peer.close();
      if (this.state === 'idle') return;
      // Verbindung verloren (oder Server nicht erreichbar): weiter versuchen.
      this.setState('reconnecting');
      this.retryTimer = window.setTimeout(() => this.open(), RETRY_MS);
    };
  }

  private handle(msg: ServerToController): void {
    switch (msg.t) {
      case 'relay.joined':
        this.id = msg.id;
        this.peer.iceServers = Array.isArray(msg.ice) ? msg.ice : [];
        this.hostConnected = true;
        try {
          localStorage.setItem(SESSION_KEY, JSON.stringify({ room: msg.room, token: msg.token }));
        } catch {
          // ohne Speicher kein Reconnect in denselben Golfer
        }
        this.setState('joined');
        this.hello();
        void this.peer.start();
        break;
      case 'relay.host':
        this.hostConnected = msg.connected;
        // Ein neu geladenes Display kennt uns nicht mehr: erneut vorstellen.
        if (msg.connected) {
          this.hello();
          void this.peer.start();
        } else this.peer.close();
        this.onState();
        break;
      case 'relay.error':
        this.forget();
        this.shutdown();
        this.onEnded(msg.message, msg.code);
        break;
      case 'relay.closed':
        this.forget();
        this.shutdown();
        this.onEnded(msg.reason === 'kicked' ? (msg.message ?? 'Du wurdest aus dem Raum entfernt.') : 'Der Raum wurde geschlossen.', msg.reason);
        break;
      case 'relay.signal':
        void this.peer.handle(msg.data);
        break;
      default:
        this.onMessage(msg);
    }
  }

  private hello(): void {
    if (this.introduce) {
      this.sendRaw(this.introduce());
      return;
    }
    if (!this.profile) return;
    this.sendRaw({
      t: 'hello',
      profile: this.profile,
      caps: { vibrate: typeof navigator.vibrate === 'function', gyro: gyroAvailable() },
    });
  }

  private forget(): void {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // egal
    }
  }

  private shutdown(): void {
    this.peer.close();
    this.state = 'idle';
    this.id = null;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.onState();
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.onState();
  }

  private sendRaw(message: ControllerToServer): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }
}
