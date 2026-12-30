import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Database,
  FileText,
  Sparkles,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { repoListModels } from '../services/dataRepository';
import { formatCurrency, formatRelativeDate, formatRoi } from '../utils/format';
import { useApp } from '../context/AppContext';
import type { ModelSummary, ProjectSummary } from '../types';

export function WorkspaceOverviewPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { project } = useOutletContext<{ project: ProjectSummary | null }>();
  const { settings, activeUid } = useApp();
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    repoListModels(activeUid, projectId)
      .then(setModels)
      .catch(() => setModels([]))
      .finally(() => setLoading(false));
  }, [activeUid, projectId]);

  if (!project) {
    return <div className="h-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />;
  }

  const latestCompleted = models.find((m) => m.status === 'completed');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {project.name}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {project.description || 'Workspace for Marketing Mix Modeling, saturation diagnostics, and budget optimization.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            to={`/workspaces/${project.id}/data`}
            className="px-3.5 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Manage Data
          </Link>
          <Link
            to={`/workspaces/${project.id}/analysis`}
            className="px-4 py-2 rounded-lg text-sm font-medium accent-btn whitespace-nowrap"
          >
            {latestCompleted ? 'Open Analysis' : 'Train Model'}
          </Link>
        </div>
      </div>

      {/* Stat strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active Dataset</div>
          <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            {project.activeDataset ? project.activeDataset.name : 'None uploaded'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {project.activeDataset
              ? `${project.activeDataset.rowCount.toLocaleString()} rows · v${project.activeDataset.version}`
              : 'Upload CSV or Excel'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Model Status</div>
          <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100">
            {latestCompleted
              ? 'Trained & Ready'
              : models[0]?.status === 'running'
                ? `Training (${models[0].progress}%)`
                : models[0]?.status === 'failed'
                  ? 'Training Failed'
                  : 'Not Trained'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {latestCompleted
              ? `Updated ${formatRelativeDate(latestCompleted.completedAt)}`
              : 'Requires active dataset'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Datasets / Models</div>
          <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums font-mono">
            {project.datasetCount} / {project.modelCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Isolated workspace storage
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Latest Model Fit</div>
          <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums font-mono">
            {latestCompleted?.metrics
              ? `R² ${(latestCompleted.metrics.rSquared * 100).toFixed(1)}%`
              : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {latestCompleted?.metrics
              ? `ROI ${formatRoi(latestCompleted.metrics.blendedRoi)} · MAPE ${latestCompleted.metrics.mape.toFixed(1)}%`
              : 'Train model to compute'}
          </div>
        </div>
      </div>

      {/* State-specific prompt */}
      {!project.activeDataset ? (
        <EmptyState
          icon={<Upload className="w-5 h-5" />}
          title="Upload your first marketing dataset"
          description="Analysis, saturation curves, and budget optimization require a validated weekly CSV or Excel dataset."
          action={
            <Link
              to={`/workspaces/${project.id}/data`}
              className="px-4 py-2 rounded-lg text-sm font-medium accent-btn"
            >
              Upload Dataset
            </Link>
          }
        />
      ) : !latestCompleted ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Dataset ready — train your Marketing Mix Model
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Your active dataset ({project.activeDataset.name}) has {project.activeDataset.rowCount.toLocaleString()} rows. Review column mappings or start training to unlock analysis and Grow optimization.
            </p>
          </div>
          <Link
            to={`/workspaces/${project.id}/analysis`}
            className="px-4 py-2 rounded-lg text-sm font-medium accent-btn whitespace-nowrap shrink-0"
          >
            Train Model
          </Link>
        </div>
      ) : null}

      {/* Quick navigation */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { to: `/workspaces/${project.id}/data`, icon: Database, title: 'Data Management', desc: 'Upload, map columns, validate, and version historical datasets.' },
          { to: `/workspaces/${project.id}/analysis`, icon: BarChart3, title: 'Data Analysis', desc: 'National fit, hierarchical regions, and saturation response curves.' },
          { to: `/workspaces/${project.id}/grow`, icon: TrendingUp, title: 'Grow Optimizer', desc: 'Allocate budget across channels using fitted diminishing returns.' },
          { to: `/workspaces/${project.id}/ai`, icon: Sparkles, title: 'AI Analyst', desc: 'Ask questions grounded directly in your trained model metrics.' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors flex flex-col justify-between group"
            >
              <div>
                <Icon className="w-5 h-5 accent-text mb-3" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.title}</h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium accent-text">
                Open <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          );
        })}
      </section>

      {/* Training History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Training History</h2>
          <Link to={`/workspaces/${project.id}/reports`} className="inline-flex items-center gap-1.5 text-xs font-medium accent-text">
            <FileText className="w-3.5 h-3.5" /> View Reports
          </Link>
        </div>
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading model history...</div>
        ) : models.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No models have been trained in this workspace yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="text-left px-5 py-2.5">Model Name</th>
                  <th className="text-left px-4 py-2.5">Type</th>
                  <th className="text-left px-4 py-2.5">Status</th>
                  <th className="text-right px-4 py-2.5">R²</th>
                  <th className="text-right px-4 py-2.5">MAPE</th>
                  <th className="text-right px-4 py-2.5">Total Spend</th>
                  <th className="text-right px-5 py-2.5">Trained</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {models.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                      <Link to={`/workspaces/${project.id}/analysis?model=${m.id}`} className="hover:text-indigo-600 dark:hover:text-indigo-400">
                        {m.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 capitalize">{m.modelType}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-medium ${
                          m.status === 'completed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : m.status === 'failed'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {m.status === 'completed' ? 'Completed' : m.status === 'failed' ? 'Failed' : `Running (${m.progress}%)`}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {m.metrics ? `${(m.metrics.rSquared * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {m.metrics ? `${m.metrics.mape.toFixed(1)}%` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {m.metrics ? formatCurrency(m.metrics.totalMediaSpend, settings) : '—'}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatRelativeDate(m.completedAt ?? m.createdAt)}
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
