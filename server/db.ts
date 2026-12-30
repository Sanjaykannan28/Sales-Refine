import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const REPORTS_DIR = path.join(DATA_DIR, 'reports');
export const DB_PATH = path.join(DATA_DIR, 'saleslift.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(REPORTS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`PRAGMA journal_mode = WAL;`);
db.exec(`PRAGMA foreign_keys = ON;`);

db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    active_dataset_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    file_path TEXT NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    columns_json TEXT NOT NULL DEFAULT '[]',
    date_min TEXT,
    date_max TEXT,
    regions_json TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL DEFAULT 1,
    mapping_json TEXT,
    validation_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS dataset_versions (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    filename TEXT NOT NULL,
    file_path TEXT NOT NULL,
    row_count INTEGER NOT NULL,
    date_min TEXT,
    date_max TEXT,
    change_summary TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS models (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    dataset_id TEXT NOT NULL,
    name TEXT NOT NULL,
    model_type TEXT NOT NULL DEFAULT 'national',
    status TEXT NOT NULL DEFAULT 'queued',
    progress INTEGER NOT NULL DEFAULT 0,
    stage_message TEXT NOT NULL DEFAULT 'Queued for training',
    config_json TEXT NOT NULL,
    metrics_json TEXT,
    results_json TEXT,
    error_message TEXT,
    started_at TEXT,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS scenarios (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    name TEXT NOT NULL,
    scenario_type TEXT NOT NULL DEFAULT 'optimized',
    total_budget REAL NOT NULL,
    planning_start TEXT,
    planning_end TEXT,
    allocations_json TEXT NOT NULL,
    constraints_json TEXT,
    results_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS ai_messages (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    context_summary TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    model_id TEXT,
    scenario_id TEXT,
    report_type TEXT NOT NULL,
    title TEXT NOT NULL,
    file_path TEXT NOT NULL,
    metadata_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  accentColor: 'indigo' | 'cobalt' | 'emerald' | 'slate';
  fontFamily: 'plus-jakarta' | 'dm-sans' | 'system';
  fontSize: 'compact' | 'default' | 'comfortable';
  currency: 'USD' | 'INR' | 'EUR' | 'GBP' | 'JPY' | 'AUD' | 'CAD';
  numberFormat: 'standard' | 'compact';
  decimalPrecision: number;
  chartPalette: 'indigo' | 'ocean' | 'contrast';
  defaultChartType: 'area' | 'line' | 'bar';
  showGridlines: boolean;
  showLegend: boolean;
  showDataLabels: boolean;
  channelColors: Record<string, string>;
  defaultMinSharePct: number;
  defaultMaxSharePct: number;
  defaultObjective: 'maximize_kpi' | 'maximize_roi';
  defaultPlanningWeeks: number;
  saturationMarginalThreshold: number;
  aiModel: 'gemini-helium' | 'gemini-3.5-flash-lite';
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  accentColor: 'indigo',
  fontFamily: 'plus-jakarta',
  fontSize: 'default',
  currency: 'USD',
  numberFormat: 'compact',
  decimalPrecision: 2,
  chartPalette: 'indigo',
  defaultChartType: 'line',
  showGridlines: true,
  showLegend: true,
  showDataLabels: false,
  channelColors: {},
  defaultMinSharePct: 5,
  defaultMaxSharePct: 50,
  defaultObjective: 'maximize_kpi',
  defaultPlanningWeeks: 12,
  saturationMarginalThreshold: 1.0,
  aiModel: 'gemini-helium',
};

export function getSettings(): AppSettings {
  const row = db.prepare(`SELECT value_json FROM settings WHERE key = 'app'`).get() as { value_json: string } | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value_json) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  const next = { ...getSettings(), ...partial };
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO settings (key, value_json, updated_at)
    VALUES ('app', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(JSON.stringify(next), now);
  return next;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function safeResolveInside(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep) && resolvedTarget !== resolvedBase) {
    throw new Error('Invalid file path outside allowed directory.');
  }
  return resolvedTarget;
}
