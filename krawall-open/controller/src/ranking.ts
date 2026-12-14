// Rangliste auf dem Handy: für Zuschauer und für Spieler, die schon eingelocht haben.

import { PLAYER_COLORS, TEAMS } from '@krawall/shared';
import type { RankingRow, TeamRow } from '@krawall/shared';

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Baut die Liste neu auf. Namen kommen von anderen Handys: nur als Text einsetzen. */
export function renderRanking(container: HTMLElement, rows: readonly RankingRow[], myId: string | null, teams?: readonly TeamRow[]): void {
  container.textContent = '';
  // Modus Teams: Punktestand der Teams als Kopfzeile.
  const head = container.previousElementSibling?.classList.contains('team-score') ? (container.previousElementSibling as HTMLElement) : null;
  if (teams && teams.length > 0) {
    const bar = head ?? document.createElement('div');
    bar.className = 'team-score';
    bar.textContent = '';
    for (const t of teams) {
      const chip = document.createElement('span');
      chip.style.setProperty('--team', TEAMS[t.team].hex);
      chip.textContent = `${TEAMS[t.team].name} ${t.score}`;
      bar.appendChild(chip);
    }
    if (!head) container.before(bar);
  } else {
    head?.remove();
  }
  // Ab fünf Spielern zweispaltig, damit die Liste auch auf kleinen Handys im Querformat ganz sichtbar ist.
  container.classList.toggle('two', rows.length > 4);
  container.style.setProperty('--rows', String(Math.ceil(rows.length / 2)));
  rows.forEach((row, i) => {
    const line = document.createElement('div');
    line.className = 'rank-row';
    line.classList.toggle('me', row.id === myId);
    line.classList.toggle('holed', row.holed);
    line.style.setProperty('--c', PLAYER_COLORS[row.color]?.hex ?? '#fff');
    if (row.team !== null && row.team !== undefined) line.style.setProperty('--team', TEAMS[row.team].hex);
    const place = document.createElement('span');
    place.className = 'rank-place';
    place.textContent = `${i + 1}.`;
    const dot = document.createElement('i');
    dot.className = 'rank-dot';
    const name = document.createElement('span');
    name.className = 'rank-name';
    name.textContent = row.name;
    const info = document.createElement('span');
    info.className = 'rank-info';
    const status = row.holed ? `⛳ ${formatTime(row.time ?? 0)}` : `${row.dist.toFixed(0)} m`;
    info.textContent = `${row.score} P · ${status}`;
    line.append(place, dot, name, info);
    container.appendChild(line);
  });
}
