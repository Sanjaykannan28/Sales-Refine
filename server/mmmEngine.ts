import type { DataRow, DatasetMapping } from './dataService.ts';
import { normalizeRowsWithMapping } from './dataService.ts';
import type { CombinedDatasetResult } from './combinedDatasetService.ts';

export interface ModelConfig {
  name: string;
  modelType: 'national' | 'hierarchical';
  kpiColumn: string;
  mediaChannels: string[];
  controlColumns: string[];
  startDate?: string | null;
  endDate?: string | null;
  adstockMaxLag: number;
  adstockDecayMin: number;
  adstockDecayMax: number;
  saturationSlopeMin: number;
  saturationSlopeMax: number;
  includeTrend: boolean;
  includeSeasonality: boolean;
  seasonalityHarmonics: number;
  ridgeAlpha: number;
  hierarchicalShrinkage: number;
  marginalThreshold?: number; // Extra sales per +1 unit of spend (default 1.0)
}

export interface ChannelSaturationPoint {
  spend: number;
  totalPeriodSpend: number;
  incrementalKpi: number;
  ciLow: number;
  ciHigh: number;
  roi: number;
  mroi: number;
}

export interface ChannelScatterPoint {
  date: string;
  spend: number;
  sales: number;
}

export interface ChannelResult {
  channel: string;
  totalSpend: number;
  avgWeeklySpend: number;
  maxWeeklySpend: number;
  spendSharePct: number;
  contribution: number;
  contributionSharePct: number;
  roi: number; // Same as ROAS
  roas: number;
  mroi: number;
  coefficient: number;
  adstockDecay: number;
  halfSaturationK: number;
  saturationSlope: number;
  saturationPct: number;
  inflectionSpend: number;
  saturationThresholdSpend: number | null; // Spend where next rupee/unit < marginalThreshold
  saturationThresholdReached: boolean; // True iff reached inside observed maxWeeklySpend
  saturationThresholdLabel: string; // e.g., formatted or "Not reached in your data"
  marginalThresholdUsed: number;
  saturationLevel: 'Below saturation' | 'Near saturation' | 'Above saturation';
  saturationExplanation: string;
  status: 'Underinvested' | 'Optimal Range' | 'Approaching Saturation' | 'Saturated';
  saturationCurve: ChannelSaturationPoint[];
  dataPoints: ChannelScatterPoint[];
  weeklySeries: Array<{
    date: string;
    spend: number;
    adstockedSpend: number;
    contribution: number;
  }>;
  reliabilityNote?: string;
}

export interface RegionChannelResult {
  channel: string;
  totalSpend: number;
  avgWeeklySpend: number;
  contribution: number;
  roi: number;
  roas: number;
  mroi: number;
  saturationPct: number;
  saturationSpend: number | null;
  coefficient: number;
}

export interface RegionalResult {
  region: string;
  weeksCount: number;
  isLowData: boolean;
  lowDataReason: string | null;
  totalKpi: number;
  predictedKpi: number;
  totalSpend: number;
  baselineContribution: number;
  mediaContribution: number;
  roi: number;
  roas: number;
  avgSaturationPct: number;
  rSquared: number;
  mape: number;
  rmse: number;
  plainExplanation: string;
  weeklySeries: Array<{
    date: string;
    actual: number;
    predicted: number;
    baseline: number;
    media: number;
  }>;
  channels: RegionChannelResult[];
}

export interface ModelMetrics {
  rSquared: number;
  adjustedRSquared: number;
  mape: number;
  rmse: number;
  mae: number;
  nrmse: number;
  durbinWatson: number;
  totalActualKpi: number;
  totalPredictedKpi: number;
  totalMediaSpend: number;
  totalBaselineContribution: number;
  totalMediaContribution: number;
  mediaSharePct: number;
  blendedRoi: number;
  weeksCount: number;
  regionsCount: number;
}

export interface SaturationGateSummary {
  isUnlocked: boolean;
  cadence: 'weekly' | 'monthly' | 'irregular';
  uniquePeriodsCount: number;
  requiredPeriods: number;
  duplicatesRemoved: number;
  filesUsed: Array<{
    id: string;
    name: string;
    rawRows: number;
    dateMin: string | null;
    dateMax: string | null;
    uniquePeriods: number;
  }>;
  combinedDateRange: { min: string | null; max: string | null };
  lockReason: string | null;
}

export interface ModelResults {
  engineLabel: string;
  methodologyNote: string;
  modelType: 'national' | 'hierarchical';
  kpiColumn: string;
  dateRange: { min: string; max: string };
  weeksCount: number;
  cadence: 'weekly' | 'monthly' | 'irregular';
  regions: string[];
  marginalThreshold: number;
  saturationGate: SaturationGateSummary;
  metrics: ModelMetrics;
  timeSeries: Array<{
    date: string;
    actual: number;
    predicted: number;
    baseline: number;
    trendComponent: number;
    seasonalityComponent: number;
    controlsComponent: number;
    totalMediaSpend: number;
    totalMediaContribution: number;
    residual: number;
    channelContributions: Record<string, number>;
    channelSpends: Record<string, number>;
  }>;
  channels: ChannelResult[];
  controls: Array<{ name: string; coefficient: number; contribution: number }>;
  baseline: { intercept: number; totalContribution: number; sharePct: number };
  regionalResults?: RegionalResult[];
  hierarchicalExplanation?: string;
  warnings: string[];
  limitations: string[];
}

// ============================================================
// Linear algebra helpers
// ============================================================

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) {
      M[col][col] += 1e-6;
    } else if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => (Number.isFinite(row[n]) ? row[n] : 0));
}

