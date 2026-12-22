// Verbindung des Displays zum Relay-Server: legt den Raum an, empfängt Nachrichten der Handys
// und schickt Spiel-Nachrichten an sie. Verbindet sich nach Abbrüchen von selbst neu.

import { PROTOCOL_VERSION, RTC_DOWN, RTC_HEARTBEAT_DEAF, RTC_HEARTBEAT_MS, RTC_HEARTBEAT_OK, RTC_STALE_MS, RTC_UP, WS_PATH } from '@krawall/shared';
import type { ControllerToDisplay, DisplayToController, DisplayToServer, DisplayToViewer, IceServer, PlayerId, RelaySignal, ServerToDisplay, Transport } from '@krawall/shared';

/** Direkter Kanal zu einem Handy (WebRTC). */
interface Peer {
  pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
  /** Wann zuletzt etwas vom Handy über den Kanal kam (ms). */
  lastHeard: number;
  /** Hat das Handy im letzten Herzschlag gemeldet, dass es uns hört? */
  heardBack: boolean;
}

export type RelayStatus = 'connecting' | 'online' | 'offline';


export class RelayClient {
  status: RelayStatus = 'connecting';
  room: string | null = null;
  lanAddresses: string[] = [];
  /** Fehlermeldung des Servers, falls er den Raum verweigert hat. */
  error: string | null = null;
  /** STUN/TURN-Server vom Server (online); leer im Heimnetz. */
  ice: IceServer[] = [];
  /** Fernsicht-Bildschirme im Raum – sie sind keine Handys und gehen an den ViewerHub. */
  readonly viewers = new Set<PlayerId>();
  onViewerJoined: (id: PlayerId) => void = () => {};
  onViewerLeft: (id: PlayerId) => void = () => {};
  onViewerWatch: (id: PlayerId) => void = () => {};
  /** Weiterer Bildschirm (Wobble Fair) meldet sich. */
  onScreen: (id: PlayerId) => void = () => {};
  onViewerSignal: (id: PlayerId, data: RelaySignal['data']) => void = () => {};

  onStatus: () => void = () => {};
  onClientJoined: (id: PlayerId, role: 'player' | 'spectator', reconnected: boolean) => void = () => {};
  onClientLeft: (id: PlayerId, reason: 'disconnect' | 'expired' | 'leave' | 'kicked') => void = () => {};
  onMessage: (from: PlayerId, message: ControllerToDisplay) => void = () => {};

  private ws: WebSocket | null = null;
  private retryMs = 1000;
  private readonly peers = new Map<PlayerId, Peer>();

  /** Golf und Wobble Fair teilen sich den Raum: Beim Wechsel kommen die Handys einfach mit. */
  constructor(private readonly storageKey = 'krawall.host') {
    // Herzschlag an alle Handys mit offenem Kanal: So merken beide Seiten, ob der Kanal noch trägt.
    setInterval(() => {
      for (const peer of this.peers.values()) {
        if (peer.channel?.readyState !== 'open') continue;
        try {
          peer.channel.send(performance.now() - peer.lastHeard < RTC_STALE_MS ? RTC_HEARTBEAT_OK : RTC_HEARTBEAT_DEAF);
        } catch {
          // egal, dann eben über den Server
        }
      }
    }, RTC_HEARTBEAT_MS);
  }

