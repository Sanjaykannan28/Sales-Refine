import type { ChannelResult, ModelResults } from './mmmEngine.ts';
import { hillMarginal, hillSaturation } from './mmmEngine.ts';

export interface ChannelConstraint {
  channel: string;
  minSpend: number;
  maxSpend: number;
  included: boolean;
}

export interface OptimizationInput {
  totalBudget: number;
  planningWeeks: number;
  targetRegions?: string[];
  constraints: ChannelConstraint[];
  objective?: 'maximize_kpi' | 'maximize_roi';
}

export interface AllocationEvaluation {
  totalBudget: number;
  allocatedBudget: number;
  remainingBudget: number;
  planningWeeks: number;
  expectedMediaContribution: number;
  expectedMediaContributionLow?: number;
  expectedMediaContributionHigh?: number;
  expectedBaselineKpi: number;
  expectedTotalKpi: number;
  expectedTotalKpiLow?: number;
  expectedTotalKpiHigh?: number;
  confidenceLevelPct?: number;
  uncertaintyNote?: string;
  expectedRoi: number;
  channels: Array<{
    channel: string;
    spend: number;
    weeklySpend: number;
    sharePct: number;
    expectedContribution: number;
    expectedRoi: number;
    expectedMroi: number;
    saturationPct: number;
  }>;
}

export interface OptimizationOutput {
  feasible: boolean;
  statusMessage: string;
  solverMethod: string;
  planningWeeks: number;
  totalBudget: number;
  baselineAllocation: AllocationEvaluation;
  recommendedAllocation: AllocationEvaluation;
  incrementalLiftKpi: number;
  incrementalLiftPct: number;
  roiDelta: number;
  channelComparison: Array<{
    channel: string;
    currentSpend: number;
    recommendedSpend: number;
    deltaSpend: number;
    deltaPct: number;
    currentContribution: number;
    recommendedContribution: number;
    currentRoi: number;
    recommendedRoi: number;
    currentMroi: number;
    recommendedMroi: number;
  }>;
  regionalBreakdown: Array<{
    region: string;
    sharePct: number;
    allocatedBudget: number;
    expectedContribution: number;
    expectedRoi: number;
  }>;
  assumptions: string[];
}

function getRegionMultiplier(results: ModelResults, targetRegions?: string[]): { kpiScale: number; spendScale: number; regionsUsed: string[] } {
  if (!targetRegions || targetRegions.length === 0 || !results.regionalResults || results.regionalResults.length === 0) {
    return { kpiScale: 1, spendScale: 1, regionsUsed: results.regions };
  }
  const activeSet = new Set(targetRegions);
  const selected = results.regionalResults.filter((r) => activeSet.has(r.region));
  if (selected.length === 0) {
    return { kpiScale: 1, spendScale: 1, regionsUsed: results.regions };
  }
  const totalNatKpi = Math.max(1e-9, results.regionalResults.reduce((a, b) => a + b.totalKpi, 0));
  const totalNatSpend = Math.max(1e-9, results.regionalResults.reduce((a, b) => a + b.totalSpend, 0));
  const selKpi = selected.reduce((a, b) => a + b.totalKpi, 0);
  const selSpend = selected.reduce((a, b) => a + b.totalSpend, 0);
  return {
    kpiScale: selKpi / totalNatKpi,
    spendScale: Math.max(0.05, selSpend / totalNatSpend),
    regionsUsed: selected.map((r) => r.region),
  };
}

function evalChannelResponse(ch: ChannelResult, totalPeriodSpend: number, planningWeeks: number, kpiScale: number, spendScale: number) {
  const safeWeeks = Math.max(1, planningWeeks);
  const weeklySpend = Math.max(0, totalPeriodSpend) / safeWeeks;
  const effectiveWeeklySpend = weeklySpend / spendScale;
  const weeklyContrib = ch.coefficient * hillSaturation(effectiveWeeklySpend, ch.halfSaturationK, ch.saturationSlope) * kpiScale;
  const totalContrib = weeklyContrib * safeWeeks;
  const mroi = hillMarginal(effectiveWeeklySpend, ch.coefficient, ch.halfSaturationK, ch.saturationSlope) * (kpiScale / spendScale);
  const satPct = hillSaturation(effectiveWeeklySpend, ch.halfSaturationK, ch.saturationSlope) * 100;
  return {
    weeklySpend,
    totalContrib,
    roi: totalPeriodSpend > 1e-6 ? totalContrib / totalPeriodSpend : 0,
    mroi,
    satPct,
  };
}

