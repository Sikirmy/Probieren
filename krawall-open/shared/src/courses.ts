// Register aller Kurse und Löcher. Neue Löcher: JSON-Datei anlegen, hier importieren, im Kurs eintragen.

import waldKurs from '../data/courses/wald/kurs.json';
import wald01 from '../data/courses/wald/loch-01.json';
import wald02 from '../data/courses/wald/loch-02.json';
import wald03 from '../data/courses/wald/loch-03.json';
import wuesteKurs from '../data/courses/wueste/kurs.json';
import wueste01 from '../data/courses/wueste/loch-01.json';
import wueste02 from '../data/courses/wueste/loch-02.json';
import wueste03 from '../data/courses/wueste/loch-03.json';
import schneeKurs from '../data/courses/schnee/kurs.json';
import schnee01 from '../data/courses/schnee/loch-01.json';
import schnee02 from '../data/courses/schnee/loch-02.json';
import schnee03 from '../data/courses/schnee/loch-03.json';
import type { CourseDef, HoleDef } from './models';

const holeList = [wald01, wald02, wald03, wueste01, wueste02, wueste03, schnee01, schnee02, schnee03] as unknown as HoleDef[];
const courseList = [waldKurs, wuesteKurs, schneeKurs] as unknown as CourseDef[];

export const HOLES: ReadonlyMap<string, HoleDef> = new Map(holeList.map((hole) => [hole.id, hole]));
export const COURSES: ReadonlyMap<string, CourseDef> = new Map(courseList.map((course) => [course.id, course]));

export function getHole(id: string): HoleDef {
  const hole = HOLES.get(id);
  if (!hole) throw new Error(`Unbekanntes Loch: ${id}`);
  return hole;
}

export function getCourse(id: string): CourseDef {
  const course = COURSES.get(id);
  if (!course) throw new Error(`Unbekannter Kurs: ${id}`);
  return course;
}

/** Kurswahl "Zufällige Welten": Löcher aus allen Kursen, jedes Match neu gemischt. */
export const TOUR_ID = 'tour';

const BIOME_LABELS: Record<CourseDef['biome'], { icon: string; name: string }> = {
  wald: { icon: '🌲', name: 'Wald' },
  strand: { icon: '🏖️', name: 'Strand' },
  wueste: { icon: '🌵', name: 'Wüste' },
  schnee: { icon: '❄️', name: 'Schnee' },
  stadt: { icon: '🏙️', name: 'Stadt' },
};

export interface CourseChoice {
  id: string;
  name: string;
  icon: string;
  short: string;
}

/** Was der VIP in der Lobby wählen kann: jeder Kurs, dazu die Tour. */
export const COURSE_CHOICES: readonly CourseChoice[] = [
  ...courseList.map((course) => ({
    id: course.id,
    name: course.name,
    icon: BIOME_LABELS[course.biome].icon,
    short: `${BIOME_LABELS[course.biome].name} · ${course.holes.length} Löcher`,
  })),
  { id: TOUR_ID, name: 'Zufällige Welten', icon: '🎲', short: 'Jedes Match neu gemischt' },
];

export function isCourseChoice(id: unknown): id is string {
  return typeof id === 'string' && COURSE_CHOICES.some((c) => c.id === id);
}

export function courseChoiceName(id: string): string {
  return COURSE_CHOICES.find((c) => c.id === id)?.name ?? getCourse(id).name;
}

/**
 * Löcher einer Kurswahl in Spielreihenfolge. "Zufällige Welten" mischt bei jedem Match neu: Jede Runde nimmt aus
 * jedem Kurs ein zufälliges, noch nicht gespieltes Loch, die Kurse in zufälliger Reihenfolge – und nie zweimal
 * hintereinander dieselbe Welt.
 */
export function courseHoleIds(id: string, random: () => number = Math.random): string[] {
  if (id !== TOUR_ID) return [...getCourse(id).holes];
  const shuffle = <T>(list: T[]): T[] => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const pools = new Map(courseList.map((c) => [c.id, shuffle([...c.holes])]));
  const order: string[] = [];
  let last = '';
  while ([...pools.values()].some((pool) => pool.length > 0)) {
    const round = shuffle(courseList.filter((c) => (pools.get(c.id)?.length ?? 0) > 0).map((c) => c.id));
    // Keine Welt zweimal hintereinander (über die Rundengrenze hinweg).
    if (round.length > 1 && round[0] === last) round.push(round.shift() as string);
    for (const courseId of round) order.push((pools.get(courseId) as string[]).pop() as string);
    last = round[round.length - 1];
  }
  return order;
}

/** Der Kurs, zu dem ein Loch gehört. */
export function courseOfHole(holeId: string): CourseDef | undefined {
  return courseList.find((course) => course.holes.includes(holeId));
}
