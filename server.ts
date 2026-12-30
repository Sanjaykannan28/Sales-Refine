import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  DATA_DIR,
  DB_PATH,
  REPORTS_DIR,
  UPLOADS_DIR,
  db,
  getSettings,
  nowIso,
  safeResolveInside,
  saveSettings,
} from './server/db.ts';
import {
  analyzeDatasetUpdate,
  parseDateToIso,
  parseSpreadsheetFile,
  profileDataset,
  validateDataset,
  writeRowsToCsv,
  type DataRow,
  type DatasetMapping,
} from './server/dataService.ts';
import {
  combineProjectDatasets,
  type DatasetInputBundle,
} from './server/combinedDatasetService.ts';
import { trainMmmFromCombined, type ModelConfig, type ModelResults } from './server/mmmEngine.ts';
import { evaluateAllocation, optimizeBudget, type ChannelConstraint } from './server/optimizer.ts';
import { askAiAnalyst, askAiWithContext, isGeminiConfigured } from './server/aiService.ts';
import { generateOptimizationPdf, generatePerformancePdf } from './server/reportService.ts';
import { requireFirebaseAuth } from './server/authMiddleware.ts';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json({ limit: '25mb' }));

// Verify Firebase ID token on EVERY API request (including AI & training),
// keeping only GET /api/health public for Render health checks.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' && req.path === '/health') {
    next();
    return;
  }
  void requireFirebaseAuth(req, res, next);
});

// Configure secure multer storage for CSV/Excel uploads
const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = ['.csv', '.xlsx', '.xls', '.tsv', '.txt'];
    const safeExt = allowed.includes(ext) ? ext : '.csv';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.csv', '.xlsx', '.xls', '.tsv', '.txt'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only CSV and Excel (.xlsx, .xls) files are supported.'));
    }
  },
});

function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (typeof val !== 'string' || !val) return fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

function hydrateProject(row: Record<string, unknown>) {
  const id = String(row.id);
  const dsStats = db.prepare(`SELECT COUNT(*) AS cnt FROM datasets WHERE project_id = ?`).get(id) as { cnt: number };
  const modelStats = db.prepare(`SELECT COUNT(*) AS cnt FROM models WHERE project_id = ?`).get(id) as { cnt: number };
  const activeDs = row.active_dataset_id
    ? (db.prepare(`SELECT id, name, row_count, date_min, date_max, version FROM datasets WHERE id = ?`).get(String(row.active_dataset_id)) as Record<string, unknown> | undefined)
    : undefined;
  const latestModel = db.prepare(`
    SELECT id, name, status, model_type, progress, stage_message, completed_at, metrics_json
    FROM models
    WHERE project_id = ?
    ORDER BY created_at DESC
    LIMIT 1
  `).get(id) as Record<string, unknown> | undefined;

  return {
    id,
    name: String(row.name),
    description: String(row.description ?? ''),
    isFavorite: Boolean(row.is_favorite),
    activeDatasetId: row.active_dataset_id ? String(row.active_dataset_id) : null,
    activeDataset: activeDs
      ? {
          id: String(activeDs.id),
          name: String(activeDs.name),
          rowCount: Number(activeDs.row_count),
          dateMin: activeDs.date_min ? String(activeDs.date_min) : null,
          dateMax: activeDs.date_max ? String(activeDs.date_max) : null,
          version: Number(activeDs.version),
        }
      : null,
    datasetCount: Number(dsStats.cnt),
    modelCount: Number(modelStats.cnt),
    latestModel: latestModel
      ? {
          id: String(latestModel.id),
          name: String(latestModel.name),
          status: String(latestModel.status),
          modelType: String(latestModel.model_type),
          progress: Number(latestModel.progress),
          stageMessage: String(latestModel.stage_message),
          completedAt: latestModel.completed_at ? String(latestModel.completed_at) : null,
          metrics: parseJsonSafe(latestModel.metrics_json, null),
        }
      : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function touchProject(projectId: string) {
  db.prepare(`UPDATE projects SET updated_at = ? WHERE id = ?`).run(nowIso(), projectId);
}

// ============================================================
// Projects Routes
// ============================================================

app.get('/api/projects', (_req, res) => {
  const rows = db.prepare(`SELECT * FROM projects ORDER BY updated_at DESC`).all() as Array<Record<string, unknown>>;
  res.json(rows.map(hydrateProject));
});

const createProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(120),
  description: z.string().max(600).optional().default(''),
  isFavorite: z.boolean().optional().default(false),
});

app.post('/api/projects', (req, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid project payload' });
    return;
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  db.prepare(`
    INSERT INTO projects (id, name, description, is_favorite, active_dataset_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, NULL, ?, ?)
  `).run(id, parsed.data.name, parsed.data.description, parsed.data.isFavorite ? 1 : 0, now, now);

  const row = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(id) as Record<string, unknown>;
  res.status(201).json(hydrateProject(row));
});

