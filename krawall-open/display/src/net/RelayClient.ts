// Verbindung des Displays zum Relay-Server: legt den Raum an, empfängt Nachrichten der Handys
// und schickt Spiel-Nachrichten an sie. Verbindet sich nach Abbrüchen von selbst neu.

import { PROTOCOL_VERSION, WS_PATH } from '@krawall/shared';
import type { ControllerToDisplay, DisplayToController, DisplayToServer, PlayerId, ServerToDisplay } from '@krawall/shared';

export type RelayStatus = 'connecting' | 'online' | 'offline';

const STORAGE_KEY = 'krawall.host';

export class RelayClient {
  status: RelayStatus = 'connecting';
  room: string | null = null;
  lanAddresses: string[] = [];
  /** Fehlermeldung des Servers, falls er den Raum verweigert hat. */
  error: string | null = null;

  onStatus: () => void = () => {};
  onClientJoined: (id: PlayerId, role: 'player' | 'spectator', reconnected: boolean) => void = () => {};
  onClientLeft: (id: PlayerId, reason: 'disconnect' | 'expired' | 'leave' | 'kicked') => void = () => {};
  onMessage: (from: PlayerId, message: ControllerToDisplay) => void = () => {};

  private ws: WebSocket | null = null;
  private retryMs = 1000;

  connect(): void {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      // Mit Code + Token aus dieser Browser-Sitzung holt sich ein neu geladenes Display seinen Raum zurück.
      let saved: { room?: string; hostToken?: string } = {};
      try {
        saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}');
      } catch {
        // kein gespeicherter Raum
      }
      this.sendRaw({ t: 'relay.create', v: PROTOCOL_VERSION, room: saved.room, hostToken: saved.hostToken });
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let msg: ServerToDisplay;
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
      this.setStatus('offline');
      this.scheduleRetry();
    };
  }

  private handle(msg: ServerToDisplay): void {
    switch (msg.t) {
      case 'relay.created':
        this.room = msg.room;
        this.lanAddresses = msg.lanAddresses ?? [];
        this.error = null;
        this.retryMs = 1000;
        try {
          sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ room: msg.room, hostToken: msg.hostToken }));
        } catch {
          // Speicher gesperrt: Raum geht beim Neuladen verloren, sonst nichts.
        }
        this.setStatus('online');
        break;
      case 'relay.clientJoined':
        this.onClientJoined(msg.id, msg.role, msg.reconnected);
        break;
      case 'relay.clientLeft':
        this.onClientLeft(msg.id, msg.reason);
        break;
      case 'relay.from':
        if (msg.m && typeof msg.m === 'object' && typeof msg.m.t === 'string') this.onMessage(msg.from, msg.m);
        break;
      case 'relay.error':
        this.error = msg.message;
        break;
      default:
        break;
    }
  }

  private setStatus(status: RelayStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.onStatus();
  }

  private scheduleRetry(): void {
    setTimeout(() => this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 1.6, 5000);
  }

  private sendRaw(message: DisplayToServer): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  /** Spiel-Nachricht an ein Handy, eine Gruppe ('players', 'spectators') oder alle ('*'). */
  send(to: PlayerId | '*' | 'players' | 'spectators', message: DisplayToController): void {
    this.sendRaw({ t: 'relay.to', to, m: message });
  }

  kick(id: PlayerId, reason: string): void {
    this.sendRaw({ t: 'relay.kick', id, reason });
  }

  lock(locked: boolean): void {
    this.sendRaw({ t: 'relay.lock', locked });
  }

  /** Zuschauer zum Spieler machen (oder umgekehrt), damit Gruppen-Nachrichten die Richtigen erreichen. */
  role(id: PlayerId, role: 'player' | 'spectator'): void {
    this.sendRaw({ t: 'relay.role', id, role });
  }
}
