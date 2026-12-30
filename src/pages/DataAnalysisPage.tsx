import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  BookmarkPlus,
  CheckCircle2,
  Lock,
  Play,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { SavedScenariosPanel } from '../components/SavedScenariosPanel';
import { useApp } from '../context/AppContext';
import {
  computeCombinedSummary,
  computeDatasetFingerprint,
  repoDeleteModel,
  repoDeleteScenario,
  repoDuplicateScenario,
  repoGetModelWithResults,
  repoListDatasets,
  repoListModels,
  repoListScenarios,
  repoLoadProjectDatasetBundles,
  repoSaveScenario,
  repoSaveTrainedModel,
  repoUpdateScenario,
  trainModelOnServer,
} from '../services/dataRepository';
import { formatCurrency, formatPercent, formatRoi, getChannelColor } from '../utils/format';
import type {
  AnalysisScenarioConfig,
  CombinedDatasetSummary,
  DatasetRecord,
  ModelConfig,
  ModelResults,
  ModelSummary,
  ProjectSummary,
  SavedScenario,
} from '../types';

type AnalysisTab = 'basic' | 'hierarchical' | 'saturation';

function saturationBadgeStyle(level?: 'Below saturation' | 'Near saturation' | 'Above saturation'): string {
  if (level === 'Above saturation') {
    return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900';
  }
  if (level === 'Near saturation') {
    return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900';
  }
  return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900';
}

