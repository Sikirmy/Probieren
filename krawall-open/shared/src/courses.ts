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

/** Kurswahl "Tour": alle Kurse abwechselnd. */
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
  { id: TOUR_ID, name: 'Grosse Tour', icon: '🗺️', short: 'Alle Kurse im Wechsel' },
];

export function isCourseChoice(id: unknown): id is string {
  return typeof id === 'string' && COURSE_CHOICES.some((c) => c.id === id);
}

export function courseChoiceName(id: string): string {
  return COURSE_CHOICES.find((c) => c.id === id)?.name ?? getCourse(id).name;
}

/**
 * Löcher einer Kurswahl in Spielreihenfolge. Die Tour nimmt reihum je ein Loch aus jedem Kurs – schon bei
 * drei Löchern kommt so jede Landschaft dran.
 */
export function courseHoleIds(id: string): string[] {
  if (id !== TOUR_ID) return [...getCourse(id).holes];
  const order: string[] = [];
  const longest = Math.max(...courseList.map((c) => c.holes.length));
  for (let i = 0; i < longest; i++) {
    for (const course of courseList) if (i < course.holes.length) order.push(course.holes[i]);
  }
  return order;
}

/** Der Kurs, zu dem ein Loch gehört. */
export function courseOfHole(holeId: string): CourseDef | undefined {
  return courseList.find((course) => course.holes.includes(holeId));
}