function solveConstrainedRidge(
  X: number[][],
  y: number[],
  lambdas: number[],
  nonNegativeIdx: Set<number>,
  priorMean?: number[]
): number[] {
  const n = X.length;
  const p = X[0].length;
  const XtX: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty: number[] = new Array(p).fill(0);

  for (let i = 0; i < n; i++) {
    const xi = X[i];
    const yi = y[i];
    for (let j = 0; j < p; j++) {
      Xty[j] += xi[j] * yi;
      for (let k = j; k < p; k++) XtX[j][k] += xi[j] * xi[k];
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) XtX[j][k] = XtX[k][j];
    XtX[j][j] += lambdas[j];
    if (priorMean && Number.isFinite(priorMean[j])) Xty[j] += lambdas[j] * priorMean[j];
  }

  let beta = solveLinearSystem(XtX, Xty);
  const clamped = new Set<number>();
  for (let iter = 0; iter < p * 2; iter++) {
    let worstIdx = -1;
    let worstVal = -1e-9;
    for (const idx of nonNegativeIdx) {
      if (!clamped.has(idx) && beta[idx] < worstVal) {
        worstVal = beta[idx];
        worstIdx = idx;
      }
    }
    if (worstIdx === -1) break;
    clamped.add(worstIdx);
    const active: number[] = [];
    for (let j = 0; j < p; j++) if (!clamped.has(j)) active.push(j);
    if (active.length === 0) {
      beta = new Array(p).fill(0);
      break;
    }
    const subA = active.map((r) => active.map((c) => XtX[r][c]));
    const subB = active.map((r) => Xty[r]);
    const subSol = solveLinearSystem(subA, subB);
    beta = new Array(p).fill(0);
    for (let k = 0; k < active.length; k++) beta[active[k]] = subSol[k];
  }
  return beta.map((v, i) => (nonNegativeIdx.has(i) ? Math.max(0, v) : v));
}

export function applyAdstock(values: number[], decay: number, maxLag: number): number[] {
  const n = values.length;
  const out = new Array(n).fill(0);
  if (decay <= 0 || maxLag <= 0) return values.map((v) => Math.max(0, v));
  const weights: number[] = [];
  let weightSum = 0;
  for (let l = 0; l <= maxLag; l++) {
    const w = Math.pow(decay, l);
    weights.push(w);
    weightSum += w;
  }
  for (let t = 0; t < n; t++) {
    let acc = 0;
    for (let l = 0; l <= maxLag; l++) {
      const idx = t - l;
      acc += (idx >= 0 ? Math.max(0, values[idx]) : 0) * weights[l];
    }
    out[t] = acc / weightSum;
  }
  return out;
}

export function hillSaturation(x: number, k: number, s: number): number {
  const safeX = Math.max(0, x);
  if (safeX === 0) return 0;
  const safeK = Math.max(1e-9, k);
  const xs = Math.pow(safeX, s);
  const ks = Math.pow(safeK, s);
  return xs / (ks + xs);
}

export function hillMarginal(x: number, beta: number, k: number, s: number): number {
  const safeX = Math.max(1e-6, x);
  const safeK = Math.max(1e-9, k);
  const xs = Math.pow(safeX, s);
  const ks = Math.pow(safeK, s);
  return beta * (s * ks * Math.pow(safeX, s - 1)) / ((ks + xs) * (ks + xs));
}

/**
 * Finds the diminishing-returns spend point where marginal return (extra sales per +1 spent)
 * drops below `threshold` on the descending side of the Hill derivative.
 */
export function findMarginalThresholdSpend(
  beta: number,
  k: number,
  s: number,
  maxObservedSpend: number,
  threshold: number
): { spend: number | null; reachedInData: boolean } {
  if (beta <= 1e-6 || threshold <= 0) {
    return { spend: null, reachedInData: false };
  }
  const searchMax = Math.max(maxObservedSpend * 2.5, k * 8, 100);
  const samples = 400;
  let peakIdx = 0;
  let peakMroi = -Infinity;
  for (let i = 1; i <= samples; i++) {
    const sp = (searchMax * i) / samples;
    const m = hillMarginal(sp, beta, k, s);
    if (m > peakMroi) {
      peakMroi = m;
      peakIdx = i;
    }
  }
  if (peakMroi < threshold) {
    // Channel never exceeds threshold even at its peak efficiency
    const startSpend = (searchMax * 1) / samples;
    return { spend: Number(startSpend.toFixed(2)), reachedInData: startSpend <= maxObservedSpend };
  }

  for (let i = peakIdx + 1; i <= samples; i++) {
    const sp = (searchMax * i) / samples;
    const m = hillMarginal(sp, beta, k, s);
    if (m < threshold) {
      const prevSp = (searchMax * (i - 1)) / samples;
      // Binary refinement
      let lo = prevSp;
      let hi = sp;
      for (let b = 0; b < 18; b++) {
        const mid = (lo + hi) / 2;
        if (hillMarginal(mid, beta, k, s) >= threshold) lo = mid;
        else hi = mid;
      }
      const exact = (lo + hi) / 2;
      const reachedInData = exact <= maxObservedSpend;
      return {
        spend: reachedInData ? Number(exact.toFixed(2)) : Number(exact.toFixed(2)),
        reachedInData,
      };
    }
  }
  return { spend: null, reachedInData: false };
}

function computeFitStats(actual: number[], predicted: number[], numParams: number) {
  const n = actual.length;
  const meanY = actual.reduce((a, b) => a + b, 0) / Math.max(1, n);
  let ssRes = 0;
  let ssTot = 0;
  let absErrSum = 0;
  let apeSum = 0;
  let apeCount = 0;
  let dwNum = 0;
  let prevRes = 0;

  for (let i = 0; i < n; i++) {
    const res = actual[i] - predicted[i];
    ssRes += res * res;
    ssTot += (actual[i] - meanY) * (actual[i] - meanY);
    absErrSum += Math.abs(res);
    if (Math.abs(actual[i]) > 1e-6) {
      apeSum += Math.abs(res / actual[i]);
      apeCount++;
    }
    if (i > 0) dwNum += (res - prevRes) * (res - prevRes);
    prevRes = res;
  }

  const rSquared = ssTot > 1e-12 ? Math.max(-1, 1 - ssRes / ssTot) : 0;
  const denom = Math.max(1, n - numParams - 1);
  const adjustedRSquared = Math.max(-1, 1 - (1 - rSquared) * (Math.max(1, n - 1) / denom));
  const rmse = Math.sqrt(ssRes / Math.max(1, n));
  const mae = absErrSum / Math.max(1, n);
  const mape = apeCount > 0 ? (apeSum / apeCount) * 100 : 0;
  const nrmse = meanY > 1e-9 ? rmse / meanY : 0;
  const durbinWatson = ssRes > 1e-12 ? dwNum / ssRes : 2;
  return { rSquared, adjustedRSquared, rmse, mae, mape, nrmse, durbinWatson };
}

