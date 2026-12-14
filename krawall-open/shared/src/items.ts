import itemsJson from '../data/items.json';
import type { ItemDef } from './models';

/** Alle Items aus data/items.json. Wirkungen sind über `params` einstellbar. */
export const ITEMS: readonly ItemDef[] = itemsJson as unknown as ItemDef[];

export const ITEMS_BY_ID: ReadonlyMap<string, ItemDef> = new Map(ITEMS.map((item) => [item.id, item]));

export function getItem(id: string): ItemDef {
  const item = ITEMS_BY_ID.get(id);
  if (!item) throw new Error(`Unbekanntes Item: ${id}`);
  return item;
}
