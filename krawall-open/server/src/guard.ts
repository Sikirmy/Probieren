// Schutz im offenen Internet: Pro Adresse nur eine begrenzte Zahl offener Verbindungen und falscher
// Raum-Codes. Ein Raum-Code hat 4 Buchstaben; ohne Bremse könnte ein Fremder sie einfach durchprobieren.
// Eine ganze Runde hinter einem Heim-Router teilt sich eine Adresse – die Grenzen sind deshalb grosszügig.

export interface GuardOptions {
  /** Offene WebSocket-Verbindungen pro Adresse. */
  maxConnections?: number;
  /** Falsche Raum-Codes pro Adresse innerhalb von `windowMs`. */
  maxMisses?: number;
  windowMs?: number;
  /** Uhr (Tests). */
  now?: () => number;
}

export class Guard {
  readonly maxConnections: number;
  readonly maxMisses: number;
  readonly windowMs: number;
  private readonly now: () => number;
  private readonly open = new Map<string, number>();
  private readonly misses = new Map<string, number[]>();

  constructor(options: GuardOptions = {}) {
    this.maxConnections = options.maxConnections ?? 40;
    this.maxMisses = options.maxMisses ?? 20;
    this.windowMs = options.windowMs ?? 10 * 60_000;
    this.now = options.now ?? Date.now;
  }

  /** Neue Verbindung anmelden. false = schon zu viele offen, die Verbindung wird abgewiesen. */
  acquire(ip: string): boolean {
    const count = this.open.get(ip) ?? 0;
    if (count >= this.maxConnections) return false;
    this.open.set(ip, count + 1);
    return true;
  }

  /** Verbindung beendet. */
  release(ip: string): void {
    const count = (this.open.get(ip) ?? 0) - 1;
    if (count > 0) this.open.set(ip, count);
    else this.open.delete(ip);
  }

  /** Darf diese Adresse noch einen Raum-Code probieren? */
  mayJoin(ip: string): boolean {
    return this.recentMisses(ip).length < this.maxMisses;
  }

  /** Ein Raum-Code von dieser Adresse war falsch. */
  miss(ip: string): void {
    const list = this.recentMisses(ip);
    list.push(this.now());
    this.misses.set(ip, list);
  }

  /** Alte Einträge wegräumen (läuft gelegentlich, damit die Tabelle nicht wächst). */
  sweep(): void {
    for (const ip of [...this.misses.keys()]) this.recentMisses(ip);
  }

  private recentMisses(ip: string): number[] {
    const list = this.misses.get(ip);
    if (!list) return [];
    const since = this.now() - this.windowMs;
    while (list.length > 0 && list[0] <= since) list.shift();
    if (list.length === 0) this.misses.delete(ip);
    return list;
  }
}

/**
 * Adresse des Gegenübers. Hinter einem eigenen Vorschalt-Server (TRUST_PROXY=1, z. B. Caddy im
 * docker-compose) zählt der letzte Eintrag von X-Forwarded-For – den hat unser Proxy angehängt,
 * frühere Einträge könnte der Absender selbst erfunden haben.
 */
export function clientAddress(remote: string | undefined, forwarded: string | string[] | undefined, trustProxy: boolean): string {
  if (trustProxy && forwarded) {
    const header = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
    const parts = header.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return remote ?? 'unbekannt';
}
