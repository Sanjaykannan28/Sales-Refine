import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  BarChart3,
  ChevronLeft,
  Database,
  FileText,
  Home,
  LogOut,
  Menu,
  Settings,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { SalesLiftLogo } from '../components/Logo';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { repoGetProject } from '../services/dataRepository';
import type { ProjectSummary } from '../types';

export function WorkspaceLayout() {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { activeUid } = useApp();
  const { user, signOutUser } = useAuth();
  const userDisplayName = user?.displayName || user?.email || 'Account';
  const userInitials = userDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    repoGetProject(activeUid, projectId)
      .then((p) => {
        if (!active) return;
        if (!p) navigate('/');
        else setProject(p);
      })
      .catch(() => {
        if (active) navigate('/');
      });
    return () => {
      active = false;
    };
  }, [activeUid, projectId, location.pathname, navigate]);

  const navItems = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: `/workspaces/${projectId}/data`, label: 'Data Management', icon: Database, end: false },
    { to: `/workspaces/${projectId}/analysis`, label: 'Data Analysis', icon: BarChart3, end: false },
    { to: `/workspaces/${projectId}/grow`, label: 'Grow', icon: TrendingUp, end: false },
    { to: `/workspaces/${projectId}/ai`, label: 'AI Analyst', icon: Sparkles, end: false },
    { to: `/workspaces/${projectId}/reports`, label: 'Reports', icon: FileText, end: false },
    { to: `/workspaces/${projectId}/settings`, label: 'Settings', icon: Settings, end: false },
  ];

  const sectionLabel = (() => {
    if (location.pathname.endsWith('/data')) return 'Data Management';
    if (location.pathname.endsWith('/analysis')) return 'Data Analysis';
    if (location.pathname.endsWith('/grow')) return 'Grow · Budget Optimization';
    if (location.pathname.endsWith('/ai')) return 'AI Analyst';
    if (location.pathname.endsWith('/reports')) return 'Reports';
    if (location.pathname.endsWith('/settings')) return 'Settings';
    return 'Workspace Overview';
  })();

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <Link to="/" className="accent-ring rounded-md">
          <SalesLiftLogo size={26} />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
          aria-label="Close sidebar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {project && (
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <Link
            to={`/workspaces/${project.id}`}
            className="block group"
            onClick={() => setMobileOpen(false)}
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Active workspace</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
              {project.name}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
              {project.datasetCount} dataset{project.datasetCount === 1 ? '' : 's'}
              <span aria-hidden="true"> · </span>
              {project.modelCount} model{project.modelCount === 1 ? '' : 's'}
            </div>
          </Link>
        </div>
      )}

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Workspace navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 accent-ring ${
                  isActive
                    ? 'accent-soft-bg'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={userDisplayName}
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 object-cover shrink-0"
              />
            ) : (
              <div className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold flex items-center justify-center shrink-0">
                {userInitials}
              </div>
            )}
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
              {userDisplayName}
            </span>
          </div>
          <button
            type="button"
            onClick={signOutUser}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          All projects
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[82vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full z-50">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <Link to="/" className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0">
                Projects
              </Link>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">/</span>
              <Link
                to={`/workspaces/${projectId}`}
                className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 truncate max-w-[160px] sm:max-w-[240px]"
              >
                {project?.name ?? 'Workspace'}
              </Link>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">/</span>
              <span className="hidden sm:inline font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                {sectionLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {project?.activeDataset && (
              <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                {project.activeDataset.name}
                <span aria-hidden="true"> · </span>
                v{project.activeDataset.version}
              </span>
            )}
            <Link
              to={`/workspaces/${projectId}/analysis`}
              className="px-3.5 py-2 rounded-lg text-xs font-medium accent-btn whitespace-nowrap shrink-0 transition-colors"
            >
              Train / Analyze
            </Link>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <Outlet context={{ project, reloadProject: () => projectId && repoGetProject(activeUid, projectId).then((p) => p && setProject(p)) }} />
        </main>
      </div>
    </div>
  );
}
