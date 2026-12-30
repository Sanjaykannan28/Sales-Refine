import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, FileText, Trash2 } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { useApp } from '../context/AppContext';
import {
  downloadReportPdfOnServer,
  repoAddReportLocal,
  repoDeleteReportLocal,
  repoGetModelWithResults,
  repoGetProject,
  repoListModels,
  repoListReportsLocal,
  repoListScenarios,
} from '../services/dataRepository';
import { exportScenarioToCsv, exportScenarioToExcel, extractEvaluationFromScenario } from '../utils/exportScenario';
import { formatRelativeDate } from '../utils/format';
import type { ModelSummary, OptimizationOutput, ReportRecord, SavedScenario } from '../types';

export function ReportsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { settings, activeUid, showToast } = useApp();

  const [models, setModels] = useState<ModelSummary[]>([]);
  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedModelId, setSelectedModelId] = useState('');
  const [selectedScenarioId, setSelectedScenarioId] = useState('');
  const [generating, setGenerating] = useState<'performance' | 'optimization' | null>(null);

  const loadAll = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const [mList, sList] = await Promise.all([
        repoListModels(activeUid, projectId),
        repoListScenarios(activeUid, projectId),
      ]);
      const completed = mList.filter((m) => m.status === 'completed');
      setModels(completed);
      setScenarios(sList);
      setReports(repoListReportsLocal(projectId));
      if (completed.length > 0) setSelectedModelId((prev) => (prev && completed.some((m) => m.id === prev) ? prev : completed[0].id));
      if (sList.length > 0) setSelectedScenarioId((prev) => (prev && sList.some((s) => s.id === prev) ? prev : sList[0].id));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load reports', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeUid, projectId, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleGenerate(type: 'performance' | 'optimization') {
    if (!projectId || !selectedModelId) return;
    setGenerating(type);
    try {
      const [proj, modelFull] = await Promise.all([
        repoGetProject(activeUid, projectId),
        repoGetModelWithResults(activeUid, projectId, selectedModelId),
      ]);
      if (!modelFull?.results) throw new Error('Model results not found.');
      const projectName = proj?.name || 'SalesLift Workspace';
      if (type === 'performance') {
        await downloadReportPdfOnServer({
          reportType: 'performance',
          projectName,
          datasetName: modelFull.results.saturationGate?.filesUsed.map((f) => f.name).join(', ') || 'Combined Datasets',
          modelName: modelFull.name,
          results: modelFull.results,
          currency: settings.currency,
        });
        repoAddReportLocal(projectId, {
          projectId,
          modelId: modelFull.id,
          scenarioId: null,
          reportType: 'performance',
          title: `Marketing Performance Report — ${projectName}`,
          metadata: { modelName: modelFull.name, rSquared: modelFull.results.metrics.rSquared },
        });
      } else {
        const scenario = scenarios.find((s) => s.id === selectedScenarioId);
        if (!scenario || !('channelComparison' in scenario.results)) {
          throw new Error('Select a saved optimization scenario to generate a PDF.');
        }
        await downloadReportPdfOnServer({
          reportType: 'optimization',
          projectName,
          modelName: modelFull.name,
          scenarioName: scenario.name,
          optimization: scenario.results as OptimizationOutput,
          currency: settings.currency,
        });
        repoAddReportLocal(projectId, {
          projectId,
          modelId: modelFull.id,
          scenarioId: scenario.id,
          reportType: 'optimization',
          title: `Budget Optimization Report — ${scenario.name}`,
          metadata: { scenarioName: scenario.name, totalBudget: scenario.totalBudget },
        });
      }
      setReports(repoListReportsLocal(projectId));
      showToast('PDF downloaded', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Report generation failed', 'error');
    } finally {
      setGenerating(null);
    }
  }

  async function handleDelete(id: string) {
    if (!projectId) return;
    repoDeleteReportLocal(projectId, id);
    setReports(repoListReportsLocal(projectId));
    showToast('Report entry removed', 'success');
  }

  if (loading) {
    return <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Reports</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Generate downloadable PDF reports built directly from real trained model outputs and optimization scenarios.
        </p>
      </div>

      {models.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-5 h-5" />}
          title="No trained models available for reporting"
          description="Train a Marketing Mix Model first so SalesLift can populate PDF performance and budget optimization reports with real numbers."
          action={
            <Link to={`/workspaces/${projectId}/analysis`} className="px-4 py-2 rounded-lg text-sm font-medium accent-btn">
              Go to Data Analysis
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Marketing Performance Report</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Includes dataset coverage, fit metrics (R², MAPE, RMSE), channel contribution &amp; ROI charts, saturation diagnostics, regional breakdown, and limitations.
              </p>
              <div className="mt-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Select Model</label>
                <select
                  value={selectedModelId}
                  onChange={(e) => setSelectedModelId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            </div>
            <button
              type="button"
              disabled={generating !== null}
              onClick={() => handleGenerate('performance')}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer"
            >
              {generating === 'performance' ? 'Generating PDF...' : 'Generate Performance PDF'}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Budget Optimization &amp; Scenario Export</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Export any saved budget scenario (optimized or manual) to UTF-8 CSV, Excel (.xlsx), or PDF (for optimized plans).
              </p>
              <div className="mt-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Select Saved Budget Scenario</label>
                <select
                  value={selectedScenarioId}
                  onChange={(e) => setSelectedScenarioId(e.target.value)}
                  disabled={scenarios.filter((s) => s.scenarioType !== 'analysis').length === 0}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-50"
                >
                  {scenarios.filter((s) => s.scenarioType !== 'analysis').length === 0 ? (
                    <option value="">No saved budget scenario yet</option>
                  ) : (
                    scenarios
                      .filter((s) => s.scenarioType !== 'analysis')
                      .map((s) => <option key={s.id} value={s.id}>{s.name} ({s.scenarioType})</option>)
                  )}
                </select>
              </div>
            </div>
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!scenarios.some((s) => s.id === selectedScenarioId && s.scenarioType !== 'analysis')}
                  onClick={() => {
                    const sc = scenarios.find((s) => s.id === selectedScenarioId);
                    if (!sc) return;
                    const { evaluation, optimization } = extractEvaluationFromScenario(sc);
                    if (!evaluation) {
                      showToast('Selected scenario has no budget allocation to export.', 'error');
                      return;
                    }
                    try {
                      const file = exportScenarioToCsv({
                        scenarioName: sc.name,
                        scenarioType: sc.scenarioType,
                        savedDate: sc.updatedAt || sc.createdAt,
                        planningStart: sc.planningStart,
                        planningEnd: sc.planningEnd,
                        planningWeeks: evaluation.planningWeeks,
                        totalBudget: sc.totalBudget,
                        evaluation,
                        optimization,
                        constraints: sc.constraints,
                        currency: settings.currency,
                      });
                      showToast(`Exported ${file}`, 'success');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'CSV export failed.', 'error');
                    }
                  }}
                  className="py-2 px-3 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  Export CSV (UTF-8)
                </button>
                <button
                  type="button"
                  disabled={!scenarios.some((s) => s.id === selectedScenarioId && s.scenarioType !== 'analysis')}
                  onClick={() => {
                    const sc = scenarios.find((s) => s.id === selectedScenarioId);
                    if (!sc) return;
                    const { evaluation, optimization } = extractEvaluationFromScenario(sc);
                    if (!evaluation) {
                      showToast('Selected scenario has no budget allocation to export.', 'error');
                      return;
                    }
                    try {
                      const file = exportScenarioToExcel({
                        scenarioName: sc.name,
                        scenarioType: sc.scenarioType,
                        savedDate: sc.updatedAt || sc.createdAt,
                        planningStart: sc.planningStart,
                        planningEnd: sc.planningEnd,
                        planningWeeks: evaluation.planningWeeks,
                        totalBudget: sc.totalBudget,
                        evaluation,
                        optimization,
                        constraints: sc.constraints,
                        currency: settings.currency,
                      });
                      showToast(`Exported ${file}`, 'success');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Excel export failed.', 'error');
                    }
                  }}
                  className="py-2 px-3 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  Export Excel (.xlsx)
                </button>
              </div>
              <button
                type="button"
                disabled={generating !== null || !scenarios.some((s) => s.id === selectedScenarioId && s.scenarioType === 'optimized')}
                onClick={() => handleGenerate('optimization')}
                className="w-full py-2.5 px-4 rounded-lg text-sm font-medium accent-btn disabled:opacity-50 cursor-pointer"
              >
                {generating === 'optimization' ? 'Generating PDF...' : 'Generate Optimization PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Generated Report History</h3>
        </div>
        {reports.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No PDF reports generated in this workspace yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="text-left px-5 py-2.5">Report Title</th>
                  <th className="text-left px-4 py-2.5">Type</th>
                  <th className="text-right px-4 py-2.5">Created</th>
                  <th className="text-right px-5 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {reports.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{r.title}</td>
                    <td className="px-4 py-3 capitalize text-slate-600 dark:text-slate-300">{r.reportType}</td>
                    <td className="px-4 py-3 text-right text-xs text-slate-500 tabular-nums">{formatRelativeDate(r.createdAt)}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleGenerate(r.reportType)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" /> Re-download PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(r.id)}
                          aria-label="Delete report"
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