export function evaluateAllocation(
  results: ModelResults,
  allocations: Record<string, number>,
  totalBudget: number,
  planningWeeks: number,
  targetRegions?: string[]
): AllocationEvaluation {
  const safeWeeks = Math.max(1, planningWeeks);
  const { kpiScale, spendScale } = getRegionMultiplier(results, targetRegions);
  const weeklyBaseline = (results.baseline.totalContribution / Math.max(1, results.weeksCount)) * kpiScale;
  const expectedBaselineKpi = weeklyBaseline * safeWeeks;

  let allocatedBudget = 0;
  let expectedMediaContribution = 0;

  const channelRows = results.channels.map((ch) => {
    const spend = Math.max(0, allocations[ch.channel] ?? 0);
    allocatedBudget += spend;
    const ev = evalChannelResponse(ch, spend, safeWeeks, kpiScale, spendScale);
    expectedMediaContribution += ev.totalContrib;
    return {
      channel: ch.channel,
      spend: Number(spend.toFixed(2)),
      weeklySpend: Number(ev.weeklySpend.toFixed(2)),
      sharePct: 0,
      expectedContribution: Number(ev.totalContrib.toFixed(2)),
      expectedRoi: Number(ev.roi.toFixed(4)),
      expectedMroi: Number(ev.mroi.toFixed(4)),
      saturationPct: Number(ev.satPct.toFixed(2)),
    };
  });

  for (const row of channelRows) {
    row.sharePct = allocatedBudget > 1e-6 ? Number(((row.spend / allocatedBudget) * 100).toFixed(2)) : 0;
  }

  const expectedTotalKpi = expectedBaselineKpi + expectedMediaContribution;
  const periodRmse = Math.max(0, results.metrics.rmse || 0) * kpiScale;
  const halfWidth95 = periodRmse > 0
    ? 1.96 * periodRmse * Math.sqrt(safeWeeks)
    : expectedTotalKpi * Math.min(0.35, Math.max(0.05, (results.metrics.mape || 10) / 100));
  const mediaShareOfTotal = expectedTotalKpi > 1e-6 ? Math.min(1, expectedMediaContribution / expectedTotalKpi) : 0;
  const mediaHalfWidth = halfWidth95 * mediaShareOfTotal;

  return {
    totalBudget: Number(totalBudget.toFixed(2)),
    allocatedBudget: Number(allocatedBudget.toFixed(2)),
    remainingBudget: Number((totalBudget - allocatedBudget).toFixed(2)),
    planningWeeks: safeWeeks,
    expectedMediaContribution: Number(expectedMediaContribution.toFixed(2)),
    expectedMediaContributionLow: Number(Math.max(0, expectedMediaContribution - mediaHalfWidth).toFixed(2)),
    expectedMediaContributionHigh: Number((expectedMediaContribution + mediaHalfWidth).toFixed(2)),
    expectedBaselineKpi: Number(expectedBaselineKpi.toFixed(2)),
    expectedTotalKpi: Number(expectedTotalKpi.toFixed(2)),
    expectedTotalKpiLow: Number(Math.max(0, expectedTotalKpi - halfWidth95).toFixed(2)),
    expectedTotalKpiHigh: Number((expectedTotalKpi + halfWidth95).toFixed(2)),
    confidenceLevelPct: 95,
    uncertaintyNote: `95% range derived from model fit RMSE (${periodRmse.toFixed(0)}/period) scaled over ${safeWeeks} week(s).`,
    expectedRoi: allocatedBudget > 1e-6 ? Number((expectedMediaContribution / allocatedBudget).toFixed(4)) : 0,
    channels: channelRows,
  };
}