export function DataAnalysisPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { reloadProject } = useOutletContext<{ project: ProjectSummary | null; reloadProject: () => void }>();
  const { activeUid, settings, showToast } = useApp();

  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [datasetFingerprint, setDatasetFingerprint] = useState('');
  const [combinedSummary, setCombinedSummary] = useState<CombinedDatasetSummary | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string | null>(searchParams.get('model'));
  const [modelResults, setModelResults] = useState<ModelResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingResults, setLoadingResults] = useState(false);

  const [activeTab, setActiveTab] = useState<AnalysisTab>('basic');
  const [selectedRegion, setSelectedRegion] = useState<string>('');
  const [viewDateStart, setViewDateStart] = useState('');
  const [viewDateEnd, setViewDateEnd] = useState('');
  const [selectedChannelsFilter, setSelectedChannelsFilter] = useState<string[]>([]);
  const [fitChartType, setFitChartType] = useState<'line' | 'area' | 'bar'>('line');
  const [decompChartType, setDecompChartType] = useState<'area' | 'bar'>('area');
  const [contribChartType, setContribChartType] = useState<'bar' | 'line'>('bar');

  // Save analysis scenario modal
  const [saveScenarioOpen, setSaveScenarioOpen] = useState(false);
  const [saveScenarioName, setSaveScenarioName] = useState('');
  const [savingScenario, setSavingScenario] = useState(false);

  // Train modal
  const [trainOpen, setTrainOpen] = useState(false);
  const [trainName, setTrainName] = useState('');
  const [modelType, setModelType] = useState<'national' | 'hierarchical'>('national');
  const [kpiColumn, setKpiColumn] = useState('');
  const [mediaChannels, setMediaChannels] = useState<string[]>([]);
  const [controlColumns, setControlColumns] = useState<string[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [adstockMaxLag, setAdstockMaxLag] = useState(6);
  const [adstockDecayMin, setAdstockDecayMin] = useState(0.05);
  const [adstockDecayMax, setAdstockDecayMax] = useState(0.8);
  const [saturationSlopeMin, setSaturationSlopeMin] = useState(0.6);
  const [saturationSlopeMax, setSaturationSlopeMax] = useState(2.4);
  const [includeTrend, setIncludeTrend] = useState(true);
  const [includeSeasonality, setIncludeSeasonality] = useState(true);
  const [seasonalityHarmonics, setSeasonalityHarmonics] = useState(2);
  const [ridgeAlpha, setRidgeAlpha] = useState(1.0);
  const [hierarchicalShrinkage, setHierarchicalShrinkage] = useState(2.5);
  const [trainingSubmitting, setTrainingSubmitting] = useState(false);
  const [loadingCombinedForModal, setLoadingCombinedForModal] = useState(false);

  const refreshAll = useCallback(async (preferModelId?: string) => {
    if (!projectId) return;
    setLoading(true);
    try {
      const [dsList, modelList, scList] = await Promise.all([
        repoListDatasets(activeUid, projectId),
        repoListModels(activeUid, projectId),
        repoListScenarios(activeUid, projectId),
      ]);
      setDatasets(dsList);
      setDatasetFingerprint(computeDatasetFingerprint(dsList));
      setModels(modelList);
      setScenarios(scList);
      const target = preferModelId
        ?? (searchParams.get('model') && modelList.some((m) => m.id === searchParams.get('model')) ? searchParams.get('model') : null)
        ?? modelList.find((m) => m.status === 'completed')?.id
        ?? modelList[0]?.id
        ?? null;
      setSelectedModelId(target);

      if (dsList.length > 0) {
        const bundles = await repoLoadProjectDatasetBundles(activeUid, projectId);
        if (bundles.length > 0) {
          const summary = await computeCombinedSummary(bundles).catch(() => null);
          setCombinedSummary(summary);
        } else {
          setCombinedSummary(null);
        }
      } else {
        setCombinedSummary(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load analysis data', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeUid, projectId, searchParams, showToast]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const activeModel = models.find((m) => m.id === selectedModelId) ?? null;

  useEffect(() => {
    if (!projectId || !activeModel || activeModel.status !== 'completed') {
      setModelResults(null);
      return;
    }
    setLoadingResults(true);
    repoGetModelWithResults(activeUid, projectId, activeModel.id)
      .then((res) => {
        if (!res) {
          setModelResults(null);
          return;
        }
        setModelResults(res.results);
        if (res.results.regionalResults && res.results.regionalResults.length > 0) {
          setSelectedRegion((prev) =>
            res.results.regionalResults!.some((r) => r.region === prev) ? prev : res.results.regionalResults![0].region
          );
        }
      })
      .catch((err) => {
        setModelResults(null);
        showToast(err instanceof Error ? err.message : 'Failed to load model results', 'error');
      })
      .finally(() => setLoadingResults(false));
  }, [activeUid, projectId, activeModel, showToast]);

  async function openTrainModal() {
    if (!projectId || datasets.length === 0) return;
    setTrainName('');
    setTrainOpen(true);
    setLoadingCombinedForModal(true);
    try {
      const bundles = await repoLoadProjectDatasetBundles(activeUid, projectId);
      const summary = bundles.length > 0 ? await computeCombinedSummary(bundles) : null;
      setCombinedSummary(summary);
      const activeDs = datasets.find((d) => d.isActive) ?? datasets[0];
      const defaultKpi = activeDs.mapping?.kpiColumn ?? activeDs.columns.find((c) => c.dtype === 'number')?.name ?? '';
      setKpiColumn(defaultKpi);
      if (summary) {
        setMediaChannels(summary.mediaChannels);
        setControlColumns(summary.controlColumns);
        setStartDate(summary.dateRange.min ?? '');
        setEndDate(summary.dateRange.max ?? '');
        setModelType(summary.regions.length >= 2 ? 'hierarchical' : 'national');
      } else {
        setMediaChannels(activeDs.mapping?.mediaColumns ?? []);
        setControlColumns(activeDs.mapping?.controlColumns ?? []);
        setStartDate(activeDs.dateMin ?? '');
        setEndDate(activeDs.dateMax ?? '');
        setModelType(activeDs.validation?.isValidForHierarchical ? 'hierarchical' : 'national');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not inspect combined datasets', 'error');
    } finally {
      setLoadingCombinedForModal(false);
    }
  }

  async function handleStartTraining() {
    if (!projectId || datasets.length === 0) return;
    setTrainingSubmitting(true);
    setTrainOpen(false);
    try {
      const bundles = await repoLoadProjectDatasetBundles(activeUid, projectId);
      if (bundles.length === 0) {
        throw new Error('No mapped datasets available to train on. Verify column mapping in Data Management.');
      }
      const config: ModelConfig = {
        name: trainName.trim() || `${modelType === 'hierarchical' ? 'Hierarchical' : 'Base'} MMM (${bundles.length} file${bundles.length === 1 ? '' : 's'})`,
        modelType,
        kpiColumn,
        mediaChannels: mediaChannels.length > 0 ? mediaChannels : combinedSummary?.mediaChannels ?? [],
        controlColumns,
        startDate: startDate || null,
        endDate: endDate || null,
        adstockMaxLag,
        adstockDecayMin,
        adstockDecayMax,
        saturationSlopeMin,
        saturationSlopeMax,
        includeTrend,
        includeSeasonality,
        seasonalityHarmonics,
        ridgeAlpha,
        hierarchicalShrinkage,
        marginalThreshold: settings.saturationMarginalThreshold ?? 1.0,
      };
      const trained = await trainModelOnServer(bundles, config);
      const savedDatasetKey = bundles.length === 1 ? bundles[0].id : 'combined';
      const saved = await repoSaveTrainedModel(activeUid, projectId, savedDatasetKey, trained.config, trained.results);
      setModels((prev) => [saved, ...prev]);
      setSelectedModelId(saved.id);
      setModelResults(trained.results);
      setSearchParams({ model: saved.id });
      if (trained.results.regionalResults && trained.results.regionalResults.length > 0) {
        setSelectedRegion(trained.results.regionalResults[0].region);
      }
      reloadProject();
      showToast(`Model "${saved.name}" trained on ${bundles.length} combined dataset${bundles.length === 1 ? '' : 's'}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Model training failed', 'error');
    } finally {
      setTrainingSubmitting(false);
    }
  }

  async function handleDeleteModel(id: string) {
    if (!projectId) return;
    try {
      await repoDeleteModel(activeUid, projectId, id);
      await refreshAll();
      reloadProject();
      showToast('Model deleted', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete model', 'error');
    }
  }

  async function handleSaveAnalysisScenario(e: React.FormEvent) {
    e.preventDefault();
    if (!projectId || !activeModel || !modelResults || !saveScenarioName.trim()) return;
    setSavingScenario(true);
    try {
      const config: AnalysisScenarioConfig = {
        activeTab,
        modelType: modelResults.modelType,
        dateRange: {
          start: viewDateStart || modelResults.dateRange.min,
          end: viewDateEnd || modelResults.dateRange.max,
        },
        selectedRegions: selectedRegion ? [selectedRegion] : modelResults.regions,
        selectedChannels:
          selectedChannelsFilter.length > 0
            ? selectedChannelsFilter
            : modelResults.channels.map((c) => c.channel),
        chartTypes: {
          fitChart: fitChartType,
          decompositionChart: decompChartType,
          contributionChart: contribChartType,
        },
        filters: {
          activeTab,
          region: selectedRegion || null,
          dateStart: viewDateStart || null,
          dateEnd: viewDateEnd || null,
        },
        summaryMetrics: {
          rSquared: modelResults.metrics.rSquared,
          mape: modelResults.metrics.mape,
          blendedRoi: modelResults.metrics.blendedRoi,
          totalMediaSpend: modelResults.metrics.totalMediaSpend,
          mediaSharePct: modelResults.metrics.mediaSharePct,
          weeksCount: modelResults.weeksCount,
        },
      };
      const saved = await repoSaveScenario(activeUid, projectId, {
        modelId: activeModel.id,
        name: saveScenarioName.trim(),
        scenarioType: 'analysis',
        totalBudget: 0,
        planningStart: config.dateRange.start,
        planningEnd: config.dateRange.end,
        allocations: {},
        constraints: null,
        results: { summaryMetrics: config.summaryMetrics ?? {} },
        analysisConfig: config,
        datasetFingerprint,
      });
      setScenarios((prev) => [saved, ...prev]);
      setSaveScenarioOpen(false);
      setSaveScenarioName('');
      showToast(`Saved analysis scenario "${saved.name}"`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save analysis scenario', 'error');
    } finally {
      setSavingScenario(false);
    }
  }

  function handleOpenScenario(sc: SavedScenario) {
    if (sc.scenarioType !== 'analysis') {
      navigate(`/workspaces/${projectId}/grow?scenario=${sc.id}`);
      return;
    }
    if (sc.modelId && models.some((m) => m.id === sc.modelId)) {
      setSelectedModelId(sc.modelId);
      setSearchParams({ model: sc.modelId });
    }
    const cfg = sc.analysisConfig;
    if (cfg) {
      setActiveTab(cfg.activeTab);
      setViewDateStart(cfg.dateRange?.start ?? '');
      setViewDateEnd(cfg.dateRange?.end ?? '');
      if (cfg.selectedRegions?.length) setSelectedRegion(cfg.selectedRegions[0]);
      setSelectedChannelsFilter(cfg.selectedChannels ?? []);
      if (cfg.chartTypes) {
        setFitChartType(cfg.chartTypes.fitChart);
        setDecompChartType(cfg.chartTypes.decompositionChart);
        setContribChartType(cfg.chartTypes.contributionChart);
      }
    }
    showToast(`Opened scenario "${sc.name}"`, 'info');
  }

  async function handleRenameScenario(sc: SavedScenario, nextName: string) {
    if (!projectId) return;
    const updated = await repoUpdateScenario(activeUid, projectId, sc.id, { name: nextName });
    setScenarios((prev) => prev.map((x) => (x.id === sc.id ? updated : x)));
    showToast('Scenario renamed', 'success');
  }

  async function handleDuplicateScenario(sc: SavedScenario) {
    if (!projectId) return;
    const copy = await repoDuplicateScenario(activeUid, projectId, sc);
    setScenarios((prev) => [copy, ...prev]);
    showToast(`Duplicated as "${copy.name}"`, 'success');
  }

  async function handleDeleteScenario(sc: SavedScenario) {
    if (!projectId) return;
    await repoDeleteScenario(activeUid, projectId, sc.id);
    setScenarios((prev) => prev.filter((x) => x.id !== sc.id));
    showToast('Scenario deleted', 'success');
  }

  async function handleRecalculateScenario(sc: SavedScenario) {
    if (!projectId) return;
    if (sc.scenarioType !== 'analysis') {
      navigate(`/workspaces/${projectId}/grow?scenario=${sc.id}`);
      return;
    }
    if (!modelResults || !sc.analysisConfig) {
      showToast('Train a model on the latest data first to recalculate this analysis scenario.', 'info');
      return;
    }
    const updatedConfig: AnalysisScenarioConfig = {
      ...sc.analysisConfig,
      summaryMetrics: {
        rSquared: modelResults.metrics.rSquared,
        mape: modelResults.metrics.mape,
        blendedRoi: modelResults.metrics.blendedRoi,
        totalMediaSpend: modelResults.metrics.totalMediaSpend,
        mediaSharePct: modelResults.metrics.mediaSharePct,
        weeksCount: modelResults.weeksCount,
      },
    };
    const updated = await repoUpdateScenario(activeUid, projectId, sc.id, {
      analysisConfig: updatedConfig,
      results: { summaryMetrics: updatedConfig.summaryMetrics },
      datasetFingerprint,
    });
    setScenarios((prev) => prev.map((x) => (x.id === sc.id ? updated : x)));
    showToast(`Recalculated "${sc.name}" on current data`, 'success');
  }

  const filteredTimeSeries = useMemo(() => {
    if (!modelResults) return [];
    return modelResults.timeSeries.filter((row) => {
      if (viewDateStart && row.date < viewDateStart) return false;
      if (viewDateEnd && row.date > viewDateEnd) return false;
      return true;
    });
  }, [modelResults, viewDateStart, viewDateEnd]);

  const displayedChannels = useMemo(() => {
    if (!modelResults) return [];
    if (selectedChannelsFilter.length === 0) return modelResults.channels;
    const hit = modelResults.channels.filter((c) => selectedChannelsFilter.includes(c.channel));
    return hit.length > 0 ? hit : modelResults.channels;
  }, [modelResults, selectedChannelsFilter]);

  const currentRegionResult = useMemo(() => {
    if (!modelResults?.regionalResults?.length) return null;
    return modelResults.regionalResults.find((r) => r.region === selectedRegion) ?? modelResults.regionalResults[0];
  }, [modelResults, selectedRegion]);

  const heatmapMaxRoi = useMemo(() => {
    if (!modelResults?.regionalResults) return 1;
    let mx = 0.1;
    for (const r of modelResults.regionalResults) {
      for (const ch of r.channels) mx = Math.max(mx, ch.roas ?? ch.roi);
    }
    return mx;
  }, [modelResults]);

  const availableKpiColumns = useMemo(() => {
    const set = new Set<string>();
    for (const ds of datasets) {
      if (ds.mapping?.kpiColumn) set.add(ds.mapping.kpiColumn);
      for (const c of ds.columns) {
        if (c.dtype === 'number') set.add(c.name);
      }
    }
    return Array.from(set);
  }, [datasets]);

  const gridStroke = settings.showGridlines ? '#e2e8f0' : 'transparent';

  const periodUnit = modelResults?.cadence === 'monthly' ? 'month' : 'week';
  const saturationGate = modelResults?.saturationGate;
  const isSaturationUnlocked = modelResults
    ? (saturationGate ? saturationGate.isUnlocked : modelResults.weeksCount >= (modelResults.cadence === 'monthly' ? 12 : 52))
    : false;
  const requiredSatPeriods = saturationGate?.requiredPeriods ?? (modelResults?.cadence === 'monthly' ? 12 : 52);
  const actualSatPeriods = saturationGate?.uniquePeriodsCount ?? modelResults?.weeksCount ?? 0;

  if (loading) {
    return <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;
  }

  if (datasets.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Data Analysis</h1>
        <EmptyState
          icon={<Upload className="w-5 h-5" />}
          title="Upload a dataset before training models"
          description="Marketing Mix Modeling requires an uploaded weekly or monthly dataset. Go to Data Management to upload and validate your CSV or Excel files."
          action={
            <Link to={`/workspaces/${projectId}/data`} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn">
              Go to Data Management
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Data Analysis</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {modelResults
              ? `${modelResults.engineLabel} · ${modelResults.dateRange.min} → ${modelResults.dateRange.max} (${modelResults.weeksCount} unique ${periodUnit}s)`
              : `Combines all ${datasets.length} project dataset${datasets.length === 1 ? '' : 's'} automatically before training.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {models.length > 0 && (
            <select
              value={selectedModelId ?? ''}
              onChange={(e) => {
                setSelectedModelId(e.target.value);
                setSearchParams({ model: e.target.value });
              }}
              aria-label="Select trained model"
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 max-w-[260px]"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.modelType === 'hierarchical' ? 'Hierarchical' : 'Base'})
                </option>
              ))}
            </select>
          )}
          {activeModel && !trainingSubmitting && (
            <button
              type="button"
              onClick={() => handleDeleteModel(activeModel.id)}
              aria-label="Delete selected model"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            disabled={!modelResults || trainingSubmitting}
            onClick={() => {
              setSaveScenarioName(`${activeModel?.name || 'Analysis'} — ${activeTab}`);
              setSaveScenarioOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <BookmarkPlus className="w-4 h-4" /> Save Scenario
          </button>
          <button
            type="button"
            disabled={trainingSubmitting}
            onClick={openTrainModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4" /> {trainingSubmitting ? 'Training...' : 'Train Model'}
          </button>
        </div>
      </div>

      {/* Live Training Banner */}
      {trainingSubmitting && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/30 p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">
                Combining datasets and fitting MMM parameters...
              </div>
              <div className="mt-0.5 text-xs text-indigo-700 dark:text-indigo-300">
                Deduplicating by (date, region, channel), detecting cadence, and estimating adstock-Hill curves with 95% confidence bands.
              </div>
            </div>
            <span className="text-xs font-mono font-semibold text-indigo-800 dark:text-indigo-200">Running</span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-indigo-200/70 dark:bg-indigo-900 overflow-hidden">
            <div className="h-full w-2/3 bg-indigo-600 animate-pulse rounded-full" />
          </div>
        </div>
      )}

      {/* Failed state */}
      {activeModel?.status === 'failed' && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 p-5 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-semibold text-red-900 dark:text-red-200">Model training failed</div>
            <p className="mt-1 text-xs text-red-700 dark:text-red-300">{activeModel.errorMessage}</p>
          </div>
        </div>
      )}

      {!modelResults && !trainingSubmitting && !loadingResults ? (
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="No trained model results to display"
          description="Click Train Model to combine all datasets in this workspace, configure KPI and media channels, and fit a Base or Hierarchical Marketing Mix Model."
          action={
            <button type="button" onClick={openTrainModal} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn cursor-pointer">
              Configure &amp; Train Model
            </button>
          }
        />
      ) : loadingResults ? (
        <div className="h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : modelResults && (
        <>
          {/* Three Analysis Tabs */}
          <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
            {[
              { id: 'basic' as const, label: 'Base Model (All Regions)' },
              { id: 'hierarchical' as const, label: 'Hierarchical Model (Regional)' },
              { id: 'saturation' as const, label: 'Saturation Analysis' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
                {tab.id === 'saturation' && !isSaturationUnlocked && (
                  <Lock className="inline w-3.5 h-3.5 ml-1.5 -mt-0.5 text-amber-600" />
                )}
              </button>
            ))}
          </div>

          {/* Warnings strip */}
          {modelResults.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
              {modelResults.warnings.map((w, i) => <div key={i}>• {w}</div>)}
            </div>
          )}

          {/* ================= TAB A: BASE MODEL ================= */}
          {activeTab === 'basic' && (
            <div className="space-y-6">
              {/* Metrics Row */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                {[
                  { label: 'Model R²', value: formatPercent(modelResults.metrics.rSquared * 100, 1) },
                  { label: 'MAPE', value: formatPercent(modelResults.metrics.mape, 2) },
                  { label: 'RMSE', value: formatCurrency(modelResults.metrics.rmse, settings) },
                  { label: 'Media Spend', value: formatCurrency(modelResults.metrics.totalMediaSpend, settings) },
                  { label: 'Media Contrib.', value: formatPercent(modelResults.metrics.mediaSharePct, 1) },
                  { label: 'Blended ROAS', value: formatRoi(modelResults.metrics.blendedRoi) },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
                    <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">{k.value}</div>
                  </div>
                ))}
              </div>

              {/* Baseline Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-sm">
                <div>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">Organic Baseline Contribution:</span>{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatCurrency(modelResults.baseline.totalContribution, settings)}
                  </span>{' '}
                  <span className="text-slate-500 dark:text-slate-400">
                    ({formatPercent(modelResults.baseline.sharePct, 1)} of total {modelResults.kpiColumn})
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {modelResults.regions.length > 1
                    ? `Aggregated across ${modelResults.regions.length} regions`
                    : 'Single-region national series'}
                  {' · '}
                  {saturationGate?.filesUsed.length ?? 1} dataset file{(saturationGate?.filesUsed.length ?? 1) === 1 ? '' : 's'} combined
                </div>
              </div>

              {/* Analysis View Filters & Chart Types */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-end justify-between gap-4 text-xs">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-slate-500 mb-1">From Date</label>
                    <input type="date" value={viewDateStart} onChange={(e) => setViewDateStart(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">To Date</label>
                    <input type="date" value={viewDateEnd} onChange={(e) => setViewDateEnd(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Fit Chart</label>
                    <select value={fitChartType} onChange={(e) => setFitChartType(e.target.value as 'line' | 'area' | 'bar')} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
                      <option value="line">Line</option>
                      <option value="area">Area</option>
                      <option value="bar">Bar</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Decomposition</label>
                    <select value={decompChartType} onChange={(e) => setDecompChartType(e.target.value as 'area' | 'bar')} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
                      <option value="area">Stacked Area</option>
                      <option value="bar">Stacked Bar</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Contribution</label>
                    <select value={contribChartType} onChange={(e) => setContribChartType(e.target.value as 'bar' | 'line')} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
                      <option value="bar">Bar</option>
                      <option value="line">Line</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-500 mr-1">Channels:</span>
                  {modelResults.channels.map((ch) => {
                    const active = selectedChannelsFilter.length === 0 || selectedChannelsFilter.includes(ch.channel);
                    return (
                      <button
                        key={ch.channel}
                        type="button"
                        onClick={() => {
                          setSelectedChannelsFilter((prev) => {
                            const base = prev.length === 0 ? modelResults.channels.map((c) => c.channel) : prev;
                            const next = base.includes(ch.channel)
                              ? base.length > 1 ? base.filter((x) => x !== ch.channel) : base
                              : [...base, ch.channel];
                            return next.length === modelResults.channels.length ? [] : next;
                          });
                        }}
                        className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                          active
                            ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-400'
                        }`}
                      >
                        {ch.channel}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Charts Row 1: Actual vs Predicted + Historical Decomposition */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Actual vs Predicted KPI</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">
                    Observed {modelResults.kpiColumn} compared with model-fitted values across all regions
                  </p>
                  <div className="h-[290px]">
                    <ResponsiveContainer width="100%" height="100%">
                      {fitChartType === 'area' ? (
                        <AreaChart data={filteredTimeSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => String(v).slice(2, 7)} />
                          <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                          <Tooltip formatter={(val: unknown) => formatCurrency(Number(val), settings)} />
                          {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12 }} />}
                          <Area type="monotone" dataKey="actual" name="Actual" stroke="#0f172a" fill="#0f172a" fillOpacity={0.1} strokeWidth={2} />
                          <Area type="monotone" dataKey="predicted" name="Predicted" stroke="#4f46e5" fill="#4f46e5" fillOpacity={0.15} strokeWidth={2} />
                        </AreaChart>
                      ) : fitChartType === 'bar' ? (
                        <BarChart data={filteredTimeSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => String(v).slice(2, 7)} />
                          <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                          <Tooltip formatter={(val: unknown) => formatCurrency(Number(val), settings)} />
                          {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12 }} />}
                          <Bar dataKey="actual" name="Actual" fill="#0f172a" />
                          <Bar dataKey="predicted" name="Predicted" fill="#4f46e5" />
                        </BarChart>
                      ) : (
                        <LineChart data={filteredTimeSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => String(v).slice(2, 7)} />
                          <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                          <Tooltip formatter={(val: unknown) => formatCurrency(Number(val), settings)} />
                          {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12 }} />}
                          <Line type="monotone" dataKey="actual" name="Actual" stroke="#0f172a" strokeWidth={2} dot={false} />
                          <Line type="monotone" dataKey="predicted" name="Predicted" stroke="#4f46e5" strokeWidth={2} strokeDasharray="4 3" dot={false} />
                        </LineChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Historical KPI Decomposition</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">
                    Baseline demand versus incremental marketing contribution over time
                  </p>
                  <div className="h-[290px]">
                    <ResponsiveContainer width="100%" height="100%">
                      {decompChartType === 'bar' ? (
                        <BarChart data={filteredTimeSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => String(v).slice(2, 7)} />
                          <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                          <Tooltip formatter={(val: unknown) => formatCurrency(Number(val), settings)} />
                          {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12 }} />}
                          <Bar dataKey="baseline" stackId="1" name="Baseline" fill="#cbd5e1" />
                          <Bar dataKey="totalMediaContribution" stackId="1" name="Media Contribution" fill="#6366f1" />
                        </BarChart>
                      ) : (
                        <AreaChart data={filteredTimeSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => String(v).slice(2, 7)} />
                          <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                          <Tooltip formatter={(val: unknown) => formatCurrency(Number(val), settings)} />
                          {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12 }} />}
                          <Area type="monotone" dataKey="baseline" stackId="1" name="Baseline" stroke="#94a3b8" fill="#cbd5e1" fillOpacity={0.6} />
                          <Area type="monotone" dataKey="totalMediaContribution" stackId="1" name="Media Contribution" stroke="#4f46e5" fill="#6366f1" fillOpacity={0.55} />
                        </AreaChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Charts Row 2: Channel Contribution + ROAS Comparison */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Channel Incremental Contribution</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Total attributed KPI by marketing channel</p>
                  <div className="h-[280px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={modelResults.channels} layout="vertical" margin={{ left: 10, right: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} />
                        <YAxis type="category" dataKey="channel" tick={{ fontSize: 11 }} width={110} />
                        <Tooltip formatter={(val: unknown) => formatCurrency(Number(val), settings)} />
                        <Bar dataKey="contribution" name="Incremental KPI" radius={[0, 4, 4, 0]}>
                          {modelResults.channels.map((ch, idx) => (
                            <Cell key={ch.channel} fill={getChannelColor(ch.channel, idx, settings)} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Channel ROAS vs Marginal ROAS</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Average ROAS alongside current marginal return on the next unit spent</p>
                  <div className="h-[280px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={modelResults.channels}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                        <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${Number(v).toFixed(1)}x`} />
                        <Tooltip formatter={(val: unknown) => formatRoi(Number(val))} />
                        {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12 }} />}
                        <Bar dataKey="roi" name="Avg ROAS" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="mroi" name="Marginal ROAS" fill="#0284c7" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Charts Row 3: Marketing Spend vs KPI + Channel Share */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Marketing Spend vs Actual KPI</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Period-by-period relationship between total media spend and observed KPI</p>
                  <div className="h-[270px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart margin={{ top: 10, right: 16, left: 0, bottom: 10 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                        <XAxis type="number" dataKey="totalMediaSpend" name="Media Spend" tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} />
                        <YAxis type="number" dataKey="actual" name="Actual KPI" tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                        <Tooltip formatter={(val: unknown) => formatCurrency(Number(val), settings)} cursor={{ strokeDasharray: '3 3' }} />
                        <Scatter name="Observations" data={modelResults.timeSeries} fill="#2563eb" fillOpacity={0.7} />
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Spend Share vs Contribution Share</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Identifies over- or under-indexed marketing channels</p>
                  <div className="h-[270px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={modelResults.channels}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                        <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                        <Tooltip formatter={(val: unknown) => formatPercent(Number(val), 1)} />
                        {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12 }} />}
                        <Bar dataKey="spendSharePct" name="Spend Share %" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="contributionSharePct" name="Contribution Share %" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Channel Performance Table */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Channel Model Parameters, ROAS &amp; Saturation</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="text-left px-5 py-2.5">Channel</th>
                        <th className="text-right px-3 py-2.5">Total Spend</th>
                        <th className="text-right px-3 py-2.5">Contribution</th>
                        <th className="text-right px-3 py-2.5">Share %</th>
                        <th className="text-right px-3 py-2.5">ROAS</th>
                        <th className="text-right px-3 py-2.5">mROAS</th>
                        <th className="text-right px-3 py-2.5">Sat. %</th>
                        <th className="text-right px-3 py-2.5">Saturation Spend</th>
                        <th className="text-right px-5 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {modelResults.channels.map((ch) => (
                        <tr key={ch.channel} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{ch.channel}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatCurrency(ch.totalSpend, settings)}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatCurrency(ch.contribution, settings)}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatPercent(ch.contributionSharePct, 1)}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums font-medium">{formatRoi(ch.roas ?? ch.roi)}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatRoi(ch.mroi)}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatPercent(ch.saturationPct, 1)}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {ch.saturationThresholdReached && ch.saturationThresholdSpend != null
                              ? `${formatCurrency(ch.saturationThresholdSpend, settings)}/${periodUnit === 'month' ? 'mo' : 'wk'}`
                              : (ch.saturationThresholdLabel || 'Not reached in your data')}
                          </td>
                          <td className="px-5 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {ch.saturationLevel || ch.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 text-xs text-slate-500 dark:text-slate-400 space-y-1">
                <div className="font-semibold text-slate-700 dark:text-slate-300">Methodology &amp; Limitations</div>
                {modelResults.limitations.map((l, idx) => <div key={idx}>• {l}</div>)}
              </div>
            </div>
          )}

          {/* ================= TAB B: HIERARCHICAL MODEL ================= */}
          {activeTab === 'hierarchical' && (
            <div className="space-y-6">
              {!modelResults.regionalResults || modelResults.regionalResults.length < 2 ? (
                <EmptyState
                  icon={<SlidersHorizontal className="w-5 h-5" />}
                  title="Hierarchical regional modeling unavailable for this model"
                  description="Regional MMM requires combined datasets with at least 2 distinct regions mapped via the region column and a model trained in Hierarchical mode."
                  action={
                    <button type="button" onClick={openTrainModal} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn cursor-pointer">
                      Train Hierarchical Model
                    </button>
                  }
                />
              ) : (
                <>
                  {/* Plain-language hierarchical explanation */}
                  <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/60 dark:bg-indigo-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <p className="text-sm text-indigo-950 dark:text-indigo-200 leading-relaxed">
                      {modelResults.hierarchicalExplanation
                        || `True empirical-Bayes partial pooling across ${modelResults.regionalResults.length} regions. Regional effects borrow statistical strength from the pooled national curve—especially useful for smaller or low-data markets.`}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <label htmlFor="region-select" className="text-xs font-medium text-indigo-800 dark:text-indigo-300 whitespace-nowrap">
                        Inspect Region:
                      </label>
                      <select
                        id="region-select"
                        value={selectedRegion}
                        onChange={(e) => setSelectedRegion(e.target.value)}
                        className="px-3 py-1.5 text-sm rounded-lg border border-indigo-300 dark:border-indigo-800 bg-white dark:bg-slate-900"
                      >
                        {modelResults.regionalResults.map((r) => (
                          <option key={r.region} value={r.region}>
                            {r.region}{r.isLowData ? ' (Low data)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Selected Region Metrics & Low-data Callout */}
                  {currentRegionResult && (
                    <div className="space-y-4">
                      {currentRegionResult.isLowData && (
                        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
                          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                          <div>
                            <div className="font-semibold">Low-data region: {currentRegionResult.region}</div>
                            <p className="text-xs mt-0.5 text-amber-800 dark:text-amber-300">
                              {currentRegionResult.lowDataReason || 'Limited historical observations or media spend. Estimates rely more heavily on pooled national priors.'}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                        {[
                          { label: `${currentRegionResult.region} ROAS`, value: formatRoi(currentRegionResult.roas ?? currentRegionResult.roi) },
                          { label: 'Media Contrib.', value: formatCurrency(currentRegionResult.mediaContribution, settings) },
                          { label: 'Total Spend', value: formatCurrency(currentRegionResult.totalSpend, settings) },
                          { label: 'Avg Saturation', value: formatPercent(currentRegionResult.avgSaturationPct ?? 0, 1) },
                          { label: 'Region R²', value: formatPercent(currentRegionResult.rSquared * 100, 1) },
                          { label: 'Region MAPE', value: formatPercent(currentRegionResult.mape, 2) },
                        ].map((item) => (
                          <div key={item.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.label}</div>
                            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">{item.value}</div>
                          </div>
                        ))}
                      </div>

                      {currentRegionResult.plainExplanation && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3.5 text-sm text-slate-600 dark:text-slate-300">
                          {currentRegionResult.plainExplanation}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Regional ROAS Heatmap */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 overflow-x-auto">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">Regional ROAS Heatmap</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Estimated channel ROAS across regions (low-data regions are flagged)</p>
                    <table className="w-full text-sm border-separate border-spacing-1">
                      <thead>
                        <tr className="text-xs text-slate-500 dark:text-slate-400">
                          <th className="text-left py-2 pr-3 font-medium">Region</th>
                          <th className="text-right py-2 px-2 font-medium">Periods</th>
                          {modelResults.channels.map((ch) => (
                            <th key={ch.channel} className="text-center py-2 px-2 font-medium">{ch.channel}</th>
                          ))}
                          <th className="text-right py-2 pl-3 font-medium">Blended ROAS</th>
                          <th className="text-right py-2 pl-3 font-medium">R² / MAPE</th>
                        </tr>
                      </thead>
                      <tbody>
                        {modelResults.regionalResults.map((r) => (
                          <tr key={r.region}>
                            <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setSelectedRegion(r.region)}
                                className="hover:underline text-left cursor-pointer"
                              >
                                {r.region}
                              </button>
                              {r.isLowData && (
                                <span className="ml-2 inline-block px-1.5 py-0.5 text-[10px] font-medium rounded border border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                                  Low data
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums text-xs text-slate-500">
                              {r.weeksCount ?? r.weeklySeries.length}
                            </td>
                            {modelResults.channels.map((ch) => {
                              const cell = r.channels.find((c) => c.channel === ch.channel);
                              const roi = cell?.roas ?? cell?.roi ?? 0;
                              const intensity = Math.min(1, Math.max(0.08, roi / heatmapMaxRoi));
                              return (
                                <td
                                  key={ch.channel}
                                  className="py-2.5 px-3 text-center font-mono tabular-nums text-xs rounded-md"
                                  style={{
                                    backgroundColor: `rgba(79, 70, 229, ${intensity * 0.72})`,
                                    color: intensity > 0.55 ? '#ffffff' : '#0f172a',
                                  }}
                                >
                                  {formatRoi(roi)}
                                </td>
                              );
                            })}
                            <td className="py-2 pl-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                              {formatRoi(r.roas ?? r.roi)}
                            </td>
                            <td className="py-2 pl-3 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                              {formatPercent(r.rSquared * 100, 0)} / {formatPercent(r.mape, 1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Regional charts grid */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">National vs Regional ROAS Comparison</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Regional blended ROAS relative to the pooled national benchmark</p>
                      <div className="h-[270px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={modelResults.regionalResults}>
                            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                            <XAxis dataKey="region" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${Number(v).toFixed(1)}x`} />
                            <Tooltip formatter={(v: unknown) => formatRoi(Number(v))} />
                            <ReferenceLine y={modelResults.metrics.blendedRoi} stroke="#dc2626" strokeDasharray="4 4" label={{ value: 'National', position: 'insideTopRight', fontSize: 11, fill: '#dc2626' }} />
                            <Bar dataKey="roi" name="Regional ROAS" fill="#4f46e5" radius={[4, 4, 0, 0]}>
                              {modelResults.regionalResults.map((r) => (
                                <Cell key={r.region} fill={r.isLowData ? '#f59e0b' : '#4f46e5'} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {currentRegionResult && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {currentRegionResult.region} — Actual vs Predicted KPI
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4 tabular-nums">
                          R² {formatPercent(currentRegionResult.rSquared * 100, 1)} · MAPE {formatPercent(currentRegionResult.mape, 1)} · RMSE {formatCurrency(currentRegionResult.rmse, settings)}
                        </p>
                        <div className="h-[270px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={currentRegionResult.weeklySeries}>
                              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                              <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => String(v).slice(2, 7)} />
                              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                              <Tooltip formatter={(v: unknown) => formatCurrency(Number(v), settings)} />
                              <Line type="monotone" dataKey="actual" name="Actual" stroke="#0f172a" strokeWidth={2} dot={false} />
                              <Line type="monotone" dataKey="predicted" name="Predicted" stroke="#4f46e5" strokeWidth={2} strokeDasharray="4 3" dot={false} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Region KPI vs Spend & Channel Contribution */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Region-wise KPI vs Media Spend</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Total KPI scale alongside media investment per region</p>
                      <div className="h-[270px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={modelResults.regionalResults}>
                            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                            <XAxis dataKey="region" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                            <Tooltip formatter={(v: unknown) => formatCurrency(Number(v), settings)} />
                            {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12 }} />}
                            <Bar dataKey="totalKpi" name="Total KPI" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="totalSpend" name="Media Spend" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {currentRegionResult && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {currentRegionResult.region} — Channel Contribution
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Attributed incremental KPI by channel inside this region</p>
                        <div className="h-[270px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={currentRegionResult.channels}>
                              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                              <XAxis dataKey="channel" tick={{ fontSize: 11 }} />
                              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })} width={64} />
                              <Tooltip formatter={(v: unknown) => formatCurrency(Number(v), settings)} />
                              <Bar dataKey="contribution" name="Contribution" fill="#0284c7" radius={[4, 4, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Per-region Channel Table with Saturation */}
                  {currentRegionResult && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {currentRegionResult.region} — Per-Channel Contribution, ROAS &amp; Saturation
                        </h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                              <th className="text-left px-5 py-2.5">Channel</th>
                              <th className="text-right px-3 py-2.5">Spend</th>
                              <th className="text-right px-3 py-2.5">Contribution</th>
                              <th className="text-right px-3 py-2.5">ROAS</th>
                              <th className="text-right px-3 py-2.5">mROAS</th>
                              <th className="text-right px-3 py-2.5">Saturation %</th>
                              <th className="text-right px-5 py-2.5">Saturation Spend</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {currentRegionResult.channels.map((ch) => (
                              <tr key={ch.channel}>
                                <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{ch.channel}</td>
                                <td className="px-3 py-3 text-right font-mono tabular-nums">{formatCurrency(ch.totalSpend, settings)}</td>
                                <td className="px-3 py-3 text-right font-mono tabular-nums">{formatCurrency(ch.contribution, settings)}</td>
                                <td className="px-3 py-3 text-right font-mono tabular-nums font-medium">{formatRoi(ch.roas ?? ch.roi)}</td>
                                <td className="px-3 py-3 text-right font-mono tabular-nums">{formatRoi(ch.mroi)}</td>
                                <td className="px-3 py-3 text-right font-mono tabular-nums">
                                  {ch.saturationPct != null ? formatPercent(ch.saturationPct, 1) : '—'}
                                </td>
                                <td className="px-5 py-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                                  {ch.saturationSpend != null
                                    ? `${formatCurrency(ch.saturationSpend, settings)}/${periodUnit === 'month' ? 'mo' : 'wk'}`
                                    : 'Not reached in your data'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ================= TAB C: SATURATION ANALYSIS ================= */}
          {activeTab === 'saturation' && (
            <div className="space-y-6">
              {/* Combined-Dataset Saturation Gate Summary */}
              <div className={`rounded-xl border p-5 ${
                isSaturationUnlocked
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20'
                  : 'border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/25'
              }`}>
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {isSaturationUnlocked ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      )}
                      {isSaturationUnlocked
                        ? 'Saturation Analysis Unlocked'
                        : 'Saturation Analysis Locked — Insufficient Unique Periods'}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {isSaturationUnlocked
                        ? `Combined across ${saturationGate?.filesUsed.length ?? 1} dataset file${(saturationGate?.filesUsed.length ?? 1) === 1 ? '' : 's'}. Only true duplicate rows (same date, region, and channel) were removed.`
                        : (saturationGate?.lockReason
                          || `Requires at least ${requiredSatPeriods} unique ${periodUnit}s (${modelResults.cadence === 'monthly' ? '12 months' : '52 weeks'}). Currently found ${actualSatPeriods} unique ${periodUnit}s.`)}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-4 shrink-0 text-right">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Unique Periods</div>
                      <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {actualSatPeriods} / {requiredSatPeriods} {periodUnit}s
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Date Range</div>
                      <div className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 mt-0.5">
                        {saturationGate?.combinedDateRange.min ?? modelResults.dateRange.min} → {saturationGate?.combinedDateRange.max ?? modelResults.dateRange.max}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Duplicates Removed</div>
                      <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {saturationGate?.duplicatesRemoved ?? 0}
                      </div>
                    </div>
                  </div>
                </div>

                {saturationGate && saturationGate.filesUsed.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-700/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                    {saturationGate.filesUsed.map((f) => (
                      <div key={f.id} className="rounded-lg bg-white/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{f.name}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {f.dateMin ?? '—'} → {f.dateMax ?? '—'}
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                          <div>{f.uniquePeriods} {periodUnit}s</div>
                          <div>{f.rawRows} rows</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!isSaturationUnlocked ? (
                <EmptyState
                  icon={<Lock className="w-5 h-5" />}
                  title={`Need ${Math.max(0, requiredSatPeriods - actualSatPeriods)} more unique ${periodUnit}${requiredSatPeriods - actualSatPeriods === 1 ? '' : 's'} to unlock saturation curves`}
                  description={saturationGate?.lockReason || `Saturation requires 52 unique weeks or 12 unique months after combining all project datasets and removing only true duplicates (same date, region, and channel).`}
                  action={
                    <Link to={`/workspaces/${projectId}/data`} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn">
                      Upload More History
                    </Link>
                  }
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      Showing one spend-vs-sales saturation curve per channel ({modelResults.channels.length} channels) with observed points, fitted Hill curve, 95% confidence band, and marginal return threshold{' '}
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                        {(modelResults.marginalThreshold ?? settings.saturationMarginalThreshold ?? 1.0).toFixed(2)}
                      </span>.
                    </span>
                    <Link to="/settings" className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium">
                      Change threshold in Settings →
                    </Link>
                  </div>

                  {/* ONE GRAPH PER CHANNEL */}
                  <div className="grid grid-cols-1 gap-6">
                    {modelResults.channels.map((ch) => {
                      const thresholdUsed = ch.marginalThresholdUsed ?? modelResults.marginalThreshold ?? settings.saturationMarginalThreshold ?? 1.0;
                      const satLevel = ch.saturationLevel ?? (ch.saturationPct >= 80 ? 'Above saturation' : ch.saturationPct >= 50 ? 'Near saturation' : 'Below saturation');
                      const curveData = ch.saturationCurve.map((pt) => {
                        const lo = pt.ciLow ?? Math.max(0, pt.incrementalKpi * 0.85);
                        const hi = pt.ciHigh ?? pt.incrementalKpi * 1.15;
                        return {
                          spend: pt.spend,
                          incrementalKpi: pt.incrementalKpi,
                          ciBand: [lo, hi] as [number, number],
                          mroi: pt.mroi,
                        };
                      });
                      const scatterPts = ch.dataPoints ?? [];
                      const allSpends = [
                        ...curveData.map((p) => p.spend),
                        ...scatterPts.map((p) => p.spend),
                        ch.avgWeeklySpend,
                        ...(ch.saturationThresholdReached && ch.saturationThresholdSpend != null ? [ch.saturationThresholdSpend] : []),
                      ];
                      const allSales = [
                        ...curveData.map((p) => p.ciBand[1]),
                        ...scatterPts.map((p) => p.sales),
                      ];
                      const xMax = Math.max(1, ...allSpends) * 1.04;
                      const yMax = Math.max(1, ...allSales) * 1.08;
                      const currentContribPerPeriod = ch.contribution / Math.max(1, modelResults.weeksCount);

                      return (
                        <div key={ch.channel} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 mb-4">
                            <div>
                              <div className="flex flex-wrap items-center gap-2.5">
                                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{ch.channel}</h3>
                                <span className={`px-2 py-0.5 text-xs font-medium rounded border ${saturationBadgeStyle(satLevel)}`}>
                                  {satLevel}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                                Half-saturation K = {formatCurrency(ch.halfSaturationK, settings)} · Slope S = {ch.saturationSlope.toFixed(2)} · Threshold spend:{' '}
                                <span className="font-semibold text-slate-700 dark:text-slate-200">
                                  {ch.saturationThresholdReached && ch.saturationThresholdSpend != null
                                    ? `${formatCurrency(ch.saturationThresholdSpend, settings)} / ${periodUnit}`
                                    : (ch.saturationThresholdLabel || 'Not reached in your data')}
                                </span>
                              </p>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-right shrink-0">
                              <div>
                                <div className="text-[11px] text-slate-500">Avg Spend/{periodUnit === 'month' ? 'mo' : 'wk'}</div>
                                <div className="text-xs font-semibold font-mono tabular-nums">{formatCurrency(ch.avgWeeklySpend, settings)}</div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500">Saturation</div>
                                <div className="text-xs font-semibold font-mono tabular-nums">{formatPercent(ch.saturationPct, 1)}</div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500">Avg ROAS</div>
                                <div className="text-xs font-semibold font-mono tabular-nums">{formatRoi(ch.roas ?? ch.roi)}</div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500">Marginal ROAS</div>
                                <div className="text-xs font-semibold font-mono tabular-nums">{formatRoi(ch.mroi)}</div>
                              </div>
                            </div>
                          </div>

                          <div className="h-[320px]">
                            <ResponsiveContainer width="100%" height="100%">
                              <ComposedChart data={curveData} margin={{ top: 18, right: 24, left: 10, bottom: 18 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                                <XAxis
                                  dataKey="spend"
                                  type="number"
                                  domain={[0, xMax]}
                                  tick={{ fontSize: 11 }}
                                  tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })}
                                  label={{ value: `${periodUnit === 'month' ? 'Monthly' : 'Weekly'} Spend`, position: 'insideBottom', offset: -10, fontSize: 11 }}
                                />
                                <YAxis
                                  type="number"
                                  domain={[0, yMax]}
                                  tick={{ fontSize: 11 }}
                                  tickFormatter={(v) => formatCurrency(Number(v), { ...settings, numberFormat: 'compact' })}
                                  width={68}
                                />
                                <Tooltip
                                  formatter={(val: unknown, name: unknown) => {
                                    if (Array.isArray(val)) {
                                      return `${formatCurrency(Number(val[0]), settings)} – ${formatCurrency(Number(val[1]), settings)}`;
                                    }
                                    return formatCurrency(Number(val), settings);
                                  }}
                                  labelFormatter={(l) => `Spend: ${formatCurrency(Number(l), settings)}/${periodUnit}`}
                                />
                                {settings.showLegend && <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />}
                                <Area
                                  type="monotone"
                                  dataKey="ciBand"
                                  name="95% Confidence Band"
                                  stroke="none"
                                  fill="#6366f1"
                                  fillOpacity={0.18}
                                  isAnimationActive={false}
                                />
                                <Line
                                  type="monotone"
                                  dataKey="incrementalKpi"
                                  name="Fitted Saturation Curve"
                                  stroke="#4f46e5"
                                  strokeWidth={2.5}
                                  dot={false}
                                  isAnimationActive={false}
                                />
                                {scatterPts.length > 0 && (
                                  <Scatter
                                    name="Observed Data Points"
                                    data={scatterPts}
                                    dataKey="sales"
                                    fill="#0f172a"
                                    fillOpacity={0.55}
                                    isAnimationActive={false}
                                  />
                                )}
                                <ReferenceLine
                                  x={ch.avgWeeklySpend}
                                  stroke="#dc2626"
                                  strokeDasharray="4 4"
                                  label={{
                                    value: `Current: ${satLevel}`,
                                    position: 'insideTopLeft',
                                    fontSize: 11,
                                    fill: '#dc2626',
                                  }}
                                />
                                {ch.saturationThresholdReached && ch.saturationThresholdSpend != null && (
                                  <ReferenceLine
                                    x={ch.saturationThresholdSpend}
                                    stroke="#d97706"
                                    strokeDasharray="3 3"
                                    label={{
                                      value: `mROAS < ${thresholdUsed.toFixed(1)}`,
                                      position: 'top',
                                      fontSize: 11,
                                      fill: '#d97706',
                                    }}
                                  />
                                )}
                                <ReferenceDot
                                  x={ch.avgWeeklySpend}
                                  y={Math.max(0, Math.min(yMax, currentContribPerPeriod))}
                                  r={5}
                                  fill="#dc2626"
                                  stroke="#ffffff"
                                  strokeWidth={2}
                                />
                              </ComposedChart>
                            </ResponsiveContainer>
                          </div>

                          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300 leading-relaxed space-y-1">
                            <p>
                              {ch.saturationExplanation
                                || (ch.saturationThresholdReached && ch.saturationThresholdSpend != null
                                  ? `At roughly ${formatCurrency(ch.saturationThresholdSpend, settings)} per ${periodUnit}, the extra ${modelResults.kpiColumn} from the next unit of spend falls below ${thresholdUsed.toFixed(2)}.`
                                  : `Not reached in your data — across observed spend levels, extra ${modelResults.kpiColumn} from the next unit spent stays above ${thresholdUsed.toFixed(2)}.`)}
                            </p>
                            {ch.reliabilityNote && (
                              <p className="text-xs text-amber-700 dark:text-amber-400">Note: {ch.reliabilityNote}</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* Saved Scenarios List (Analysis & Budget) */}
      <SavedScenariosPanel
        scenarios={scenarios}
        currentFingerprint={datasetFingerprint}
        settings={settings}
        defaultFilter="analysis"
        onOpen={handleOpenScenario}
        onRename={handleRenameScenario}
        onDuplicate={handleDuplicateScenario}
        onDelete={handleDeleteScenario}
        onRecalculate={handleRecalculateScenario}
        onToast={showToast}
      />

      {/* Save Analysis Scenario Modal */}
      <Modal
        open={saveScenarioOpen}
        onClose={() => setSaveScenarioOpen(false)}
        title="Save Analysis Scenario"
        description="Saves your current tab, model type, date range, regions, channels, filters, and chart types."
      >
        <form onSubmit={handleSaveAnalysisScenario} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Scenario Name</label>
            <input
              type="text"
              required
              value={saveScenarioName}
              onChange={(e) => setSaveScenarioName(e.target.value)}
              placeholder="e.g., Full Year Base Review"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div>Tab: <span className="font-medium capitalize">{activeTab}</span> · Model: <span className="font-medium capitalize">{modelResults?.modelType ?? '—'}</span></div>
            <div>Dates: {viewDateStart || modelResults?.dateRange.min || '—'} → {viewDateEnd || modelResults?.dateRange.max || '—'}</div>
            <div>Channels: {displayedChannels.map((c) => c.channel).join(', ') || 'All'}</div>
            <div>Chart Types: {fitChartType} / {decompChartType} / {contribChartType}</div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setSaveScenarioOpen(false)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={savingScenario} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer">
              {savingScenario ? 'Saving...' : 'Save Scenario'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Train Model Configuration Modal (combines ALL datasets!) */}
      <Modal
        open={trainOpen}
        onClose={() => setTrainOpen(false)}
        title="Configure & Train MMM Model"
        description={`Automatically combines all ${datasets.length} dataset${datasets.length === 1 ? '' : 's'} in this workspace before modeling.`}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          {/* Combined Dataset Summary strip */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5 text-xs space-y-1">
            {loadingCombinedForModal ? (
              <div className="text-slate-500">Inspecting and combining all workspace datasets...</div>
            ) : combinedSummary ? (
              <>
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Combining {combinedSummary.filesUsed.length} file{combinedSummary.filesUsed.length === 1 ? '' : 's'} · {combinedSummary.uniquePeriodsCount} unique {combinedSummary.cadence === 'monthly' ? 'months' : 'weeks'} ({combinedSummary.dateRange.min ?? '—'} → {combinedSummary.dateRange.max ?? '—'})
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {combinedSummary.totalRawRows} total rows · {combinedSummary.duplicatesRemoved} true duplicates removed ·{' '}
                  {combinedSummary.isUnlockedForSaturation ? 'Saturation curves will unlock' : `Saturation locked (needs ${combinedSummary.requiredPeriods} unique ${combinedSummary.cadence === 'monthly' ? 'months' : 'weeks'})`}
                </div>
              </>
            ) : (
              <div className="text-amber-700 dark:text-amber-300">Could not inspect combined datasets. Check column mappings in Data Management.</div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Model Name (optional)</label>
              <input
                type="text"
                value={trainName}
                onChange={(e) => setTrainName(e.target.value)}
                placeholder="e.g., Full History Base MMM"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Model Architecture</label>
              <select
                value={modelType}
                onChange={(e) => setModelType(e.target.value as 'national' | 'hierarchical')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="national">Base Model (All Regions Combined)</option>
                <option value="hierarchical" disabled={(combinedSummary?.regions.length ?? 0) < 2}>
                  Hierarchical Model {(combinedSummary?.regions.length ?? 0) < 2 ? '(needs ≥2 regions)' : `(${combinedSummary?.regions.length} regions)`}
                </option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Target KPI Column</label>
              <select
                value={kpiColumn}
                onChange={(e) => setKpiColumn(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {availableKpiColumns.map((col) => (
                  <option key={col} value={col}>{col}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">End Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </div>
          </div>

          {combinedSummary && combinedSummary.mediaChannels.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                Media Channels ({mediaChannels.length} selected)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {combinedSummary.mediaChannels.map((ch) => (
                  <label key={ch} className="flex items-center gap-2 text-xs px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mediaChannels.includes(ch)}
                      onChange={() => setMediaChannels((prev) => (prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]))}
                      className="accent-indigo-600"
                    />
                    <span className="truncate">{ch}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Adstock Max Lag</label>
              <input type="number" min={0} max={12} value={adstockMaxLag} onChange={(e) => setAdstockMaxLag(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Decay Min (α)</label>
              <input type="number" step={0.05} min={0} max={0.8} value={adstockDecayMin} onChange={(e) => setAdstockDecayMin(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Decay Max (α)</label>
              <input type="number" step={0.05} min={0.1} max={0.9} value={adstockDecayMax} onChange={(e) => setAdstockDecayMax(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Hill Slope Min</label>
              <input type="number" step={0.1} min={0.4} max={2} value={saturationSlopeMin} onChange={(e) => setSaturationSlopeMin(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Hill Slope Max</label>
              <input type="number" step={0.1} min={0.8} max={3.5} value={saturationSlopeMax} onChange={(e) => setSaturationSlopeMax(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Ridge Alpha (λ)</label>
              <input type="number" step={0.1} min={0.05} max={20} value={ridgeAlpha} onChange={(e) => setRidgeAlpha(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={includeTrend} onChange={(e) => setIncludeTrend(e.target.checked)} className="accent-indigo-600" />
              Include linear trend
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={includeSeasonality} onChange={(e) => setIncludeSeasonality(e.target.checked)} className="accent-indigo-600" />
              Fourier seasonality
            </label>
            {includeSeasonality && (
              <label className="flex items-center gap-1.5">
                Harmonics:
                <input type="number" min={1} max={4} value={seasonalityHarmonics} onChange={(e) => setSeasonalityHarmonics(Number(e.target.value))} className="w-12 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
              </label>
            )}
            {modelType === 'hierarchical' && (
              <label className="flex items-center gap-1.5">
                Geo shrinkage:
                <input type="number" step={0.5} min={0.5} max={15} value={hierarchicalShrinkage} onChange={(e) => setHierarchicalShrinkage(Number(e.target.value))} className="w-14 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
              </label>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3">
            <button type="button" onClick={() => setTrainOpen(false)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={loadingCombinedForModal || trainingSubmitting || mediaChannels.length === 0}
              onClick={handleStartTraining}
              className="px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-50 cursor-pointer"
            >
              Start Model Training
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
