import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft, LogOut } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { formatBytes } from '../utils/format';
import type { AppSettings } from '../types';

type SettingsSection = 'appearance' | 'font' | 'currency' | 'charts' | 'optimization' | 'ai' | 'data';

export function SettingsPage({ standalone = false }: { standalone?: boolean }) {
  const { projectId } = useParams<{ projectId?: string }>();
  const { settings, systemStatus, updateSettings } = useApp();
  const { user, signOutUser } = useAuth();
  const [section, setSection] = useState<SettingsSection>('appearance');

  const navItems: Array<{ id: SettingsSection; label: string }> = [
    { id: 'appearance', label: 'Appearance' },
    { id: 'font', label: 'Typography' },
    { id: 'currency', label: 'Currency & Format' },
    { id: 'charts', label: 'Charts' },
    { id: 'optimization', label: 'Optimization & Saturation' },
    { id: 'ai', label: 'AI Analyst' },
    { id: 'data', label: 'Data & Storage' },
  ];

  return (
    <div className={standalone ? 'min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-8 px-4 sm:px-6 lg:px-8' : ''}>
      <div className={standalone ? 'max-w-5xl mx-auto space-y-6' : 'space-y-6'}>
        <div className="flex items-center justify-between gap-4">
          <div>
            {standalone && (
              <Link to="/" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 mb-2">
                <ChevronLeft className="w-3.5 h-3.5" /> Back to Home
              </Link>
            )}
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Settings</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Preferences sync privately to your Google account in Cloud Firestore.
            </p>
          </div>
          {projectId && !standalone && (
            <Link to={`/workspaces/${projectId}`} className="text-xs font-medium accent-text whitespace-nowrap">
              Workspace Overview
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          <nav className="md:col-span-3 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  section === item.id
                    ? 'accent-soft-bg'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="md:col-span-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
            {section === 'appearance' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold">Appearance</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Choose light, dark, or system color mode and accent color.</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Theme Mode</label>
                  <div className="grid grid-cols-3 gap-3 max-w-md">
                    {(['light', 'dark', 'system'] as AppSettings['theme'][]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => updateSettings({ theme: t })}
                        className={`py-2.5 px-3 rounded-lg border text-sm font-medium capitalize cursor-pointer ${
                          settings.theme === t ? 'border-indigo-500 accent-soft-bg' : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Accent Color</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-lg">
                    {[
                      { id: 'indigo' as const, label: 'Indigo', swatch: '#4f46e5' },
                      { id: 'cobalt' as const, label: 'Cobalt', swatch: '#2563eb' },
                      { id: 'emerald' as const, label: 'Emerald', swatch: '#059669' },
                      { id: 'slate' as const, label: 'Slate', swatch: '#334155' },
                    ].map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => updateSettings({ accentColor: a.id })}
                        className={`flex items-center gap-2 py-2.5 px-3 rounded-lg border text-sm font-medium cursor-pointer ${
                          settings.accentColor === a.id ? 'border-indigo-500 accent-soft-bg' : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: a.swatch }} />
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {section === 'font' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold">Typography</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Adjust font family and interface scale.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Font Family</label>
                    <select
                      value={settings.fontFamily}
                      onChange={(e) => updateSettings({ fontFamily: e.target.value as AppSettings['fontFamily'] })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="plus-jakarta">Plus Jakarta Sans</option>
                      <option value="dm-sans">DM Sans</option>
                      <option value="system">System UI</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Font Size</label>
                    <select
                      value={settings.fontSize}
                      onChange={(e) => updateSettings({ fontSize: e.target.value as AppSettings['fontSize'] })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="compact">Compact (14px)</option>
                      <option value="default">Default (15px)</option>
                      <option value="comfortable">Comfortable (16px)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {section === 'currency' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold">Currency &amp; Number Formatting</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Display formatting only; raw dataset values and model estimates are never converted.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Currency</label>
                    <select
                      value={settings.currency}
                      onChange={(e) => updateSettings({ currency: e.target.value as AppSettings['currency'] })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="USD">USD ($)</option>
                      <option value="INR">INR (₹)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="JPY">JPY (¥)</option>
                      <option value="AUD">AUD (A$)</option>
                      <option value="CAD">CAD (C$)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Number Format</label>
                    <select
                      value={settings.numberFormat}
                      onChange={(e) => updateSettings({ numberFormat: e.target.value as AppSettings['numberFormat'] })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="compact">Compact (1.2M, 45K)</option>
                      <option value="standard">Standard (1,200,000)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Decimal Precision</label>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      value={settings.decimalPrecision}
                      onChange={(e) => updateSettings({ decimalPrecision: Math.max(0, Math.min(4, Number(e.target.value))) })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>
              </div>
            )}

            {section === 'charts' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold">Charts</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Customize color palettes and display defaults for Recharts visualizations.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Color Palette</label>
                    <select
                      value={settings.chartPalette}
                      onChange={(e) => updateSettings({ chartPalette: e.target.value as AppSettings['chartPalette'] })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="indigo">Indigo &amp; Cobalt</option>
                      <option value="ocean">Ocean Blue</option>
                      <option value="contrast">High Contrast</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Default Chart Type</label>
                    <select
                      value={settings.defaultChartType}
                      onChange={(e) => updateSettings({ defaultChartType: e.target.value as AppSettings['defaultChartType'] })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="line">Line</option>
                      <option value="area">Area</option>
                      <option value="bar">Bar</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-2.5 text-sm">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input type="checkbox" checked={settings.showGridlines} onChange={(e) => updateSettings({ showGridlines: e.target.checked })} className="accent-indigo-600" />
                    Show chart gridlines
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input type="checkbox" checked={settings.showLegend} onChange={(e) => updateSettings({ showLegend: e.target.checked })} className="accent-indigo-600" />
                    Show chart legends
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input type="checkbox" checked={settings.showDataLabels} onChange={(e) => updateSettings({ showDataLabels: e.target.checked })} className="accent-indigo-600" />
                    Show data labels where supported
                  </label>
                </div>
              </div>
            )}

            {section === 'optimization' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold">Optimization &amp; Saturation Thresholds</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Default planning horizon, spend bounds, and the marginal return threshold used to mark saturation spend across channels.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Default Planning Horizon (weeks)</label>
                    <input
                      type="number"
                      min={1}
                      max={104}
                      value={settings.defaultPlanningWeeks}
                      onChange={(e) => updateSettings({ defaultPlanningWeeks: Math.max(1, Number(e.target.value)) })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Default Max Channel Share (%)</label>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={settings.defaultMaxSharePct}
                      onChange={(e) => updateSettings({ defaultMaxSharePct: Math.max(10, Math.min(100, Number(e.target.value))) })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Saturation Marginal Return Threshold (extra sales per 1 unit spent)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0.1}
                      max={50}
                      value={settings.saturationMarginalThreshold ?? 1.0}
                      onChange={(e) =>
                        updateSettings({ saturationMarginalThreshold: Math.max(0.1, Number(e.target.value) || 1.0) })
                      }
                      className="w-full max-w-xs px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                    />
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Saturation curves mark the spend point where extra sales from the next rupee/dollar fall below this value (default: 1.00). Re-train a model after changing to update stored markers.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {section === 'ai' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold">AI Analyst</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Server-side Gemini API integration grounded strictly in workspace analytics.</p>
                </div>
                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 text-sm flex items-center justify-between">
                  <span>Server Gemini API Status</span>
                  <span className={`font-medium ${systemStatus?.geminiConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {systemStatus?.geminiConfigured ? 'Configured' : 'Missing GEMINI_API_KEY env var'}
                  </span>
                </div>
                <div className="max-w-sm">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Analyst Model</label>
                  <select
                    value={settings.aiModel}
                    onChange={(e) => updateSettings({ aiModel: e.target.value as AppSettings['aiModel'] })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="gemini-helium">Gemini Helium (Recommended)</option>
                    <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (Faster)</option>
                  </select>
                </div>
              </div>
            )}

            {section === 'data' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-base font-semibold">Data &amp; Storage</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">All projects, datasets, scenarios, and AI chats are stored privately under your signed-in Google account.</p>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-sm">
                  {[
                    { label: 'Signed-in Account', value: user?.email || user?.displayName || 'Not signed in' },
                    { label: 'Storage Engine', value: systemStatus?.databaseEngine ?? 'Firebase Firestore (private per Google account)' },
                    { label: 'Storage Size', value: formatBytes(systemStatus?.databaseSizeBytes ?? 0) },
                    { label: 'Total Projects', value: String(systemStatus?.projectCount ?? 0) },
                    { label: 'Total Datasets', value: String(systemStatus?.datasetCount ?? 0) },
                    { label: 'Modeling Engine', value: systemStatus?.modelingEngine ?? 'SalesLift Adstock-Hill MMM' },
                    { label: 'Application Version', value: systemStatus?.appVersion ?? '2.0.0' },
                  ].map((row) => (
                    <div key={row.label} className="px-4 py-3 flex items-center justify-between gap-4">
                      <span className="text-slate-500 dark:text-slate-400">{row.label}</span>
                      <span className="font-mono text-xs text-slate-900 dark:text-slate-100 tabular-nums text-right">{row.value}</span>
                    </div>
                  ))}
                </div>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={signOutUser}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out of Google account
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
