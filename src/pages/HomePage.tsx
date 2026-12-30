import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Download,
  FilePlus2,
  FolderOpen,
  LogOut,
  MoreVertical,
  Pencil,
  Search,
  Settings,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { SalesLiftLogo } from '../components/Logo';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  dismissGuestBrowserImport,
  getGuestBrowserImportSummary,
  importGuestBrowserDataToFirestore,
  repoCreateProject,
  repoDeleteProject,
  repoUpdateProject,
  repoUploadDataset,
  type GuestImportSummary,
} from '../services/dataRepository';
import { formatRelativeDate, getGreeting } from '../utils/format';
import type { ProjectSummary } from '../types';

export function HomePage() {
  const navigate = useNavigate();
  const { projects, loadingProjects, refreshProjects, showToast, activeUid, storageLabel } = useApp();
  const { user, signOutUser, authError, authNotice, clearAuthError, clearAuthNotice } = useAuth();
  const [importSummary, setImportSummary] = useState<GuestImportSummary | null>(null);
  const [importingBrowserData, setImportingBrowserData] = useState(false);

  useEffect(() => {
    setImportSummary(getGuestBrowserImportSummary(activeUid));
  }, [activeUid]);

  async function handleImportBrowserData() {
    if (!activeUid) return;
    setImportingBrowserData(true);
    try {
      const result = await importGuestBrowserDataToFirestore(activeUid);
      setImportSummary(null);
      await refreshProjects();
      showToast(
        `Imported ${result.importedProjects} project${result.importedProjects === 1 ? '' : 's'} to your account`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to import browser projects', 'error');
    } finally {
      setImportingBrowserData(false);
    }
  }

  function handleDismissBrowserImport() {
    if (!activeUid) return;
    dismissGuestBrowserImport(activeUid);
    setImportSummary(null);
  }

  const userDisplayName = user?.displayName || user?.email || 'Account';
  const userInitials = userDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';

  const [searchQuery, setSearchQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ProjectSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deletingProject, setDeletingProject] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  // Create modal state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newFile, setNewFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Import modal state
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importTargetMode, setImportTargetMode] = useState<'new' | 'existing'>('new');
  const [importProjectName, setImportProjectName] = useState('');
  const [importProjectId, setImportProjectId] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Rename state
  const [renameValue, setRenameValue] = useState('');
  const [renameDesc, setRenameDesc] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.activeDataset?.name ?? '').toLowerCase().includes(q)
    );
  }, [projects, searchQuery]);

  const favorites = useMemo(() => filtered.filter((p) => p.isFavorite), [filtered]);
  const recents = useMemo(() => filtered, [filtered]);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!newName.trim()) {
      setFormError('Project name is required.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await repoCreateProject(activeUid, { name: newName.trim(), description: newDesc.trim() });
      if (newFile) {
        await repoUploadDataset(activeUid, created.id, newFile, { setActive: true });
      }
      await refreshProjects();
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
      setNewFile(null);
      showToast('Workspace created', 'success');
      navigate(`/workspaces/${created.id}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleImportDataset(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!importFile) {
      setFormError('Please select a CSV or Excel file.');
      return;
    }
    setSubmitting(true);
    try {
      let targetId = importProjectId;
      if (importTargetMode === 'new') {
        const defaultName = importProjectName.trim() || importFile.name.replace(/\.(csv|xlsx|xls|tsv)$/i, '');
        const created = await repoCreateProject(activeUid, { name: defaultName, description: `Imported from ${importFile.name}` });
        targetId = created.id;
      } else if (!targetId) {
        setFormError('Please select a destination workspace.');
        setSubmitting(false);
        return;
      }
      await repoUploadDataset(activeUid, targetId, importFile, { setActive: true });
      await refreshProjects();
      setImportOpen(false);
      setImportFile(null);
      setImportProjectName('');
      showToast('Dataset imported successfully', 'success');
      navigate(`/workspaces/${targetId}/data`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleFavorite(p: ProjectSummary) {
    try {
      await repoUpdateProject(activeUid, p.id, { isFavorite: !p.isFavorite });
      await refreshProjects();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update favorite', 'error');
    }
  }

  async function handleRenameSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    try {
      await repoUpdateProject(activeUid, renameTarget.id, { name: renameValue.trim(), description: renameDesc.trim() });
      await refreshProjects();
      setRenameTarget(null);
      showToast('Project renamed', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to rename project', 'error');
    }
  }

  function openDeleteModal(p: ProjectSummary) {
    setMenuOpenId(null);
    setDeleteTarget(p);
    setDeleteConfirmName('');
    setDeleteError(null);
  }

  function closeDeleteModal() {
    if (deletingProject) return;
    setDeleteTarget(null);
    setDeleteConfirmName('');
    setDeleteError(null);
  }

  async function handleConfirmDeleteProject(e: React.FormEvent) {
    e.preventDefault();
    if (!deleteTarget || deleteConfirmName !== deleteTarget.name) return;
    setDeletingProject(true);
    setDeleteError(null);
    try {
      await repoDeleteProject(activeUid, deleteTarget.id);
      await refreshProjects();
      setDeleteTarget(null);
      setDeleteConfirmName('');
      showToast('Project deleted', 'success');
    } catch (err) {
      let message = 'Failed to delete project. Please try again.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          message = parsed.error || err.message;
        } catch {
          message = err.message;
        }
      }
      setDeleteError(message);
      showToast(message, 'error');
    } finally {
      setDeletingProject(false);
    }
  }

  function renderProjectCard(p: ProjectSummary) {
    const modelLabel = p.latestModel
      ? p.latestModel.status === 'completed'
        ? `Model trained · ${p.latestModel.metrics ? `R² ${(p.latestModel.metrics.rSquared * 100).toFixed(1)}%` : 'Ready'}`
        : p.latestModel.status === 'running'
          ? `Training (${p.latestModel.progress}%)`
          : p.latestModel.status === 'failed'
            ? 'Training failed'
            : 'Queued'
      : 'No trained model';

    return (
      <div
        key={p.id}
        className="relative group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors flex flex-col justify-between min-h-[156px]"
      >
        <div className="flex items-start justify-between gap-3">
          <Link to={`/workspaces/${p.id}`} className="min-w-0 flex-1 accent-ring rounded">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
              {p.name}
            </h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 line-clamp-2 min-h-[2.5rem]">
              {p.description || 'Marketing Mix Modeling workspace'}
            </p>
          </Link>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => toggleFavorite(p)}
              aria-label={p.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                p.isFavorite
                  ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                  : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Star className={`w-4 h-4 ${p.isFavorite ? 'fill-amber-400' : ''}`} />
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpenId(menuOpenId === p.id ? null : p.id)}
                aria-label="Project options"
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
              {menuOpenId === p.id && (
                <div
                  className="absolute right-0 mt-1 w-44 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg py-1 z-20"
                  onMouseLeave={() => setMenuOpenId(null)}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpenId(null);
                      navigate(`/workspaces/${p.id}`);
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" /> Open workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpenId(null);
                      setRenameTarget(p);
                      setRenameValue(p.name);
                      setRenameDesc(p.description);
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => openDeleteModal(p)}
                    className="w-full px-3 py-2 text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span className="truncate max-w-[60%]">
            {p.activeDataset ? p.activeDataset.name : 'No dataset uploaded'}
          </span>
          <span>Updated {formatRelativeDate(p.updatedAt)}</span>
        </div>
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {modelLabel}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: Brand | Search/Nav | Settings action */}
      <header className="h-16 sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          <Link to="/" className="accent-ring rounded-md whitespace-nowrap shrink-0">
            <SalesLiftLogo size={28} />
          </Link>

          <div className="hidden md:flex items-center flex-1 max-w-md">
            <div className="relative w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search projects or datasets"
                aria-label="Search projects"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={userDisplayName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold flex items-center justify-center shrink-0">
                  {userInitials}
                </div>
              )}
              <span className="hidden sm:inline text-xs font-medium text-slate-700 dark:text-slate-200 max-w-[160px] truncate">
                {userDisplayName}
              </span>
              <button
                type="button"
                onClick={signOutUser}
                title="Sign out"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
            <Link
              to="/settings"
              aria-label="Application settings"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Settings className="w-5 h-5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
        {authError && (
          <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-4">
            <span>{authError}</span>
            <button type="button" onClick={clearAuthError} className="font-medium underline cursor-pointer shrink-0">Dismiss</button>
          </div>
        )}
        {authNotice && (
          <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-4">
            <span>{authNotice}</span>
            <button type="button" onClick={clearAuthNotice} className="font-medium underline cursor-pointer shrink-0">Dismiss</button>
          </div>
        )}
        {importSummary && (
          <div className="p-4 rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Import {importSummary.projectCount} project{importSummary.projectCount === 1 ? '' : 's'} saved in this browser?
                </h2>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  Found {importSummary.projectCount} project{importSummary.projectCount === 1 ? '' : 's'}
                  {importSummary.datasetCount > 0 ? ` (${importSummary.datasetCount} dataset${importSummary.datasetCount === 1 ? '' : 's'})` : ''}
                  {importSummary.projectNames.length > 0 ? `: ${importSummary.projectNames.join(', ')}` : ''}. Copy them into your private Google account storage now. This offer appears once.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDismissBrowserImport}
                disabled={importingBrowserData}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                No thanks
              </button>
              <button
                type="button"
                onClick={handleImportBrowserData}
                disabled={importingBrowserData}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium accent-btn cursor-pointer disabled:opacity-60"
              >
                {importingBrowserData ? 'Importing...' : 'Import to My Account'}
              </button>
            </div>
          </div>
        )}
        {/* Greeting + New Project Section */}
        <section>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {getGreeting()}{user?.displayName ? `, ${user.displayName.split(' ')[0]}` : ''}
              </h1>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                Create a Marketing Mix Modeling project or import a weekly dataset to start analyzing channel ROI.
              </p>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                {storageLabel}
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setCreateOpen(true);
              }}
              className="text-left p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-600 transition-colors flex items-start gap-4 cursor-pointer group"
            >
              <div className="w-11 h-11 rounded-lg accent-soft-bg flex items-center justify-center shrink-0">
                <FilePlus2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                  Blank Project
                </div>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Start a clean workspace with optional initial CSV or Excel dataset upload.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setImportTargetMode(projects.length > 0 ? 'new' : 'new');
                if (projects.length > 0 && !importProjectId) setImportProjectId(projects[0].id);
                setImportOpen(true);
              }}
              className="text-left p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-600 transition-colors flex items-start gap-4 cursor-pointer group"
            >
              <div className="w-11 h-11 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  Import Dataset
                </div>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Upload CSV or Excel marketing data into a new workspace or an existing project.
                </p>
              </div>
            </button>
          </div>
        </section>

        {/* Favorite Projects */}
        {favorites.length > 0 && (
          <section>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Favorite Projects
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {favorites.map(renderProjectCard)}
            </div>
          </section>
        )}

        {/* Recent Projects */}
        <section>
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Projects
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {recents.length} workspace{recents.length === 1 ? '' : 's'}
            </span>
          </div>

          {loadingProjects ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((k) => (
                <div key={k} className="h-[156px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse p-5" />
              ))}
            </div>
          ) : recents.length === 0 ? (
            <EmptyState
              icon={<FolderOpen className="w-5 h-5" />}
              title={searchQuery ? 'No matching projects' : 'No projects yet'}
              description={
                searchQuery
                  ? 'Try clearing your search filter or create a new project.'
                  : 'Create your first project or import a CSV/Excel dataset to begin Marketing Mix Modeling. All analytics are calculated strictly from your uploaded data.'
              }
              action={
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="px-4 py-2 rounded-lg text-sm font-medium accent-btn cursor-pointer"
                >
                  Create Workspace
                </button>
              }
              secondaryAction={
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Import Dataset
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {recents.map(renderProjectCard)}
            </div>
          )}
        </section>
      </main>

      {/* Blank Project Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create New Workspace"
        description="Set up an isolated MMM workspace with its own datasets, models, and optimization scenarios."
      >
        <form onSubmit={handleCreateProject} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}
          <div>
            <label htmlFor="project-name" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Project Name
            </label>
            <input
              id="project-name"
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Q4 Consumer Brand Mix"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
          <div>
            <label htmlFor="project-desc" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Project Description
            </label>
            <textarea
              id="project-desc"
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Optional notes on KPIs, regions, or planning horizon"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Initial Dataset Upload (optional)
            </label>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => setNewFile(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-slate-600 dark:text-slate-400 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200 hover:file:bg-slate-200 cursor-pointer"
            />
            {newFile && (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Selected: {newFile.name}
              </p>
            )}
          </div>
          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Creating...' : 'Create Workspace'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Import Dataset Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Dataset"
        description="Upload a CSV or Excel workbook containing weekly marketing spend and KPI observations."
      >
        <form onSubmit={handleImportDataset} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setImportFile(f);
                if (f && !importProjectName) {
                  setImportProjectName(f.name.replace(/\.(csv|xlsx|xls|tsv)$/i, ''));
                }
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-8 px-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-400 transition-colors text-center cursor-pointer"
            >
              <Upload className="w-6 h-6 mx-auto text-slate-400 mb-2" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {importFile ? importFile.name : 'Choose CSV or Excel file (.csv, .xlsx, .xls)'}
              </div>
              <div className="mt-1 text-xs text-slate-500">Maximum file size: 25 MB</div>
            </button>
          </div>

          {projects.length > 0 && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setImportTargetMode('new')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  importTargetMode === 'new'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Create new workspace
              </button>
              <button
                type="button"
                onClick={() => setImportTargetMode('existing')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  importTargetMode === 'existing'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Existing workspace
              </button>
            </div>
          )}

          {importTargetMode === 'new' ? (
            <div>
              <label htmlFor="import-project-name" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                New Workspace Name
              </label>
              <input
                id="import-project-name"
                type="text"
                value={importProjectName}
                onChange={(e) => setImportProjectName(e.target.value)}
                placeholder="Workspace name"
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="import-project-select" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Destination Workspace
              </label>
              <select
                id="import-project-select"
                value={importProjectId}
                onChange={(e) => setImportProjectId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !importFile}
              className="px-4 py-2 rounded-lg text-sm font-medium accent-btn disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Importing...' : 'Import Dataset'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Rename Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename Project"
      >
        <form onSubmit={handleRenameSubmit} className="space-y-4">
          <div>
            <label htmlFor="rename-input" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Project Name
            </label>
            <input
              id="rename-input"
              type="text"
              required
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
          <div>
            <label htmlFor="rename-desc" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Description
            </label>
            <textarea
              id="rename-desc"
              rows={2}
              value={renameDesc}
              onChange={(e) => setRenameDesc(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setRenameTarget(null)}
              className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg text-sm font-medium accent-btn cursor-pointer">
              Save Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Project Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={closeDeleteModal}
        title="Delete project"
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <form onSubmit={handleConfirmDeleteProject} className="space-y-4">
            <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <p>
                Delete <span className="font-semibold text-slate-900 dark:text-slate-100 break-words">{deleteTarget.name}</span> and all of its datasets, model results, saved scenarios, and AI chats?
              </p>
              <p className="font-medium text-red-600 dark:text-red-400">
                This cannot be undone.
              </p>
            </div>

            {deleteError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 break-words"
              >
                {deleteError}
              </div>
            )}

            <div>
              <label
                htmlFor="delete-confirm-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Type <span className="font-semibold text-slate-900 dark:text-slate-100">{deleteTarget.name}</span> to confirm
              </label>
              <input
                id="delete-confirm-input"
                type="text"
                autoComplete="off"
                autoFocus
                value={deleteConfirmName}
                onChange={(e) => setDeleteConfirmName(e.target.value)}
                disabled={deletingProject}
                placeholder={deleteTarget.name}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/30 disabled:opacity-60"
              />
            </div>

            <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deletingProject}
                className="w-full sm:w-auto px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deletingProject || deleteConfirmName !== deleteTarget.name}
                className="w-full sm:w-auto px-4 py-2 rounded-lg text-sm font-medium bg-red-600 hover:bg-red-700 text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {deletingProject ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
