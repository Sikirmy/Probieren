import itemsJson from '../data/items.json';
import type { ItemCategory, ItemDef, ItemTier, ItemUse } from './models';

/** Alle Items aus data/items.json. Wirkungen sind über `params` einstellbar. */
export const ITEMS: readonly ItemDef[] = itemsJson as unknown as ItemDef[];

export const ITEMS_BY_ID: ReadonlyMap<string, ItemDef> = new Map(ITEMS.map((item) => [item.id, item]));

export function getItem(id: string): ItemDef {
  const item = ITEMS_BY_ID.get(id);
  if (!item) throw new Error(`Unbekanntes Item: ${id}`);
  return item;
}

/** Farbe und Name je Kategorie – überall gleich: Handy, Kachel, Vorschau im 3D-Bild. */
export const ITEM_CATEGORIES: Record<ItemCategory, { label: string; hex: string; color: number }> = {
  angriff: { label: 'Angriff', hex: '#ff5a5f', color: 0xff5a5f },
  schutz: { label: 'Schutz', hex: '#4cc9f0', color: 0x4cc9f0 },
  bewegung: { label: 'Bewegung', hex: '#7bd34f', color: 0x7bd34f },
  schlag: { label: 'Golf', hex: '#ffd53b', color: 0xffd53b },
};

/** Kurzer Bedienhinweis je Einsatzart. */
export const ITEM_USE_HINTS: Record<ItemUse, string> = {
  self: 'Wirkt sofort auf dich',
  aim: 'Zielt in Blickrichtung',
  auto: 'Sucht sich das Ziel selbst',
  area: 'Zielkreis – beim Zielen ↕ ziehen = Entfernung',
  place: 'Wird vor dir abgelegt',
  scope: 'Halten = Zielfernrohr, loslassen = Schuss',
};

export const ITEM_TIER_LABELS: Record<ItemTier, string> = {
  common: 'häufig',
  rare: 'selten',
  epic: 'episch',
};
