import type { MiniId } from '@krawall/shared';
import { DuellView } from './DuellView';
import { KellnerView } from './KellnerView';
import { RennenView } from './RennenView';
import { SumoView } from './SumoView';
import { TennisView } from './TennisView';
import { TomatenView } from './TomatenView';
import type { View, ViewInit } from './View';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const VIEWS: Record<MiniId, new (init: ViewInit) => View<any>> = {
  sumo: SumoView, tennis: TennisView, tomaten: TomatenView, rennen: RennenView, duell: DuellView, kellner: KellnerView,
};