app.get('/api/projects/:projectId', (req, res) => {
  const row = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(req.params.projectId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.json(hydrateProject(row));
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(600).optional(),
  isFavorite: z.boolean().optional(),
  activeDatasetId: z.string().nullable().optional(),
});

app.put('/api/projects/:projectId', (req, res) => {
  const existing = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(req.params.projectId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const parsed = updateProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update payload' });
    return;
  }

  const nextName = parsed.data.name ?? String(existing.name);
  const nextDesc = parsed.data.description ?? String(existing.description);
  const nextFav = parsed.data.isFavorite !== undefined ? (parsed.data.isFavorite ? 1 : 0) : Number(existing.is_favorite);
  let nextActiveDs = existing.active_dataset_id ? String(existing.active_dataset_id) : null;
  if (parsed.data.activeDatasetId !== undefined) {
    if (parsed.data.activeDatasetId === null) {
      nextActiveDs = null;
    } else {
      const ds = db.prepare(`SELECT id FROM datasets WHERE id = ? AND project_id = ?`).get(parsed.data.activeDatasetId, req.params.projectId);
      if (!ds) {
        res.status(400).json({ error: 'Specified dataset does not belong to this workspace.' });
        return;
      }
      nextActiveDs = parsed.data.activeDatasetId;
    }
  }

  db.prepare(`
    UPDATE projects SET name = ?, description = ?, is_favorite = ?, active_dataset_id = ?, updated_at = ?
    WHERE id = ?
  `).run(nextName, nextDesc, nextFav, nextActiveDs, nowIso(), req.params.projectId);

  const updated = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(req.params.projectId) as Record<string, unknown>;
  res.json(hydrateProject(updated));
});

app.delete('/api/projects/:projectId', (req, res) => {
  const existing = db.prepare(`SELECT id FROM projects WHERE id = ?`).get(req.params.projectId);
  if (!existing) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  // Clean up disk artifacts
  const dsFiles = db.prepare(`SELECT file_path FROM datasets WHERE project_id = ?`).all(req.params.projectId) as Array<{ file_path: string }>;
  const verFiles = db.prepare(`
    SELECT dv.file_path FROM dataset_versions dv
    JOIN datasets d ON d.id = dv.dataset_id
    WHERE d.project_id = ?
  `).all(req.params.projectId) as Array<{ file_path: string }>;
  const repFiles = db.prepare(`SELECT file_path FROM reports WHERE project_id = ?`).all(req.params.projectId) as Array<{ file_path: string }>;

  for (const f of [...dsFiles, ...verFiles]) {
    try {
      const safe = safeResolveInside(UPLOADS_DIR, f.file_path);
      if (fs.existsSync(safe)) fs.unlinkSync(safe);
    } catch { /* ignore */ }
  }
  for (const f of repFiles) {
    try {
      const safe = safeResolveInside(REPORTS_DIR, f.file_path);
      if (fs.existsSync(safe)) fs.unlinkSync(safe);
    } catch { /* ignore */ }
  }

  db.prepare(`DELETE FROM projects WHERE id = ?`).run(req.params.projectId);
  res.json({ deleted: true });
});

// ============================================================
// Datasets Routes
// ============================================================

function formatDatasetRow(row: Record<string, unknown>, activeDatasetId: string | null) {
  const id = String(row.id);
  const versions = db.prepare(`
    SELECT id, version, filename, row_count, date_min, date_max, change_summary, created_at
    FROM dataset_versions WHERE dataset_id = ? ORDER BY version DESC
  `).all(id) as Array<Record<string, unknown>>;

  return {
    id,
    projectId: String(row.project_id),
    name: String(row.name),
    originalFilename: String(row.original_filename),
    rowCount: Number(row.row_count),
    columns: parseJsonSafe(row.columns_json, []),
    dateMin: row.date_min ? String(row.date_min) : null,
    dateMax: row.date_max ? String(row.date_max) : null,
    regions: parseJsonSafe<string[]>(row.regions_json, []),
    version: Number(row.version),
    mapping: parseJsonSafe<DatasetMapping | null>(row.mapping_json, null),
    validation: parseJsonSafe(row.validation_json, null),
    isActive: id === activeDatasetId,
    versions: versions.map((v) => ({
      id: String(v.id),
      version: Number(v.version),
      filename: String(v.filename),
      rowCount: Number(v.row_count),
      dateMin: v.date_min ? String(v.date_min) : null,
      dateMax: v.date_max ? String(v.date_max) : null,
      changeSummary: String(v.change_summary),
      createdAt: String(v.created_at),
    })),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

app.get('/api/projects/:projectId/datasets', (req, res) => {
  const project = db.prepare(`SELECT active_dataset_id FROM projects WHERE id = ?`).get(req.params.projectId) as { active_dataset_id: string | null } | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const rows = db.prepare(`SELECT * FROM datasets WHERE project_id = ? ORDER BY updated_at DESC`).all(req.params.projectId) as Array<Record<string, unknown>>;
  res.json(rows.map((r) => formatDatasetRow(r, project.active_dataset_id)));
});

app.post('/api/projects/:projectId/datasets/upload', upload.single('file'), (req, res) => {
  const project = db.prepare(`SELECT id, active_dataset_id FROM projects WHERE id = ?`).get(req.params.projectId) as { id: string; active_dataset_id: string | null } | undefined;
  if (!project) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'No dataset file provided.' });
    return;
  }

  try {
    const { rows, columns } = parseSpreadsheetFile(req.file.path, req.file.originalname);
    if (rows.length === 0 || columns.length === 0) {
      fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'Uploaded file contains no valid rows or columns.' });
      return;
    }

    const { profiles, dateMin, dateMax, regions, suggestedMapping } = profileDataset(columns, rows);
    const validation = validateDataset(columns, rows, suggestedMapping);

    const dsId = crypto.randomUUID();
    const now = nowIso();
    const customName = typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 120)
      : path.basename(req.file.originalname, path.extname(req.file.originalname));

    db.prepare(`
      INSERT INTO datasets (id, project_id, name, original_filename, file_path, row_count, columns_json, date_min, date_max, regions_json, version, mapping_json, validation_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).run(
      dsId,
      req.params.projectId,
      customName,
      req.file.originalname,
      req.file.path,
      rows.length,
      JSON.stringify(profiles),
      dateMin,
      dateMax,
      JSON.stringify(regions),
      JSON.stringify(suggestedMapping),
      JSON.stringify(validation),
      now,
      now
    );

    db.prepare(`
      INSERT INTO dataset_versions (id, dataset_id, version, filename, file_path, row_count, date_min, date_max, change_summary, created_at)
      VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      dsId,
      req.file.originalname,
      req.file.path,
      rows.length,
      dateMin,
      dateMax,
      `Initial upload (${rows.length} rows, ${columns.length} columns)`,
      now
    );

    // Automatically activate if no active dataset
    let activeId = project.active_dataset_id;
    if (!activeId || req.body?.setActive === 'true') {
      activeId = dsId;
      db.prepare(`UPDATE projects SET active_dataset_id = ?, updated_at = ? WHERE id = ?`).run(dsId, now, req.params.projectId);
    } else {
      touchProject(req.params.projectId);
    }

    const row = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(dsId) as Record<string, unknown>;
    res.status(201).json(formatDatasetRow(row, activeId));
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse dataset file.' });
  }
});

app.get('/api/datasets/:datasetId/preview', (req, res) => {
  const row = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  const limit = Math.min(200, Math.max(5, Number(req.query.limit || 50)));
  const filePath = safeResolveInside(UPLOADS_DIR, String(row.file_path));
  const { rows, columns } = parseSpreadsheetFile(filePath, String(row.original_filename));
  res.json({
    columns,
    rows: rows.slice(0, limit),
    totalRows: rows.length,
  });
});

app.get('/api/datasets/:datasetId/validation', (req, res) => {
  const row = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  const filePath = safeResolveInside(UPLOADS_DIR, String(row.file_path));
  const { rows, columns } = parseSpreadsheetFile(filePath, String(row.original_filename));
  const mapping = parseJsonSafe<DatasetMapping | null>(row.mapping_json, null) ?? profileDataset(columns, rows).suggestedMapping;
  const validation = validateDataset(columns, rows, mapping);
  db.prepare(`UPDATE datasets SET validation_json = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(validation), nowIso(), req.params.datasetId);
  res.json(validation);
});

const mappingSchema = z.object({
  format: z.enum(['wide', 'long']),
  dateColumn: z.string().min(1),
  kpiColumn: z.string().min(1),
  regionColumn: z.string().nullable().optional(),
  populationColumn: z.string().nullable().optional(),
  mediaColumns: z.array(z.string()).default([]),
  controlColumns: z.array(z.string()).default([]),
  channelNameColumn: z.string().nullable().optional(),
  spendValueColumn: z.string().nullable().optional(),
});

app.post('/api/datasets/:datasetId/mapping', (req, res) => {
  const row = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  const parsed = mappingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid mapping configuration' });
    return;
  }

  const filePath = safeResolveInside(UPLOADS_DIR, String(row.file_path));
  const { rows, columns } = parseSpreadsheetFile(filePath, String(row.original_filename));
  const mapping: DatasetMapping = parsed.data;
  const validation = validateDataset(columns, rows, mapping);

  db.prepare(`
    UPDATE datasets
    SET mapping_json = ?, validation_json = ?, date_min = ?, date_max = ?, regions_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    JSON.stringify(mapping),
    JSON.stringify(validation),
    validation.dateRange.min,
    validation.dateRange.max,
    JSON.stringify(validation.regions),
    nowIso(),
    req.params.datasetId
  );

  const project = db.prepare(`SELECT active_dataset_id FROM projects WHERE id = ?`).get(String(row.project_id)) as { active_dataset_id: string | null };
  touchProject(String(row.project_id));
  const updated = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown>;
  res.json(formatDatasetRow(updated, project.active_dataset_id));
});

