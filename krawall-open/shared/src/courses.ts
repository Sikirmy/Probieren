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