  /** Kanal benutzbar: offen, das Handy meldet sich – und es hört uns auch (beide Richtungen tragen). */
  private usable(peer: Peer | undefined): RTCDataChannel | null {
    const channel = peer?.channel;
    return channel && channel.readyState === 'open' && peer.heardBack && performance.now() - peer.lastHeard < RTC_STALE_MS ? channel : null;
  }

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
        saved = JSON.parse(sessionStorage.getItem(this.storageKey) ?? '{}');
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
        this.ice = Array.isArray(msg.ice) ? msg.ice : [];
        this.error = null;
        this.retryMs = 1000;
        try {
          sessionStorage.setItem(this.storageKey, JSON.stringify({ room: msg.room, hostToken: msg.hostToken }));
        } catch {
          // Speicher gesperrt: Raum geht beim Neuladen verloren, sonst nichts.
        }
        this.setStatus('online');
        break;
      case 'relay.clientJoined':
        if (msg.role === 'viewer') {
          this.viewers.add(msg.id);
          this.onViewerJoined(msg.id);
        } else {
          this.onClientJoined(msg.id, msg.role, msg.reconnected);
        }
        break;
      case 'relay.clientLeft':
        if (this.viewers.has(msg.id)) {
          if (msg.reason !== 'disconnect') this.viewers.delete(msg.id);
          this.onViewerLeft(msg.id);
          break;
        }
        this.closePeer(msg.id);
        this.onClientLeft(msg.id, msg.reason);
        break;
      case 'relay.signal':
        if (typeof msg.from !== 'string') break;
        if (this.viewers.has(msg.from)) this.onViewerSignal(msg.from, msg.data);
        else void this.onSignal(msg.from, msg.data);
        break;
      case 'relay.from':
        if (!msg.m || typeof msg.m !== 'object' || typeof msg.m.t !== 'string') break;
        if (this.viewers.has(msg.from)) {
          if (msg.m.t === 'watch') this.onViewerWatch(msg.from);
          else if (msg.m.t === 'f.screen') this.onScreen(msg.from);
        } else {
          this.onMessage(msg.from, msg.m as ControllerToDisplay);
        }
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
    // Häufige Zustands-Nachrichten an ein einzelnes Handy direkt, wenn der Kanal steht.
    if (RTC_DOWN.has(message.t)) {
      const channel = this.usable(this.peers.get(to));
      if (channel && channel.bufferedAmount < 16_000) {
        try {
          channel.send(JSON.stringify(message));
          return;
        } catch {
          // dann eben über den Server
        }
      }
    }
    this.sendRaw({ t: 'relay.to', to, m: message });
  }

  /** Nachricht an alle Fernsicht-Bildschirme (immer über den Server, sie ist klein). */
  sendViewers(message: DisplayToViewer): void {
    if (this.viewers.size > 0) this.sendRaw({ t: 'relay.to', to: 'viewers', m: message });
  }

  /** WebRTC-Signaling an ein Handy oder einen Fernsicht-Bildschirm. */
  signal(to: PlayerId, data: RelaySignal['data']): void {
    this.sendRaw({ t: 'relay.signal', to, data });
  }

  /** Läuft die Verbindung zu diesem Handy direkt (WebRTC) oder über den Server? */
  transport(id: PlayerId): Transport {
    return this.usable(this.peers.get(id)) ? 'webrtc' : 'ws';
  }

  // ── WebRTC: Das Handy bietet an, das Display nimmt an. ──

  private async onSignal(from: PlayerId, data: RelaySignal['data']): Promise<void> {
    if (!data || typeof data !== 'object' || typeof RTCPeerConnection !== 'function') return;
    if (data.sdp && data.sdp.type === 'offer' && typeof data.sdp.sdp === 'string') {
      // Neues Angebot (Handy neu verbunden): alten Kanal verwerfen.
      this.closePeer(from);
      let pc: RTCPeerConnection;
      try {
        pc = new RTCPeerConnection({ iceServers: this.ice });
      } catch {
        return;
      }
      const peer: Peer = { pc, channel: null, lastHeard: 0, heardBack: false };
      this.peers.set(from, peer);
      pc.onicecandidate = (event) => {
        if (event.candidate && this.peers.get(from) === peer) this.sendRaw({ t: 'relay.signal', to: from, data: { ice: event.candidate.toJSON() } });
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' && this.peers.get(from) === peer) this.closePeer(from);
      };
      pc.ondatachannel = (event) => {
        const channel = event.channel;
        peer.channel = channel;
        channel.onmessage = (e) => {
          if (typeof e.data !== 'string' || this.peers.get(from) !== peer) return;
          peer.lastHeard = performance.now();
          if (e.data === RTC_HEARTBEAT_OK || e.data === RTC_HEARTBEAT_DEAF) {
            peer.heardBack = e.data === RTC_HEARTBEAT_OK;
            return;
          }
          try {
            const msg = JSON.parse(e.data) as ControllerToDisplay;
            // Über den Kanal nimmt das Display nur, was dafür vorgesehen ist.
            if (msg && typeof msg === 'object' && typeof msg.t === 'string' && RTC_UP.has(msg.t)) this.onMessage(from, msg);
          } catch {
            // kaputtes Paket
          }
        };
      };
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp.sdp });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (this.peers.get(from) === peer && pc.localDescription) {
          this.sendRaw({ t: 'relay.signal', to: from, data: { sdp: { type: 'answer', sdp: pc.localDescription.sdp } } });
        }
      } catch {
        this.closePeer(from);
      }
    } else if (data.ice && typeof data.ice === 'object') {
      try {
        await this.peers.get(from)?.pc.addIceCandidate(data.ice as RTCIceCandidateInit);
      } catch {
        // Kandidat zu einer älteren Verbindung
      }
    }
  }

  private closePeer(id: PlayerId): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    peer.channel?.close();
    peer.pc.close();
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