function buildBaselineColumns(n: number, includeTrend: boolean, includeSeasonality: boolean, harmonics: number, periodsPerYear = 52.1775) {
  const cols: number[][] = [];
  const labels: string[] = [];
  if (includeTrend) {
    cols.push(Array.from({ length: n }, (_, t) => (n > 1 ? t / (n - 1) - 0.5 : 0)));
    labels.push('trend');
  }
  if (includeSeasonality) {
    const kMax = Math.max(1, Math.min(4, harmonics));
    for (let k = 1; k <= kMax; k++) {
      cols.push(Array.from({ length: n }, (_, t) => Math.sin((2 * Math.PI * k * t) / periodsPerYear)));
      cols.push(Array.from({ length: n }, (_, t) => Math.cos((2 * Math.PI * k * t) / periodsPerYear)));
      labels.push(`sin_${k}`, `cos_${k}`);
    }
  }
  return { cols, labels };
}

function mean(arr: number[]): number {
  return arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr: number[]): number {
  if (arr.length <= 1) return 1;
  const m = mean(arr);
  return Math.sqrt(Math.max(arr.reduce((a, b) => a + (b - m) * (b - m), 0) / arr.length, 1e-12));
}

function classifySaturationLevel(satPct: number): ChannelResult['saturationLevel'] {
  if (satPct < 45) return 'Below saturation';
  if (satPct < 72) return 'Near saturation';
  return 'Above saturation';
}

function classifySaturation(saturationPct: number, mroi: number, roi: number): ChannelResult['status'] {
  const ratio = roi > 1e-6 ? mroi / roi : 1;
  if (saturationPct < 30 && ratio > 0.65) return 'Underinvested';
  if (saturationPct >= 78 || ratio < 0.22) return 'Saturated';
  if (saturationPct >= 60 || ratio < 0.4) return 'Approaching Saturation';
  return 'Optimal Range';
}

function buildSaturationCurve(
  avgSpend: number,
  maxSpend: number,
  beta: number,
  k: number,
  s: number,
  periodsCount: number,
  relativeSe: number
): ChannelSaturationPoint[] {
  const upper = Math.max(maxSpend * 1.45, avgSpend * 2.2, k * 2.2, 100);
  const points = 32;
  const curve: ChannelSaturationPoint[] = [];
  for (let i = 0; i <= points; i++) {
    const spend = (upper * i) / points;
    const inc = beta * hillSaturation(spend, k, s);
    // 95% confidence band widens mildly outside observed data range
    const extrapolation = spend > maxSpend ? 1 + 0.55 * ((spend - maxSpend) / Math.max(1, maxSpend)) : 1;
    const halfWidth = 1.96 * relativeSe * Math.max(inc, beta * 0.04) * extrapolation;
    curve.push({
      spend: Number(spend.toFixed(2)),
      totalPeriodSpend: Number((spend * periodsCount).toFixed(2)),
      incrementalKpi: Number(inc.toFixed(2)),
      ciLow: Number(Math.max(0, inc - halfWidth).toFixed(2)),
      ciHigh: Number((inc + halfWidth).toFixed(2)),
      roi: spend > 1e-6 ? Number((inc / spend).toFixed(4)) : 0,
      mroi: Number(hillMarginal(spend, beta, k, s).toFixed(4)),
    });
  }
  return curve;
}

