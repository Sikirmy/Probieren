/**
 * Adresse des Servers, wie sie Handys und andere Bildschirme erreichen. Läuft das Display unter "localhost",
 * wird die Adresse des Rechners im lokalen Netz eingesetzt – "localhost" wäre auf dem Handy das Handy selbst.
 */
export function publicOrigin(lanAddresses: string[]): string {
  const { protocol, hostname, port } = location;
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  const host = local && lanAddresses.length > 0 ? lanAddresses[0] : hostname;
  return `${protocol}//${host}${port ? `:${port}` : ''}`;
}
