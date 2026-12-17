// WebRTC-Upgrade auf der Handy-Seite: bietet dem Display einen DataChannel an. Gelingt der Aufbau, laufen die
// häufigen Nachrichten (Eingabe, Pong; zurück: Spieler-Zustand, Ping) direkt durchs WLAN statt über den Server.
// Scheitert er, merkt niemand etwas – dann bleibt es beim WebSocket.

import { RTC_CHANNEL, RTC_CHANNEL_OPTIONS, RTC_HEARTBEAT_DEAF, RTC_HEARTBEAT_MS, RTC_HEARTBEAT_OK, RTC_STALE_MS, RTC_TIMEOUT_MS } from '@krawall/shared';
import type { DisplayToController, IceServer, RelaySignal } from '@krawall/shared';

export class PeerLink {
  onMessage: (message: DisplayToController) => void = () => {};
  onChange: () => void = () => {};
  /** STUN/TURN vom Server (online); leer im Heimnetz – dort finden sich Handy und Display direkt. */
  iceServers: IceServer[] = [];

  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private timer = 0;
  private heartbeat = 0;
  /** Wann zuletzt etwas über den Kanal kam (ms). */
  private lastHeard = 0;
  /** Hat das Display im letzten Herzschlag gemeldet, dass es uns hört? */
  private heardBack = false;
  private wasUsable = false;
  /** Seit wann der offene Kanal nicht trägt (ms) oder 0. */
  private brokenSince = 0;

  constructor(private readonly signal: (data: RelaySignal['data']) => void) {}

  /** Mit localStorage "krawall.rtc" = "off" bleibt es beim WebSocket (Fehlersuche). */
  static get supported(): boolean {
    let off = false;
    try {
      off = localStorage.getItem('krawall.rtc') === 'off';
    } catch {
      // kein Speicher: WebRTC versuchen
    }
    return typeof RTCPeerConnection === 'function' && !off;
  }

  /**
   * Kanal benutzbar: offen UND die Gegenseite hat sich zuletzt gemeldet. Ein Kanal kann "offen" aussehen,
   * während keine Pakete mehr durchkommen (WLAN-Wechsel, Funkloch) – dann lieber den WebSocket nehmen.
   */
  get open(): boolean {
    return this.channel?.readyState === 'open' && this.hearing && this.heardBack;
  }

  private get hearing(): boolean {
    return performance.now() - this.lastHeard < RTC_STALE_MS;
  }

  /** Alle RTC_HEARTBEAT_MS: Herzschlag senden, Zustand prüfen, festgefahrene Verbindung neu aufbauen. */
  private beat(): void {
    const channel = this.channel;
    if (channel?.readyState === 'open') {
      try {
        channel.send(this.hearing ? RTC_HEARTBEAT_OK : RTC_HEARTBEAT_DEAF);
      } catch {
        // gleich danach als nicht benutzbar erkannt
      }
      // Trägt eine Richtung schon länger nicht: neu aufbauen (der WebSocket übernimmt so lange).
      const now = performance.now();
      if (this.open) this.brokenSince = 0;
      else if (this.brokenSince === 0) this.brokenSince = now;
      else if (now - this.brokenSince > RTC_STALE_MS * 4) {
        void this.start();
        return;
      }
    }
    const usable = this.open;
    if (usable !== this.wasUsable) {
      this.wasUsable = usable;
      this.onChange();
    }
  }

  /** Neu aufbauen (nach dem Beitritt, nach Reconnect, wenn das Display neu geladen wurde). */
  async start(): Promise<void> {
    this.close();
    if (!PeerLink.supported) return;
    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: this.iceServers });
    } catch {
      return;
    }
    this.pc = pc;
    const channel = pc.createDataChannel(RTC_CHANNEL, RTC_CHANNEL_OPTIONS);
    this.channel = channel;
    channel.onopen = () => {
      window.clearTimeout(this.timer);
      this.lastHeard = performance.now();
      this.heardBack = false;
      this.brokenSince = 0;
      this.heartbeat = window.setInterval(() => this.beat(), RTC_HEARTBEAT_MS);
      this.beat();
    };
    channel.onclose = () => {
      if (this.channel === channel) this.onChange();
    };
    channel.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      this.lastHeard = performance.now();
      if (event.data === RTC_HEARTBEAT_OK || event.data === RTC_HEARTBEAT_DEAF) {
        this.heardBack = event.data === RTC_HEARTBEAT_OK;
        return;
      }
      try {
        const msg = JSON.parse(event.data) as DisplayToController;
        if (msg && typeof msg === 'object' && typeof msg.t === 'string') this.onMessage(msg);
      } catch {
        // kaputtes Paket: ignorieren
      }
    };
    pc.onicecandidate = (event) => {
      if (event.candidate && this.pc === pc) this.signal({ ice: event.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && this.pc === pc) this.close();
    };
    // Zu lange gebraucht: aufgeben, der WebSocket reicht.
    this.timer = window.setTimeout(() => {
      if (this.pc === pc && !this.open) this.close();
    }, RTC_TIMEOUT_MS);
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (this.pc === pc && pc.localDescription) {
        this.signal({ sdp: { type: 'offer', sdp: pc.localDescription.sdp } });
      }
    } catch {
      this.close();
    }
  }

  /** Antwort und Kandidaten des Displays. */
  async handle(data: RelaySignal['data']): Promise<void> {
    const pc = this.pc;
    if (!pc || !data || typeof data !== 'object') return;
    try {
      if (data.sdp && data.sdp.type === 'answer' && typeof data.sdp.sdp === 'string') {
        await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp.sdp });
      } else if (data.ice && typeof data.ice === 'object') {
        await pc.addIceCandidate(data.ice as RTCIceCandidateInit);
      }
    } catch {
      // unpassende Antwort (z. B. zu einem älteren Angebot): ignorieren
    }
  }

  /** Über den Kanal senden; false = nicht offen (dann nimmt der Aufrufer den WebSocket). */
  send(text: string): boolean {
    const channel = this.channel;
    if (!channel || !this.open) return false;
    // Staut sich etwas (schwaches WLAN), lieber über den WebSocket – der Kanal würde nur veraltete Daten liefern.
    if (channel.bufferedAmount > 16_000) return false;
    try {
      channel.send(text);
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    window.clearTimeout(this.timer);
    window.clearInterval(this.heartbeat);
    const wasOpen = this.wasUsable;
    this.wasUsable = false;
    const channel = this.channel;
    const pc = this.pc;
    this.channel = null;
    this.pc = null;
    channel?.close();
    pc?.close();
    if (wasOpen) this.onChange();
  }
}
