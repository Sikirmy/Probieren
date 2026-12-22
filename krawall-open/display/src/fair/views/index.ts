import type { MiniId } from '@krawall/shared';
import { AngelnView } from './AngelnView';
import { DuellView } from './DuellView';
import { KellnerView } from './KellnerView';
import { KritzelView } from './KritzelView';
import { RennenView } from './RennenView';
import { SumoView } from './SumoView';
import { TennisView } from './TennisView';
import { TomatenView } from './TomatenView';
import { TresorView } from './TresorView';
import type { View, ViewInit } from './View';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const VIEWS: Record<MiniId, new (init: ViewInit) => View<any>> = {
  sumo: SumoView, tennis: TennisView, tomaten: TomatenView, rennen: RennenView, duell: DuellView, kellner: KellnerView,
  kritzel: KritzelView, angeln: AngelnView, tresor: TresorView,
};