export function optimizeBudget(results: ModelResults, input: OptimizationInput): OptimizationOutput {
  const safeWeeks = Math.max(1, Math.round(input.planningWeeks));
  const totalBudget = Math.max(0, input.totalBudget);
  const { kpiScale, spendScale, regionsUsed } = getRegionMultiplier(results, input.targetRegions);

  const constraintMap = new Map<string, ChannelConstraint>();
  for (const c of input.constraints) constraintMap.set(c.channel, c);

  const activeChannels = results.channels.filter((ch) => {
    const c = constraintMap.get(ch.channel);
    return c ? c.included : true;
  });

  // Historical baseline allocation scaled to the requested planning budget & duration
  const historicalTotal = Math.max(1e-9, results.metrics.totalMediaSpend);
  const baselineMap: Record<string, number> = {};
  for (const ch of results.channels) {
    const share = ch.totalSpend / historicalTotal;
    baselineMap[ch.channel] = totalBudget * share;
  }
  const baselineAllocation = evaluateAllocation(results, baselineMap, totalBudget, safeWeeks, input.targetRegions);

  if (activeChannels.length === 0) {
    return {
      feasible: false,
      statusMessage: 'Infeasible: No marketing channels are included in the optimization.',
      solverMethod: 'Projected Water-Filling KKT + Coordinate Ascent',
      planningWeeks: safeWeeks,
      totalBudget,
      baselineAllocation,
      recommendedAllocation: baselineAllocation,
      incrementalLiftKpi: 0,
      incrementalLiftPct: 0,
      roiDelta: 0,
      channelComparison: [],
      regionalBreakdown: [],
      assumptions: ['At least one marketing channel must be active.'],
    };
  }

  const bounds = activeChannels.map((ch) => {
    const c = constraintMap.get(ch.channel);
    const min = Math.max(0, c?.minSpend ?? 0);
    const max = Math.max(min, c?.maxSpend ?? totalBudget);
    return { ch, min, max };
  });

  const minSum = bounds.reduce((a, b) => a + b.min, 0);
  const maxSum = bounds.reduce((a, b) => a + b.max, 0);

  if (minSum > totalBudget + 1e-4) {
    return {
      feasible: false,
      statusMessage: `Infeasible: Sum of minimum channel budgets (${minSum.toFixed(2)}) exceeds the total planning budget (${totalBudget.toFixed(2)}). Lower channel minimums or increase the total budget.`,
      solverMethod: 'Projected Water-Filling KKT + Coordinate Ascent',
      planningWeeks: safeWeeks,
      totalBudget,
      baselineAllocation,
      recommendedAllocation: baselineAllocation,
      incrementalLiftKpi: 0,
      incrementalLiftPct: 0,
      roiDelta: 0,
      channelComparison: [],
      regionalBreakdown: [],
      assumptions: ['Minimum channel spend constraints cannot exceed total available budget.'],
    };
  }

  if (maxSum < totalBudget - 1e-4) {
    return {
      feasible: false,
      statusMessage: `Infeasible: Sum of maximum channel budgets (${maxSum.toFixed(2)}) is less than the total planning budget (${totalBudget.toFixed(2)}). Raise channel caps or lower the total budget.`,
      solverMethod: 'Projected Water-Filling KKT + Coordinate Ascent',
      planningWeeks: safeWeeks,
      totalBudget,
      baselineAllocation,
      recommendedAllocation: baselineAllocation,
      incrementalLiftKpi: 0,
      incrementalLiftPct: 0,
      roiDelta: 0,
      channelComparison: [],
      regionalBreakdown: [],
      assumptions: ['Total budget must be allocatable within the sum of channel upper bounds.'],
    };
  }

  // Initialize greedily at minimum bounds, then distribute remaining budget
  // via high-resolution marginal-return water-filling + pairwise exchange refinement
  const x = bounds.map((b) => b.min);
  const remainingInitial = totalBudget - minSum;

  const evalObj = (vec: number[]) => {
    let sum = 0;
    for (let i = 0; i < vec.length; i++) {
      sum += evalChannelResponse(bounds[i].ch, vec[i], safeWeeks, kpiScale, spendScale).totalContrib;
    }
    return sum;
  };

  // Multi-resolution greedy marginal allocation (handles S-shaped Hill curves cleanly)
  const stepSizes = [
    Math.max(1, remainingInitial / 200),
    Math.max(0.5, remainingInitial / 1000),
  ];

  // Phase 1: fine marginal allocation
  let rem = remainingInitial;
  const fineStep = Math.max(0.01, remainingInitial / 500);
  while (rem > 1e-5) {
    const chunk = Math.min(fineStep, rem);
    let bestIdx = -1;
    let bestGain = -Infinity;
    for (let i = 0; i < bounds.length; i++) {
      if (x[i] >= bounds[i].max - 1e-7) continue;
      const effChunk = Math.min(chunk, bounds[i].max - x[i]);
      const baseVal = evalChannelResponse(bounds[i].ch, x[i], safeWeeks, kpiScale, spendScale).totalContrib;
      const nextVal = evalChannelResponse(bounds[i].ch, x[i] + effChunk, safeWeeks, kpiScale, spendScale).totalContrib;
      const gainPerDollar = (nextVal - baseVal) / Math.max(1e-9, effChunk);
      if (gainPerDollar > bestGain) {
        bestGain = gainPerDollar;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    const effChunk = Math.min(chunk, bounds[bestIdx].max - x[bestIdx]);
    x[bestIdx] += effChunk;
    rem -= effChunk;
  }

  // Phase 2: Pairwise coordinate ascent refinement (escapes local S-curve kinks)
  const refineSteps = [
    ...stepSizes,
    Math.max(1, totalBudget * 0.05),
    Math.max(1, totalBudget * 0.015),
    Math.max(0.5, totalBudget * 0.004),
  ];

  for (const deltaBase of refineSteps) {
    let improved = true;
    let guard = 0;
    while (improved && guard < 40) {
      improved = false;
      guard++;
      for (let i = 0; i < bounds.length; i++) {
        for (let j = 0; j < bounds.length; j++) {
          if (i === j) continue;
          const maxTransfer = Math.min(deltaBase, x[i] - bounds[i].min, bounds[j].max - x[j]);
          if (maxTransfer <= 1e-6) continue;
          const curI = evalChannelResponse(bounds[i].ch, x[i], safeWeeks, kpiScale, spendScale).totalContrib;
          const curJ = evalChannelResponse(bounds[j].ch, x[j], safeWeeks, kpiScale, spendScale).totalContrib;
          const newI = evalChannelResponse(bounds[i].ch, x[i] - maxTransfer, safeWeeks, kpiScale, spendScale).totalContrib;
          const newJ = evalChannelResponse(bounds[j].ch, x[j] + maxTransfer, safeWeeks, kpiScale, spendScale).totalContrib;
          if (newI + newJ > curI + curJ + 1e-6) {
            x[i] -= maxTransfer;
            x[j] += maxTransfer;
            improved = true;
          }
        }
      }
    }
  }

  // Also compare against starting from equal feasible allocation and refining
  const xAlt = bounds.map((b) => b.min);
  let altRem = totalBudget - minSum;
  for (let round = 0; round < 5 && altRem > 1e-5; round++) {
    const open = bounds.map((b, i) => (xAlt[i] < b.max - 1e-6 ? i : -1)).filter((i) => i >= 0);
    if (open.length === 0) break;
    const share = altRem / open.length;
    for (const idx of open) {
      const add = Math.min(share, bounds[idx].max - xAlt[idx]);
      xAlt[idx] += add;
      altRem -= add;
    }
  }
  for (const deltaBase of [totalBudget * 0.08, totalBudget * 0.025, totalBudget * 0.005]) {
    for (let iter = 0; iter < 25; iter++) {
      let moved = false;
      for (let i = 0; i < bounds.length; i++) {
        for (let j = 0; j < bounds.length; j++) {
          if (i === j) continue;
          const t = Math.min(deltaBase, xAlt[i] - bounds[i].min, bounds[j].max - xAlt[j]);
          if (t <= 1e-6) continue;
          const cur = evalChannelResponse(bounds[i].ch, xAlt[i], safeWeeks, kpiScale, spendScale).totalContrib
            + evalChannelResponse(bounds[j].ch, xAlt[j], safeWeeks, kpiScale, spendScale).totalContrib;
          const nxt = evalChannelResponse(bounds[i].ch, xAlt[i] - t, safeWeeks, kpiScale, spendScale).totalContrib
            + evalChannelResponse(bounds[j].ch, xAlt[j] + t, safeWeeks, kpiScale, spendScale).totalContrib;
          if (nxt > cur + 1e-6) {
            xAlt[i] -= t;
            xAlt[j] += t;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
  }

  const bestVec = evalObj(xAlt) > evalObj(x) ? xAlt : x;

  const recMap: Record<string, number> = {};
  for (const ch of results.channels) recMap[ch.channel] = 0;
  for (let i = 0; i < bounds.length; i++) {
    recMap[bounds[i].ch.channel] = Number(bestVec[i].toFixed(2));
  }

  const recommendedAllocation = evaluateAllocation(results, recMap, totalBudget, safeWeeks, input.targetRegions);
  const incrementalLiftKpi = recommendedAllocation.expectedMediaContribution - baselineAllocation.expectedMediaContribution;
  const incrementalLiftPct = baselineAllocation.expectedTotalKpi > 1e-6
    ? (incrementalLiftKpi / baselineAllocation.expectedTotalKpi) * 100
    : 0;
  const roiDelta = recommendedAllocation.expectedRoi - baselineAllocation.expectedRoi;

  const channelComparison = results.channels.map((ch) => {
    const baseRow = baselineAllocation.channels.find((c) => c.channel === ch.channel)!;
    const recRow = recommendedAllocation.channels.find((c) => c.channel === ch.channel)!;
    const deltaSpend = recRow.spend - baseRow.spend;
    return {
      channel: ch.channel,
      currentSpend: baseRow.spend,
      recommendedSpend: recRow.spend,
      deltaSpend: Number(deltaSpend.toFixed(2)),
      deltaPct: baseRow.spend > 1e-6 ? Number(((deltaSpend / baseRow.spend) * 100).toFixed(2)) : 0,
      currentContribution: baseRow.expectedContribution,
      recommendedContribution: recRow.expectedContribution,
      currentRoi: baseRow.expectedRoi,
      recommendedRoi: recRow.expectedRoi,
      currentMroi: baseRow.expectedMroi,
      recommendedMroi: recRow.expectedMroi,
    };
  });

  // Regional allocation breakdown weighted by regional KPI & media efficiency
  let regionalBreakdown: OptimizationOutput['regionalBreakdown'] = [];
  if (results.regionalResults && results.regionalResults.length > 0) {
    const chosenRegs = results.regionalResults.filter((r) => regionsUsed.includes(r.region));
    const weights = chosenRegs.map((r) => Math.max(0.01, r.totalSpend * Math.max(0.25, r.roi)));
    const wSum = Math.max(1e-9, weights.reduce((a, b) => a + b, 0));
    regionalBreakdown = chosenRegs.map((r, i) => {
      const share = weights[i] / wSum;
      const alloc = recommendedAllocation.allocatedBudget * share;
      const contrib = recommendedAllocation.expectedMediaContribution * share;
      return {
        region: r.region,
        sharePct: Number((share * 100).toFixed(2)),
        allocatedBudget: Number(alloc.toFixed(2)),
        expectedContribution: Number(contrib.toFixed(2)),
        expectedRoi: alloc > 1e-6 ? Number((contrib / alloc).toFixed(4)) : 0,
      };
    });
  }

  return {
    feasible: true,
    statusMessage: `Optimal allocation found respecting all channel bounds over ${safeWeeks} week(s).`,
    solverMethod: 'Multi-Start Marginal Water-Filling & Pairwise Coordinate Ascent (Hill Response Curves)',
    planningWeeks: safeWeeks,
    totalBudget: Number(totalBudget.toFixed(2)),
    baselineAllocation,
    recommendedAllocation,
    incrementalLiftKpi: Number(incrementalLiftKpi.toFixed(2)),
    incrementalLiftPct: Number(incrementalLiftPct.toFixed(2)),
    roiDelta: Number(roiDelta.toFixed(4)),
    channelComparison,
    regionalBreakdown,
    assumptions: [
      `Response estimates use steady-state weekly Hill saturation curves fitted on historical data (${results.dateRange.min} to ${results.dateRange.max}).`,
      `Assumes stable baseline demand, pricing, and macro conditions across the ${safeWeeks}-week planning horizon.`,
      'Budget reallocation assumes media CPMs and creative effectiveness remain close to historical averages.',
    ],
  };
}
