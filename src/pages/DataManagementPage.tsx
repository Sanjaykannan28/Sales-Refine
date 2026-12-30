import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Database,
  History,
  Info,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { useApp } from '../context/AppContext';
import {
  computeCombinedSummary,
  inspectDatasetUpdateOnServer,
  repoCommitDatasetUpdate,
  repoDeleteDataset,
  repoGetDatasetRows,
  repoListDatasets,
  repoLoadProjectDatasetBundles,
  repoRenameDataset,
  repoSaveMapping,
  repoUpdateProject,
  repoUploadDataset,
  type StoredRow,
} from '../services/dataRepository';
import { formatRelativeDate } from '../utils/format';
import type {
  CombinedDatasetSummary,
  DatasetMapping,
  DatasetRecord,
  DatasetUpdateAnalysis,
  ProjectSummary,
} from '../types';

type DetailTab = 'overview' | 'preview' | 'mapping' | 'validation' | 'versions';

export function DataManagementPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { reloadProject } = useOutletContext<{ project: ProjectSummary | null; reloadProject: () => void }>();
  const { showToast, activeUid } = useApp();

  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [combinedSummary, setCombinedSummary] = useState<CombinedDatasetSummary | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const [preview, setPreview] = useState<{ columns: string[]; rows: Array<Record<string, string | number | null>>; totalRows: number } | null>(null);
  const [mappingDraft, setMappingDraft] = useState<DatasetMapping | null>(null);
  const [savingMapping, setSavingMapping] = useState(false);

  // Rename modal
  const [renameTarget, setRenameTarget] = useState<DatasetRecord | null>(null);
  const [renameText, setRenameText] = useState('');

  // Historical update modal
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateFile, setUpdateFile] = useState<File | null>(null);
  const [updateAnalysis, setUpdateAnalysis] = useState<DatasetUpdateAnalysis | null>(null);
  const [updateIncomingRows, setUpdateIncomingRows] = useState<StoredRow[]>([]);
  const [updateIncomingFilename, setUpdateIncomingFilename] = useState('');
  const [updateMode, setUpdateMode] = useState<'append' | 'replace_overlap' | 'replace_all'>('append');
  const [inspecting, setInspecting] = useState(false);
  const [committingUpdate, setCommittingUpdate] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement>(null);

  const loadDatasets = useCallback(async (preferredId?: string) => {
    if (!projectId) return;
    setLoading(true);
    try {
      const list = await repoListDatasets(activeUid, projectId);
      setDatasets(list);
      setSelectedId((prev) => {
        if (preferredId && list.some((d) => d.id === preferredId)) return preferredId;
        if (prev && list.some((d) => d.id === prev)) return prev;
        return list.find((d) => d.isActive)?.id ?? list[0]?.id ?? null;
      });
      if (list.length > 0) {
        const bundles = await repoLoadProjectDatasetBundles(activeUid, projectId);
        if (bundles.length > 0) {
          computeCombinedSummary(bundles).then(setCombinedSummary).catch(() => setCombinedSummary(null));
        } else {
          setCombinedSummary(null);
        }
      } else {
        setCombinedSummary(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load datasets', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeUid, projectId, showToast]);

  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);

  const selected = datasets.find((d) => d.id === selectedId) ?? null;

  useEffect(() => {
    if (!selected || !projectId) {
      setPreview(null);
      setMappingDraft(null);
      return;
    }
    setMappingDraft(selected.mapping ? { ...selected.mapping } : null);
    if (activeTab === 'preview') {
      repoGetDatasetRows(activeUid, projectId, selected.id)
        .then((rows) => {
          const cols = rows[0] ? Object.keys(rows[0]) : selected.columns.map((c) => c.name);
          setPreview({ columns: cols, rows: rows.slice(0, 60), totalRows: rows.length });
        })
        .catch(() => setPreview(null));
    }
  }, [activeUid, projectId, selected, activeTab]);

  async function handleFileUpload(file: File | undefined) {
    if (!file || !projectId) return;
    setUploading(true);
    try {
      const created = await repoUploadDataset(activeUid, projectId, file, { setActive: datasets.length === 0 });
      await loadDatasets(created.id);
      reloadProject();
      showToast(`Uploaded "${created.name}" (${created.rowCount.toLocaleString()} rows)`, 'success');
      setActiveTab('validation');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  }

  async function handleSetActive(ds: DatasetRecord) {
    if (!projectId) return;
    try {
      await repoUpdateProject(activeUid, projectId, { activeDatasetId: ds.id });
      await loadDatasets(ds.id);
      reloadProject();
      showToast(`"${ds.name}" set as active dataset`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to activate dataset', 'error');
    }
  }

  async function handleDelete(ds: DatasetRecord) {
    if (!projectId) return;
    try {
      await repoDeleteDataset(activeUid, projectId, ds.id);
      await loadDatasets();
      reloadProject();
      showToast(`Deleted "${ds.name}"`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  }

  async function handleRenameSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!renameTarget || !renameText.trim() || !projectId) return;
    try {
      await repoRenameDataset(activeUid, projectId, renameTarget.id, renameText.trim());
      setRenameTarget(null);
      await loadDatasets(renameTarget.id);
      reloadProject();
      showToast('Dataset renamed', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Rename failed', 'error');
    }
  }

  async function handleSaveMapping() {
    if (!selected || !mappingDraft || !projectId) return;
    setSavingMapping(true);
    try {
      const updated = await repoSaveMapping(activeUid, projectId, selected.id, mappingDraft);
      await loadDatasets(updated.id);
      reloadProject();
      showToast('Column mapping saved and combined summary refreshed', 'success');
      setActiveTab('validation');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save mapping', 'error');
    } finally {
      setSavingMapping(false);
    }
  }

  async function handleRevalidate() {
    if (!selected || !selected.mapping || !projectId) return;
    try {
      await repoSaveMapping(activeUid, projectId, selected.id, selected.mapping);
      await loadDatasets(selected.id);
      showToast('Validation refreshed', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Validation failed', 'error');
    }
  }

  async function handleInspectUpdate(file: File | null) {
    setUpdateFile(file);
    setUpdateAnalysis(null);
    setUpdateIncomingRows([]);
    if (!file || !selected || !projectId || !selected.mapping) return;
    setInspecting(true);
    try {
      const existingRows = await repoGetDatasetRows(activeUid, projectId, selected.id);
      const existingCols = existingRows[0] ? Object.keys(existingRows[0]) : selected.columns.map((c) => c.name);
      const res = await inspectDatasetUpdateOnServer(
        file,
        existingRows,
        existingCols,
        selected.mapping.dateColumn,
        selected.mapping.regionColumn
      );
      setUpdateAnalysis(res.analysis);
      setUpdateIncomingRows(res.incomingRows);
      setUpdateIncomingFilename(res.filename);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Inspection failed', 'error');
    } finally {
      setInspecting(false);
    }
  }

  async function handleCommitUpdate() {
    if (!selected || !updateFile || !updateAnalysis || !projectId) return;
    setCommittingUpdate(true);
    try {
      const updated = await repoCommitDatasetUpdate(
        activeUid,
        projectId,
        selected,
        updateIncomingRows,
        updateIncomingFilename || updateFile.name,
        updateMode,
        updateAnalysis
      );
      await loadDatasets(updated.id);
      reloadProject();
      setUpdateOpen(false);
      setUpdateFile(null);
      setUpdateAnalysis(null);
      setUpdateIncomingRows([]);
      setActiveTab('versions');
      showToast(`Updated to version ${updated.version}. Previous version preserved.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Dataset update failed', 'error');
    } finally {
      setCommittingUpdate(false);
    }
  }

  function toggleArrayColumn(field: 'mediaColumns' | 'controlColumns', colName: string) {
    if (!mappingDraft) return;
    const current = mappingDraft[field];
    const next = current.includes(colName) ? current.filter((c) => c !== colName) : [...current, colName];
    setMappingDraft({ ...mappingDraft, [field]: next });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Data Management</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Upload weekly marketing datasets, map custom columns, validate data quality, and manage historical versions.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <input
            ref={uploadInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => handleFileUpload(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => uploadInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            {uploading ? 'Uploading...' : 'Upload Dataset'}
          </button>
        </div>
      </div>

      {combinedSummary && combinedSummary.filesUsed.length > 0 && (
        <div
          className={`rounded-xl border p-4 text-xs flex flex-col md:flex-row md:items-center justify-between gap-3 ${
            combinedSummary.isUnlockedForSaturation
              ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-200 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="space-y-0.5">
            <div className="font-semibold">
              Combined Project Coverage: {combinedSummary.uniquePeriodsCount} / {combinedSummary.requiredPeriods}{' '}
              {combinedSummary.cadence === 'monthly' ? 'unique months' : 'unique weeks'}{' '}
              ({combinedSummary.isUnlockedForSaturation ? 'Saturation Unlocked' : 'Saturation Locked'})
            </div>
            <div className="opacity-85 tabular-nums">
              {combinedSummary.filesUsed.length} file(s) combined · {combinedSummary.dateRange.min ?? '—'} → {combinedSummary.dateRange.max ?? '—'} ·{' '}
              {combinedSummary.duplicatesRemoved} true duplicate(s) removed
            </div>
          </div>
          {combinedSummary.lockReason && (
            <div className="text-xs max-w-md opacity-90">{combinedSummary.lockReason}</div>
          )}
        </div>
      )}

      {loading ? (
        <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : datasets.length === 0 ? (
        <EmptyState
          icon={<Database className="w-5 h-5" />}
          title="No datasets uploaded yet"
          description="Upload a CSV or Excel (.xlsx/.xls) file containing weekly marketing spend, sales or revenue KPI, and optional region or control columns. Flexible column names are supported."
          action={
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className="px-4 py-2 rounded-lg text-sm font-medium accent-btn cursor-pointer"
            >
              Upload CSV / Excel
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Dataset list sidebar */}
          <div className="lg:col-span-4 xl:col-span-3 space-y-2.5">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 px-1">
              Workspace Datasets ({datasets.length})
            </div>
            {datasets.map((ds) => {
              const isSel = ds.id === selectedId;
              return (
                <button
                  key={ds.id}
                  type="button"
                  onClick={() => setSelectedId(ds.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    isSel
                      ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/25 dark:border-indigo-600'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {ds.name}
                    </span>
                    {ds.isActive && (
                      <span className="text-xs font-medium text-indigo-700 dark:text-indigo-400 shrink-0">Active</span>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {ds.rowCount.toLocaleString()} rows · {ds.columns.length} cols · v{ds.version}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                    {ds.dateMin && ds.dateMax ? `${ds.dateMin} → ${ds.dateMax}` : 'Dates unmapped'}
                  </div>
                  {ds.validation && (
                    <div className={`mt-1.5 text-xs font-medium ${ds.validation.isValidForNational ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {ds.validation.isValidForNational
                        ? ds.validation.isValidForHierarchical
                          ? `Ready · National & Regional (${ds.regions.length})`
                          : 'Ready · National MMM'
                        : `${ds.validation.summary.errors} validation error(s)`}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Dataset Detail View */}
          {selected && (
            <div className="lg:col-span-8 xl:col-span-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {selected.name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {selected.originalFilename} · Version {selected.version} · Updated {formatRelativeDate(selected.updatedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!selected.isActive && (
                    <button
                      type="button"
                      onClick={() => handleSetActive(selected)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium border border-indigo-300 text-indigo-700 dark:border-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer whitespace-nowrap"
                    >
                      Set Active
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateFile(null);
                      setUpdateAnalysis(null);
                      setUpdateOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <History className="w-3.5 h-3.5" /> Update Data
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenameTarget(selected);
                      setRenameText(selected.name);
                    }}
                    aria-label="Rename dataset"
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(selected)}
                    aria-label="Delete dataset"
                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Detail tabs */}
              <div className="px-6 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
                {[
                  { id: 'overview' as const, label: 'Columns & Profile' },
                  { id: 'preview' as const, label: 'Data Preview' },
                  { id: 'mapping' as const, label: 'Column Mapping' },
                  { id: 'validation' as const, label: 'Validation Report' },
                  { id: 'versions' as const, label: `Versions (${selected.versions.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3.5 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeTab === t.id
                        ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="p-6">
                {activeTab === 'overview' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Rows</div>
                        <div className="mt-1 text-lg font-semibold font-mono tabular-nums">{selected.rowCount.toLocaleString()}</div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Weekly Coverage</div>
                        <div className="mt-1 text-lg font-semibold font-mono tabular-nums">{selected.validation?.uniqueWeeks ?? '—'}</div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Duplicate Rows</div>
                        <div className="mt-1 text-lg font-semibold font-mono tabular-nums">{selected.validation?.duplicateRows ?? 0}</div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Regions</div>
                        <div className="mt-1 text-lg font-semibold font-mono tabular-nums">{selected.regions.length || 1}</div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                            <th className="text-left py-2 pr-4">Column</th>
                            <th className="text-left py-2 px-3">Type</th>
                            <th className="text-right py-2 px-3">Missing</th>
                            <th className="text-right py-2 px-3">Unique</th>
                            <th className="text-right py-2 px-3">Min / Max</th>
                            <th className="text-left py-2 pl-3">Sample Values</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {selected.columns.map((c) => (
                            <tr key={c.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                              <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">{c.name}</td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 capitalize">{c.dtype}</td>
                              <td className={`py-2.5 px-3 text-right font-mono tabular-nums ${c.missingCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400'}`}>
                                {c.missingCount} ({c.missingPct}%)
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                {c.uniqueCount}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                                {c.min !== undefined && c.max !== undefined
                                  ? `${c.min.toLocaleString()} / ${c.max.toLocaleString()}`
                                  : '—'}
                              </td>
                              <td className="py-2.5 pl-3 text-xs text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                                {c.sampleValues.slice(0, 3).map((v) => String(v ?? '')).join(', ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {activeTab === 'preview' && (
                  <div>
                    {!preview ? (
                      <div className="py-10 text-center text-sm text-slate-500">Loading dataset preview...</div>
                    ) : (
                      <div className="space-y-3">
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          Showing first {preview.rows.length} of {preview.totalRows.toLocaleString()} rows
                        </div>
                        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg max-h-[460px]">
                          <table className="w-full text-xs">
                            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                              <tr>
                                {preview.columns.map((col) => (
                                  <th key={col} className="text-left px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                    {col}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {preview.rows.map((row, idx) => (
                                <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                  {preview.columns.map((col) => (
                                    <td key={col} className="px-3 py-2 whitespace-nowrap font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                      {row[col] === null || row[col] === undefined ? '—' : String(row[col])}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'mapping' && mappingDraft && (
                  <div className="space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Map your uploaded columns to the expected Marketing Mix Modeling variables.
                      </p>
                      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0">
                        <button
                          type="button"
                          onClick={() => setMappingDraft({ ...mappingDraft, format: 'wide' })}
                          className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                            mappingDraft.format === 'wide' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          Wide Format
                        </button>
                        <button
                          type="button"
                          onClick={() => setMappingDraft({ ...mappingDraft, format: 'long' })}
                          className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                            mappingDraft.format === 'long' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          Long Format
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Date / Week Column *</label>
                        <select
                          value={mappingDraft.dateColumn}
                          onChange={(e) => setMappingDraft({ ...mappingDraft, dateColumn: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          {selected.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Target KPI Column (Sales / Revenue) *</label>
                        <select
                          value={mappingDraft.kpiColumn}
                          onChange={(e) => setMappingDraft({ ...mappingDraft, kpiColumn: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          {selected.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Geo / Region Column (optional)</label>
                        <select
                          value={mappingDraft.regionColumn ?? ''}
                          onChange={(e) => setMappingDraft({ ...mappingDraft, regionColumn: e.target.value || null })}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          <option value="">None (National only)</option>
                          {selected.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Population Column (optional)</label>
                        <select
                          value={mappingDraft.populationColumn ?? ''}
                          onChange={(e) => setMappingDraft({ ...mappingDraft, populationColumn: e.target.value || null })}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          <option value="">None</option>
                          {selected.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                        </select>
                      </div>
                    </div>

                    {mappingDraft.format === 'long' ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Channel Name Column *</label>
                          <select
                            value={mappingDraft.channelNameColumn ?? ''}
                            onChange={(e) => setMappingDraft({ ...mappingDraft, channelNameColumn: e.target.value || null })}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                          >
                            <option value="">Select column</option>
                            {selected.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Spend Value Column *</label>
                          <select
                            value={mappingDraft.spendValueColumn ?? ''}
                            onChange={(e) => setMappingDraft({ ...mappingDraft, spendValueColumn: e.target.value || null })}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                          >
                            <option value="">Select column</option>
                            {selected.columns.filter((c) => c.dtype === 'number').map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                          </select>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div>
                          <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                            Media Spend / Exposure Channels ({mappingDraft.mediaColumns.length} selected)
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {selected.columns
                              .filter((c) => c.dtype === 'number' && c.name !== mappingDraft.kpiColumn && c.name !== mappingDraft.populationColumn)
                              .map((c) => {
                                const checked = mappingDraft.mediaColumns.includes(c.name);
                                return (
                                  <label
                                    key={c.name}
                                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
                                      checked
                                        ? 'border-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/30 dark:border-indigo-700'
                                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleArrayColumn('mediaColumns', c.name)}
                                      className="accent-indigo-600"
                                    />
                                    <span className="truncate">{c.name}</span>
                                  </label>
                                );
                              })}
                          </div>
                        </div>

                        <div>
                          <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                            Control Variables (price, promo, holidays, etc.)
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {selected.columns
                              .filter((c) => c.dtype === 'number' && c.name !== mappingDraft.kpiColumn && !mappingDraft.mediaColumns.includes(c.name))
                              .map((c) => {
                                const checked = mappingDraft.controlColumns.includes(c.name);
                                return (
                                  <label
                                    key={c.name}
                                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
                                      checked
                                        ? 'border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 dark:border-blue-700'
                                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleArrayColumn('controlColumns', c.name)}
                                      className="accent-blue-600"
                                    />
                                    <span className="truncate">{c.name}</span>
                                  </label>
                                );
                              })}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end pt-3 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        disabled={savingMapping}
                        onClick={handleSaveMapping}
                        className="px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer"
                      >
                        {savingMapping ? 'Saving & Validating...' : 'Save Mapping & Re-validate'}
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === 'validation' && selected.validation && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-6 text-sm">
                        <div className="flex items-center gap-2">
                          {selected.validation.isValidForNational ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-red-600" />
                          )}
                          <span className="font-medium">
                            National MMM: {selected.validation.isValidForNational ? 'Eligible' : 'Blocked'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {selected.validation.isValidForHierarchical ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Info className="w-4 h-4 text-slate-400" />
                          )}
                          <span className="font-medium">
                            Hierarchical Geo MMM: {selected.validation.isValidForHierarchical ? `Eligible (${selected.validation.regions.length} regions)` : 'Requires ≥2 regions'}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRevalidate}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Re-validate
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {selected.validation.issues.map((issue, idx) => (
                        <div
                          key={`${issue.code}-${idx}`}
                          className={`p-4 rounded-lg border flex items-start gap-3 ${
                            issue.severity === 'error'
                              ? 'bg-red-50/70 border-red-200 dark:bg-red-950/25 dark:border-red-900'
                              : issue.severity === 'warning'
                                ? 'bg-amber-50/70 border-amber-200 dark:bg-amber-950/25 dark:border-amber-900'
                                : 'bg-slate-50 border-slate-200 dark:bg-slate-800/40 dark:border-slate-700'
                          }`}
                        >
                          {issue.severity === 'error' ? (
                            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                          ) : issue.severity === 'warning' ? (
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                          ) : (
                            <Info className="w-4 h-4 text-slate-500 dark:text-slate-400 mt-0.5 shrink-0" />
                          )}
                          <div>
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{issue.title}</div>
                            <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{issue.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeTab === 'versions' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Previous dataset versions are always preserved when appending or updating historical data.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setUpdateFile(null);
                          setUpdateAnalysis(null);
                          setUpdateOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium accent-btn cursor-pointer whitespace-nowrap"
                      >
                        Upload New Data Update
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                      {selected.versions.map((v) => (
                        <div key={v.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Version {v.version} — {v.filename}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{v.changeSummary}</div>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums text-left sm:text-right">
                            <div>{v.rowCount.toLocaleString()} rows · {v.dateMin ?? '—'} → {v.dateMax ?? '—'}</div>
                            <div>{formatRelativeDate(v.createdAt)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Update Dataset Modal */}
      <Modal
        open={updateOpen}
        onClose={() => setUpdateOpen(false)}
        title={`Update "${selected?.name ?? 'Dataset'}"`}
        description="Upload additional historical weeks or revised observations. We check schema compatibility and overlapping dates before modifying anything."
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={(e) => handleInspectUpdate(e.target.files?.[0] ?? null)}
            className="block w-full text-xs text-slate-600 dark:text-slate-400 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200 cursor-pointer"
          />

          {inspecting && <div className="text-sm text-slate-500">Checking schema compatibility and overlapping observations...</div>}

          {updateAnalysis && (
            <div className="space-y-4 pt-2">
              <div className={`p-3.5 rounded-lg border text-xs ${updateAnalysis.compatible ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300' : 'bg-red-50 border-red-200 text-red-700 dark:bg-red-950/30 dark:border-red-900 dark:text-red-300'}`}>
                {updateAnalysis.compatible
                  ? `Schema compatible. Incoming range: ${updateAnalysis.incomingDateRange.min ?? '—'} → ${updateAnalysis.incomingDateRange.max ?? '—'}`
                  : `Incompatible schema — missing column(s): ${updateAnalysis.missingColumns.join(', ')}`}
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">New Keys</div>
                  <div className="mt-1 text-base font-semibold font-mono tabular-nums">{updateAnalysis.newKeys}</div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Overlapping</div>
                  <div className="mt-1 text-base font-semibold font-mono tabular-nums">{updateAnalysis.overlappingKeys}</div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Changed Hist.</div>
                  <div className={`mt-1 text-base font-semibold font-mono tabular-nums ${updateAnalysis.changedHistoricalKeys > 0 ? 'text-amber-600' : ''}`}>
                    {updateAnalysis.changedHistoricalKeys}
                  </div>
                </div>
              </div>

              {updateAnalysis.sampleChanges.length > 0 && (
                <div className="text-xs border border-amber-200 dark:border-amber-900 rounded-lg p-3 bg-amber-50/50 dark:bg-amber-950/20">
                  <div className="font-semibold text-amber-800 dark:text-amber-300 mb-1.5">Detected historical revisions (sample):</div>
                  <div className="space-y-1 max-h-28 overflow-y-auto font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {updateAnalysis.sampleChanges.map((ch, idx) => (
                      <div key={idx}>
                        {ch.key.replace('||', ' / ')} · {ch.column}: {String(ch.oldValue)} → {String(ch.newValue)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {updateAnalysis.compatible && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">Choose merge strategy:</div>
                  {[
                    { id: 'append' as const, title: 'Append new dates only', desc: 'Keep all existing historical observations untouched.' },
                    { id: 'replace_overlap' as const, title: 'Replace overlapping & append new', desc: 'Update revised historical values and add new observations.' },
                    { id: 'replace_all' as const, title: 'Replace entire dataset', desc: 'Archive the current version and switch to the uploaded file.' },
                  ].map((opt) => (
                    <label key={opt.id} className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer ${updateMode === opt.id ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/25' : 'border-slate-200 dark:border-slate-700'}`}>
                      <input type="radio" checked={updateMode === opt.id} onChange={() => setUpdateMode(opt.id)} className="mt-0.5 accent-indigo-600" />
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{opt.title}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{opt.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pt-2 flex justify-end gap-3">
            <button type="button" onClick={() => setUpdateOpen(false)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={!updateAnalysis?.compatible || committingUpdate}
              onClick={handleCommitUpdate}
              className="px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-50 cursor-pointer"
            >
              {committingUpdate ? 'Saving Version...' : 'Apply Dataset Update'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Rename Modal */}
      <Modal open={Boolean(renameTarget)} onClose={() => setRenameTarget(null)} title="Rename Dataset">
        <form onSubmit={handleRenameSubmit} className="space-y-4">
          <input
            type="text"
            required
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setRenameTarget(null)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg text-sm font-medium accent-btn cursor-pointer">
              Save Name
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
