// Fernsicht: Das Display schickt sein Bild (Canvas) samt Ton als WebRTC-Video an Bildschirme zu Hause.
// Pro Zuschauer eine eigene Verbindung; das Display bietet an, der Zuschauer nimmt an. Signaling läuft über
// den Relay-Server. Online helfen STUN/TURN (vom Server), im Heimnetz geht es direkt.
//
// Nicht im Video sind die HTML-Anzeigen (Punkte, Items, Uhr). Dafür bekommt der Zuschauer jede Sekunde eine
// kleine `view`-Nachricht mit Phase, Uhr, Spielern und Kachel-Aufteilung – damit zoomt er auf "seine" Kachel.

import type { PlayerId, RelaySignal } from '@krawall/shared';
import type { RelayClient } from './RelayClient';

/** Höchstens so viele Bilder pro Sekunde und Bit/s pro Zuschauer (Upload beim Gastgeber). */
const FPS = 30;
const MAX_BITRATE = 3_500_000;
/** Breiter als das wird das Video nicht – ein 4K-Fernseher würde sonst den Upload sprengen. */
const MAX_WIDTH = 1920;

interface Viewer {
  pc: RTCPeerConnection;
  /** ICE-Kandidaten, die vor der Antwort ankamen. */
  pending: RTCIceCandidateInit[];
}

export class ViewerHub {
  private readonly viewers = new Map<PlayerId, Viewer>();
  private stream: MediaStream | null = null;

  constructor(
    private readonly relay: RelayClient,
    private readonly canvas: HTMLCanvasElement,
    private readonly audioTrack: () => MediaStreamTrack | null,
  ) {
    relay.onViewerJoined = () => {};
    relay.onViewerWatch = (id) => void this.offer(id);
    relay.onViewerSignal = (id, data) => void this.onSignal(id, data);
    relay.onViewerLeft = (id) => this.close(id);
  }

  /** Wie viele Bildschirme gerade zuschauen (Debug-Overlay, Tests). */
  get count(): number {
    let open = 0;
    for (const viewer of this.viewers.values()) if (viewer.pc.connectionState === 'connected') open++;
    return open;
  }

  /** Verbindungszustände je Zuschauer (Tests, Debug). */
  states(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [id, viewer] of this.viewers) out[id] = viewer.pc.connectionState;
    return out;
  }

  private media(): MediaStream | null {
    if (this.stream) return this.stream;
    if (typeof this.canvas.captureStream !== 'function') return null;
    const stream = this.canvas.captureStream(FPS);
    for (const track of stream.getVideoTracks()) {
      // Ausgewogen: Der Zuschauer zoomt auf eine Kachel – zu kleine Auflösung wäre dort nur Brei.
      track.contentHint = 'motion';
    }
    const audio = this.audioTrack();
    if (audio) stream.addTrack(audio);
    this.stream = stream;
    return stream;
  }

  /** Neue Verbindung zu einem Zuschauer aufbauen (nach seinem "watch"). */
  private async offer(id: PlayerId): Promise<void> {
    this.close(id);
    const stream = this.media();
    if (!stream || typeof RTCPeerConnection !== 'function') return;
    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: this.relay.ice });
    } catch {
      return;
    }
    const viewer: Viewer = { pc, pending: [] };
    this.viewers.set(id, viewer);
    const scale = Math.max(1, this.canvas.width / MAX_WIDTH);
    for (const track of stream.getTracks()) {
      const video = track.kind === 'video';
      const transceiver = pc.addTransceiver(track, {
        direction: 'sendonly',
        streams: [stream],
        sendEncodings: video ? [{ maxBitrate: MAX_BITRATE, maxFramerate: FPS, scaleResolutionDownBy: scale }] : undefined,
      });
      if (video) void this.balance(transceiver.sender);
    }
    pc.onicecandidate = (event) => {
      if (event.candidate && this.viewers.get(id) === viewer) this.relay.signal(id, { ice: event.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && this.viewers.get(id) === viewer) this.close(id);
    };
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (this.viewers.get(id) === viewer && pc.localDescription) {
        this.relay.signal(id, { sdp: { type: 'offer', sdp: pc.localDescription.sdp } });
      }
    } catch {
      this.close(id);
    }
  }

  /** Bei knapper Leitung oder Rechenleistung Bildrate und Auflösung gemeinsam senken, nicht nur die Auflösung. */
  private async balance(sender: RTCRtpSender): Promise<void> {
    try {
      const params = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: string };
      params.degradationPreference = 'balanced';
      await sender.setParameters(params);
    } catch {
      // ältere Browser: Standard behalten
    }
  }

  private async onSignal(id: PlayerId, data: RelaySignal['data']): Promise<void> {
    const viewer = this.viewers.get(id);
    if (!viewer || !data || typeof data !== 'object') return;
    try {
      if (data.sdp && data.sdp.type === 'answer' && typeof data.sdp.sdp === 'string') {
        await viewer.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp.sdp });
        for (const candidate of viewer.pending.splice(0)) await viewer.pc.addIceCandidate(candidate);
      } else if (data.ice && typeof data.ice === 'object') {
        const candidate = data.ice as RTCIceCandidateInit;
        if (viewer.pc.remoteDescription) await viewer.pc.addIceCandidate(candidate);
        else viewer.pending.push(candidate);
      }
    } catch {
      // veraltetes Signal einer früheren Verbindung
    }
  }

  close(id: PlayerId): void {
    const viewer = this.viewers.get(id);
    if (!viewer) return;
    this.viewers.delete(id);
    viewer.pc.close();
  }
}
