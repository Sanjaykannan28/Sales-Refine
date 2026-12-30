import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, BookmarkPlus, Calculator, Download, RotateCcw, TrendingUp } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { SavedScenariosPanel } from '../components/SavedScenariosPanel';
import { useApp } from '../context/AppContext';
import {
  computeDatasetFingerprint,
  optimizeOnServer,
  predictAllocationOnServer,
  repoDeleteScenario,
  repoDuplicateScenario,
  repoGetModelWithResults,
  repoListDatasets,
  repoListModels,
  repoListScenarios,
  repoSaveScenario,
  repoUpdateScenario,
} from '../services/dataRepository';
import { exportScenarioToCsv, exportScenarioToExcel, extractEvaluationFromScenario } from '../utils/exportScenario';
import { currencySymbol, formatCurrency, formatPercent, formatRoi, getChannelColor } from '../utils/format';
import type {
  AllocationEvaluation,
  ChannelConstraint,
  ModelResults,
  ModelSummary,
  OptimizationOutput,
  SavedScenario,
} from '../types';

// Exact client-side Hill saturation evaluator for instant 60fps feedback while backend syncs
function hillSat(x: number, k: number, s: number): number {
  const safeX = Math.max(0, x);
  if (safeX === 0) return 0;
  const xs = Math.pow(safeX, s);
  const ks = Math.pow(Math.max(1e-9, k), s);
  return xs / (ks + xs);
}

function hillMarg(x: number, beta: number, k: number, s: number): number {
  const safeX = Math.max(1e-6, x);
  const safeK = Math.max(1e-9, k);
  const xs = Math.pow(safeX, s);
  const ks = Math.pow(safeK, s);
  return beta * (s * ks * Math.pow(safeX, s - 1)) / ((ks + xs) * (ks + xs));
}

function localEvaluate(
  results: ModelResults,
  allocations: Record<string, number>,
  totalBudget: number,
  planningWeeks: number,
  targetRegions: string[]
): AllocationEvaluation {
  const safeWeeks = Math.max(1, planningWeeks);
  let kpiScale = 1;
  let spendScale = 1;
  if (targetRegions.length > 0 && results.regionalResults && results.regionalResults.length > 0) {
    const sel = results.regionalResults.filter((r) => targetRegions.includes(r.region));
    if (sel.length > 0) {
      const natKpi = Math.max(1e-9, results.regionalResults.reduce((a, b) => a + b.totalKpi, 0));
      const natSpend = Math.max(1e-9, results.regionalResults.reduce((a, b) => a + b.totalSpend, 0));
      kpiScale = sel.reduce((a, b) => a + b.totalKpi, 0) / natKpi;
      spendScale = Math.max(0.05, sel.reduce((a, b) => a + b.totalSpend, 0) / natSpend);
    }
  }
  const weeklyBase = (results.baseline.totalContribution / Math.max(1, results.weeksCount)) * kpiScale;
  const expectedBaselineKpi = weeklyBase * safeWeeks;
  let allocatedBudget = 0;
  let expectedMediaContribution = 0;

  const channels = results.channels.map((ch) => {
    const spend = Math.max(0, allocations[ch.channel] ?? 0);
    allocatedBudget += spend;
    const weeklySpend = spend / safeWeeks;
    const effWeekly = weeklySpend / spendScale;
    const contrib = ch.coefficient * hillSat(effWeekly, ch.halfSaturationK, ch.saturationSlope) * kpiScale * safeWeeks;
    expectedMediaContribution += contrib;
    return {
      channel: ch.channel,
      spend: Number(spend.toFixed(2)),
      weeklySpend: Number(weeklySpend.toFixed(2)),
      sharePct: 0,
      expectedContribution: Number(contrib.toFixed(2)),
      expectedRoi: spend > 1e-6 ? Number((contrib / spend).toFixed(4)) : 0,
      expectedMroi: Number((hillMarg(effWeekly, ch.coefficient, ch.halfSaturationK, ch.saturationSlope) * (kpiScale / spendScale)).toFixed(4)),
      saturationPct: Number((hillSat(effWeekly, ch.halfSaturationK, ch.saturationSlope) * 100).toFixed(2)),
    };
  });
  for (const row of channels) {
    row.sharePct = allocatedBudget > 1e-6 ? Number(((row.spend / allocatedBudget) * 100).toFixed(2)) : 0;
  }

  const expectedTotalKpi = expectedBaselineKpi + expectedMediaContribution;
  const periodRmse = Math.max(0, results.metrics.rmse || 0) * kpiScale;
  const halfWidth95 = periodRmse > 0
    ? 1.96 * periodRmse * Math.sqrt(safeWeeks)
    : expectedTotalKpi * Math.min(0.35, Math.max(0.05, (results.metrics.mape || 10) / 100));
  const mediaShare = expectedTotalKpi > 1e-6 ? Math.min(1, expectedMediaContribution / expectedTotalKpi) : 0;
  const mediaHalf = halfWidth95 * mediaShare;

  return {
    totalBudget,
    allocatedBudget,
    remainingBudget: totalBudget - allocatedBudget,
    planningWeeks: safeWeeks,
    expectedMediaContribution,
    expectedMediaContributionLow: Math.max(0, expectedMediaContribution - mediaHalf),
    expectedMediaContributionHigh: expectedMediaContribution + mediaHalf,
    expectedBaselineKpi,
    expectedTotalKpi,
    expectedTotalKpiLow: Math.max(0, expectedTotalKpi - halfWidth95),
    expectedTotalKpiHigh: expectedTotalKpi + halfWidth95,
    confidenceLevelPct: 95,
    uncertaintyNote: `95% range derived from model fit RMSE (${periodRmse.toFixed(0)}/period) scaled over ${safeWeeks} week(s).`,
    expectedRoi: allocatedBudget > 1e-6 ? expectedMediaContribution / allocatedBudget : 0,
    channels,
  };
}