app.put('/api/datasets/:datasetId', (req, res) => {
  const row = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
  if (!name) {
    res.status(400).json({ error: 'Dataset name is required.' });
    return;
  }
  db.prepare(`UPDATE datasets SET name = ?, updated_at = ? WHERE id = ?`).run(name, nowIso(), req.params.datasetId);
  const project = db.prepare(`SELECT active_dataset_id FROM projects WHERE id = ?`).get(String(row.project_id)) as { active_dataset_id: string | null };
  const updated = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown>;
  res.json(formatDatasetRow(updated, project.active_dataset_id));
});

// Two-step or direct dataset historical update (preview compatibility or commit append/replace)
app.post('/api/datasets/:datasetId/update', upload.single('file'), (req, res) => {
  const row = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown> | undefined;
  if (!row) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'No update file provided.' });
    return;
  }

  try {
    const mode = req.body?.mode === 'append' ? 'append' : req.body?.mode === 'replace_overlap' ? 'replace_overlap' : req.body?.mode === 'replace_all' ? 'replace_all' : 'inspect';
    const existingPath = safeResolveInside(UPLOADS_DIR, String(row.file_path));
    const existing = parseSpreadsheetFile(existingPath, String(row.original_filename));
    const incoming = parseSpreadsheetFile(req.file.path, req.file.originalname);
    const mapping = parseJsonSafe<DatasetMapping | null>(row.mapping_json, null) ?? profileDataset(existing.columns, existing.rows).suggestedMapping;

    const analysis = analyzeDatasetUpdate(
      existing.columns,
      existing.rows,
      incoming.columns,
      incoming.rows,
      mapping.dateColumn,
      mapping.regionColumn
    );

    if (mode === 'inspect') {
      // Remove temporary inspection file so we don't leak orphan uploads
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.json({ analysis });
      return;
    }

    if (!analysis.compatible) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(400).json({
        error: `Schema incompatible: missing column(s) ${analysis.missingColumns.join(', ')}.`,
        analysis,
      });
      return;
    }

    const rowKey = (r: DataRow) => {
      const dt = parseDateToIso(r[mapping.dateColumn]) ?? String(r[mapping.dateColumn] ?? '');
      const reg = mapping.regionColumn ? String(r[mapping.regionColumn] ?? 'National').trim() : 'National';
      return `${dt}||${reg}`;
    };

    let mergedRows: DataRow[];
    let changeSummary: string;

    if (mode === 'append') {
      const existingKeys = new Set(existing.rows.map(rowKey));
      const newOnes = incoming.rows.filter((r) => !existingKeys.has(rowKey(r)));
      mergedRows = [...existing.rows, ...newOnes];
      changeSummary = `Appended ${newOnes.length} new rows (kept existing historical values for ${analysis.overlappingKeys} overlapping keys)`;
    } else if (mode === 'replace_overlap') {
      const incomingMap = new Map<string, DataRow>();
      for (const r of incoming.rows) incomingMap.set(rowKey(r), r);
      const kept = existing.rows.filter((r) => !incomingMap.has(rowKey(r)));
      mergedRows = [...kept, ...incoming.rows];
      changeSummary = `Merged update: replaced ${analysis.overlappingKeys} overlapping keys (${analysis.changedHistoricalKeys} changed) and added ${analysis.newKeys} new rows`;
    } else {
      mergedRows = incoming.rows;
      changeSummary = `Replaced entire dataset with ${incoming.rows.length} rows from ${req.file.originalname} (previous version preserved)`;
    }

    // Write merged dataset to a new versioned CSV file (never overwrites old version file!)
    const newVersion = Number(row.version) + 1;
    const mergedFilename = `${crypto.randomUUID()}_v${newVersion}.csv`;
    const mergedPath = path.join(UPLOADS_DIR, mergedFilename);
    const mergedColumns = Array.from(new Set([...existing.columns, ...incoming.columns]));
    writeRowsToCsv(mergedPath, mergedColumns, mergedRows);
    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);

    const { profiles, dateMin, dateMax, regions } = profileDataset(mergedColumns, mergedRows);
    const validation = validateDataset(mergedColumns, mergedRows, mapping);
    const now = nowIso();

    db.prepare(`
      INSERT INTO dataset_versions (id, dataset_id, version, filename, file_path, row_count, date_min, date_max, change_summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), req.params.datasetId, newVersion, req.file.originalname, mergedPath, mergedRows.length, dateMin, dateMax, changeSummary, now);

    db.prepare(`
      UPDATE datasets
      SET file_path = ?, original_filename = ?, row_count = ?, columns_json = ?, date_min = ?, date_max = ?, regions_json = ?, version = ?, validation_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      mergedPath,
      req.file.originalname,
      mergedRows.length,
      JSON.stringify(profiles),
      dateMin,
      dateMax,
      JSON.stringify(regions),
      newVersion,
      JSON.stringify(validation),
      now,
      req.params.datasetId
    );

    touchProject(String(row.project_id));
    const project = db.prepare(`SELECT active_dataset_id FROM projects WHERE id = ?`).get(String(row.project_id)) as { active_dataset_id: string | null };
    const updated = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown>;
    res.json({ dataset: formatDatasetRow(updated, project.active_dataset_id), analysis });
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to process dataset update.' });
  }
});

app.delete('/api/datasets/:datasetId', (req, res) => {
  const row = db.prepare(`SELECT * FROM datasets WHERE id = ?`).get(req.params.datasetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Dataset not found' });
    return;
  }
  const projectId = String(row.project_id);
  const verFiles = db.prepare(`SELECT file_path FROM dataset_versions WHERE dataset_id = ?`).all(req.params.datasetId) as Array<{ file_path: string }>;
  for (const vf of verFiles) {
    try {
      const safe = safeResolveInside(UPLOADS_DIR, vf.file_path);
      if (fs.existsSync(safe)) fs.unlinkSync(safe);
    } catch { /* ignore */ }
  }
  try {
    const safe = safeResolveInside(UPLOADS_DIR, String(row.file_path));
    if (fs.existsSync(safe)) fs.unlinkSync(safe);
  } catch { /* ignore */ }

  db.prepare(`DELETE FROM datasets WHERE id = ?`).run(req.params.datasetId);

  const project = db.prepare(`SELECT active_dataset_id FROM projects WHERE id = ?`).get(projectId) as { active_dataset_id: string | null } | undefined;
  if (project?.active_dataset_id === req.params.datasetId) {
    const next = db.prepare(`SELECT id FROM datasets WHERE project_id = ? ORDER BY updated_at DESC LIMIT 1`).get(projectId) as { id: string } | undefined;
    db.prepare(`UPDATE projects SET active_dataset_id = ?, updated_at = ? WHERE id = ?`).run(next?.id ?? null, nowIso(), projectId);
  }
  res.json({ deleted: true });
});

// ============================================================
// Modeling Routes (Async Background Jobs)
// ============================================================

