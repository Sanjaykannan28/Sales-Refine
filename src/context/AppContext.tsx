import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import {
  DEFAULT_APP_SETTINGS,
  getSystemStatusForUser,
  repoGetSettings,
  repoListProjects,
  repoSaveSettings,
  storageModeLabel,
} from '../services/dataRepository';
import type { AppSettings, ProjectSummary, SystemStatus } from '../types';

const FALLBACK_SETTINGS: AppSettings = DEFAULT_APP_SETTINGS;

const ACCENT_MAP: Record<AppSettings['accentColor'], { main: string; hover: string; soft: string; text: string }> = {
  indigo: { main: '#4f46e5', hover: '#4338ca', soft: '#eef2ff', text: '#3730a3' },
  cobalt: { main: '#2563eb', hover: '#1d4ed8', soft: '#eff6ff', text: '#1e40af' },
  emerald: { main: '#059669', hover: '#047857', soft: '#ecfdf5', text: '#065f46' },
  slate: { main: '#334155', hover: '#1e293b', soft: '#f1f5f9', text: '#0f172a' },
};

interface AppContextValue {
  settings: AppSettings;
  systemStatus: SystemStatus | null;
  storageLabel: string;
  activeUid: string | null;
  projects: ProjectSummary[];
  loadingProjects: boolean;
  refreshProjects: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  toast: { message: string; type: 'success' | 'error' | 'info' } | null;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function applyAppearance(settings: AppSettings) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldDark = settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
  root.classList.toggle('dark', shouldDark);

  const acc = ACCENT_MAP[settings.accentColor] ?? ACCENT_MAP.indigo;
  root.style.setProperty('--accent', acc.main);
  root.style.setProperty('--accent-hover', acc.hover);
  root.style.setProperty('--accent-soft', shouldDark ? 'rgba(99, 102, 241, 0.18)' : acc.soft);
  root.style.setProperty('--accent-text', shouldDark ? '#c7d2fe' : acc.text);

  const fontStack =
    settings.fontFamily === 'dm-sans'
      ? "'DM Sans', system-ui, sans-serif"
      : settings.fontFamily === 'system'
        ? 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif'
        : "'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif";
  root.style.setProperty('--font-display', fontStack);
  root.style.setProperty('--font-body', settings.fontFamily === 'system' ? fontStack : "'DM Sans', system-ui, sans-serif");

  const scale = settings.fontSize === 'compact' ? '14px' : settings.fontSize === 'comfortable' ? '16px' : '15px';
  root.style.setProperty('--app-scale', scale);
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const activeUid = user?.uid ?? null;
  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshProjects = useCallback(async () => {
    if (!authReady) return;
    if (!activeUid) {
      setProjects([]);
      setLoadingProjects(false);
      return;
    }
    setLoadingProjects(true);
    try {
      const list = await repoListProjects(activeUid);
      setProjects(list);
    } catch (err) {
      console.error('Failed to load projects', err);
      showToast(err instanceof Error ? err.message : 'Failed to load projects', 'error');
      setProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  }, [activeUid, authReady, showToast]);

  const refreshStatus = useCallback(async () => {
    if (!authReady) return;
    if (!activeUid) {
      setSystemStatus(null);
      return;
    }
    try {
      const st = await getSystemStatusForUser(activeUid);
      setSystemStatus(st);
    } catch {
      // non-fatal
    }
  }, [activeUid, authReady]);

  useEffect(() => {
    if (!authReady) return;
    if (!activeUid) {
      // Immediately clear previous user's data on sign-out
      setProjects([]);
      setSettings(FALLBACK_SETTINGS);
      setSystemStatus(null);
      setLoadingProjects(false);
      applyAppearance(FALLBACK_SETTINGS);
      return;
    }
    refreshProjects();
    repoGetSettings(activeUid)
      .then((s) => {
        setSettings(s);
        applyAppearance(s);
      })
      .catch(() => applyAppearance(FALLBACK_SETTINGS));
    refreshStatus();
  }, [activeUid, authReady, refreshProjects, refreshStatus]);

  useEffect(() => {
    applyAppearance(settings);
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyAppearance(settings);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings]);

  const updateSettings = useCallback(async (partial: Partial<AppSettings>) => {
    if (!activeUid) {
      showToast('Please sign in with Google to save settings.', 'error');
      return;
    }
    const optimistic = { ...settings, ...partial };
    setSettings(optimistic);
    applyAppearance(optimistic);
    try {
      const saved = await repoSaveSettings(activeUid, optimistic);
      setSettings(saved);
      applyAppearance(saved);
      showToast('Settings saved', 'success');
    } catch (err) {
      setSettings(settings);
      applyAppearance(settings);
      showToast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    }
  }, [activeUid, settings, showToast]);

  return (
    <AppContext.Provider
      value={{
        settings,
        systemStatus,
        storageLabel: storageModeLabel(activeUid),
        activeUid,
        projects,
        loadingProjects,
        refreshProjects,
        refreshStatus,
        updateSettings,
        toast,
        showToast,
      }}
    >
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-lg border text-sm font-medium shadow-sm transition-opacity ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950/90 dark:border-red-800 dark:text-red-200'
              : toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/90 dark:border-emerald-800 dark:text-emerald-200'
                : 'bg-white border-slate-200 text-slate-800 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100'
          }`}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
