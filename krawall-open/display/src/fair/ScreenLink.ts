// Verbindung eines weiteren Bildschirms (Freunde zu Hause): bekommt 20-mal pro Sekunde den Stand des
// Hauptbildschirms und spielt ihn mit kleinem Versatz weich ab.

import { PROTOCOL_VERSION, WS_PATH } from '@krawall/shared';
import type { FairFx, FairSnap, FairState } from '@krawall/shared';
import { blend } from './blend';

const KEY = 'wobble.screen';
/** So weit (s) läuft das Bild hinterher, damit zwischen zwei Ständen immer etwas zum Mischen da ist. */
const DELAY = 0.11;

export class ScreenLink {
  id: string | null = null;
  /** Meldung für den Bildschirm, leer = alles gut. */
  status = 'Verbinde …';
  /** Raum zu oder Code falsch: zurück zur Eingabe. */
  onEnded: (text: string) => void = () => {};
  private ws: WebSocket | null = null;
  private readonly buffer: FairSnap[] = [];
  private offset = Infinity;
  private played = -1;
  private stopped = false;

  constructor(readonly room: string) {
    this.open();
  }

  private open(): void {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`);
    this.ws = ws;
    ws.onopen = () => {
      let token: string | undefined;
      try {
        const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as { room?: string; token?: string };
        if (saved.room === this.room) token = saved.token;
      } catch {
        token = undefined;
      }
      ws.send(JSON.stringify({ t: 'relay.join', v: PROTOCOL_VERSION, room: this.room, role: 'viewer', token }));
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      try {
        this.handle(JSON.parse(e.data));
      } catch {
        // kaputtes Paket
      }
    };
    ws.onclose = () => {
      if (this.stopped || this.ws !== ws) return;
      this.status = 'Verbindung unterbrochen – verbinde neu …';
      setTimeout(() => this.open(), 1200);
    };
  }

  private handle(m: { t: string; [k: string]: unknown }): void {
    if (m.t === 'relay.joined') {
      this.id = m.id as string;
      this.status = 'Warte auf den Hauptbildschirm …';
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ room: m.room, token: m.token }));
      } catch {
        // dann eben ohne Wiederkehr nach dem Neuladen
      }
      this.hello();
    } else if (m.t === 'relay.host') {
      if (m.connected) this.hello();
      else this.status = 'Der Hauptbildschirm ist gerade weg – es geht weiter, sobald er zurück ist.';
    } else if (m.t === 'relay.error' || m.t === 'relay.closed') {
      this.stopped = true;
      this.ws?.close();
      this.onEnded((m.message as string) ?? 'Der Raum wurde geschlossen.');
    } else if (m.t === 'f.snap') {
      const snap = m as unknown as FairSnap;
      // Läuft die Uhr rückwärts, wurde der Hauptbildschirm neu geladen.
      if (this.buffer.length > 0 && snap.at < this.buffer[this.buffer.length - 1].at - 1) {
        this.buffer.length = 0;
        this.offset = Infinity;
        this.played = -1;
      }
      this.status = '';
      this.buffer.push(snap);
      if (this.buffer.length > 60) this.buffer.shift();
      // Kürzeste gemessene Laufzeit zählt; langsam nachgeben, falls die Leitung länger wird.
      this.offset = Math.min(this.offset + 0.002, performance.now() / 1000 - snap.at);
    }
  }

  private hello(): void {
    this.ws?.send(JSON.stringify({ t: 'f.screen' }));
  }

  /** Stand für jetzt, dazu alle Ereignisse seit dem letzten Aufruf. */
  sample(): { state: FairState; fx: FairFx[] } | null {
    const list = this.buffer;
    if (list.length === 0) return null;
    const now = performance.now() / 1000 - this.offset - DELAY;
    let i = list.length - 1;
    while (i > 0 && list[i].at > now) i--;
    const a = list[i];
    const b = list[i + 1];
    const fx: FairFx[] = [];
    for (const q of list) if (q.at > this.played && q.at <= Math.max(now, list[0].at)) fx.push(...q.fx);
    this.played = Math.max(this.played, Math.min(now, list[list.length - 1].at));
    if (!b || now <= a.at || a.s.game !== b.s.game || a.s.round !== b.s.round) return { state: a.s, fx };
    const t = (now - a.at) / (b.at - a.at);
    return { state: { ...a.s, left: b.s.left, g: blend(a.s.g, b.s.g, t) }, fx };
  }
}

/** Zahlen kürzen: Millimeter reichen, und die Nachricht wird halb so lang. */
export function compact(v: unknown): unknown {
  if (typeof v === 'number') return Math.round(v * 1000) / 1000;
  if (Array.isArray(v)) return v.map(compact);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, q] of Object.entries(v)) out[k] = compact(q);
    return out;
  }
  return v;
}
