// STUN/TURN für WebRTC im Internet. Im Heimnetz braucht es nichts (die Liste bleibt leer): Display und
// Handys finden sich direkt. Online hilft ein eigener TURN-Server (coturn im docker-compose), wenn zwei
// Heim-Router keine direkte Verbindung zulassen – dann läuft das Bild der Fernsicht über den Server.
//
// Zugangsdaten nach dem üblichen "TURN REST"-Verfahren: Benutzername = Ablaufzeit, Passwort = HMAC-SHA1
// mit dem gemeinsamen Geheimnis (TURN_SECRET). coturn prüft das mit --use-auth-secret selbst.

import { createHmac } from 'node:crypto';
import type { IceServer } from '@krawall/shared';

/** So lange gilt ein TURN-Zugang (s). Ein Abend reicht; beim nächsten Beitritt gibt es einen neuen. */
export const TURN_TTL_S = 12 * 3600;

export interface IceEnv {
  /** Gemeinsames Geheimnis mit coturn. Ohne: kein TURN. */
  TURN_SECRET?: string;
  /** Rechnername des TURN-Servers; sonst der aus PUBLIC_URL. */
  TURN_HOST?: string;
  TURN_PORT?: string;
  PUBLIC_URL?: string;
}

export function iceServersFromEnv(env: IceEnv, nowMs = Date.now()): IceServer[] {
  let host = env.TURN_HOST?.trim() ?? '';
  if (!host && env.PUBLIC_URL) {
    try {
      host = new URL(env.PUBLIC_URL).hostname;
    } catch {
      host = '';
    }
  }
  const secret = env.TURN_SECRET?.trim() ?? '';
  if (!host || !secret) return [];
  const port = Number(env.TURN_PORT) || 3478;
  const username = `${Math.floor(nowMs / 1000) + TURN_TTL_S}:krawall`;
  const credential = createHmac('sha1', secret).update(username).digest('base64');
  return [
    { urls: `stun:${host}:${port}` },
    { urls: [`turn:${host}:${port}?transport=udp`, `turn:${host}:${port}?transport=tcp`], username, credential },
  ];
}