const trainModelSchema = z.object({
  datasetId: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  modelType: z.enum(['national', 'hierarchical']).default('national'),
  kpiColumn: z.string().min(1),
  mediaChannels: z.array(z.string()).min(1, 'Select at least one media channel'),
  controlColumns: z.array(z.string()).default([]),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  adstockMaxLag: z.number().int().min(0).max(12).default(6),
  adstockDecayMin: z.number().min(0).max(0.85).default(0.05),
  adstockDecayMax: z.number().min(0.05).max(0.9).default(0.8),
  saturationSlopeMin: z.number().min(0.4).max(2.5).default(0.6),
  saturationSlopeMax: z.number().min(0.6).max(3.5).default(2.4),
  includeTrend: z.boolean().default(true),
  includeSeasonality: z.boolean().default(true),
  seasonalityHarmonics: z.number().int().min(1).max(4).default(2),
  ridgeAlpha: z.number().min(0.01).max(50).default(1.0),
  hierarchicalShrinkage: z.number().min(0.1).max(20).default(2.5),
  marginalThreshold: z.number().min(0).max(1000).optional(),
});

function loadProjectDatasetBundles(projectId: string): DatasetInputBundle[] {
  const dsRows = db.prepare(`SELECT * FROM datasets WHERE project_id = ? ORDER BY created_at ASC`).all(projectId) as Array<Record<string, unknown>>;
  const bundles: DatasetInputBundle[] = [];
  for (const dsRow of dsRows) {
    try {
      const filePath = safeResolveInside(UPLOADS_DIR, String(dsRow.file_path));
      if (!fs.existsSync(filePath)) continue;
      const { rows, columns } = parseSpreadsheetFile(filePath, String(dsRow.original_filename));
      const mapping = parseJsonSafe<DatasetMapping | null>(dsRow.mapping_json, null) ?? profileDataset(columns, rows).suggestedMapping;
      bundles.push({
        id: String(dsRow.id),
        name: String(dsRow.name),
        rows,
        mapping,
      });
    } catch {
      // Skip unreadable file rather than crashing summary
    }
  }
  return bundles;
}

app.get('/api/projects/:projectId/combined-summary', (req, res) => {
  const project = db.prepare(`SELECT id FROM projects WHERE id = ?`).get(req.params.projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const bundles = loadProjectDatasetBundles(req.params.projectId);
  if (bundles.length === 0) {
    res.json({
      filesUsed: [],
      cadence: 'weekly',
      uniquePeriodsCount: 0,
      requiredPeriods: 52,
      isUnlockedForSaturation: false,
      lockReason: 'Upload at least one dataset to begin analysis.',
      dateRange: { min: null, max: null },
      totalRawRows: 0,
      duplicatesRemoved: 0,
      mediaChannels: [],
      controlColumns: [],
      regions: [],
      dateFormatNotes: [],
    });
    return;
  }
  const combined = combineProjectDatasets(bundles);
  res.json({
    filesUsed: combined.filesUsed,
    cadence: combined.cadence,
    uniquePeriodsCount: combined.uniquePeriodsCount,
    requiredPeriods: combined.requiredPeriods,
    isUnlockedForSaturation: combined.isUnlockedForSaturation,
    lockReason: combined.lockReason,
    dateRange: combined.dateRange,
    totalRawRows: combined.totalRawRows,
    duplicatesRemoved: combined.duplicatesRemoved,
    invalidDateRows: combined.invalidDateRows,
    missingKpiRows: combined.missingKpiRows,
    mediaChannels: combined.mediaChannels,
    controlColumns: combined.controlColumns,
    regions: combined.regions,
    dateFormatNotes: combined.dateFormatNotes,
  });
});

function formatModelSummary(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    datasetId: String(row.dataset_id),
    name: String(row.name),
    modelType: String(row.model_type),
    status: String(row.status),
    progress: Number(row.progress),
    stageMessage: String(row.stage_message),
    config: parseJsonSafe<ModelConfig | null>(row.config_json, null),
    metrics: parseJsonSafe(row.metrics_json, null),
    errorMessage: row.error_message ? String(row.error_message) : null,
    startedAt: row.started_at ? String(row.started_at) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    createdAt: String(row.created_at),
  };
}

app.post('/api/projects/:projectId/models/train', (req, res) => {
  const project = db.prepare(`SELECT id, active_dataset_id FROM projects WHERE id = ?`).get(req.params.projectId) as { id: string; active_dataset_id: string | null } | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  const parsed = trainModelSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid training configuration' });
    return;
  }

  const allDsRows = db.prepare(`SELECT id FROM datasets WHERE project_id = ? ORDER BY created_at ASC`).all(req.params.projectId) as Array<{ id: string }>;
  const datasetId = parsed.data.datasetId || project.active_dataset_id || allDsRows[0]?.id;
  if (!datasetId || allDsRows.length === 0) {
    res.status(400).json({ error: 'Upload a dataset before training a model.' });
    return;
  }

  const modelId = crypto.randomUUID();
  const now = nowIso();
  const settings = getSettings();
  const modelName = parsed.data.name || `${parsed.data.modelType === 'hierarchical' ? 'Hierarchical' : 'Base'} MMM · ${now.slice(5, 16).replace('T', ' ')}`;
  const config: ModelConfig = {
    ...parsed.data,
    name: modelName,
    marginalThreshold: parsed.data.marginalThreshold ?? settings.saturationMarginalThreshold ?? 1.0,
  };

  db.prepare(`
    INSERT INTO models (id, project_id, dataset_id, name, model_type, status, progress, stage_message, config_json, created_at, started_at)
    VALUES (?, ?, ?, ?, ?, 'running', 5, 'Combining all project datasets', ?, ?, ?)
  `).run(modelId, req.params.projectId, datasetId, modelName, config.modelType, JSON.stringify(config), now, now);

  touchProject(req.params.projectId);

  setImmediate(() => {
    try {
      const bundles = loadProjectDatasetBundles(req.params.projectId);
      if (bundles.length === 0) {
        throw new Error('No readable datasets found in this project.');
      }
      // Apply user's selected KPI / controls / channels override while combining all files
      const effectiveBundles = bundles.map((b) => ({
        ...b,
        mapping: {
          ...b.mapping,
          kpiColumn: config.kpiColumn || b.mapping.kpiColumn,
          controlColumns: config.controlColumns.length > 0 ? config.controlColumns : b.mapping.controlColumns,
        },
      }));
      const combined = combineProjectDatasets(effectiveBundles);
      const results = trainMmmFromCombined(combined, config, (pct, msg) => {
        db.prepare(`UPDATE models SET progress = ?, stage_message = ? WHERE id = ?`).run(pct, msg, modelId);
      });

      const finished = nowIso();
      db.prepare(`
        UPDATE models
        SET status = 'completed', progress = 100, stage_message = 'Training complete', metrics_json = ?, results_json = ?, completed_at = ?
        WHERE id = ?
      `).run(JSON.stringify(results.metrics), JSON.stringify(results), finished, modelId);
      touchProject(req.params.projectId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Model training failed.';
      db.prepare(`
        UPDATE models
        SET status = 'failed', stage_message = 'Training failed', error_message = ?, completed_at = ?
        WHERE id = ?
      `).run(msg, nowIso(), modelId);
    }
  });

  const created = db.prepare(`SELECT * FROM models WHERE id = ?`).get(modelId) as Record<string, unknown>;
  res.status(202).json(formatModelSummary(created));
});

