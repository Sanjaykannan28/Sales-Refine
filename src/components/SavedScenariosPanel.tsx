import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Modal } from './Modal';
import { extractEvaluationFromScenario, exportScenarioToCsv, exportScenarioToExcel } from '../utils/exportScenario';
import { formatCurrency, formatPercent, formatRelativeDate, formatRoi } from '../utils/format';
import type { AppSettings, ModelResults, SavedScenario } from '../types';

interface SavedScenariosPanelProps {
  scenarios: SavedScenario[];
  currentFingerprint: string;
  settings: AppSettings;
  defaultFilter?: 'all' | 'analysis' | 'budget';
  modelResultsMap?: Record<string, ModelResults>;
  onOpen: (scenario: SavedScenario) => void;
  onRename: (scenario: SavedScenario, nextName: string) => Promise<void>;
  onDuplicate: (scenario: SavedScenario) => Promise<void>;
  onDelete: (scenario: SavedScenario) => Promise<void>;
  onRecalculate?: (scenario: SavedScenario) => Promise<void>;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  title?: string;
}

function getDurationWeeks(sc: SavedScenario): number {
  const { evaluation } = extractEvaluationFromScenario(sc);
  if (evaluation?.planningWeeks) return evaluation.planningWeeks;
  if (sc.planningStart && sc.planningEnd) {
    const ms = Date.parse(sc.planningEnd) - Date.parse(sc.planningStart);
    return Math.max(1, Math.round(ms / (7 * 86400000)) || 1);
  }
  return 12;
}

function typeLabel(t: SavedScenario['scenarioType']): string {
  if (t === 'analysis') return 'Analysis';
  if (t === 'optimized') return 'Optimized Budget';
  if (t === 'manual') return 'Manual Budget';
  return 'Baseline Budget';
}

