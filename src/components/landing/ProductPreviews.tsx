import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  BarChart3,
  BookmarkPlus,
  CheckCircle2,
  Columns2,
  Copy,
  Database,
  Download,
  FilePlus2,
  FileText,
  Home,
  MoreVertical,
  Play,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { SalesLiftLogo } from '../Logo';
import {
  SAMPLE_BUDGET_CHANNELS,
  SAMPLE_CHANNEL_CONTRIBUTION,
  SAMPLE_FIT_SERIES,
  SAMPLE_PROJECTS,
  SAMPLE_SATURATION_CURVE,
  SAMPLE_SATURATION_POINTS,
  SAMPLE_SAVED_SCENARIOS,
  SAMPLE_UPLOAD_ROWS,
} from './samplePreviewData';

function SampleBadge() {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600 whitespace-nowrap shrink-0">
      Sample preview
    </span>
  );
}

function AppWindowFrame({
  pathLabel,
  activeSection,
  withSidebar = true,
  children,
}: {
  pathLabel: string;
  activeSection?: 'home' | 'data' | 'analysis' | 'grow' | 'ai';
  withSidebar?: boolean;
  children: React.ReactNode;
}) {
  const sidebarItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'data', label: 'Data Management', icon: Database },
    { id: 'analysis', label: 'Data Analysis', icon: BarChart3 },
    { id: 'grow', label: 'Grow', icon: TrendingUp },
    { id: 'ai', label: 'AI Analyst', icon: Sparkles },
    { id: 'reports', label: 'Reports', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ] as const;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shadow-xs">
      {/* Window chrome */}
      <div className="h-10 px-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
            <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
            <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
          </div>
          <span className="text-xs text-slate-500 truncate font-mono">{pathLabel}</span>
        </div>
        <SampleBadge />
      </div>

      {/* Inner real app shell */}
      <div className="flex min-h-[340px]">
        {withSidebar && (
          <aside className="hidden md:flex w-48 shrink-0 border-r border-slate-200 bg-white flex-col">
            <div className="h-12 px-4 flex items-center border-b border-slate-200">
              <SalesLiftLogo size={22} />
            </div>
            <div className="px-3.5 py-2.5 border-b border-slate-200">
              <div className="text-[10px] font-medium text-slate-500">Active workspace</div>
              <div className="mt-0.5 text-xs font-semibold text-slate-900 truncate">
                Consumer Brand Mix
              </div>
              <div className="text-[10px] text-slate-500 tabular-nums">2 datasets · 1 model</div>
            </div>
            <nav className="flex-1 p-2 space-y-0.5" aria-hidden="true">
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                      active ? 'accent-soft-bg' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </div>
                );
              })}
            </nav>
          </aside>
        )}

        <div className="flex-1 min-w-0 p-4 sm:p-5 bg-slate-50">{children}</div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Hero Compact Preview (matches WorkspaceOverviewPage.tsx)                   */