app.get('/api/projects/:projectId/models', (req, res) => {
  const rows = db.prepare(`SELECT * FROM models WHERE project_id = ? ORDER BY created_at DESC`).all(req.params.projectId) as Array<Record<string, unknown>>;
  res.json(rows.map(formatModelSummary));
});

app.get('/api/models/:modelId/status', (req, res) => {
  const row = db.prepare(`SELECT * FROM models WHERE id = ?`).get(req.params.modelId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Model not found' });
    return;
  }
  res.json(formatModelSummary(row));
});

app.get('/api/models/:modelId/results', (req, res) => {
  const row = db.prepare(`SELECT * FROM models WHERE id = ?`).get(req.params.modelId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Model not found' });
    return;
  }
  if (row.status !== 'completed' || !row.results_json) {
    res.status(400).json({ error: row.error_message ? String(row.error_message) : 'Model training is not yet complete.' });
    return;
  }
  res.json({
    ...formatModelSummary(row),
    results: JSON.parse(String(row.results_json)),
  });
});

// Dedicated analysis slice routes matching API contract
app.get('/api/models/:modelId/analysis/basic', (req, res) => {
  const row = db.prepare(`SELECT * FROM models WHERE id = ?`).get(req.params.modelId) as Record<string, unknown> | undefined;
  if (!row || !row.results_json) {
    res.status(404).json({ error: 'Completed model results not found.' });
    return;
  }
  const results = JSON.parse(String(row.results_json)) as ModelResults;
  res.json({
    engineLabel: results.engineLabel,
    methodologyNote: results.methodologyNote,
    kpiColumn: results.kpiColumn,
    dateRange: results.dateRange,
    metrics: results.metrics,
    baseline: results.baseline,
    controls: results.controls,
    timeSeries: results.timeSeries,
    channels: results.channels,
    warnings: results.warnings,
    limitations: results.limitations,
  });
});

app.get('/api/models/:modelId/analysis/hierarchical', (req, res) => {
  const row = db.prepare(`SELECT * FROM models WHERE id = ?`).get(req.params.modelId) as Record<string, unknown> | undefined;
  if (!row || !row.results_json) {
    res.status(404).json({ error: 'Completed model results not found.' });
    return;
  }
  const results = JSON.parse(String(row.results_json)) as ModelResults;
  res.json({
    available: Boolean(results.regionalResults && results.regionalResults.length >= 2),
    regions: results.regions,
    nationalMetrics: results.metrics,
    nationalChannels: results.channels.map((c) => ({ channel: c.channel, roi: c.roi, contribution: c.contribution, totalSpend: c.totalSpend })),
    regionalResults: results.regionalResults ?? [],
    reason:
      results.regionalResults && results.regionalResults.length >= 2
        ? null
        : 'Hierarchical analysis requires a dataset with at least 2 distinct regions mapped and a hierarchical model trained.',
  });
});

app.get('/api/models/:modelId/analysis/saturation', (req, res) => {
  const row = db.prepare(`SELECT * FROM models WHERE id = ?`).get(req.params.modelId) as Record<string, unknown> | undefined;
  if (!row || !row.results_json) {
    res.status(404).json({ error: 'Completed model results not found.' });
    return;
  }
  const results = JSON.parse(String(row.results_json)) as ModelResults;
  res.json({
    kpiColumn: results.kpiColumn,
    weeksCount: results.weeksCount,
    channels: results.channels.map((c) => ({
      channel: c.channel,
      totalSpend: c.totalSpend,
      avgWeeklySpend: c.avgWeeklySpend,
      contribution: c.contribution,
      roi: c.roi,
      mroi: c.mroi,
      adstockDecay: c.adstockDecay,
      halfSaturationK: c.halfSaturationK,
      saturationSlope: c.saturationSlope,
      saturationPct: c.saturationPct,
      inflectionSpend: c.inflectionSpend,
      status: c.status,
      saturationCurve: c.saturationCurve,
      reliabilityNote: c.reliabilityNote,
    })),
  });
});

app.delete('/api/models/:modelId', (req, res) => {
  const row = db.prepare(`SELECT id FROM models WHERE id = ?`).get(req.params.modelId);
  if (!row) {
    res.status(404).json({ error: 'Model not found' });
    return;
  }
  db.prepare(`DELETE FROM models WHERE id = ?`).run(req.params.modelId);
  res.json({ deleted: true });
});

// ============================================================
// Optimization & Scenarios Routes
// ============================================================

const optimizeSchema = z.object({
  totalBudget: z.number().positive(),
  planningWeeks: z.number().int().min(1).max(104).default(12),
  targetRegions: z.array(z.string()).optional(),
  objective: z.enum(['maximize_kpi', 'maximize_roi']).default('maximize_kpi'),
  constraints: z.array(z.object({
    channel: z.string(),
    minSpend: z.number().min(0),
    maxSpend: z.number().min(0),
    included: z.boolean().default(true),
  })).default([]),
});

app.post('/api/models/:modelId/optimize', (req, res) => {
  const row = db.prepare(`SELECT * FROM models WHERE id = ?`).get(req.params.modelId) as Record<string, unknown> | undefined;
  if (!row || !row.results_json) {
    res.status(404).json({ error: 'Completed model results not found.' });
    return;
  }
  const parsed = optimizeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid optimization input' });
    return;
  }
  const results = JSON.parse(String(row.results_json)) as ModelResults;
  const output = optimizeBudget(results, {
    ...parsed.data,
    constraints: parsed.data.constraints as ChannelConstraint[],
  });
  res.json(output);
});

const predictAllocationSchema = z.object({
  totalBudget: z.number().min(0),
  planningWeeks: z.number().int().min(1).max(104).default(12),
  targetRegions: z.array(z.string()).optional(),
  allocations: z.record(z.string(), z.number().min(0)),
});

app.post('/api/models/:modelId/predict-allocation', (req, res) => {
  const row = db.prepare(`SELECT * FROM models WHERE id = ?`).get(req.params.modelId) as Record<string, unknown> | undefined;
  if (!row || !row.results_json) {
    res.status(404).json({ error: 'Completed model results not found.' });
    return;
  }
  const parsed = predictAllocationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid allocation payload' });
    return;
  }
  const results = JSON.parse(String(row.results_json)) as ModelResults;
  const evaluation = evaluateAllocation(results, parsed.data.allocations, parsed.data.totalBudget, parsed.data.planningWeeks, parsed.data.targetRegions);
  res.json(evaluation);
});

const saveScenarioSchema = z.object({
  modelId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  scenarioType: z.enum(['optimized', 'manual', 'baseline']).default('optimized'),
  totalBudget: z.number().min(0),
  planningStart: z.string().nullable().optional(),
  planningEnd: z.string().nullable().optional(),
  allocations: z.record(z.string(), z.number()),
  constraints: z.any().optional(),
  results: z.any(),
});