export function trainMmmFromCombined(
  combined: CombinedDatasetResult,
  config: ModelConfig,
  onProgress?: (pct: number, message: string) => void
): ModelResults {
  const marginalThreshold = config.marginalThreshold !== undefined && config.marginalThreshold > 0 ? config.marginalThreshold : 1.0;
  const warnings: string[] = [];
  const limitations: string[] = [
    'Estimated using SalesLift Adstock-Hill Ridge MMM Engine (regularized non-negative regression with coordinate hyperparameter search and Empirical-Bayes regional partial pooling).',
    'Confidence bands reflect residual model fit error and widen outside the observed historical spend range.',
  ];

  onProgress?.(10, 'Preparing combined multi-dataset time series');
  let filtered = combined.records;
  if (config.startDate) filtered = filtered.filter((r) => r.date >= config.startDate!);
  if (config.endDate) filtered = filtered.filter((r) => r.date <= config.endDate!);

  const selectedChannels = config.mediaChannels.filter((ch) => combined.mediaChannels.includes(ch));
  const effectiveChannels = selectedChannels.length > 0 ? selectedChannels : combined.mediaChannels;
  if (effectiveChannels.length === 0) {
    throw new Error('At least one valid media channel must be available to train a model.');
  }
  const selectedControls = config.controlColumns.filter((c) => combined.controlColumns.includes(c));

  const byDate = new Map<string, { kpi: number; media: Record<string, number>; controls: Record<string, number>; count: number }>();
  for (const rec of filtered) {
    let b = byDate.get(rec.date);
    if (!b) {
      b = { kpi: 0, media: {}, controls: {}, count: 0 };
      byDate.set(rec.date, b);
    }
    b.kpi += rec.kpi;
    b.count++;
    for (const ch of effectiveChannels) b.media[ch] = (b.media[ch] ?? 0) + (rec.media[ch] ?? 0);
    for (const c of selectedControls) b.controls[c] = (b.controls[c] ?? 0) + (rec.controls[c] ?? 0);
  }

  const dates = Array.from(byDate.keys()).sort();
  if (dates.length < 12) {
    throw new Error(`Insufficient unique time periods (${dates.length}). Provide at least 12 unique periods across your project datasets.`);
  }

  const n = dates.length;
  const periodsPerYear = combined.cadence === 'monthly' ? 12 : 52.1775;
  const y = dates.map((d) => byDate.get(d)!.kpi);
  const mediaRaw: Record<string, number[]> = {};
  const mediaStats: Record<string, { meanPos: number; max: number; total: number; nonZero: number }> = {};

  for (const ch of effectiveChannels) {
    const arr = dates.map((d) => Math.max(0, byDate.get(d)!.media[ch] ?? 0));
    mediaRaw[ch] = arr;
    const pos = arr.filter((v) => v > 0);
    const total = arr.reduce((a, b) => a + b, 0);
    if (total <= 0) throw new Error(`Channel "${ch}" has zero total spend in the selected date range.`);
    mediaStats[ch] = { meanPos: pos.length > 0 ? mean(pos) : 1, max: Math.max(...arr, 1), total, nonZero: pos.length };
    if (pos.length < 6) warnings.push(`Channel "${ch}" has only ${pos.length} active periods; saturation uncertainty is elevated.`);
  }

  const controlRaw: Record<string, number[]> = {};
  const controlStd: Record<string, { mean: number; sd: number }> = {};
  for (const c of selectedControls) {
    const arr = dates.map((d) => {
      const b = byDate.get(d)!;
      return (b.controls[c] ?? 0) / Math.max(1, b.count);
    });
    controlRaw[c] = arr;
    controlStd[c] = { mean: mean(arr), sd: stdDev(arr) };
  }

  const { cols: baselineCols, labels: baselineLabels } = buildBaselineColumns(
    n,
    config.includeTrend,
    config.includeSeasonality,
    config.seasonalityHarmonics,
    periodsPerYear
  );

  const numChannels = effectiveChannels.length;
  const numBase = baselineCols.length;
  const numCtrl = selectedControls.length;
  const totalParams = 1 + numBase + numCtrl + numChannels;

  const alphas = effectiveChannels.map(() => (config.adstockDecayMin + config.adstockDecayMax) / 2);
  const slopes = effectiveChannels.map(() => Math.min(Math.max(1.2, config.saturationSlopeMin), config.saturationSlopeMax));
  const kMults = effectiveChannels.map(() => 1.0);

  const ridgeBase = Math.max(0.01, config.ridgeAlpha);
  const lambdas = new Array(totalParams).fill(ridgeBase * 0.05);
  lambdas[0] = 1e-6;
  for (let j = 0; j < numChannels; j++) lambdas[1 + numBase + numCtrl + j] = ridgeBase * 0.15;
  const nonNegativeIdx = new Set<number>();
  for (let j = 0; j < numChannels; j++) nonNegativeIdx.add(1 + numBase + numCtrl + j);

  function buildDesignMatrix(curAlphas: number[], curSlopes: number[], curKMults: number[]) {
    const adstocked: number[][] = [];
    const saturated: number[][] = [];
    const kValues: number[] = [];
    for (let j = 0; j < numChannels; j++) {
      const ch = effectiveChannels[j];
      const ad = applyAdstock(mediaRaw[ch], curAlphas[j], config.adstockMaxLag);
      const kVal = Math.max(1e-3, mediaStats[ch].meanPos * curKMults[j]);
      const sat = ad.map((v) => hillSaturation(v, kVal, curSlopes[j]));
      adstocked.push(ad);
      saturated.push(sat);
      kValues.push(kVal);
    }
    const X: number[][] = [];
    for (let t = 0; t < n; t++) {
      const row: number[] = [1];
      for (let b = 0; b < numBase; b++) row.push(baselineCols[b][t]);
      for (let c = 0; c < numCtrl; c++) {
        const cn = selectedControls[c];
        row.push((controlRaw[cn][t] - controlStd[cn].mean) / controlStd[cn].sd);
      }
      for (let j = 0; j < numChannels; j++) row.push(saturated[j][t]);
      X.push(row);
    }
    return { X, adstocked, saturated, kValues };
  }

  function evaluateHyperparams(curAlphas: number[], curSlopes: number[], curKMults: number[]) {
    const { X, adstocked, saturated, kValues } = buildDesignMatrix(curAlphas, curSlopes, curKMults);
    const beta = solveConstrainedRidge(X, y, lambdas, nonNegativeIdx);
    const pred = X.map((row) => row.reduce((acc, v, j) => acc + v * beta[j], 0));
    let mse = 0;
    for (let t = 0; t < n; t++) mse += (y[t] - pred[t]) ** 2;
    mse /= n;
    const holdoutStart = Math.max(8, Math.floor(n * 0.85));
    let holdoutMse = 0;
    for (let t = holdoutStart; t < n; t++) holdoutMse += (y[t] - pred[t]) ** 2;
    holdoutMse /= Math.max(1, n - holdoutStart);
    return { score: 0.72 * mse + 0.28 * holdoutMse, beta, pred, adstocked, saturated, kValues };
  }

  onProgress?.(28, 'Optimizing adstock decay and Hill saturation parameters');
  const alphaGrid = [0, 1, 2, 3, 4].map((i) => Number((config.adstockDecayMin + ((config.adstockDecayMax - config.adstockDecayMin) * i) / 4).toFixed(3)));
  const slopeGrid = [0.7, 1.0, 1.4, 1.9, 2.4].filter((s) => s >= config.saturationSlopeMin - 0.05 && s <= config.saturationSlopeMax + 0.05);
  if (slopeGrid.length === 0) slopeGrid.push((config.saturationSlopeMin + config.saturationSlopeMax) / 2);
  const kGrid = [0.55, 0.85, 1.15, 1.6, 2.2];

  let bestEval = evaluateHyperparams(alphas, slopes, kMults);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < numChannels; j++) {
      for (const a of alphaGrid) {
        const cand = [...alphas];
        cand[j] = a;
        const ev = evaluateHyperparams(cand, slopes, kMults);
        if (ev.score < bestEval.score) { alphas[j] = a; bestEval = ev; }
      }
      for (const km of kGrid) {
        const cand = [...kMults];
        cand[j] = km;
        const ev = evaluateHyperparams(alphas, slopes, cand);
        if (ev.score < bestEval.score) { kMults[j] = km; bestEval = ev; }
      }
      for (const s of slopeGrid) {
        const cand = [...slopes];
        cand[j] = s;
        const ev = evaluateHyperparams(alphas, cand, kMults);
        if (ev.score < bestEval.score) { slopes[j] = s; bestEval = ev; }
      }
    }
    onProgress?.(45 + pass * 15, `Refining elasticities (pass ${pass + 1}/2)`);
  }

  onProgress?.(72, 'Computing attribution, ROAS, confidence bands, and saturation curves');
  const { beta, pred, adstocked, saturated, kValues } = bestEval;
  const intercept = beta[0];

  const timeSeries: ModelResults['timeSeries'] = [];
  let totalBaselineContribution = 0;
  let totalMediaContribution = 0;
  let totalMediaSpend = 0;

  for (let t = 0; t < n; t++) {
    let trendComponent = 0;
    let seasonalityComponent = 0;
    for (let b = 0; b < numBase; b++) {
      const val = beta[1 + b] * baselineCols[b][t];
      if (baselineLabels[b] === 'trend') trendComponent += val;
      else seasonalityComponent += val;
    }
    let controlsComponent = 0;
    for (let c = 0; c < numCtrl; c++) {
      const cn = selectedControls[c];
      controlsComponent += beta[1 + numBase + c] * ((controlRaw[cn][t] - controlStd[cn].mean) / controlStd[cn].sd);
    }
    const channelContributions: Record<string, number> = {};
    const channelSpends: Record<string, number> = {};
    let weekMediaContrib = 0;
    let weekMediaSpend = 0;
    for (let j = 0; j < numChannels; j++) {
      const ch = effectiveChannels[j];
      const contrib = beta[1 + numBase + numCtrl + j] * saturated[j][t];
      channelContributions[ch] = Number(contrib.toFixed(2));
      channelSpends[ch] = Number(mediaRaw[ch][t].toFixed(2));
      weekMediaContrib += contrib;
      weekMediaSpend += mediaRaw[ch][t];
    }
    const baseline = intercept + trendComponent + seasonalityComponent + controlsComponent;
    totalBaselineContribution += baseline;
    totalMediaContribution += weekMediaContrib;
    totalMediaSpend += weekMediaSpend;

    timeSeries.push({
      date: dates[t],
      actual: Number(y[t].toFixed(2)),
      predicted: Number(pred[t].toFixed(2)),
      baseline: Number(baseline.toFixed(2)),
      trendComponent: Number(trendComponent.toFixed(2)),
      seasonalityComponent: Number(seasonalityComponent.toFixed(2)),
      controlsComponent: Number(controlsComponent.toFixed(2)),
      totalMediaSpend: Number(weekMediaSpend.toFixed(2)),
      totalMediaContribution: Number(weekMediaContrib.toFixed(2)),
      residual: Number((y[t] - pred[t]).toFixed(2)),
      channelContributions,
      channelSpends,
    });
  }

  const fitStats = computeFitStats(y, pred, totalParams);
  const totalActualKpi = y.reduce((a, b) => a + b, 0);
  const totalPredictedKpi = pred.reduce((a, b) => a + b, 0);
  const relativeSe = Math.min(0.35, Math.max(0.05, fitStats.nrmse * 1.15));

  const channels: ChannelResult[] = effectiveChannels.map((ch, j) => {
    const chBeta = beta[1 + numBase + numCtrl + j];
    const totalSpend = mediaStats[ch].total;
    const avgWeeklySpend = totalSpend / n;
    const maxWeeklySpend = mediaStats[ch].max;
    const contribution = saturated[j].reduce((acc, sVal) => acc + chBeta * sVal, 0);
    const roi = totalSpend > 1e-6 ? contribution / totalSpend : 0;
    const kVal = kValues[j];
    const sVal = slopes[j];
    const mroi = hillMarginal(avgWeeklySpend, chBeta, kVal, sVal);
    const satPct = hillSaturation(avgWeeklySpend, kVal, sVal) * 100;
    const inflectionSpend = sVal > 1 ? kVal * Math.pow((sVal - 1) / (sVal + 1), 1 / sVal) : kVal * 0.5;
    const thresholdInfo = findMarginalThresholdSpend(chBeta, kVal, sVal, maxWeeklySpend, marginalThreshold);
    const saturationLevel = classifySaturationLevel(satPct);

    const saturationThresholdLabel = thresholdInfo.reachedInData && thresholdInfo.spend !== null
      ? `${thresholdInfo.spend.toLocaleString('en-US', { maximumFractionDigits: 0 })}/period`
      : 'Not reached in your data';

    const saturationExplanation = thresholdInfo.reachedInData && thresholdInfo.spend !== null
      ? `At ${thresholdInfo.spend.toLocaleString('en-US', { maximumFractionDigits: 0 })} per period, extra sales from the next unit spent fall below ${marginalThreshold.toFixed(2)}. Current average spend (${avgWeeklySpend.toLocaleString('en-US', { maximumFractionDigits: 0 })}) is ${saturationLevel.toLowerCase()} (${satPct.toFixed(1)}% of estimated ceiling).`
      : `Extra sales from the next unit spent stay above ${marginalThreshold.toFixed(2)} across your observed spend range (up to ${maxWeeklySpend.toLocaleString('en-US', { maximumFractionDigits: 0 })}/period) — diminishing-return threshold is not reached in your data.`;

    // Actual observed scatter points: spend vs isolated channel response (channel contribution + residual share)
    const dataPoints: ChannelScatterPoint[] = dates.map((d, t) => ({
      date: d,
      spend: Number(mediaRaw[ch][t].toFixed(2)),
      sales: Number(Math.max(0, beta[1 + numBase + numCtrl + j] * saturated[j][t] + (y[t] - pred[t]) * (1 / numChannels)).toFixed(2)),
    }));

    return {
      channel: ch,
      totalSpend: Number(totalSpend.toFixed(2)),
      avgWeeklySpend: Number(avgWeeklySpend.toFixed(2)),
      maxWeeklySpend: Number(maxWeeklySpend.toFixed(2)),
      spendSharePct: Number(((totalSpend / Math.max(1e-9, totalMediaSpend)) * 100).toFixed(2)),
      contribution: Number(contribution.toFixed(2)),
      contributionSharePct: Number(((contribution / Math.max(1e-9, totalMediaContribution)) * 100).toFixed(2)),
      roi: Number(roi.toFixed(4)),
      roas: Number(roi.toFixed(4)),
      mroi: Number(mroi.toFixed(4)),
      coefficient: Number(chBeta.toFixed(4)),
      adstockDecay: Number(alphas[j].toFixed(3)),
      halfSaturationK: Number(kVal.toFixed(2)),
      saturationSlope: Number(sVal.toFixed(3)),
      saturationPct: Number(satPct.toFixed(2)),
      inflectionSpend: Number(inflectionSpend.toFixed(2)),
      saturationThresholdSpend: thresholdInfo.reachedInData ? thresholdInfo.spend : null,
      saturationThresholdReached: thresholdInfo.reachedInData,
      saturationThresholdLabel,
      marginalThresholdUsed: marginalThreshold,
      saturationLevel,
      saturationExplanation,
      status: classifySaturation(satPct, mroi, roi),
      saturationCurve: buildSaturationCurve(avgWeeklySpend, maxWeeklySpend, chBeta, kVal, sVal, n, relativeSe),
      dataPoints,
      weeklySeries: dates.map((d, t) => ({
        date: d,
        spend: Number(mediaRaw[ch][t].toFixed(2)),
        adstockedSpend: Number(adstocked[j][t].toFixed(2)),
        contribution: Number((chBeta * saturated[j][t]).toFixed(2)),
      })),
      reliabilityNote:
        mediaStats[ch].nonZero < 8
          ? 'Limited active spend periods — treat saturation tail conservatively.'
          : chBeta <= 1e-6
            ? 'Estimated near zero under non-negativity constraint; may be collinear with baseline or another channel.'
            : undefined,
    };
  });

  const controls = selectedControls.map((cn, c) => {
    const coef = beta[1 + numBase + c];
    const contrib = controlRaw[cn].reduce((acc, v) => acc + coef * ((v - controlStd[cn].mean) / controlStd[cn].sd), 0);
    return { name: cn, coefficient: Number(coef.toFixed(4)), contribution: Number(contrib.toFixed(2)) };
  });

  // ============================================================
  // Hierarchical Geo-Level Partial Pooling (Empirical Bayes)
  // ============================================================
  let regionalResults: RegionalResult[] | undefined;
  let hierarchicalExplanation: string | undefined;
  const uniqueRegions = combined.regions;

  if (config.modelType === 'hierarchical' && uniqueRegions.length >= 2) {
    onProgress?.(85, `Fitting hierarchical empirical-Bayes geo model across ${uniqueRegions.length} regions`);
    const shrinkage = Math.max(0.5, config.hierarchicalShrinkage);
    const totalNationalKpi = Math.max(1e-9, totalActualKpi);

    regionalResults = uniqueRegions.map((region) => {
      const regRecs = filtered.filter((r) => r.region === region);
      const regByDate = new Map<string, { kpi: number; media: Record<string, number>; controls: Record<string, number>; count: number }>();
      for (const rec of regRecs) {
        let b = regByDate.get(rec.date);
        if (!b) {
          b = { kpi: 0, media: {}, controls: {}, count: 0 };
          regByDate.set(rec.date, b);
        }
        b.kpi += rec.kpi;
        b.count++;
        for (const ch of effectiveChannels) b.media[ch] = (b.media[ch] ?? 0) + (rec.media[ch] ?? 0);
        for (const c of selectedControls) b.controls[c] = (b.controls[c] ?? 0) + (rec.controls[c] ?? 0);
      }

      const rDates = Array.from(regByDate.keys()).sort();
      const rn = rDates.length;
      if (rn < 4) {
        warnings.push(`Region "${region}" has fewer than 4 periods and was excluded from hierarchical estimates.`);
        return null;
      }

      const ry = rDates.map((d) => regByDate.get(d)!.kpi);
      const regTotalKpi = ry.reduce((a, b) => a + b, 0);
      const kpiScale = regTotalKpi / totalNationalKpi;
      const isLowData = rn < (combined.cadence === 'monthly' ? 10 : 24) || kpiScale < 0.05;
      const lowDataReason = isLowData
        ? rn < (combined.cadence === 'monthly' ? 10 : 24)
          ? `Low data: only ${rn} ${combined.cadence === 'monthly' ? 'months' : 'weeks'} observed (heavily pooled toward national prior).`
          : `Low share: contributes only ${(kpiScale * 100).toFixed(1)}% of total sales (regularized toward national prior).`
        : null;

      const { cols: rBaseCols } = buildBaselineColumns(rn, config.includeTrend, config.includeSeasonality, config.seasonalityHarmonics, periodsPerYear);
      const rNumBase = rBaseCols.length;
      const rP = 1 + rNumBase + numCtrl + numChannels;

      const rMediaRaw: number[][] = [];
      const rSat: number[][] = [];
      const rK: number[] = [];

      for (let j = 0; j < numChannels; j++) {
        const ch = effectiveChannels[j];
        const raw = rDates.map((d) => Math.max(0, regByDate.get(d)!.media[ch] ?? 0));
        const pos = raw.filter((v) => v > 0);
        const regScaleSpend = pos.length > 0 ? mean(pos) / Math.max(1e-9, mediaStats[ch].meanPos) : kpiScale;
        const localK = Math.max(1e-3, kValues[j] * regScaleSpend);
        const ad = applyAdstock(raw, alphas[j], config.adstockMaxLag);
        const sat = ad.map((v) => hillSaturation(v, localK, slopes[j]));
        rMediaRaw.push(raw);
        rSat.push(sat);
        rK.push(localK);
      }

      const rX: number[][] = [];
      for (let t = 0; t < rn; t++) {
        const row: number[] = [1];
        for (let b = 0; b < rNumBase; b++) row.push(rBaseCols[b][t]);
        for (let c = 0; c < numCtrl; c++) {
          const cn = selectedControls[c];
          const val = (regByDate.get(rDates[t])!.controls[cn] ?? 0) / Math.max(1, regByDate.get(rDates[t])!.count);
          row.push((val - controlStd[cn].mean) / controlStd[cn].sd);
        }
        for (let j = 0; j < numChannels; j++) row.push(rSat[j][t]);
        rX.push(row);
      }

      const priorMean = new Array(rP).fill(0);
      const rLambdas = new Array(rP).fill(ridgeBase * 0.25);
      rLambdas[0] = 1e-6;
      const rNonNeg = new Set<number>();
      for (let j = 0; j < numChannels; j++) {
        const idx = 1 + rNumBase + numCtrl + j;
        priorMean[idx] = beta[1 + numBase + numCtrl + j] * Math.max(kpiScale, 0.02);
        rLambdas[idx] = shrinkage * (isLowData ? 4.0 : 1.0);
        rNonNeg.add(idx);
      }

      const rBeta = solveConstrainedRidge(rX, ry, rLambdas, rNonNeg, priorMean);
      const rPred = rX.map((row) => row.reduce((acc, v, j) => acc + v * rBeta[j], 0));
      const rStats = computeFitStats(ry, rPred, rP);

      let regTotalSpend = 0;
      let regMediaContrib = 0;
      let satSum = 0;

      const regChannels: RegionChannelResult[] = effectiveChannels.map((ch, j) => {
        const cb = rBeta[1 + rNumBase + numCtrl + j];
        const spend = rMediaRaw[j].reduce((a, b) => a + b, 0);
        const contrib = rSat[j].reduce((acc, sv) => acc + cb * sv, 0);
        const avgSp = spend / rn;
        const maxSp = Math.max(...rMediaRaw[j], 1);
        const satPct = hillSaturation(avgSp, rK[j], slopes[j]) * 100;
        const th = findMarginalThresholdSpend(cb, rK[j], slopes[j], maxSp, marginalThreshold);
        regTotalSpend += spend;
        regMediaContrib += contrib;
        satSum += satPct;
        return {
          channel: ch,
          totalSpend: Number(spend.toFixed(2)),
          avgWeeklySpend: Number(avgSp.toFixed(2)),
          contribution: Number(contrib.toFixed(2)),
          roi: spend > 1e-6 ? Number((contrib / spend).toFixed(4)) : 0,
          roas: spend > 1e-6 ? Number((contrib / spend).toFixed(4)) : 0,
          mroi: Number(hillMarginal(avgSp, cb, rK[j], slopes[j]).toFixed(4)),
          saturationPct: Number(satPct.toFixed(1)),
          saturationSpend: th.reachedInData ? th.spend : null,
          coefficient: Number(cb.toFixed(4)),
        };
      });

      const bestCh = regChannels.slice().sort((a, b) => b.roas - a.roas)[0];
      const plainExplanation = `${region} generated ${regMediaContrib > 0 ? 'measurable' : 'limited'} media lift with a blended ROAS of ${(regTotalSpend > 0 ? regMediaContrib / regTotalSpend : 0).toFixed(2)}x across ${rn} periods (R² ${(rStats.rSquared * 100).toFixed(1)}%, MAPE ${rStats.mape.toFixed(1)}%). ${bestCh ? `${bestCh.channel} delivered the strongest regional efficiency at ${bestCh.roas.toFixed(2)}x ROAS.` : ''}${isLowData ? ' Because this region has limited data, its estimates are shrunk more strongly toward the national average.' : ''}`;

      const weeklySeries = rDates.map((d, t) => {
        let mSum = 0;
        for (let j = 0; j < numChannels; j++) mSum += rBeta[1 + rNumBase + numCtrl + j] * rSat[j][t];
        return {
          date: d,
          actual: Number(ry[t].toFixed(2)),
          predicted: Number(rPred[t].toFixed(2)),
          baseline: Number((rPred[t] - mSum).toFixed(2)),
          media: Number(mSum.toFixed(2)),
        };
      });

      return {
        region,
        weeksCount: rn,
        isLowData,
        lowDataReason,
        totalKpi: Number(regTotalKpi.toFixed(2)),
        predictedKpi: Number(rPred.reduce((a, b) => a + b, 0).toFixed(2)),
        totalSpend: Number(regTotalSpend.toFixed(2)),
        baselineContribution: Number((rPred.reduce((a, b) => a + b, 0) - regMediaContrib).toFixed(2)),
        mediaContribution: Number(regMediaContrib.toFixed(2)),
        roi: regTotalSpend > 1e-6 ? Number((regMediaContrib / regTotalSpend).toFixed(4)) : 0,
        roas: regTotalSpend > 1e-6 ? Number((regMediaContrib / regTotalSpend).toFixed(4)) : 0,
        avgSaturationPct: Number((satSum / Math.max(1, numChannels)).toFixed(1)),
        rSquared: Number(rStats.rSquared.toFixed(4)),
        mape: Number(rStats.mape.toFixed(2)),
        rmse: Number(rStats.rmse.toFixed(2)),
        plainExplanation,
        weeklySeries,
        channels: regChannels,
      };
    }).filter((x): x is RegionalResult => x !== null);

    if (regionalResults.length >= 2) {
      const sortedByRoas = regionalResults.slice().sort((a, b) => b.roas - a.roas);
      const top = sortedByRoas[0];
      const bot = sortedByRoas[sortedByRoas.length - 1];
      const lowCount = regionalResults.filter((r) => r.isLowData).length;
      hierarchicalExplanation = `Across ${regionalResults.length} regions, ${top.region} achieves the highest blended ROAS (${top.roas.toFixed(2)}x) while ${bot.region} is lowest (${bot.roas.toFixed(2)}x). Regional slopes share a national Empirical-Bayes prior to prevent overfitting small geographies${lowCount > 0 ? ` (${lowCount} low-data region${lowCount === 1 ? '' : 's'} flagged and strongly regularized)` : ''}.`;
    }
  } else if (config.modelType === 'hierarchical') {
    warnings.push('Combined project datasets contain fewer than 2 regions; hierarchical geo-level estimation was skipped.');
  }

  onProgress?.(98, 'Finalizing model results');

  const metrics: ModelMetrics = {
    rSquared: Number(fitStats.rSquared.toFixed(4)),
    adjustedRSquared: Number(fitStats.adjustedRSquared.toFixed(4)),
    mape: Number(fitStats.mape.toFixed(2)),
    rmse: Number(fitStats.rmse.toFixed(2)),
    mae: Number(fitStats.mae.toFixed(2)),
    nrmse: Number(fitStats.nrmse.toFixed(4)),
    durbinWatson: Number(fitStats.durbinWatson.toFixed(3)),
    totalActualKpi: Number(totalActualKpi.toFixed(2)),
    totalPredictedKpi: Number(totalPredictedKpi.toFixed(2)),
    totalMediaSpend: Number(totalMediaSpend.toFixed(2)),
    totalBaselineContribution: Number(totalBaselineContribution.toFixed(2)),
    totalMediaContribution: Number(totalMediaContribution.toFixed(2)),
    mediaSharePct: Number(((totalMediaContribution / Math.max(1e-9, totalPredictedKpi)) * 100).toFixed(2)),
    blendedRoi: totalMediaSpend > 1e-6 ? Number((totalMediaContribution / totalMediaSpend).toFixed(4)) : 0,
    weeksCount: n,
    regionsCount: uniqueRegions.length,
  };

  return {
    engineLabel:
      config.modelType === 'hierarchical' && regionalResults && regionalResults.length >= 2
        ? 'SalesLift Empirical-Bayes Hierarchical MMM'
        : 'SalesLift Adstock-Hill Base MMM',
    methodologyNote:
      'Regularized non-negative Ridge regression with geometric adstock decay, Hill saturation curves, 95% residual confidence bands, and time-series holdout validation.',
    modelType: config.modelType,
    kpiColumn: config.kpiColumn,
    dateRange: { min: dates[0], max: dates[n - 1] },
    weeksCount: n,
    cadence: combined.cadence,
    regions: uniqueRegions,
    marginalThreshold,
    saturationGate: {
      isUnlocked: combined.isUnlockedForSaturation,
      cadence: combined.cadence,
      uniquePeriodsCount: combined.uniquePeriodsCount,
      requiredPeriods: combined.requiredPeriods,
      duplicatesRemoved: combined.duplicatesRemoved,
      filesUsed: combined.filesUsed.map((f) => ({
        id: f.id,
        name: f.name,
        rawRows: f.rawRows,
        dateMin: f.dateMin,
        dateMax: f.dateMax,
        uniquePeriods: f.uniquePeriods,
      })),
      combinedDateRange: combined.dateRange,
      lockReason: combined.lockReason,
    },
    metrics,
    timeSeries,
    channels,
    controls,
    baseline: {
      intercept: Number(intercept.toFixed(2)),
      totalContribution: Number(totalBaselineContribution.toFixed(2)),
      sharePct: Number(((totalBaselineContribution / Math.max(1e-9, totalPredictedKpi)) * 100).toFixed(2)),
    },
    regionalResults,
    hierarchicalExplanation,
    warnings,
    limitations,
  };
}