/* -------------------------------------------------------------------------- */
export function HeroWorkspacePreview() {
  return (
    <AppWindowFrame pathLabel="Projects / Consumer Brand Mix" activeSection="analysis" withSidebar={false}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-slate-900 truncate">
              Consumer Brand Mix
            </div>
            <div className="text-xs text-slate-500">
              52 unique weeks · Base &amp; Hierarchical MMM
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-lg text-xs font-medium accent-btn whitespace-nowrap">
            Open Analysis
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {[
            { label: 'Active Dataset', value: 'brand_weekly_2025.csv', sub: '156 rows · v2' },
            { label: 'Model Status', value: 'Trained & Ready', sub: 'Updated 2h ago' },
            { label: 'Latest Model Fit', value: 'R² 88.4%', sub: 'ROI 2.4x · MAPE 6.8%' },
            { label: 'Saturation Gate', value: '52 / 52 weeks', sub: 'Unlocked' },
          ].map((card) => (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] text-slate-500">{card.label}</div>
              <div className="mt-1 text-sm font-semibold text-slate-900 truncate font-mono tabular-nums">
                {card.value}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 truncate tabular-nums">
                {card.sub}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-900">Actual vs Predicted KPI</span>
            <span className="text-[11px] text-slate-500">₹ Lakhs / week</span>
          </div>
          <div className="h-[132px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={SAMPLE_FIT_SERIES} margin={{ top: 4, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="week" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Line type="monotone" dataKey="actual" stroke="#334155" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="predicted" stroke="#4f46e5" strokeWidth={2} strokeDasharray="4 3" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </AppWindowFrame>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Project Start Screen (matches HomePage.tsx)                             */
/* -------------------------------------------------------------------------- */
export function StartScreenPreview() {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shadow-xs">
      <div className="h-10 px-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
            <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
            <span className="w-2.5 h-2.5 rounded-full bg-slate-200" />
          </div>
          <span className="text-xs text-slate-500 font-mono truncate">saleslift.app /</span>
        </div>
        <SampleBadge />
      </div>

      {/* Matches HomePage header */}
      <div className="h-13 px-4 sm:px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-4">
        <SalesLiftLogo size={22} />
        <div className="hidden sm:flex items-center flex-1 max-w-xs relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
          <div className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
            Search projects or datasets
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-6 h-6 rounded-full border border-slate-200 bg-indigo-50 text-indigo-700 text-[10px] font-semibold flex items-center justify-center">
            PS
          </div>
          <span className="hidden sm:inline text-xs font-medium text-slate-700">Priya S.</span>
          <span className="px-2 py-1 rounded-lg text-[11px] font-medium border border-slate-200 text-slate-600">
            Sign out
          </span>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-5">
        <div>
          <div className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            Good morning, Priya
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Create a Marketing Mix Modeling project or import a weekly dataset to start analyzing channel ROI.
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-4 rounded-xl border border-slate-200 bg-white flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg accent-soft-bg flex items-center justify-center shrink-0">
              <FilePlus2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900">Blank Project</div>
              <div className="mt-0.5 text-xs text-slate-500">
                Start a clean workspace with optional initial CSV or Excel upload.
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-white flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Upload className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900">Import Dataset</div>
              <div className="mt-0.5 text-xs text-slate-500">
                Upload CSV or Excel data into a new or existing workspace.
              </div>
            </div>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold text-slate-900">Recent Projects</span>
            <span className="text-[11px] text-slate-500 tabular-nums">3 workspaces</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {SAMPLE_PROJECTS.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between min-h-[120px]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{p.name}</div>
                    <div className="mt-1 text-xs text-slate-500 line-clamp-2">{p.description}</div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0 text-slate-400">
                    <Star className={`w-3.5 h-3.5 ${p.favorite ? 'text-amber-500 fill-amber-400' : ''}`} />
                    <MoreVertical className="w-3.5 h-3.5" />
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-500 tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">{p.dataset}</span>
                    <span className="shrink-0">{p.updated}</span>
                  </div>
                  <div>{p.model}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Data Upload (matches DataManagementPage.tsx)                            */
/* -------------------------------------------------------------------------- */
export function DataUploadPreview() {
  return (
    <AppWindowFrame pathLabel="Projects / Consumer Brand Mix / Data Management" activeSection="data">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-lg font-bold tracking-tight text-slate-900">Data Management</div>
            <div className="text-xs text-slate-500">
              Upload, combine, map columns, and validate project datasets.
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium accent-btn whitespace-nowrap">
            <Upload className="w-3.5 h-3.5" /> Upload CSV / Excel
          </span>
        </div>

        {/* Combined summary bar */}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <div className="text-xs text-emerald-900">
              <span className="font-semibold">Combined 2 files:</span> 52 unique weeks (Jan 2025 – Dec 2025) · 0 duplicate rows kept
            </div>
          </div>
          <span className="text-[11px] font-medium text-emerald-800 whitespace-nowrap">
            Ready for saturation
          </span>
        </div>

        {/* Real tabs inside Data Management */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 w-fit max-w-full overflow-x-auto">
          {['Overview', 'Preview', 'Mapping', 'Validation', 'Versions'].map((tab) => (
            <span
              key={tab}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                tab === 'Preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {tab}
            </span>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="text-left px-3.5 py-2.5 font-medium whitespace-nowrap">Date</th>
                  <th className="text-left px-3.5 py-2.5 font-medium whitespace-nowrap">Region</th>
                  <th className="text-right px-3.5 py-2.5 font-medium whitespace-nowrap">Search</th>
                  <th className="text-right px-3.5 py-2.5 font-medium whitespace-nowrap">Video</th>
                  <th className="text-right px-3.5 py-2.5 font-medium whitespace-nowrap">Social</th>
                  <th className="text-right px-3.5 py-2.5 font-medium whitespace-nowrap">Sales KPI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-slate-700">
                {SAMPLE_UPLOAD_ROWS.map((row, i) => (
                  <tr key={i} className="hover:bg-slate-50/60">
                    <td className="px-3.5 py-2.5 whitespace-nowrap">{row.date}</td>
                    <td className="px-3.5 py-2.5 font-sans whitespace-nowrap">{row.region}</td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">{row.search}</td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">{row.video}</td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">{row.social}</td>
                    <td className="px-3.5 py-2.5 text-right font-medium text-slate-900 whitespace-nowrap">{row.sales}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppWindowFrame>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Results Popup (matches Modal + model fit summary)                       */
/* -------------------------------------------------------------------------- */
export function ResultsPopupPreview() {
  return (
    <AppWindowFrame pathLabel="Projects / Consumer Brand Mix / Data Analysis" activeSection="analysis">
      <div className="relative rounded-xl bg-slate-900/20 p-4 sm:p-6 flex items-center justify-center min-h-[300px]">
        {/* Subtle modal matching Modal.tsx */}
        <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-lg overflow-hidden">
          <div className="flex items-start justify-between gap-4 px-5 py-3.5 border-b border-slate-200">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Model Training Complete · Results Summary
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                Hierarchical MMM · 2 files combined · 52 unique weeks
              </div>
            </div>
            <span className="p-1 rounded-lg text-slate-400" aria-hidden="true">
              <X className="w-4 h-4" />
            </span>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: 'R² Fit', value: '88.4%' },
                { label: 'MAPE', value: '6.8%' },
                { label: 'Blended ROAS', value: '2.4x' },
                { label: 'Regions', value: '3 fitted' },
              ].map((m) => (
                <div key={m.label} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">{m.label}</div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-900 font-mono tabular-nums">
                    {m.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Saturation curves unlocked (52 unique weeks verified). 1 region flagged low-data.</span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <span className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-700">
                View Saturation
              </span>
              <span className="px-3.5 py-1.5 rounded-lg text-xs font-medium accent-btn">
                Open Data Analysis
              </span>
            </div>
          </div>
        </div>
      </div>
    </AppWindowFrame>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Data Analysis (matches DataAnalysisPage.tsx)                            */
/* -------------------------------------------------------------------------- */
export function DataAnalysisPreview() {
  return (
    <AppWindowFrame pathLabel="Projects / Consumer Brand Mix / Data Analysis" activeSection="analysis">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100">
            <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-white text-slate-900 shadow-xs whitespace-nowrap">
              Base Model (All Regions)
            </span>
            <span className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 whitespace-nowrap">
              Hierarchical Model
            </span>
            <span className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 whitespace-nowrap">
              Saturation Analysis
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-700 whitespace-nowrap">
              <BookmarkPlus className="w-3.5 h-3.5" /> Save Scenario
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium accent-btn whitespace-nowrap">
              <Play className="w-3.5 h-3.5" /> Train Model
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Total Sales (KPI)', value: '₹10.1 Cr', sub: '52 weeks' },
            { label: 'Baseline Share', value: '64.2%', sub: 'Organic demand' },
            { label: 'Media Contribution', value: '₹3.6 Cr', sub: '35.8% of KPI' },
            { label: 'Blended ROAS', value: '2.4x', sub: 'R² 88.4% · MAPE 6.8%' },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] text-slate-500">{k.label}</div>
              <div className="mt-1 text-base font-bold text-slate-900 font-mono tabular-nums">{k.value}</div>
              <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">{k.sub}</div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-900 mb-2">Actual vs Predicted KPI</div>
            <div className="h-[175px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={SAMPLE_FIT_SERIES} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="week" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#fff',
                      borderColor: '#e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Line type="monotone" dataKey="actual" name="Actual" stroke="#334155" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="predicted" name="Predicted" stroke="#4f46e5" strokeWidth={2} strokeDasharray="4 3" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-900 mb-2">Channel Incremental Contribution</div>
            <div className="h-[175px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={SAMPLE_CHANNEL_CONTRIBUTION} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="channel" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#fff',
                      borderColor: '#e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="contribution" name="Contribution (₹ Cr)" radius={[6, 6, 0, 0]}>
                    {SAMPLE_CHANNEL_CONTRIBUTION.map((entry) => (
                      <Cell key={entry.channel} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </AppWindowFrame>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. Saturation Graph (matches DataAnalysisPage.tsx Saturation tab)          */
/* -------------------------------------------------------------------------- */
export function SaturationPreview() {
  return (
    <AppWindowFrame pathLabel="Projects / Consumer Brand Mix / Saturation Analysis" activeSection="analysis">
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <div className="text-sm font-semibold text-slate-900">Search — Saturation Curve</div>
              <div className="mt-0.5 text-xs text-slate-500">
                Fitted Hill curve, 95% confidence band, observed data points, and marginal return threshold.
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-md text-[11px] font-medium border bg-emerald-50 text-emerald-700 border-emerald-200 whitespace-nowrap">
              Below saturation
            </span>
          </div>

          <div className="mt-4 h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={SAMPLE_SATURATION_CURVE} margin={{ top: 10, right: 16, left: -12, bottom: 16 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="spend"
                  type="number"
                  domain={[0, 7.65]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                  label={{ value: 'Weekly spend (₹ Lakhs)', position: 'insideBottom', offset: -8, fontSize: 11, fill: '#64748b' }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#fff',
                    borderColor: '#e2e8f0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                {/* Confidence band using stacked transparent low + span */}
                <Area type="monotone" dataKey="bandLow" stackId="ci" stroke="none" fill="transparent" isAnimationActive={false} />
                <Area type="monotone" dataKey="bandSpan" stackId="ci" stroke="none" fill="#4f46e5" fillOpacity={0.12} name="95% Band" isAnimationActive={false} />
                <Line type="monotone" dataKey="fitted" name="Fitted curve" stroke="#4f46e5" strokeWidth={2.5} dot={false} />
                <Scatter data={SAMPLE_SATURATION_POINTS} dataKey="sales" name="Observed weeks" fill="#64748b" />
                <ReferenceLine x={4.95} stroke="#2563eb" strokeDasharray="4 4" label={{ value: '₹1 threshold', position: 'top', fill: '#1d4ed8', fontSize: 11 }} />
                <ReferenceDot x={2.6} y={5.6} r={6} fill="#4f46e5" stroke="#ffffff" strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-2 pt-3 border-t border-slate-100 text-xs text-slate-600">
            Extra sales from the next rupee fall below ₹1 at roughly <span className="font-mono font-semibold text-slate-900">₹4.95L/week</span>. Current average spend sits at <span className="font-mono font-semibold text-slate-900">₹2.60L/week</span> (room to grow before diminishing returns).
          </div>
        </div>
      </div>
    </AppWindowFrame>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. Budget Planner + Saved Scenarios (GrowPage + SavedScenariosPanel)       */
/* -------------------------------------------------------------------------- */
export function BudgetAndScenariosPreview() {
  const [sampleBudget, setSampleBudget] = useState(80); // ₹ Lakhs

  const chartData = useMemo(() => {
    const ratio = sampleBudget / 80;
    return SAMPLE_BUDGET_CHANNELS.map((c) => ({
      channel: c.channel,
      current: c.baseline,
      optimized: Number((c.optimized * ratio).toFixed(1)),
      cap: c.saturationSpend,
      color: c.color,
      status: c.status,
    }));
  }, [sampleBudget]);

  return (
    <AppWindowFrame pathLabel="Projects / Consumer Brand Mix / Grow" activeSection="grow">
      <div className="space-y-4">
        {/* Controls row matching GrowPage.tsx */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-slate-900">Budget Allocation Planner</div>
              <div className="text-xs text-slate-500">12-week horizon · Drag slider to preview split (local sample only)</div>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-700 whitespace-nowrap">
                <Download className="w-3.5 h-3.5" /> CSV / Excel
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium accent-btn whitespace-nowrap">
                <BookmarkPlus className="w-3.5 h-3.5" /> Save Scenario
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px] gap-3 items-center pt-1">
            <div>
              <label htmlFor="landing-sample-budget" className="block text-[11px] font-medium text-slate-600 mb-1">
                Total Sample Budget (₹ Lakhs)
              </label>
              <input
                id="landing-sample-budget"
                type="range"
                min={40}
                max={120}
                step={2}
                value={sampleBudget}
                onChange={(e) => setSampleBudget(Number(e.target.value))}
                className="w-full cursor-pointer"
              />
            </div>
            <div className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono font-semibold text-slate-900 text-right tabular-nums">
              ₹{sampleBudget.toFixed(0)}L
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
            <div className="space-y-2">
              {chartData.map((row) => (
                <div key={row.channel} className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-800">{row.channel}</span>
                  <span className="text-[11px] text-slate-500">Sat. ₹{row.cap}L</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    ₹{row.optimized.toFixed(1)}L
                  </span>
                </div>
              ))}
            </div>
            <div className="h-[130px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 4, right: 6, left: -24, bottom: 0 }}>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="channel" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Bar dataKey="current" name="Current" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="optimized" name="Planned" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Saved Scenarios Panel matching SavedScenariosPanel.tsx */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-semibold text-slate-900">Saved Scenarios</span>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg text-[11px]">
                <span className="px-2 py-0.5 rounded-md bg-white text-slate-900 font-medium shadow-xs">All (3)</span>
                <span className="px-2 py-0.5 text-slate-500">Budget (3)</span>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700">
              <Columns2 className="w-3.5 h-3.5" /> Compare selected
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {SAMPLE_SAVED_SCENARIOS.map((sc) => (
              <div key={sc.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-slate-900">{sc.name}</span>
                    {sc.stale && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
                        <AlertTriangle className="w-3 h-3" /> Saved on older data
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {sc.type} · {sc.budget} · {sc.updated}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-slate-400 shrink-0" aria-hidden="true">
                  {sc.stale && <RefreshCw className="w-3.5 h-3.5 text-amber-600" />}
                  <Download className="w-3.5 h-3.5" />
                  <Copy className="w-3.5 h-3.5" />
                  <Trash2 className="w-3.5 h-3.5" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppWindowFrame>
  );
}

/* -------------------------------------------------------------------------- */
/* 7. AI Assistant Chat (matches AiAnalystPage.tsx)                           */
/* -------------------------------------------------------------------------- */
export function AiAssistantPreview() {
  return (
    <AppWindowFrame pathLabel="Projects / Consumer Brand Mix / AI Analyst" activeSection="ai">
      <div className="space-y-3">
        <div>
          <div className="text-lg font-bold tracking-tight text-slate-900">AI Analyst</div>
          <div className="text-xs text-slate-500">
            Grounded strictly in this workspace&rsquo;s datasets, model results, saturation curves, and saved scenarios.
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="p-4 space-y-4">
            {/* Suggested question chips matching AiAnalystPage */}
            <div className="flex flex-wrap gap-1.5">
              {[
                'Which channel has the highest ROI?',
                'Which channels are approaching saturation?',
              ].map((q) => (
                <span
                  key={q}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] text-slate-600"
                >
                  {q}
                </span>
              ))}
            </div>

            {/* Sample user message */}
            <div className="ml-auto max-w-[85%] rounded-xl bg-indigo-600 text-white px-3.5 py-2.5 text-xs leading-relaxed">
              Which channels are approaching saturation in this sample model?
            </div>

            {/* Sample grounded assistant response */}
            <div className="mr-auto max-w-[92%] rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 leading-relaxed space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                SalesLift AI Analyst
              </div>
              <p>
                In this sample model, <strong>Display</strong> sits past its estimated saturation point, while <strong>Video</strong> and <strong>Social</strong> are near their thresholds. <strong>Search</strong> remains below saturation and has the widest headroom before extra sales per rupee slow down.
              </p>
              <p className="text-[11px] text-slate-500">
                Grounded in: Sample dataset (52 weeks) · Hierarchical MMM · 3 saved scenarios
              </p>
            </div>
          </div>

          {/* Read-only preview input bar */}
          <div className="px-3.5 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center gap-2">
            <div className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-400">
              Sign in and train a model to ask about your own data...
            </div>
            <span
              aria-hidden="true"
              className="px-3 py-2 rounded-lg accent-btn opacity-60 inline-flex items-center gap-1 text-xs font-medium"
            >
              <Send className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      </div>
    </AppWindowFrame>
  );
}