export function GrowPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { activeUid, settings, showToast } = useApp();

  const [models, setModels] = useState<ModelSummary[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [results, setResults] = useState<ModelResults | null>(null);
  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [datasetFingerprint, setDatasetFingerprint] = useState('');
  const [loading, setLoading] = useState(true);
  const [activeScenarioName, setActiveScenarioName] = useState<string>('');

  // Inputs
  const [totalBudget, setTotalBudget] = useState(0);
  const [planningStart, setPlanningStart] = useState('');
  const [planningEnd, setPlanningEnd] = useState('');
  const [targetRegions, setTargetRegions] = useState<string[]>([]);
  const [constraints, setConstraints] = useState<ChannelConstraint[]>([]);
  const [optimizing, setOptimizing] = useState(false);

  // Optimization output & manual sliders + synced type boxes
  const [optResult, setOptResult] = useState<OptimizationOutput | null>(null);
  const [manualAllocations, setManualAllocations] = useState<Record<string, number>>({});
  const [manualInputText, setManualInputText] = useState<Record<string, string>>({});
  const [serverManualEval, setServerManualEval] = useState<AllocationEvaluation | null>(null);
  const [syncingManual, setSyncingManual] = useState(false);
  const [viewMode, setViewMode] = useState<'optimized' | 'manual'>('optimized');

  // Save scenario modal
  const [saveOpen, setSaveOpen] = useState(false);
  const [scenarioName, setScenarioName] = useState('');
  const [savingScenario, setSavingScenario] = useState(false);

  const predictSeqRef = useRef(0);
  const pendingOpenScenarioRef = useRef<SavedScenario | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const [mList, sList, dsList] = await Promise.all([
        repoListModels(activeUid, projectId),
        repoListScenarios(activeUid, projectId),
        repoListDatasets(activeUid, projectId),
      ]);
      const completed = mList.filter((m) => m.status === 'completed');
      setModels(completed);
      setScenarios(sList);
      setDatasetFingerprint(computeDatasetFingerprint(dsList));
      if (completed.length > 0) {
        setSelectedModelId((prev) => (completed.some((m) => m.id === prev) ? prev : completed[0].id));
      }
      const queryScenarioId = searchParams.get('scenario');
      if (queryScenarioId) {
        const match = sList.find((x) => x.id === queryScenarioId && x.scenarioType !== 'analysis');
        if (match) pendingOpenScenarioRef.current = match;
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load optimizer data', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeUid, projectId, searchParams, showToast]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!projectId || !selectedModelId) {
      setResults(null);
      return;
    }
    repoGetModelWithResults(activeUid, projectId, selectedModelId)
      .then((res) => {
        if (!res) {
          setResults(null);
          return;
        }
        const r = res.results;
        setResults(r);
        const weeks = settings.defaultPlanningWeeks || 12;
        const avgPeriodBudget = Math.round((r.metrics.totalMediaSpend / Math.max(1, r.weeksCount)) * weeks);
        setTotalBudget(avgPeriodBudget);

        const today = new Date();
        const end = new Date(today.getTime() + weeks * 7 * 86400000);
        setPlanningStart(today.toISOString().slice(0, 10));
        setPlanningEnd(end.toISOString().slice(0, 10));
        setTargetRegions(r.regions ?? []);

        const initConstraints: ChannelConstraint[] = r.channels.map((ch) => {
          const share = ch.totalSpend / Math.max(1e-9, r.metrics.totalMediaSpend);
          const baseSpend = avgPeriodBudget * share;
          return {
            channel: ch.channel,
            minSpend: Math.round(baseSpend * 0.4),
            maxSpend: Math.round(Math.max(baseSpend * 2.2, avgPeriodBudget * (settings.defaultMaxSharePct / 100))),
            included: true,
          };
        });
        setConstraints(initConstraints);

        const initAlloc: Record<string, number> = {};
        const initText: Record<string, string> = {};
        for (const ch of r.channels) {
          const val = Math.round(avgPeriodBudget * (ch.totalSpend / Math.max(1e-9, r.metrics.totalMediaSpend)));
          initAlloc[ch.channel] = val;
          initText[ch.channel] = String(val);
        }
        setManualAllocations(initAlloc);
        setManualInputText(initText);
        setOptResult(null);
        setServerManualEval(null);
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to load model results', 'error'));
  }, [activeUid, projectId, selectedModelId, settings.defaultMaxSharePct, settings.defaultPlanningWeeks, showToast]);

  const planningWeeks = useMemo(() => {
    if (!planningStart || !planningEnd) return settings.defaultPlanningWeeks || 12;
    const ms = Date.parse(planningEnd) - Date.parse(planningStart);
    return Math.max(1, Math.min(104, Math.round(ms / (7 * 86400000)) || 1));
  }, [planningStart, planningEnd, settings.defaultPlanningWeeks]);

  // Debounced server sync for manual slider/type-box changes
  useEffect(() => {
    if (!results || Object.keys(manualAllocations).length === 0) return;
    const seq = ++predictSeqRef.current;
    const timer = setTimeout(async () => {
      setSyncingManual(true);
      try {
        const evalRes = await predictAllocationOnServer(results, {
          totalBudget,
          planningWeeks,
          targetRegions: results.regionalResults?.length ? targetRegions : undefined,
          allocations: manualAllocations,
        });
        if (predictSeqRef.current === seq) {
          setServerManualEval(evalRes);
        }
      } catch {
        // Keep instant client estimate if server call fails transiently
      } finally {
        if (predictSeqRef.current === seq) setSyncingManual(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [results, manualAllocations, totalBudget, planningWeeks, targetRegions]);

  const localManualEvaluation = useMemo(() => {
    if (!results) return null;
    return localEvaluate(results, manualAllocations, totalBudget, planningWeeks, targetRegions);
  }, [results, manualAllocations, totalBudget, planningWeeks, targetRegions]);

  const manualEvaluation = serverManualEval ?? localManualEvaluation;

  const baselineEvaluation = useMemo(() => {
    if (!results) return null;
    const histTotal = Math.max(1e-9, results.metrics.totalMediaSpend);
    const map: Record<string, number> = {};
    for (const ch of results.channels) map[ch.channel] = totalBudget * (ch.totalSpend / histTotal);
    return localEvaluate(results, map, totalBudget, planningWeeks, targetRegions);
  }, [results, totalBudget, planningWeeks, targetRegions]);

  async function handleRunOptimization() {
    if (!results || totalBudget <= 0) return;
    setOptimizing(true);
    try {
      const output = await optimizeOnServer(results, {
        totalBudget,
        planningWeeks,
        targetRegions: results.regionalResults?.length ? targetRegions : undefined,
        objective: settings.defaultObjective,
        constraints,
      });
      setOptResult(output);
      if (output.feasible) {
        const nextManual: Record<string, number> = {};
        const nextText: Record<string, string> = {};
        for (const ch of output.recommendedAllocation.channels) {
          const v = Math.round(ch.spend);
          nextManual[ch.channel] = v;
          nextText[ch.channel] = String(v);
        }
        setManualAllocations(nextManual);
        setManualInputText(nextText);
        setServerManualEval(output.recommendedAllocation);
        setViewMode('optimized');
        showToast('Optimal budget allocation computed', 'success');
      } else {
        showToast(output.statusMessage, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Optimization failed', 'error');
    } finally {
      setOptimizing(false);
    }
  }

  function handleSliderChange(channel: string, nextValue: number) {
    const rounded = Math.max(0, Math.round(nextValue));
    setManualAllocations((prev) => ({ ...prev, [channel]: rounded }));
    setManualInputText((prev) => ({ ...prev, [channel]: String(rounded) }));
    setServerManualEval(null);
    setViewMode('manual');
  }

  function handleTypeBoxChange(channel: string, raw: string) {
    setManualInputText((prev) => ({ ...prev, [channel]: raw }));
    setViewMode('manual');
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= 0) {
      setManualAllocations((prev) => ({ ...prev, [channel]: Math.round(parsed) }));
      setServerManualEval(null);
    }
  }

  function handleTypeBoxBlur(channel: string) {
    const val = Math.max(0, Math.round(manualAllocations[channel] ?? 0));
    setManualInputText((prev) => ({ ...prev, [channel]: String(val) }));
  }

  function handleScaleToBudget() {
    if (!results || totalBudget <= 0) return;
    const sum = Object.values(manualAllocations).reduce((a, b) => a + Math.max(0, b), 0);
    const next: Record<string, number> = {};
    const nextText: Record<string, string> = {};
    if (sum <= 0) {
      const equal = Math.round(totalBudget / Math.max(1, results.channels.length));
      for (const ch of results.channels) {
        next[ch.channel] = equal;
        nextText[ch.channel] = String(equal);
      }
    } else {
      let running = 0;
      results.channels.forEach((ch, idx) => {
        const val = idx === results.channels.length - 1
          ? Math.max(0, Math.round(totalBudget - running))
          : Math.round((Math.max(0, manualAllocations[ch.channel] ?? 0) / sum) * totalBudget);
        running += val;
        next[ch.channel] = val;
        nextText[ch.channel] = String(val);
      });
    }
    setManualAllocations(next);
    setManualInputText(nextText);
    setServerManualEval(null);
    setViewMode('manual');
  }

  function handleResetManualToBaseline() {
    if (!results) return;
    const histTotal = Math.max(1e-9, results.metrics.totalMediaSpend);
    const map: Record<string, number> = {};
    const textMap: Record<string, string> = {};
    for (const ch of results.channels) {
      const v = Math.round(totalBudget * (ch.totalSpend / histTotal));
      map[ch.channel] = v;
      textMap[ch.channel] = String(v);
    }
    setManualAllocations(map);
    setManualInputText(textMap);
    setServerManualEval(null);
    setViewMode('manual');
  }

  async function handleSaveScenario(e: React.FormEvent) {
    e.preventDefault();
    if (!projectId || !selectedModelId || !scenarioName.trim() || !results) return;
    setSavingScenario(true);
    try {
      const useOptimized = viewMode === 'optimized' && optResult?.feasible;
      const allocations = useOptimized
        ? Object.fromEntries(optResult!.recommendedAllocation.channels.map((c) => [c.channel, c.spend]))
        : manualAllocations;
      const serverEval = await predictAllocationOnServer(results, {
        totalBudget,
        planningWeeks,
        targetRegions: results.regionalResults?.length ? targetRegions : undefined,
        allocations,
      });
      await repoSaveScenario(activeUid, projectId, {
        modelId: selectedModelId,
        name: scenarioName.trim(),
        scenarioType: useOptimized ? 'optimized' : 'manual',
        totalBudget,
        planningStart: planningStart || null,
        planningEnd: planningEnd || null,
        allocations,
        constraints,
        results: useOptimized ? optResult : serverEval,
        datasetFingerprint,
      });
      setActiveScenarioName(scenarioName.trim());
      setSaveOpen(false);
      setScenarioName('');
      await loadWorkspace();
      showToast('Budget scenario saved', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save scenario', 'error');
    } finally {
      setSavingScenario(false);
    }
  }

  function applySavedScenario(sc: SavedScenario) {
    if (sc.scenarioType === 'analysis') {
      navigate(`/workspaces/${projectId}/analysis?model=${sc.modelId}`);
      return;
    }
    if (sc.modelId && models.some((m) => m.id === sc.modelId) && sc.modelId !== selectedModelId) {
      pendingOpenScenarioRef.current = sc;
      setSelectedModelId(sc.modelId);
      return;
    }
    setActiveScenarioName(sc.name);
    setTotalBudget(sc.totalBudget);
    if (sc.planningStart) setPlanningStart(sc.planningStart);
    if (sc.planningEnd) setPlanningEnd(sc.planningEnd);
    if (sc.constraints && sc.constraints.length > 0) setConstraints(sc.constraints);
    const nextAlloc: Record<string, number> = { ...(sc.allocations || {}) };
    const nextText: Record<string, string> = {};
    for (const [k, v] of Object.entries(nextAlloc)) nextText[k] = String(Math.round(v));
    setManualAllocations(nextAlloc);
    setManualInputText(nextText);
    const { evaluation, optimization } = extractEvaluationFromScenario(sc);
    if (optimization?.feasible) {
      setOptResult(optimization);
      setServerManualEval(optimization.recommendedAllocation);
      setViewMode('optimized');
    } else if (evaluation) {
      setOptResult(null);
      setServerManualEval(evaluation);
      setViewMode('manual');
    }
    showToast(`Opened scenario "${sc.name}"`, 'info');
  }

  useEffect(() => {
    if (results && pendingOpenScenarioRef.current && pendingOpenScenarioRef.current.modelId === selectedModelId) {
      const sc = pendingOpenScenarioRef.current;
      pendingOpenScenarioRef.current = null;
      applySavedScenario(sc);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, selectedModelId]);

  async function handleRenameScenario(sc: SavedScenario, nextName: string) {
    if (!projectId) return;
    const updated = await repoUpdateScenario(activeUid, projectId, sc.id, { name: nextName });
    setScenarios((prev) => prev.map((x) => (x.id === sc.id ? updated : x)));
    if (activeScenarioName === sc.name) setActiveScenarioName(updated.name);
    showToast('Scenario renamed', 'success');
  }

  async function handleDuplicateScenario(sc: SavedScenario) {
    if (!projectId) return;
    const copy = await repoDuplicateScenario(activeUid, projectId, sc);
    setScenarios((prev) => [copy, ...prev]);
    showToast(`Duplicated as "${copy.name}"`, 'success');
  }

  async function handleDeleteScenarioByObj(sc: SavedScenario) {
    if (!projectId) return;
    await repoDeleteScenario(activeUid, projectId, sc.id);
    setScenarios((prev) => prev.filter((x) => x.id !== sc.id));
    showToast('Scenario deleted', 'success');
  }

  async function handleRecalculateScenario(sc: SavedScenario) {
    if (!projectId || !results) {
      showToast('Load a trained model first to recalculate this scenario.', 'error');
      return;
    }
    const weeks = sc.planningStart && sc.planningEnd
      ? Math.max(1, Math.min(104, Math.round((Date.parse(sc.planningEnd) - Date.parse(sc.planningStart)) / (7 * 86400000)) || 12))
      : planningWeeks;
    if (sc.scenarioType === 'optimized' && sc.constraints && sc.constraints.length > 0) {
      const out = await optimizeOnServer(results, {
        totalBudget: sc.totalBudget,
        planningWeeks: weeks,
        targetRegions: results.regionalResults?.length ? targetRegions : undefined,
        objective: settings.defaultObjective,
        constraints: sc.constraints,
      });
      const updated = await repoUpdateScenario(activeUid, projectId, sc.id, {
        results: out,
        allocations: out.feasible
          ? Object.fromEntries(out.recommendedAllocation.channels.map((c) => [c.channel, c.spend]))
          : sc.allocations,
        datasetFingerprint,
      });
      setScenarios((prev) => prev.map((x) => (x.id === sc.id ? updated : x)));
      showToast(`Recalculated "${sc.name}" on current data`, 'success');
    } else {
      const ev = await predictAllocationOnServer(results, {
        totalBudget: sc.totalBudget,
        planningWeeks: weeks,
        targetRegions: results.regionalResults?.length ? targetRegions : undefined,
        allocations: sc.allocations,
      });
      const updated = await repoUpdateScenario(activeUid, projectId, sc.id, {
        results: ev,
        datasetFingerprint,
      });
      setScenarios((prev) => prev.map((x) => (x.id === sc.id ? updated : x)));
      showToast(`Recalculated "${sc.name}" on current data`, 'success');
    }
  }

  function handleExportActive(format: 'csv' | 'xlsx') {
    if (!results) {
      showToast('Train a model and create a budget plan before exporting.', 'error');
      return;
    }
    const currentEval = viewMode === 'optimized' && optResult?.feasible ? optResult.recommendedAllocation : manualEvaluation;
    if (!currentEval || currentEval.channels.length === 0) {
      showToast('No budget plan exists yet. Run Optimization or set channel spend first.', 'error');
      return;
    }
    try {
      const name = activeScenarioName || `${viewMode === 'optimized' && optResult?.feasible ? 'Optimized' : 'Manual'}_Plan_${planningWeeks}w`;
      const payload = {
        scenarioName: name,
        scenarioType: (viewMode === 'optimized' && optResult?.feasible ? 'optimized' : 'manual') as 'optimized' | 'manual',
        savedDate: new Date().toISOString(),
        planningStart: planningStart || null,
        planningEnd: planningEnd || null,
        planningWeeks,
        totalBudget,
        evaluation: currentEval,
        optimization: viewMode === 'optimized' && optResult?.feasible ? optResult : null,
        constraints,
        modelResults: results,
        currency: settings.currency,
      };
      const file = format === 'csv' ? exportScenarioToCsv(payload) : exportScenarioToExcel(payload);
      showToast(`Exported ${file}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  }

  if (loading) {
    return <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;
  }

  if (models.length === 0 || !results) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Grow — Budget Optimization</h1>
        <EmptyState
          icon={<TrendingUp className="w-5 h-5" />}
          title="Train a model to unlock budget optimization"
          description="The Grow optimizer computes mathematically optimal channel allocations directly from your trained model's fitted Hill saturation curves."
          action={
            <Link to={`/workspaces/${projectId}/analysis`} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn">
              Go to Data Analysis
            </Link>
          }
        />
      </div>
    );
  }

  const periodUnit = results.cadence === 'monthly' ? 'mo' : 'wk';
  const periodWeeksFactor = results.cadence === 'monthly' ? Math.max(1, planningWeeks / 4.345) : planningWeeks;

  const formatSatSpend = (ch: ModelResults['channels'][number]) => {
    if (ch.saturationThresholdReached && ch.saturationThresholdSpend != null) {
      return `${formatCurrency(ch.saturationThresholdSpend, settings)}/${periodUnit}`;
    }
    return ch.saturationThresholdLabel || 'Not reached in your data';
  };

  const activeEval = viewMode === 'optimized' && optResult?.feasible ? optResult.recommendedAllocation : manualEvaluation!;
  const liftVsBaseline = activeEval.expectedMediaContribution - (baselineEvaluation?.expectedMediaContribution ?? 0);
  const liftPctVsBaseline = baselineEvaluation && baselineEvaluation.expectedTotalKpi > 0
    ? (liftVsBaseline / baselineEvaluation.expectedTotalKpi) * 100
    : 0;

  const comparisonData = results.channels.map((ch) => {
    const baseRow = baselineEvaluation?.channels.find((c) => c.channel === ch.channel);
    const activeRow = activeEval.channels.find((c) => c.channel === ch.channel);
    const deltaSpend = (activeRow?.spend ?? 0) - (baseRow?.spend ?? 0);
    return {
      channel: ch.channel,
      currentSpend: baseRow?.spend ?? 0,
      plannedSpend: activeRow?.spend ?? 0,
      deltaSpend,
      currentRoi: baseRow?.expectedRoi ?? 0,
      plannedRoi: activeRow?.expectedRoi ?? 0,
      currentMroi: baseRow?.expectedMroi ?? 0,
      plannedMroi: activeRow?.expectedMroi ?? 0,
      plannedContribution: activeRow?.expectedContribution ?? 0,
      plannedSatPct: activeRow?.saturationPct ?? 0,
      saturationLabel: formatSatSpend(ch),
      horizonSatSpend: ch.saturationThresholdReached && ch.saturationThresholdSpend != null
        ? ch.saturationThresholdSpend * periodWeeksFactor
        : null,
    };
  });

  const kpiComparisonData = [
    { name: 'Historical Split', baseline: baselineEvaluation?.expectedBaselineKpi ?? 0, media: baselineEvaluation?.expectedMediaContribution ?? 0 },
    { name: viewMode === 'optimized' && optResult?.feasible ? 'Optimized Plan' : 'Manual Plan', baseline: activeEval.expectedBaselineKpi, media: activeEval.expectedMediaContribution },
  ];

  const isOverBudget = activeEval.remainingBudget < -1;
  const gridStroke = settings.showGridlines ? '#e2e8f0' : 'transparent';

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Grow — Budget Optimization</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Maximize incremental {results.kpiColumn} using fitted diminishing-returns curves and custom channel constraints.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={selectedModelId}
            onChange={(e) => setSelectedModelId(e.target.value)}
            aria-label="Model for optimization"
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 max-w-[240px]"
          >
            {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button
            type="button"
            disabled={!activeEval || activeEval.channels.length === 0 || activeEval.allocatedBudget <= 0}
            onClick={() => handleExportActive('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            type="button"
            disabled={!activeEval || activeEval.channels.length === 0 || activeEval.allocatedBudget <= 0}
            onClick={() => handleExportActive('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" /> Excel
          </button>
          <button
            type="button"
            onClick={() => {
              setScenarioName(activeScenarioName || `${viewMode === 'optimized' ? 'Optimized' : 'Manual'} Plan (${planningWeeks}w)`);
              setSaveOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <BookmarkPlus className="w-4 h-4" /> Save Scenario
          </button>
          <button
            type="button"
            disabled={optimizing}
            onClick={handleRunOptimization}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Calculator className="w-4 h-4" />
            {optimizing ? 'Optimizing...' : 'Run Optimization'}
          </button>
        </div>
      </div>

      {/* Inputs + Synced Sliders & Constraints */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Total Budget ({currencySymbol(settings.currency)})
            </label>
            <input
              type="number"
              min={0}
              step={1000}
              value={totalBudget}
              onChange={(e) => setTotalBudget(Math.max(0, Number(e.target.value)))}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Planning Start Date</label>
            <input
              type="date"
              value={planningStart}
              onChange={(e) => setPlanningStart(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Planning End Date</label>
            <input
              type="date"
              value={planningEnd}
              onChange={(e) => setPlanningEnd(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Horizon</label>
            <div className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 font-mono tabular-nums">
              {planningWeeks} week{planningWeeks === 1 ? '' : 's'}
            </div>
          </div>
        </div>

        {results.regionalResults && results.regionalResults.length >= 2 && (
          <div>
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Target Regions</div>
            <div className="flex flex-wrap gap-2">
              {results.regionalResults.map((r) => {
                const active = targetRegions.includes(r.region);
                return (
                  <button
                    key={r.region}
                    type="button"
                    onClick={() =>
                      setTargetRegions((prev) =>
                        prev.includes(r.region)
                          ? prev.length > 1 ? prev.filter((x) => x !== r.region) : prev
                          : [...prev, r.region]
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      active ? 'border-indigo-500 accent-soft-bg' : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {r.region}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Channel constraints + mobile-friendly synced sliders & numeric boxes */}
        <div className="overflow-x-auto pt-2 border-t border-slate-100 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="text-left py-2 pr-2">Use</th>
                <th className="text-left py-2 pr-3">Channel</th>
                <th className="text-right py-2 px-2">Saturation Spend</th>
                <th className="text-right py-2 px-2">Min Spend</th>
                <th className="text-right py-2 px-2">Max Spend</th>
                <th className="text-left py-2 pl-3 min-w-[200px]">Allocation Slider</th>
                <th className="text-right py-2 pl-3">Planned ({currencySymbol(settings.currency)})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {constraints.map((c, idx) => {
                const chMeta = results.channels.find((ch) => ch.channel === c.channel);
                const optPlanned = optResult?.recommendedAllocation.channels.find((r) => r.channel === c.channel)?.spend;
                const displayValue = viewMode === 'optimized' && optResult?.feasible && optPlanned != null
                  ? Math.round(optPlanned)
                  : manualAllocations[c.channel] ?? 0;
                const sliderMax = Math.max(totalBudget, c.maxSpend, displayValue, 100);
                const satText = chMeta ? formatSatSpend(chMeta) : '—';
                const inputVal = viewMode === 'optimized' && optResult?.feasible && optPlanned != null
                  ? String(Math.round(optPlanned))
                  : (manualInputText[c.channel] ?? String(manualAllocations[c.channel] ?? 0));

                return (
                  <tr key={c.channel}>
                    <td className="py-3 pr-2">
                      <input
                        type="checkbox"
                        checked={c.included}
                        onChange={(e) => {
                          const next = [...constraints];
                          next[idx] = { ...c, included: e.target.checked };
                          setConstraints(next);
                        }}
                        className="w-4 h-4 accent-indigo-600 cursor-pointer"
                      />
                    </td>
                    <td className="py-3 pr-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">{c.channel}</td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {satText}
                    </td>
                    <td className="py-3 px-2 text-right">
                      <input
                        type="number"
                        min={0}
                        value={c.minSpend}
                        disabled={!c.included}
                        onChange={(e) => {
                          const next = [...constraints];
                          next[idx] = { ...c, minSpend: Math.max(0, Number(e.target.value)) };
                          setConstraints(next);
                        }}
                        className="w-24 px-2 py-1.5 text-xs text-right rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums disabled:opacity-40"
                      />
                    </td>
                    <td className="py-3 px-2 text-right">
                      <input
                        type="number"
                        min={0}
                        value={c.maxSpend}
                        disabled={!c.included}
                        onChange={(e) => {
                          const next = [...constraints];
                          next[idx] = { ...c, maxSpend: Math.max(0, Number(e.target.value)) };
                          setConstraints(next);
                        }}
                        className="w-24 px-2 py-1.5 text-xs text-right rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums disabled:opacity-40"
                      />
                    </td>
                    <td className="py-2 pl-3 min-w-[200px]">
                      <div className="flex items-center min-h-[40px]">
                        <input
                          type="range"
                          aria-label={`${c.channel} spend slider`}
                          min={0}
                          max={sliderMax}
                          step={Math.max(1, Math.round(sliderMax / 250))}
                          value={Math.min(sliderMax, Math.max(0, displayValue))}
                          onChange={(e) => handleSliderChange(c.channel, Number(e.target.value))}
                          className="w-full h-2.5 rounded-lg bg-slate-200 dark:bg-slate-700 accent-indigo-600 cursor-pointer touch-pan-x"
                        />
                      </div>
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <input
                        type="number"
                        aria-label={`${c.channel} planned spend`}
                        min={0}
                        step={100}
                        value={inputVal}
                        onChange={(e) => handleTypeBoxChange(c.channel, e.target.value)}
                        onBlur={() => handleTypeBoxBlur(c.channel)}
                        className="w-28 px-2.5 py-1.5 text-xs text-right rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums font-medium"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('optimized')}
              disabled={!optResult?.feasible}
              className={`px-3 py-1 rounded-md font-medium cursor-pointer disabled:opacity-40 ${
                viewMode === 'optimized' && optResult?.feasible ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Optimized Plan
            </button>
            <button
              type="button"
              onClick={() => setViewMode('manual')}
              className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                viewMode === 'manual' || !optResult?.feasible ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Manual Sliders
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4 tabular-nums font-mono text-slate-600 dark:text-slate-400">
            <span>Allocated: {formatCurrency(activeEval.allocatedBudget, settings)}</span>
            <span className={isOverBudget ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
              {isOverBudget ? 'Over by: ' : 'Remaining: '}
              {formatCurrency(Math.abs(activeEval.remainingBudget), settings)}
            </span>
            {syncingManual && viewMode === 'manual' && (
              <span className="font-sans text-[11px] text-indigo-600 dark:text-indigo-400">Updating...</span>
            )}
            {Math.abs(activeEval.remainingBudget) > 10 && viewMode === 'manual' && (
              <button
                type="button"
                onClick={handleScaleToBudget}
                className="font-sans text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
              >
                Fit to budget
              </button>
            )}
            <button type="button" onClick={handleResetManualToBaseline} className="inline-flex items-center gap-1 font-sans text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 cursor-pointer">
              <RotateCcw className="w-3.5 h-3.5" /> Reset sliders
            </button>
          </div>
        </div>
      </div>

      {/* Infeasible warning */}
      {optResult && !optResult.feasible && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 p-4 flex items-start gap-3 text-sm text-red-800 dark:text-red-300">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{optResult.statusMessage}</span>
        </div>
      )}

      {/* Results KPI Strip (with 95% Expected Sales Range) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          {
            label: 'Expected Total Sales',
            value: formatCurrency(activeEval.expectedTotalKpi, settings),
            sub: activeEval.expectedTotalKpiLow != null && activeEval.expectedTotalKpiHigh != null
              ? `95% range: ${formatCurrency(activeEval.expectedTotalKpiLow, { ...settings, numberFormat: 'compact' })} – ${formatCurrency(activeEval.expectedTotalKpiHigh, { ...settings, numberFormat: 'compact' })}`
              : undefined,
          },
          { label: 'Media Contribution', value: formatCurrency(activeEval.expectedMediaContribution, settings) },
          { label: 'Lift vs Historical Split', value: `${liftVsBaseline >= 0 ? '+' : ''}${formatCurrency(liftVsBaseline, settings)}` },
          { label: 'KPI Lift %', value: `${liftPctVsBaseline >= 0 ? '+' : ''}${formatPercent(liftPctVsBaseline, 2)}` },
          { label: 'Expected Blended ROAS', value: formatRoi(activeEval.expectedRoi) },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">{k.value}</div>
            {k.sub && <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">{k.sub}</div>}
          </div>
        ))}
      </div>

      {/* Budget Optimization Channel Comparison Table with Saturation Spend */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Budget Allocation &amp; Saturation Spend by Channel
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="text-left px-5 py-2.5">Channel</th>
                <th className="text-right px-3 py-2.5">Current</th>
                <th className="text-right px-3 py-2.5">Planned</th>
                <th className="text-right px-3 py-2.5">Change</th>
                <th className="text-right px-3 py-2.5">Saturation Spend</th>
                <th className="text-right px-3 py-2.5">Sat. %</th>
                <th className="text-right px-3 py-2.5">Exp. ROAS</th>
                <th className="text-right px-5 py-2.5">Exp. mROAS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {comparisonData.map((row) => (
                <tr key={row.channel} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{row.channel}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">{formatCurrency(row.currentSpend, settings)}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums font-medium">{formatCurrency(row.plannedSpend, settings)}</td>
                  <td className={`px-3 py-3 text-right font-mono tabular-nums text-xs ${row.deltaSpend > 1 ? 'text-emerald-600 dark:text-emerald-400' : row.deltaSpend < -1 ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}`}>
                    {row.deltaSpend >= 0 ? '+' : ''}{formatCurrency(row.deltaSpend, settings)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {row.saturationLabel}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">{formatPercent(row.plannedSatPct, 1)}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">{formatRoi(row.plannedRoi)}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{formatRoi(row.plannedMroi)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5 Comparison Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">1. Current vs Recommended Budget</h3>
          <div className="h-[270px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                <Tooltip formatter={(v: unknown) => formatCurrency(Number(v), settings)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="currentSpend" name="Current Split" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="plannedSpend" name="Planned Allocation" fill="#4f46e5" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">2. Current vs Expected KPI</h3>
          <div className="h-[270px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={kpiComparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={68} />
                <Tooltip formatter={(v: unknown) => formatCurrency(Number(v), settings)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="baseline" stackId="a" name="Baseline KPI" fill="#cbd5e1" />
                <Bar dataKey="media" stackId="a" name="Incremental Media KPI" fill="#4f46e5" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">3. Expected ROAS Comparison</h3>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${Number(v).toFixed(1)}x`} />
                <Tooltip formatter={(v: unknown) => formatRoi(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="currentRoi" name="Current ROAS" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="plannedRoi" name="Expected ROAS" fill="#0284c7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">4. Marginal Returns (mROAS) Comparison</h3>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${Number(v).toFixed(1)}x`} />
                <Tooltip formatter={(v: unknown) => formatRoi(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="currentMroi" name="Current mROAS" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="plannedMroi" name="Planned mROAS" fill="#059669" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Chart 5: Channel Allocation Breakdown */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">5. Channel Allocation Share &amp; Contribution</h3>
        <div className="h-[250px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={activeEval.channels} layout="vertical" margin={{ left: 12, right: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}%`} domain={[0, 100]} />
              <YAxis type="category" dataKey="channel" tick={{ fontSize: 11 }} width={110} />
              <Tooltip formatter={(v: unknown) => formatPercent(Number(v), 1)} />
              <Bar dataKey="sharePct" name="Budget Share %" radius={[0, 4, 4, 0]}>
                {activeEval.channels.map((ch, idx) => (
                  <Cell key={ch.channel} fill={getChannelColor(ch.channel, idx, settings)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Saved Scenarios Comparison Panel */}
      <SavedScenariosPanel
        scenarios={scenarios}
        currentFingerprint={datasetFingerprint}
        settings={settings}
        defaultFilter="budget"
        modelResultsMap={selectedModelId && results ? { [selectedModelId]: results } : {}}
        onOpen={applySavedScenario}
        onRename={handleRenameScenario}
        onDuplicate={handleDuplicateScenario}
        onDelete={handleDeleteScenarioByObj}
        onRecalculate={handleRecalculateScenario}
        onToast={showToast}
      />

      <Modal open={saveOpen} onClose={() => setSaveOpen(false)} title="Save Budget Scenario">
        <form onSubmit={handleSaveScenario} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Scenario Name</label>
            <input
              type="text"
              required
              value={scenarioName}
              onChange={(e) => setScenarioName(e.target.value)}
              placeholder="e.g., Q4 Growth Mix v1"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setSaveOpen(false)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={savingScenario} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer">
              {savingScenario ? 'Saving...' : 'Save Scenario'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