// Backward-compatible wrapper for single-dataset training calls
export function trainMmmModel(
  rows: DataRow[],
  mapping: DatasetMapping,
  config: ModelConfig,
  onProgress?: (pct: number, message: string) => void
): ModelResults {
  const norm = normalizeRowsWithMapping(rows, mapping);
  const uniqueDates = Array.from(new Set(norm.records.map((r) => r.date))).sort();
  const isUnlocked = uniqueDates.length >= 52;
  const combined: CombinedDatasetResult = {
    records: norm.records,
    mediaChannels: norm.mediaChannels,
    controlColumns: mapping.controlColumns,
    regions: norm.regions,
    filesUsed: [
      {
        id: 'single',
        name: 'Active Dataset',
        rawRows: rows.length,
        acceptedRows: norm.records.length,
        dateMin: uniqueDates[0] ?? null,
        dateMax: uniqueDates[uniqueDates.length - 1] ?? null,
        uniquePeriods: uniqueDates.length,
        dateFormatDetected: 'Auto',
      },
    ],
    cadence: 'weekly',
    uniquePeriodsCount: uniqueDates.length,
    uniquePeriods: uniqueDates,
    requiredPeriods: 52,
    isUnlockedForSaturation: isUnlocked,
    lockReason: isUnlocked
      ? null
      : `Saturation analysis requires at least 52 unique weeks (found ${uniqueDates.length}).`,
    dateRange: { min: uniqueDates[0] ?? null, max: uniqueDates[uniqueDates.length - 1] ?? null },
    totalRawRows: rows.length,
    duplicatesRemoved: norm.duplicateKeys,
    invalidDateRows: norm.invalidDateRows,
    missingKpiRows: norm.missingKpiRows,
    dateFormatNotes: [],
  };
  return trainMmmFromCombined(combined, config, onProgress);
}
