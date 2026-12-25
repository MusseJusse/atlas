import { lazyModule } from '../lazy';

export const barPlotModule = lazyModule(() => import('./BarPlot'));
export const rankingModule = lazyModule(() => import('./Ranking'));
export const inspectorModule = lazyModule(() => import('./InspectorOverlay'));
