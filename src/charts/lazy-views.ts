type BarPlotModule = typeof import('./BarPlot');
type RankingModule = typeof import('./Ranking');
type InspectorModule = typeof import('./InspectorOverlay');
type LegendModule = typeof import('./ScatterLegend');

let barPlotMod: BarPlotModule | null = null;
let barPlotPromise: Promise<BarPlotModule> | null = null;

let rankingMod: RankingModule | null = null;
let rankingPromise: Promise<RankingModule> | null = null;

let inspectorMod: InspectorModule | null = null;
let inspectorPromise: Promise<InspectorModule> | null = null;

let legendMod: LegendModule | null = null;
let legendPromise: Promise<LegendModule> | null = null;

export function getLoadedLegend() {
  return legendMod;
}

export function loadLegend() {
  if (legendMod) return Promise.resolve(legendMod);
  if (!legendPromise) {
    legendPromise = import('./ScatterLegend').then(
      (mod) => {
        legendMod = mod;
        return mod;
      },
      (error) => {
        legendPromise = null;
        throw error;
      },
    );
  }
  return legendPromise;
}

export function getLoadedBarPlot() {
  return barPlotMod;
}

export function loadBarPlot() {
  if (barPlotMod) return Promise.resolve(barPlotMod);
  if (!barPlotPromise) {
    barPlotPromise = import('./BarPlot').then(
      (mod) => {
        barPlotMod = mod;
        return mod;
      },
      (error) => {
        barPlotPromise = null;
        throw error;
      },
    );
  }
  return barPlotPromise;
}

export function getLoadedRanking() {
  return rankingMod;
}

export function loadRanking() {
  if (rankingMod) return Promise.resolve(rankingMod);
  if (!rankingPromise) {
    rankingPromise = import('./Ranking').then(
      (mod) => {
        rankingMod = mod;
        return mod;
      },
      (error) => {
        rankingPromise = null;
        throw error;
      },
    );
  }
  return rankingPromise;
}

export function getLoadedInspector() {
  return inspectorMod;
}

export function loadInspector() {
  if (inspectorMod) return Promise.resolve(inspectorMod);
  if (!inspectorPromise) {
    inspectorPromise = import('./InspectorOverlay').then(
      (mod) => {
        inspectorMod = mod;
        return mod;
      },
      (error) => {
        inspectorPromise = null;
        throw error;
      },
    );
  }
  return inspectorPromise;
}