export function SavedScenariosPanel({
  scenarios,
  currentFingerprint,
  settings,
  defaultFilter = 'all',
  modelResultsMap = {},
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
  onRecalculate,
  onToast,
  title = 'Saved Scenarios',
}: SavedScenariosPanelProps) {
  const [filter, setFilter] = useState<'all' | 'analysis' | 'budget'>(defaultFilter);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  const [renameTarget, setRenameTarget] = useState<SavedScenario | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filter === 'all') return scenarios;
    if (filter === 'analysis') return scenarios.filter((s) => s.scenarioType === 'analysis');
    return scenarios.filter((s) => s.scenarioType !== 'analysis');
  }, [scenarios, filter]);

  const selectedForCompare = useMemo(
    () => scenarios.filter((s) => compareIds.includes(s.id)).slice(0, 3),
    [scenarios, compareIds]
  );

  function isStale(sc: SavedScenario): boolean {
    if (!currentFingerprint || !sc.datasetFingerprint) return false;
    return sc.datasetFingerprint !== currentFingerprint;
  }

  function toggleCompare(id: string) {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) {
        onToast('Select up to 3 scenarios to compare side by side.', 'info');
        return prev;
      }
      return [...prev, id];
    });
  }

  async function handleConfirmRename(e: React.FormEvent) {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    setBusyId(renameTarget.id);
    try {
      await onRename(renameTarget, renameValue.trim());
      setRenameTarget(null);
      setRenameValue('');
    } finally {
      setBusyId(null);
    }
  }

  function handleExport(sc: SavedScenario, format: 'csv' | 'xlsx') {
    const { evaluation, optimization } = extractEvaluationFromScenario(sc);
    if (!evaluation) {
      onToast('Only budget scenarios with an allocation plan can be exported to CSV/Excel.', 'error');
      return;
    }
    try {
      const payload = {
        scenarioName: sc.name,
        scenarioType: sc.scenarioType,
        savedDate: sc.updatedAt || sc.createdAt,
        planningStart: sc.planningStart,
        planningEnd: sc.planningEnd,
        planningWeeks: getDurationWeeks(sc),
        totalBudget: sc.totalBudget,
        evaluation,
        optimization,
        constraints: sc.constraints,
        modelResults: modelResultsMap[sc.modelId] ?? null,
        currency: settings.currency,
        isStale: isStale(sc),
      };
      const file = format === 'csv' ? exportScenarioToCsv(payload) : exportScenarioToExcel(payload);
      onToast(`Exported ${file}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
            {([
              { id: 'all', label: `All (${scenarios.length})` },
              { id: 'budget', label: `Budget (${scenarios.filter((s) => s.scenarioType !== 'analysis').length})` },
              { id: 'analysis', label: `Analysis (${scenarios.filter((s) => s.scenarioType === 'analysis').length})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  filter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={selectedForCompare.length < 2}
          onClick={() => setCompareOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
        >
          <Columns2 className="w-3.5 h-3.5" />
          Compare Selected ({selectedForCompare.length}/3)
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No saved scenarios yet. Click <strong>Save Scenario</strong> to store your analysis filters or budget plan.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="w-10 px-3 py-2.5 text-center">Cmp</th>
                <th className="text-left px-3 py-2.5">Scenario Name</th>
                <th className="text-left px-3 py-2.5">Type</th>
                <th className="text-right px-3 py-2.5">Budget / Scope</th>
                <th className="text-right px-3 py-2.5">Expected Sales / ROAS</th>
                <th className="text-right px-3 py-2.5">Saved</th>
                <th className="text-right px-5 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((sc) => {
                const stale = isStale(sc);
                const { evaluation } = extractEvaluationFromScenario(sc);
                const isBudget = sc.scenarioType !== 'analysis';
                return (
                  <tr key={sc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${sc.name} for comparison`}
                        checked={compareIds.includes(sc.id)}
                        onChange={() => toggleCompare(sc.id)}
                        className="w-4 h-4 accent-indigo-600 cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{sc.name}</div>
                      {stale && (
                        <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="w-3 h-3" />
                          Saved on older data
                          {onRecalculate && (
                            <button
                              type="button"
                              disabled={busyId === sc.id}
                              onClick={async () => {
                                setBusyId(sc.id);
                                try {
                                  await onRecalculate(sc);
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="inline-flex items-center gap-0.5 underline hover:text-amber-900 dark:hover:text-amber-100 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              {busyId === sc.id ? 'Updating...' : 'Recalculate'}
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {typeLabel(sc.scenarioType)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {isBudget
                        ? `${formatCurrency(sc.totalBudget, settings)} · ${getDurationWeeks(sc)}w`
                        : `${sc.analysisConfig?.selectedChannels.length ?? 0} ch · ${sc.analysisConfig?.selectedRegions.length ?? 0} reg`}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {evaluation ? (
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {formatCurrency(evaluation.expectedTotalKpi, settings)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            ROAS {formatRoi(evaluation.expectedRoi)}
                            {evaluation.expectedTotalKpiLow != null && evaluation.expectedTotalKpiHigh != null
                              ? ` · ${formatCurrency(evaluation.expectedTotalKpiLow, { ...settings, numberFormat: 'compact' })}–${formatCurrency(evaluation.expectedTotalKpiHigh, { ...settings, numberFormat: 'compact' })}`
                              : ''}
                          </div>
                        </div>
                      ) : sc.analysisConfig?.summaryMetrics ? (
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            R² {formatPercent(sc.analysisConfig.summaryMetrics.rSquared * 100, 1)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            ROAS {formatRoi(sc.analysisConfig.summaryMetrics.blendedRoi)}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-3 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatRelativeDate(sc.updatedAt || sc.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1 justify-end">
                        <button
                          type="button"
                          onClick={() => onOpen(sc)}
                          title="Open scenario"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" /> Open
                        </button>
                        {isBudget && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleExport(sc, 'csv')}
                              title="Export CSV (UTF-8)"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Download className="w-3 h-3" /> CSV
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExport(sc, 'xlsx')}
                              title="Export Excel (.xlsx)"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Download className="w-3 h-3" /> XLSX
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRenameTarget(sc);
                            setRenameValue(sc.name);
                          }}
                          title="Rename scenario"
                          aria-label={`Rename ${sc.name}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === sc.id}
                          onClick={async () => {
                            setBusyId(sc.id);
                            try {
                              await onDuplicate(sc);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          title="Duplicate scenario"
                          aria-label={`Duplicate ${sc.name}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === sc.id}
                          onClick={async () => {
                            setBusyId(sc.id);
                            try {
                              await onDelete(sc);
                              setCompareIds((prev) => prev.filter((x) => x !== sc.id));
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          title="Delete scenario"
                          aria-label={`Delete ${sc.name}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Rename Modal */}
      <Modal open={Boolean(renameTarget)} onClose={() => setRenameTarget(null)} title="Rename Scenario">
        <form onSubmit={handleConfirmRename} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">New Name</label>
            <input
              type="text"
              required
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setRenameTarget(null)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={Boolean(busyId)} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer">
              Save Name
            </button>
          </div>
        </form>
      </Modal>

      {/* Compare Side-by-Side Modal (2 or 3 scenarios) */}
      <Modal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title={`Compare ${selectedForCompare.length} Scenarios Side by Side`}
        maxWidthClass="max-w-5xl"
      >
        <div className="overflow-x-auto">
          <div className={`grid gap-4 ${selectedForCompare.length === 3 ? 'grid-cols-1 md:grid-cols-3' : 'grid-cols-1 md:grid-cols-2'}`}>
            {selectedForCompare.map((sc) => {
              const { evaluation } = extractEvaluationFromScenario(sc);
              const stale = isStale(sc);
              return (
                <div key={sc.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 bg-slate-50/40 dark:bg-slate-800/30">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{sc.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                      <span>{typeLabel(sc.scenarioType)}</span>
                      <span>· {(sc.updatedAt || sc.createdAt).slice(0, 10)}</span>
                      {stale && <span className="text-amber-700 dark:text-amber-300 font-medium">Older data</span>}
                    </div>
                  </div>

                  {evaluation ? (
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Total Budget</span>
                        <span className="font-mono font-medium">{formatCurrency(sc.totalBudget, settings)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Duration</span>
                        <span className="font-mono">{getDurationWeeks(sc)} weeks</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Expected Sales</span>
                        <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                          {formatCurrency(evaluation.expectedTotalKpi, settings)}
                        </span>
                      </div>
                      {evaluation.expectedTotalKpiLow != null && evaluation.expectedTotalKpiHigh != null && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">95% Range</span>
                          <span className="font-mono text-[11px]">
                            {formatCurrency(evaluation.expectedTotalKpiLow, { ...settings, numberFormat: 'compact' })} – {formatCurrency(evaluation.expectedTotalKpiHigh, { ...settings, numberFormat: 'compact' })}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-slate-500">Media Contrib.</span>
                        <span className="font-mono">{formatCurrency(evaluation.expectedMediaContribution, settings)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Blended ROAS</span>
                        <span className="font-mono font-medium">{formatRoi(evaluation.expectedRoi)}</span>
                      </div>
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1">
                        <div className="font-medium text-slate-700 dark:text-slate-300 mb-1">Channel Split</div>
                        {evaluation.channels.map((ch) => (
                          <div key={ch.channel} className="flex justify-between font-mono text-[11px]">
                            <span className="font-sans text-slate-600 dark:text-slate-400 truncate pr-2">{ch.channel}</span>
                            <span>{formatCurrency(ch.spend, { ...settings, numberFormat: 'compact' })} ({ch.sharePct.toFixed(1)}%)</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : sc.analysisConfig ? (
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">View Tab</span>
                        <span className="capitalize">{sc.analysisConfig.activeTab}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Model</span>
                        <span className="capitalize">{sc.analysisConfig.modelType}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Date Range</span>
                        <span className="font-mono">{sc.analysisConfig.dateRange.start || '—'} → {sc.analysisConfig.dateRange.end || '—'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Regions</span>
                        <span>{sc.analysisConfig.selectedRegions.join(', ') || 'All'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Channels</span>
                        <span>{sc.analysisConfig.selectedChannels.join(', ') || 'All'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Charts</span>
                        <span className="capitalize">{sc.analysisConfig.chartTypes.fitChart} / {sc.analysisConfig.chartTypes.decompositionChart}</span>
                      </div>
                      {sc.analysisConfig.summaryMetrics && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1">
                          <div className="flex justify-between font-mono">
                            <span className="font-sans text-slate-500">R²</span>
                            <span>{formatPercent(sc.analysisConfig.summaryMetrics.rSquared * 100, 1)}</span>
                          </div>
                          <div className="flex justify-between font-mono">
                            <span className="font-sans text-slate-500">MAPE</span>
                            <span>{formatPercent(sc.analysisConfig.summaryMetrics.mape, 2)}</span>
                          </div>
                          <div className="flex justify-between font-mono">
                            <span className="font-sans text-slate-500">Blended ROAS</span>
                            <span>{formatRoi(sc.analysisConfig.summaryMetrics.blendedRoi)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </Modal>
    </section>
  );
}