app.post('/api/projects/:projectId/scenarios', (req, res) => {
  const parsed = saveScenarioSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid scenario payload' });
    return;
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  db.prepare(`
    INSERT INTO scenarios (id, project_id, model_id, name, scenario_type, total_budget, planning_start, planning_end, allocations_json, constraints_json, results_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.params.projectId,
    parsed.data.modelId,
    parsed.data.name,
    parsed.data.scenarioType,
    parsed.data.totalBudget,
    parsed.data.planningStart ?? null,
    parsed.data.planningEnd ?? null,
    JSON.stringify(parsed.data.allocations),
    JSON.stringify(parsed.data.constraints ?? null),
    JSON.stringify(parsed.data.results),
    now
  );
  touchProject(req.params.projectId);
  res.status(201).json({
    id,
    projectId: req.params.projectId,
    modelId: parsed.data.modelId,
    name: parsed.data.name,
    scenarioType: parsed.data.scenarioType,
    totalBudget: parsed.data.totalBudget,
    planningStart: parsed.data.planningStart ?? null,
    planningEnd: parsed.data.planningEnd ?? null,
    allocations: parsed.data.allocations,
    constraints: parsed.data.constraints ?? null,
    results: parsed.data.results,
    createdAt: now,
  });
});

app.get('/api/projects/:projectId/scenarios', (req, res) => {
  const rows = db.prepare(`SELECT * FROM scenarios WHERE project_id = ? ORDER BY created_at DESC`).all(req.params.projectId) as Array<Record<string, unknown>>;
  res.json(
    rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      modelId: String(r.model_id),
      name: String(r.name),
      scenarioType: String(r.scenario_type),
      totalBudget: Number(r.total_budget),
      planningStart: r.planning_start ? String(r.planning_start) : null,
      planningEnd: r.planning_end ? String(r.planning_end) : null,
      allocations: parseJsonSafe(r.allocations_json, {}),
      constraints: parseJsonSafe(r.constraints_json, null),
      results: parseJsonSafe(r.results_json, {}),
      createdAt: String(r.created_at),
    }))
  );
});

app.delete('/api/scenarios/:scenarioId', (req, res) => {
  db.prepare(`DELETE FROM scenarios WHERE id = ?`).run(req.params.scenarioId);
  res.json({ deleted: true });
});

// ============================================================
// AI Analyst Routes
// ============================================================

app.get('/api/projects/:projectId/ai/history', (req, res) => {
  const rows = db.prepare(`SELECT id, role, content, context_summary, created_at FROM ai_messages WHERE project_id = ? ORDER BY created_at ASC`).all(req.params.projectId) as Array<Record<string, unknown>>;
  res.json({
    configured: isGeminiConfigured(),
    messages: rows.map((r) => ({
      id: String(r.id),
      role: String(r.role),
      content: String(r.content),
      contextSummary: r.context_summary ? String(r.context_summary) : null,
      createdAt: String(r.created_at),
    })),
  });
});

app.delete('/api/projects/:projectId/ai/history', (req, res) => {
  db.prepare(`DELETE FROM ai_messages WHERE project_id = ?`).run(req.params.projectId);
  res.json({ cleared: true });
});

app.post('/api/projects/:projectId/ai/chat', async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) {
    res.status(400).json({ error: 'Please enter a question for the AI Analyst.' });
    return;
  }

  const project = db.prepare(`SELECT id FROM projects WHERE id = ?`).get(req.params.projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  const priorRows = db.prepare(`SELECT role, content FROM ai_messages WHERE project_id = ? ORDER BY created_at ASC`).all(req.params.projectId) as Array<{ role: 'user' | 'assistant'; content: string }>;

  try {
    const { answer, contextSummary, modelUsed } = await askAiAnalyst(req.params.projectId, message, priorRows);
    const now1 = nowIso();
    const userMsgId = crypto.randomUUID();
    db.prepare(`INSERT INTO ai_messages (id, project_id, role, content, context_summary, created_at) VALUES (?, ?, 'user', ?, NULL, ?)`).run(userMsgId, req.params.projectId, message, now1);
    const now2 = new Date(Date.now() + 1).toISOString();
    const assistantMsgId = crypto.randomUUID();
    db.prepare(`INSERT INTO ai_messages (id, project_id, role, content, context_summary, created_at) VALUES (?, ?, 'assistant', ?, ?, ?)`).run(assistantMsgId, req.params.projectId, answer, `${contextSummary} · ${modelUsed}`, now2);
    touchProject(req.params.projectId);

    res.json({
      userMessage: { id: userMsgId, role: 'user', content: message, createdAt: now1 },
      assistantMessage: { id: assistantMsgId, role: 'assistant', content: answer, contextSummary: `${contextSummary} · ${modelUsed}`, createdAt: now2 },
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gemini AI Analyst request failed.' });
  }
});

// ============================================================
// Reports Routes (PDFKit)
// ============================================================

const generateReportSchema = z.object({
  reportType: z.enum(['performance', 'optimization']),
  modelId: z.string().min(1),
  scenarioId: z.string().optional(),
});

app.post('/api/projects/:projectId/reports/generate', async (req, res) => {
  const project = db.prepare(`SELECT id, name FROM projects WHERE id = ?`).get(req.params.projectId) as { id: string; name: string } | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const parsed = generateReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid report request' });
    return;
  }

  const modelRow = db.prepare(`SELECT * FROM models WHERE id = ? AND project_id = ?`).get(parsed.data.modelId, req.params.projectId) as Record<string, unknown> | undefined;
  if (!modelRow || !modelRow.results_json) {
    res.status(400).json({ error: 'Please select a completed trained model before generating a PDF report.' });
    return;
  }

  const reportId = crypto.randomUUID();
  try {
    if (parsed.data.reportType === 'performance') {
      const dsRow = db.prepare(`SELECT name FROM datasets WHERE id = ?`).get(String(modelRow.dataset_id)) as { name: string } | undefined;
      const results = JSON.parse(String(modelRow.results_json)) as ModelResults;
      const { filePath, title } = await generatePerformancePdf({
        reportId,
        projectName: project.name,
        datasetName: dsRow?.name ?? 'Dataset',
        modelName: String(modelRow.name),
        results,
      });
      const now = nowIso();
      db.prepare(`
        INSERT INTO reports (id, project_id, model_id, scenario_id, report_type, title, file_path, metadata_json, created_at)
        VALUES (?, ?, ?, NULL, 'performance', ?, ?, ?, ?)
      `).run(reportId, req.params.projectId, String(modelRow.id), title, filePath, JSON.stringify({ modelName: modelRow.name, rSquared: results.metrics.rSquared, weeks: results.weeksCount }), now);
      res.status(201).json({
        id: reportId,
        projectId: req.params.projectId,
        modelId: String(modelRow.id),
        scenarioId: null,
        reportType: 'performance',
        title,
        metadata: { modelName: modelRow.name, rSquared: results.metrics.rSquared, weeks: results.weeksCount },
        createdAt: now,
      });
    } else {
      if (!parsed.data.scenarioId) {
        res.status(400).json({ error: 'Select a saved optimization scenario to generate a Budget Optimization Report.' });
        return;
      }
      const scRow = db.prepare(`SELECT * FROM scenarios WHERE id = ? AND project_id = ?`).get(parsed.data.scenarioId, req.params.projectId) as Record<string, unknown> | undefined;
      if (!scRow) {
        res.status(404).json({ error: 'Optimization scenario not found.' });
        return;
      }
      const optimization = parseJsonSafe<Record<string, unknown>>(scRow.results_json, {});
      if (!optimization || !Array.isArray(optimization.channelComparison)) {
        res.status(400).json({ error: 'Selected scenario does not contain optimization comparison results.' });
        return;
      }
      const { filePath, title } = await generateOptimizationPdf({
        reportId,
        projectName: project.name,
        modelName: String(modelRow.name),
        scenarioName: String(scRow.name),
        optimization: optimization as never,
      });
      const now = nowIso();
      db.prepare(`
        INSERT INTO reports (id, project_id, model_id, scenario_id, report_type, title, file_path, metadata_json, created_at)
        VALUES (?, ?, ?, ?, 'optimization', ?, ?, ?, ?)
      `).run(reportId, req.params.projectId, String(modelRow.id), String(scRow.id), title, filePath, JSON.stringify({ scenarioName: scRow.name, totalBudget: scRow.total_budget }), now);
      res.status(201).json({
        id: reportId,
        projectId: req.params.projectId,
        modelId: String(modelRow.id),
        scenarioId: String(scRow.id),
        reportType: 'optimization',
        title,
        metadata: { scenarioName: scRow.name, totalBudget: scRow.total_budget },
        createdAt: now,
      });
    }
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'PDF report generation failed.' });
  }
});

app.get('/api/projects/:projectId/reports', (req, res) => {
  const rows = db.prepare(`SELECT id, project_id, model_id, scenario_id, report_type, title, metadata_json, created_at FROM reports WHERE project_id = ? ORDER BY created_at DESC`).all(req.params.projectId) as Array<Record<string, unknown>>;
  res.json(
    rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      modelId: r.model_id ? String(r.model_id) : null,
      scenarioId: r.scenario_id ? String(r.scenario_id) : null,
      reportType: String(r.report_type),
      title: String(r.title),
      metadata: parseJsonSafe(r.metadata_json, {}),
      createdAt: String(r.created_at),
    }))
  );
});

app.get('/api/reports/:reportId/download', (req, res) => {
  const row = db.prepare(`SELECT * FROM reports WHERE id = ?`).get(req.params.reportId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Report not found' });
    return;
  }
  const safePath = safeResolveInside(REPORTS_DIR, String(row.file_path));
  if (!fs.existsSync(safePath)) {
    res.status(404).json({ error: 'Report file is missing on disk.' });
    return;
  }
  const safeFilename = String(row.title).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) + '.pdf';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  fs.createReadStream(safePath).pipe(res);
});

app.delete('/api/reports/:reportId', (req, res) => {
  const row = db.prepare(`SELECT file_path FROM reports WHERE id = ?`).get(req.params.reportId) as { file_path: string } | undefined;
  if (row) {
    try {
      const safe = safeResolveInside(REPORTS_DIR, row.file_path);
      if (fs.existsSync(safe)) fs.unlinkSync(safe);
    } catch { /* ignore */ }
  }
  db.prepare(`DELETE FROM reports WHERE id = ?`).run(req.params.reportId);
  res.json({ deleted: true });
});

// ============================================================
// Settings & System Status Routes
// ============================================================

app.get('/api/settings', (_req, res) => {
  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(DB_PATH).size;
  } catch { /* ignore */ }
  let uploadSizeBytes = 0;
  try {
    for (const f of fs.readdirSync(UPLOADS_DIR)) {
      uploadSizeBytes += fs.statSync(path.join(UPLOADS_DIR, f)).size;
    }
  } catch { /* ignore */ }

  const projectCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM projects`).get() as { cnt: number }).cnt;
  const datasetCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM datasets`).get() as { cnt: number }).cnt;

  res.json({
    settings: getSettings(),
    status: {
      geminiConfigured: isGeminiConfigured(),
      databaseEngine: 'SQLite (WAL Mode)',
      databasePath: path.relative(process.cwd(), DB_PATH) || path.join(path.basename(DATA_DIR), 'saleslift.db'),
      databaseSizeBytes: dbSizeBytes,
      uploadSizeBytes,
      projectCount,
      datasetCount,
      appVersion: '1.0.0',
      modelingEngine: 'SalesLift Adstock-Hill Ridge & Empirical-Bayes Hierarchical MMM',
    },
  });
});

app.put('/api/settings', (req, res) => {
  const body = req.body ?? {};
  const allowed = saveSettings(body);
  res.json({ settings: allowed });
});

// ============================================================
// Stateless Compute Routes (No local SQLite / disk persistence)
// Used by signed-in Firestore users & guest browser-local users
// ============================================================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: isGeminiConfigured(),
    engine: 'SalesLift Adstock-Hill Ridge & Empirical-Bayes Hierarchical MMM',
    stateless: true,
    authRequired: true,
  });
});

app.post('/api/compute/parse-dataset', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No dataset file provided.' });
    return;
  }
  const tmpPath = req.file.path;
  try {
    const { rows, columns } = parseSpreadsheetFile(tmpPath, req.file.originalname);
    if (rows.length === 0 || columns.length === 0) {
      res.status(400).json({ error: 'Uploaded file contains no valid rows or columns.' });
      return;
    }
    const { profiles, dateMin, dateMax, regions, suggestedMapping } = profileDataset(columns, rows);
    const validation = validateDataset(columns, rows, suggestedMapping);
    res.json({
      originalFilename: req.file.originalname,
      columns: profiles,
      rawColumns: columns,
      rows,
      rowCount: rows.length,
      dateMin,
      dateMax,
      regions,
      mapping: suggestedMapping,
      validation,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse dataset file.' });
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch { /* ignore */ }
  }
});

app.post('/api/compute/validate-dataset', (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? (req.body.rows as DataRow[]) : [];
    const rawColumns = Array.isArray(req.body?.columns) && req.body.columns.length > 0
      ? (req.body.columns as string[])
      : rows.length > 0
        ? Object.keys(rows[0])
        : [];
    const mapping = req.body?.mapping as DatasetMapping | undefined;
    if (!mapping || rows.length === 0) {
      res.status(400).json({ error: 'Rows and mapping are required.' });
      return;
    }
    const validation = validateDataset(rawColumns, rows, mapping);
    res.json({ validation });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Validation failed.' });
  }
});

app.post('/api/compute/inspect-update', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No update file provided.' });
    return;
  }
  const tmpPath = req.file.path;
  try {
    const existingRows = typeof req.body?.existingRowsJson === 'string' ? (JSON.parse(req.body.existingRowsJson) as DataRow[]) : [];
    const existingCols = typeof req.body?.existingColumnsJson === 'string' ? (JSON.parse(req.body.existingColumnsJson) as string[]) : (existingRows[0] ? Object.keys(existingRows[0]) : []);
    const dateColumn = String(req.body?.dateColumn || '');
    const regionColumn = req.body?.regionColumn ? String(req.body.regionColumn) : null;
    const incoming = parseSpreadsheetFile(tmpPath, req.file.originalname);
    const analysis = analyzeDatasetUpdate(existingCols, existingRows, incoming.columns, incoming.rows, dateColumn, regionColumn);
    res.json({ analysis, incomingRows: incoming.rows, incomingColumns: incoming.columns, filename: req.file.originalname });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Update inspection failed.' });
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch { /* ignore */ }
  }
});

const datasetBundleSchema = z.object({
  id: z.string(),
  name: z.string(),
  rows: z.array(z.record(z.string(), z.any())),
  mapping: mappingSchema,
});

app.post('/api/compute/combine-summary', (req, res) => {
  const arr = Array.isArray(req.body?.datasets) ? req.body.datasets : [];
  const parsed = z.array(datasetBundleSchema).safeParse(arr);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid datasets payload.' });
    return;
  }
  if (parsed.data.length === 0) {
    res.json({
      filesUsed: [],
      cadence: 'weekly',
      uniquePeriodsCount: 0,
      requiredPeriods: 52,
      isUnlockedForSaturation: false,
      lockReason: 'Upload at least one dataset to begin analysis.',
      dateRange: { min: null, max: null },
      totalRawRows: 0,
      duplicatesRemoved: 0,
      mediaChannels: [],
      controlColumns: [],
      regions: [],
      dateFormatNotes: [],
    });
    return;
  }
  const combined = combineProjectDatasets(parsed.data as DatasetInputBundle[]);
  res.json({
    filesUsed: combined.filesUsed,
    cadence: combined.cadence,
    uniquePeriodsCount: combined.uniquePeriodsCount,
    requiredPeriods: combined.requiredPeriods,
    isUnlockedForSaturation: combined.isUnlockedForSaturation,
    lockReason: combined.lockReason,
    dateRange: combined.dateRange,
    totalRawRows: combined.totalRawRows,
    duplicatesRemoved: combined.duplicatesRemoved,
    invalidDateRows: combined.invalidDateRows,
    missingKpiRows: combined.missingKpiRows,
    mediaChannels: combined.mediaChannels,
    controlColumns: combined.controlColumns,
    regions: combined.regions,
    dateFormatNotes: combined.dateFormatNotes,
  });
});

app.post('/api/compute/train', (req, res) => {
  const dsParsed = z.array(datasetBundleSchema).min(1, 'Upload at least one dataset before training.').safeParse(req.body?.datasets);
  if (!dsParsed.success) {
    res.status(400).json({ error: dsParsed.error.issues[0]?.message ?? 'Invalid datasets payload.' });
    return;
  }
  const cfgParsed = trainModelSchema.safeParse(req.body?.config);
  if (!cfgParsed.success) {
    res.status(400).json({ error: cfgParsed.error.issues[0]?.message ?? 'Invalid training config.' });
    return;
  }
  try {
    const config: ModelConfig = {
      ...cfgParsed.data,
      name: cfgParsed.data.name || `${cfgParsed.data.modelType === 'hierarchical' ? 'Hierarchical' : 'Base'} MMM`,
      marginalThreshold: cfgParsed.data.marginalThreshold ?? 1.0,
    };
    const effectiveBundles = (dsParsed.data as DatasetInputBundle[]).map((b) => ({
      ...b,
      mapping: {
        ...b.mapping,
        kpiColumn: config.kpiColumn || b.mapping.kpiColumn,
        controlColumns: config.controlColumns.length > 0 ? config.controlColumns : b.mapping.controlColumns,
      },
    }));
    const combined = combineProjectDatasets(effectiveBundles);
    const results = trainMmmFromCombined(combined, config);
    res.json({ results, config });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Model training failed.' });
  }
});

app.post('/api/compute/optimize', (req, res) => {
  const results = req.body?.results as ModelResults | undefined;
  if (!results || !Array.isArray(results.channels)) {
    res.status(400).json({ error: 'Valid trained model results are required.' });
    return;
  }
  const parsed = optimizeSchema.safeParse(req.body?.input);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid optimization input.' });
    return;
  }
  const output = optimizeBudget(results, {
    ...parsed.data,
    constraints: parsed.data.constraints as ChannelConstraint[],
  });
  res.json(output);
});

app.post('/api/compute/predict-allocation', (req, res) => {
  const results = req.body?.results as ModelResults | undefined;
  if (!results || !Array.isArray(results.channels)) {
    res.status(400).json({ error: 'Valid trained model results are required.' });
    return;
  }
  const parsed = predictAllocationSchema.safeParse(req.body?.input);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid allocation payload.' });
    return;
  }
  const evaluation = evaluateAllocation(
    results,
    parsed.data.allocations,
    parsed.data.totalBudget,
    parsed.data.planningWeeks,
    parsed.data.targetRegions
  );
  res.json(evaluation);
});

app.post('/api/compute/ai-chat', async (req, res) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question) {
    res.status(400).json({ error: 'Please enter a question for the AI Analyst.' });
    return;
  }
  const contextJson = (req.body?.contextJson && typeof req.body.contextJson === 'object') ? req.body.contextJson as Record<string, unknown> : {};
  const summaryLine = typeof req.body?.summaryLine === 'string' ? req.body.summaryLine : 'Workspace context';
  const history = Array.isArray(req.body?.history) ? (req.body.history as Array<{ role: 'user' | 'assistant'; content: string }>) : [];
  const currency = typeof req.body?.currency === 'string' ? req.body.currency : 'USD';
  const aiModel = typeof req.body?.aiModel === 'string' ? req.body.aiModel : 'gemini-helium';

  try {
    const out = await askAiWithContext({ contextJson, summaryLine, question, history, currency, aiModel });
    res.json(out);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gemini AI Analyst request failed.' });
  }
});

app.post('/api/compute/report-pdf', async (req, res) => {
  const reportId = crypto.randomUUID();
  let tmpFilePath: string | null = null;
  try {
    const reportType = req.body?.reportType === 'optimization' ? 'optimization' : 'performance';
    const projectName = String(req.body?.projectName || 'SalesLift Workspace');
    const modelName = String(req.body?.modelName || 'MMM Model');
    const currency = typeof req.body?.currency === 'string' ? req.body.currency : 'USD';

    if (reportType === 'performance') {
      const results = req.body?.results as ModelResults | undefined;
      if (!results || !Array.isArray(results.channels)) {
        res.status(400).json({ error: 'Model results are required to generate a Performance Report.' });
        return;
      }
      const datasetName = String(req.body?.datasetName || 'Combined Datasets');
      const out = await generatePerformancePdf({ reportId, projectName, datasetName, modelName, results, currency });
      tmpFilePath = out.filePath;
      const safeFilename = out.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) + '.pdf';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      const stream = fs.createReadStream(out.filePath);
      stream.on('close', () => {
        if (tmpFilePath && fs.existsSync(tmpFilePath)) {
          try { fs.unlinkSync(tmpFilePath); } catch { /* ignore */ }
        }
      });
      stream.pipe(res);
    } else {
      const scenarioName = String(req.body?.scenarioName || 'Optimization Scenario');
      const optimization = req.body?.optimization;
      if (!optimization || !Array.isArray(optimization.channelComparison)) {
        res.status(400).json({ error: 'Optimization results are required to generate a Budget Optimization Report.' });
        return;
      }
      const out = await generateOptimizationPdf({ reportId, projectName, modelName, scenarioName, optimization, currency });
      tmpFilePath = out.filePath;
      const safeFilename = out.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) + '.pdf';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      const stream = fs.createReadStream(out.filePath);
      stream.on('close', () => {
        if (tmpFilePath && fs.existsSync(tmpFilePath)) {
          try { fs.unlinkSync(tmpFilePath); } catch { /* ignore */ }
        }
      });
      stream.pipe(res);
    }
  } catch (err) {
    if (tmpFilePath && fs.existsSync(tmpFilePath)) {
      try { fs.unlinkSync(tmpFilePath); } catch { /* ignore */ }
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'PDF report generation failed.' });
  }
});

// Global error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[API Error]', err.message);
  res.status(400).json({ error: err.message || 'Unexpected server error.' });
});

// Mount Vite middleware in dev, static assets in production
async function startServer() {
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SalesLift server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
