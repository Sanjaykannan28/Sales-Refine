import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AiChatMessage,
  AllocationEvaluation,
  AnalysisScenarioConfig,
  AppSettings,
  ChannelConstraint,
  CombinedDatasetSummary,
  DatasetMapping,
  DatasetRecord,
  DatasetUpdateAnalysis,
  ModelConfig,
  ModelResults,
  ModelSummary,
  OptimizationOutput,
  ProjectSummary,
  ReportRecord,
  SavedScenario,
  SystemStatus,
  ValidationReport,
} from '../types';

export type StoredRow = Record<string, string | number | null>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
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

const CHUNK_SIZE = 400; // Strictly under Firestore rule limit (<= 450)
const MAX_CHUNK_BYTES = 650_000; // Safely under Firestore's 1 MiB document limit
const GUEST_PREFIX = 'saleslift_guest_v2_';
const IMPORT_DONE_PREFIX = 'saleslift_browser_import_done_';

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function estimateUtf8Bytes(value: unknown): number {
  const json = JSON.stringify(value);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).length;
  }
  return json.length * 2;
}

function splitRowsIntoSafeChunks(rows: StoredRow[]): StoredRow[][] {
  const chunks: StoredRow[][] = [];
  let current: StoredRow[] = [];
  let currentBytes = 0;

  for (const row of rows) {
    const rowBytes = estimateUtf8Bytes(row) + 1;
    if (current.length > 0 && (current.length >= CHUNK_SIZE || currentBytes + rowBytes > MAX_CHUNK_BYTES)) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    if (rowBytes > MAX_CHUNK_BYTES) {
      throw new Error('A single row in this dataset exceeds Firestore’s document size limit. Please remove extremely large text cells and try again.');
    }
    current.push(row);
    currentBytes += rowBytes;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function requireFirestoreUser(uid: string | null): { uid: string; firestore: NonNullable<typeof db> } {
  if (!uid) {
    throw new Error('Please sign in with Google to access your projects.');
  }
  if (!db) {
    throw new Error('Cloud database is not configured for this environment.');
  }
  return { uid, firestore: db };
}

async function getAuthHeaders(isFormData: boolean): Promise<Record<string, string>> {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google to continue.');
  }
  const idToken = await currentUser.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

// ============================================================
// Stateless Compute HTTP helpers (ID-token authenticated!)
// ============================================================

async function computeJson<T>(url: string, body?: unknown, method = 'POST'): Promise<T> {
  const isFormData = body instanceof FormData;
  const headers = await getAuthHeaders(isFormData);
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    throw new Error((data as { error?: string }).error || 'Your sign-in session expired. Please sign in with Google again.');
  }
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function checkServerHealth(): Promise<{ ok: boolean; geminiConfigured: boolean; engine: string }> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return { ok: false, geminiConfigured: false, engine: 'SalesLift MMM Engine' };
    return await res.json();
  } catch {
    return { ok: false, geminiConfigured: false, engine: 'SalesLift MMM Engine' };
  }
}

export async function parseDatasetOnServer(file: File) {
  const fd = new FormData();
  fd.append('file', file);
  return computeJson<{
    originalFilename: string;
    columns: DatasetRecord['columns'];
    rawColumns: string[];
    rows: StoredRow[];
    rowCount: number;
    dateMin: string | null;
    dateMax: string | null;
    regions: string[];
    mapping: DatasetMapping;
    validation: ValidationReport;
  }>('/api/compute/parse-dataset', fd);
}

export async function validateDatasetOnServer(rows: StoredRow[], mapping: DatasetMapping, columns?: string[]) {
  const out = await computeJson<{ validation: ValidationReport }>('/api/compute/validate-dataset', { rows, mapping, columns });
  return out.validation;
}

export async function inspectDatasetUpdateOnServer(
  file: File,
  existingRows: StoredRow[],
  existingColumns: string[],
  dateColumn: string,
  regionColumn?: string | null
) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('existingRowsJson', JSON.stringify(existingRows));
  fd.append('existingColumnsJson', JSON.stringify(existingColumns));
  fd.append('dateColumn', dateColumn);
  if (regionColumn) fd.append('regionColumn', regionColumn);
  return computeJson<{
    analysis: DatasetUpdateAnalysis;
    incomingRows: StoredRow[];
    incomingColumns: string[];
    filename: string;
  }>('/api/compute/inspect-update', fd);
}

export async function computeCombinedSummary(
  bundles: Array<{ id: string; name: string; rows: StoredRow[]; mapping: DatasetMapping }>
): Promise<CombinedDatasetSummary> {
  return computeJson<CombinedDatasetSummary>('/api/compute/combine-summary', { datasets: bundles });
}

export async function trainModelOnServer(
  bundles: Array<{ id: string; name: string; rows: StoredRow[]; mapping: DatasetMapping }>,
  config: ModelConfig
): Promise<{ results: ModelResults; config: ModelConfig }> {
  return computeJson<{ results: ModelResults; config: ModelConfig }>('/api/compute/train', { datasets: bundles, config });
}

export async function optimizeOnServer(
  results: ModelResults,
  input: {
    totalBudget: number;
    planningWeeks: number;
    targetRegions?: string[];
    objective: 'maximize_kpi' | 'maximize_roi';
    constraints: ChannelConstraint[];
  }
): Promise<OptimizationOutput> {
  return computeJson<OptimizationOutput>('/api/compute/optimize', { results, input });
}

export async function predictAllocationOnServer(
  results: ModelResults,
  input: {
    totalBudget: number;
    planningWeeks: number;
    targetRegions?: string[];
    allocations: Record<string, number>;
  }
): Promise<AllocationEvaluation> {
  return computeJson<AllocationEvaluation>('/api/compute/predict-allocation', { results, input });
}

export async function askAiOnServer(payload: {
  contextJson: Record<string, unknown>;
  summaryLine: string;
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  currency: string;
  aiModel: string;
}): Promise<{ answer: string; contextSummary: string; modelUsed: string }> {
  return computeJson('/api/compute/ai-chat', payload);
}

export async function downloadReportPdfOnServer(payload: {
  reportType: 'performance' | 'optimization';
  projectName: string;
  datasetName?: string;
  modelName: string;
  results?: ModelResults;
  scenarioName?: string;
  optimization?: OptimizationOutput;
  currency: string;
}): Promise<void> {
  const headers = await getAuthHeaders(false);
  const res = await fetch('/api/compute/report-pdf', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (res.status === 401) {
    throw new Error('Your sign-in session expired. Please sign in with Google again.');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to generate PDF report');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (payload.reportType === 'performance' ? payload.projectName : payload.scenarioName || 'scenario')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 60);
  a.href = url;
  a.download = `SalesLift_${payload.reportType}_${safeName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ============================================================
// Guest Browser Storage (localStorage)
// ============================================================

function readGuest<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(GUEST_PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeGuest<T>(key: string, value: T): void {
  try {
    localStorage.setItem(GUEST_PREFIX + key, JSON.stringify(value));
  } catch {
    throw new Error('Browser storage is full. Sign in with Google for cloud storage or remove unused datasets.');
  }
}

interface StoredProjectDoc {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  isFavorite: boolean;
  activeDatasetId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoredDatasetDoc {
  id: string;
  ownerId: string;
  projectId: string;
  name: string;
  originalFilename: string;
  rowCount: number;
  chunkCount: number;
  columns: DatasetRecord['columns'];
  dateMin: string | null;
  dateMax: string | null;
  regions: string[];
  version: number;
  mapping: DatasetMapping | null;
  validation: ValidationReport | null;
  versions: DatasetRecord['versions'];
  createdAt: string;
  updatedAt: string;
}

interface StoredModelDoc {
  id: string;
  ownerId: string;
  projectId: string;
  datasetId: string;
  name: string;
  modelType: 'national' | 'hierarchical';
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  stageMessage: string;
  config: ModelConfig;
  metrics: ModelSummary['metrics'];
  results: ModelResults | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

interface StoredScenarioDoc extends SavedScenario {
  ownerId: string;
}

interface StoredAiDoc extends AiChatMessage {
  ownerId: string;
  projectId: string;
}

function hydrateProjectSummary(
  p: StoredProjectDoc,
  datasets: StoredDatasetDoc[],
  models: StoredModelDoc[]
): ProjectSummary {
  const activeDs = p.activeDatasetId ? datasets.find((d) => d.id === p.activeDatasetId) : datasets[0];
  const sortedModels = models.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = sortedModels[0];
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    isFavorite: p.isFavorite,
    activeDatasetId: p.activeDatasetId,
    activeDataset: activeDs
      ? {
          id: activeDs.id,
          name: activeDs.name,
          rowCount: activeDs.rowCount,
          dateMin: activeDs.dateMin,
          dateMax: activeDs.dateMax,
          version: activeDs.version,
        }
      : null,
    datasetCount: datasets.length,
    modelCount: models.length,
    latestModel: latest
      ? {
          id: latest.id,
          name: latest.name,
          status: latest.status,
          modelType: latest.modelType,
          progress: latest.progress,
          stageMessage: latest.stageMessage,
          completedAt: latest.completedAt,
          metrics: latest.metrics,
        }
      : null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function toDatasetRecord(d: StoredDatasetDoc, activeDatasetId: string | null): DatasetRecord {
  return {
    id: d.id,
    projectId: d.projectId,
    name: d.name,
    originalFilename: d.originalFilename,
    rowCount: d.rowCount,
    columns: d.columns,
    dateMin: d.dateMin,
    dateMax: d.dateMax,
    regions: d.regions,
    version: d.version,
    mapping: d.mapping,
    validation: d.validation,
    isActive: d.id === activeDatasetId,
    versions: d.versions || [],
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

function toModelSummary(m: StoredModelDoc): ModelSummary {
  return {
    id: m.id,
    projectId: m.projectId,
    datasetId: m.datasetId,
    name: m.name,
    modelType: m.modelType,
    status: m.status,
    progress: m.progress,
    stageMessage: m.stageMessage,
    config: m.config,
    metrics: m.metrics,
    errorMessage: m.errorMessage,
    startedAt: m.startedAt,
    completedAt: m.completedAt,
    createdAt: m.createdAt,
  };
}

// ============================================================
// Unified Repository API (Owner-only Firestore per signed-in user)
// ============================================================

export function storageModeLabel(uid: string | null): string {
  return uid ? 'Private cloud storage (your Google account)' : 'Sign in required';
}

export async function getSystemStatusForUser(uid: string | null): Promise<SystemStatus> {
  const health = await checkServerHealth();
  const projects = uid ? await repoListProjects(uid) : [];
  const totalDatasets = projects.reduce((acc, p) => acc + p.datasetCount, 0);
  return {
    geminiConfigured: health.geminiConfigured,
    databaseEngine: 'Firebase Firestore (private per Google account)',
    databasePath: uid ? `users/${uid}/projects` : 'signed-out',
    databaseSizeBytes: 0,
    uploadSizeBytes: 0,
    projectCount: projects.length,
    datasetCount: totalDatasets,
    appVersion: '2.0.0',
    modelingEngine: health.engine,
  };
}

// ---------- One-time Browser Import (from legacy localStorage data) ----------

export interface GuestImportSummary {
  projectCount: number;
  datasetCount: number;
  projectNames: string[];
}

export function getGuestBrowserImportSummary(uid: string | null): GuestImportSummary | null {
  if (!uid) return null;
  try {
    if (localStorage.getItem(IMPORT_DONE_PREFIX + uid)) return null;
    const projs = readGuest<StoredProjectDoc[]>('projects', []);
    if (!Array.isArray(projs) || projs.length === 0) return null;
    let datasetCount = 0;
    for (const p of projs) {
      const ds = readGuest<StoredDatasetDoc[]>(`datasets_${p.id}`, []);
      if (Array.isArray(ds)) datasetCount += ds.length;
    }
    return {
      projectCount: projs.length,
      datasetCount,
      projectNames: projs.slice(0, 4).map((p) => p.name),
    };
  } catch {
    return null;
  }
}

export function dismissGuestBrowserImport(uid: string): void {
  try {
    localStorage.setItem(IMPORT_DONE_PREFIX + uid, 'dismissed');
  } catch {
    // ignore storage quota errors
  }
}

export async function importGuestBrowserDataToFirestore(
  uid: string
): Promise<{ importedProjects: number; importedDatasets: number }> {
  const { firestore } = requireFirestoreUser(uid);
  const projs = readGuest<StoredProjectDoc[]>('projects', []);
  let importedProjects = 0;
  let importedDatasets = 0;

  for (const p of projs) {
    const newProj: StoredProjectDoc = {
      id: p.id,
      ownerId: uid,
      name: (p.name || 'Imported Project').trim().slice(0, 120),
      description: (p.description || '').slice(0, 600),
      isFavorite: Boolean(p.isFavorite),
      activeDatasetId: p.activeDatasetId ?? null,
      createdAt: p.createdAt || new Date().toISOString(),
      updatedAt: p.updatedAt || new Date().toISOString(),
    };
    await setDoc(doc(firestore, 'users', uid, 'projects', p.id), newProj);
    importedProjects += 1;

    const dsList = readGuest<StoredDatasetDoc[]>(`datasets_${p.id}`, []);
    for (const d of dsList) {
      const rows = readGuest<StoredRow[]>(`rows_${p.id}_${d.id}`, []);
      const plannedChunks = rows.length > 0 ? splitRowsIntoSafeChunks(rows).length : 0;
      const newDs: StoredDatasetDoc = {
        ...d,
        ownerId: uid,
        projectId: p.id,
        name: (d.name || 'Imported Dataset').trim().slice(0, 120),
        originalFilename: (d.originalFilename || 'dataset.csv').slice(0, 240),
        chunkCount: plannedChunks,
      };
      // Create parent dataset doc BEFORE chunk docs so Firestore parentDatasetExists() passes
      await setDoc(doc(firestore, 'users', uid, 'projects', p.id, 'datasets', d.id), newDs);
      if (rows.length > 0) {
        const savedChunkCount = await saveDatasetChunksFirestore(uid, p.id, d.id, rows);
        if (savedChunkCount !== plannedChunks) {
          await updateDoc(doc(firestore, 'users', uid, 'projects', p.id, 'datasets', d.id), { chunkCount: savedChunkCount });
        }
      }
      importedDatasets += 1;
    }

    const models = readGuest<StoredModelDoc[]>(`models_${p.id}`, []);
    for (const m of models) {
      await setDoc(doc(firestore, 'users', uid, 'projects', p.id, 'models', m.id), {
        ...m,
        ownerId: uid,
        projectId: p.id,
      });
    }

    const scenarios = readGuest<StoredScenarioDoc[]>(`scenarios_${p.id}`, []);
    for (const s of scenarios) {
      await setDoc(doc(firestore, 'users', uid, 'projects', p.id, 'scenarios', s.id), {
        ...s,
        ownerId: uid,
        projectId: p.id,
      });
    }

    const aiMsgs = readGuest<StoredAiDoc[]>(`ai_${p.id}`, []);
    for (const msg of aiMsgs) {
      await setDoc(doc(firestore, 'users', uid, 'projects', p.id, 'aiMessages', msg.id), {
        ...msg,
        ownerId: uid,
        projectId: p.id,
      });
    }
  }

  try {
    localStorage.setItem(IMPORT_DONE_PREFIX + uid, 'imported');
  } catch {
    // ignore
  }

  return { importedProjects, importedDatasets };
}

// ---------- Settings ----------

export async function repoGetSettings(uid: string | null): Promise<AppSettings> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/settings/app`;
  try {
    const snap = await getDoc(doc(firestore, 'users', safeUid, 'settings', 'app'));
    if (!snap.exists()) return { ...DEFAULT_APP_SETTINGS };
    const data = snap.data() as { settings?: Partial<AppSettings> };
    return { ...DEFAULT_APP_SETTINGS, ...(data.settings ?? {}) };
  } catch (err) {
    console.warn('Firestore settings read failed, using defaults:', err);
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export async function repoSaveSettings(uid: string | null, next: AppSettings): Promise<AppSettings> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/settings/app`;
  try {
    await setDoc(doc(firestore, 'users', safeUid, 'settings', 'app'), {
      ownerId: safeUid,
      settings: next,
      updatedAt: new Date().toISOString(),
    });
    return next;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---------- Projects ----------

export async function repoListProjects(uid: string | null): Promise<ProjectSummary[]> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects`;
  try {
    const q = query(collection(firestore, 'users', safeUid, 'projects'), where('ownerId', '==', safeUid), limit(100));
    const snap = await getDocs(q);
    const projs = snap.docs.map((d) => d.data() as StoredProjectDoc);
    const summaries = await Promise.all(
      projs.map(async (p) => {
        const [dsSnap, mSnap] = await Promise.all([
          getDocs(query(collection(firestore, 'users', safeUid, 'projects', p.id, 'datasets'), where('ownerId', '==', safeUid), limit(50))),
          getDocs(query(collection(firestore, 'users', safeUid, 'projects', p.id, 'models'), where('ownerId', '==', safeUid), limit(50))),
        ]);
        const ds = dsSnap.docs.map((d) => d.data() as StoredDatasetDoc);
        const ms = mSnap.docs.map((d) => d.data() as StoredModelDoc);
        return hydrateProjectSummary(p, ds, ms);
      })
    );
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function repoGetProject(uid: string | null, projectId: string): Promise<ProjectSummary | null> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}`;
  try {
    const snap = await getDoc(doc(firestore, 'users', safeUid, 'projects', projectId));
    if (!snap.exists()) return null;
    const p = snap.data() as StoredProjectDoc;
    const [dsSnap, mSnap] = await Promise.all([
      getDocs(query(collection(firestore, 'users', safeUid, 'projects', projectId, 'datasets'), where('ownerId', '==', safeUid), limit(50))),
      getDocs(query(collection(firestore, 'users', safeUid, 'projects', projectId, 'models'), where('ownerId', '==', safeUid), limit(50))),
    ]);
    return hydrateProjectSummary(
      p,
      dsSnap.docs.map((d) => d.data() as StoredDatasetDoc),
      mSnap.docs.map((d) => d.data() as StoredModelDoc)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function repoCreateProject(
  uid: string | null,
  payload: { name: string; description?: string; isFavorite?: boolean }
): Promise<ProjectSummary> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const now = new Date().toISOString();
  const id = makeId();
  const docData: StoredProjectDoc = {
    id,
    ownerId: safeUid,
    name: payload.name.trim().slice(0, 120),
    description: (payload.description || '').slice(0, 600),
    isFavorite: Boolean(payload.isFavorite),
    activeDatasetId: null,
    createdAt: now,
    updatedAt: now,
  };
  const path = `users/${safeUid}/projects/${id}`;
  try {
    await setDoc(doc(firestore, 'users', safeUid, 'projects', id), docData);
    return hydrateProjectSummary(docData, [], []);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function repoUpdateProject(
  uid: string | null,
  projectId: string,
  payload: Partial<{ name: string; description: string; isFavorite: boolean; activeDatasetId: string | null }>
): Promise<ProjectSummary> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const now = new Date().toISOString();
  const path = `users/${safeUid}/projects/${projectId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: now };
    if (payload.name !== undefined) patch.name = payload.name.trim().slice(0, 120);
    if (payload.description !== undefined) patch.description = payload.description.slice(0, 600);
    if (payload.isFavorite !== undefined) patch.isFavorite = payload.isFavorite;
    if (payload.activeDatasetId !== undefined) patch.activeDatasetId = payload.activeDatasetId;
    await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId), patch);
    const res = await repoGetProject(safeUid, projectId);
    if (!res) throw new Error('Project not found after update.');
    return res;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function deleteCollectionOwned(
  firestore: NonNullable<typeof db>,
  pathSegments: [string, ...string[]],
  ownerId: string,
  pageSize = 100
): Promise<void> {
  const colRef = collection(firestore, ...pathSegments);
  // Loop until all owned documents in this subcollection are removed
  for (let pass = 0; pass < 50; pass++) {
    const snap = await getDocs(query(colRef, where('ownerId', '==', ownerId), limit(pageSize)));
    if (snap.empty) break;
    const batch = writeBatch(firestore);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();
    if (snap.size < pageSize) break;
  }
}

export async function repoDeleteProject(uid: string | null, projectId: string): Promise<void> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}`;
  try {
    // Delete all datasets and all their row chunks
    const dsCol = collection(firestore, 'users', safeUid, 'projects', projectId, 'datasets');
    for (let pass = 0; pass < 50; pass++) {
      const dsSnap = await getDocs(query(dsCol, where('ownerId', '==', safeUid), limit(50)));
      if (dsSnap.empty) break;
      for (const dDoc of dsSnap.docs) {
        await deleteCollectionOwned(
          firestore,
          ['users', safeUid, 'projects', projectId, 'datasets', dDoc.id, 'chunks'],
          safeUid,
          100
        );
        await deleteDoc(dDoc.ref);
      }
      if (dsSnap.size < 50) break;
    }

    await deleteCollectionOwned(firestore, ['users', safeUid, 'projects', projectId, 'models'], safeUid, 100);
    await deleteCollectionOwned(firestore, ['users', safeUid, 'projects', projectId, 'scenarios'], safeUid, 100);
    await deleteCollectionOwned(firestore, ['users', safeUid, 'projects', projectId, 'aiMessages'], safeUid, 100);
    await deleteDoc(doc(firestore, 'users', safeUid, 'projects', projectId));

    try {
      localStorage.removeItem(`${GUEST_PREFIX}reports_${safeUid}_${projectId}`);
    } catch {
      // ignore storage cleanup failure
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Datasets (with row-count & byte-size safe Firestore chunking) ----------

export async function repoListDatasets(uid: string | null, projectId: string): Promise<DatasetRecord[]> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/datasets`;
  try {
    const projSnap = await getDoc(doc(firestore, 'users', safeUid, 'projects', projectId));
    const activeId = projSnap.exists() ? ((projSnap.data() as StoredProjectDoc).activeDatasetId ?? null) : null;
    const snap = await getDocs(query(collection(firestore, 'users', safeUid, 'projects', projectId, 'datasets'), where('ownerId', '==', safeUid), limit(50)));
    return snap.docs
      .map((d) => d.data() as StoredDatasetDoc)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((d) => toDatasetRecord(d, activeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function repoGetDatasetRows(uid: string | null, projectId: string, datasetId: string): Promise<StoredRow[]> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/datasets/${datasetId}/chunks`;
  try {
    const snap = await getDocs(
      query(collection(firestore, 'users', safeUid, 'projects', projectId, 'datasets', datasetId, 'chunks'), where('ownerId', '==', safeUid), limit(250))
    );
    const chunks = snap.docs
      .map((d) => d.data() as { chunkIndex: number; rows: StoredRow[] })
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
    return chunks.flatMap((c) => c.rows);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function repoLoadProjectDatasetBundles(
  uid: string | null,
  projectId: string
): Promise<Array<{ id: string; name: string; rows: StoredRow[]; mapping: DatasetMapping }>> {
  const datasets = await repoListDatasets(uid, projectId);
  const bundles = await Promise.all(
    datasets.map(async (ds) => {
      if (!ds.mapping) return null;
      const rows = await repoGetDatasetRows(uid, projectId, ds.id);
      if (rows.length === 0) return null;
      return { id: ds.id, name: ds.name, rows, mapping: ds.mapping };
    })
  );
  return bundles.filter((b): b is NonNullable<typeof b> => b !== null);
}

async function saveDatasetChunksFirestore(
  uid: string,
  projectId: string,
  datasetId: string,
  rows: StoredRow[]
): Promise<number> {
  const { firestore } = requireFirestoreUser(uid);
  // Delete old chunks first
  const oldSnap = await getDocs(
    query(collection(firestore, 'users', uid, 'projects', projectId, 'datasets', datasetId, 'chunks'), where('ownerId', '==', uid), limit(250))
  );
  for (const d of oldSnap.docs) await deleteDoc(d.ref);

  // Split by both row count (<= 400) and serialized byte size (<= 650 KB)
  const chunks = splitRowsIntoSafeChunks(rows);
  for (let i = 0; i < chunks.length; i++) {
    const batch = writeBatch(firestore);
    const ref = doc(firestore, 'users', uid, 'projects', projectId, 'datasets', datasetId, 'chunks', `chunk_${i}`);
    batch.set(ref, {
      ownerId: uid,
      projectId,
      datasetId,
      chunkIndex: i,
      rows: chunks[i],
    });
    await batch.commit();
  }
  return chunks.length;
}

export async function repoUploadDataset(
  uid: string | null,
  projectId: string,
  file: File,
  options?: { name?: string; setActive?: boolean }
): Promise<DatasetRecord> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const parsed = await parseDatasetOnServer(file);
  const now = new Date().toISOString();
  const id = makeId();
  const name = (options?.name?.trim() || file.name.replace(/\.[^.]+$/, '')).slice(0, 120);
  const versionEntry = {
    id: makeId(),
    version: 1,
    filename: parsed.originalFilename,
    rowCount: parsed.rowCount,
    dateMin: parsed.dateMin,
    dateMax: parsed.dateMax,
    changeSummary: `Initial upload (${parsed.rowCount} rows, ${parsed.columns.length} columns)`,
    createdAt: now,
  };
  const plannedChunks = splitRowsIntoSafeChunks(parsed.rows);
  const dsDoc: StoredDatasetDoc = {
    id,
    ownerId: safeUid,
    projectId,
    name,
    originalFilename: parsed.originalFilename.slice(0, 240),
    rowCount: parsed.rowCount,
    chunkCount: plannedChunks.length,
    columns: parsed.columns,
    dateMin: parsed.dateMin,
    dateMax: parsed.dateMax,
    regions: parsed.regions,
    version: 1,
    mapping: parsed.mapping,
    validation: parsed.validation,
    versions: [versionEntry],
    createdAt: now,
    updatedAt: now,
  };

  const path = `users/${safeUid}/projects/${projectId}/datasets/${id}`;
  try {
    await setDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'datasets', id), dsDoc);
    const savedChunkCount = await saveDatasetChunksFirestore(safeUid, projectId, id, parsed.rows);
    if (savedChunkCount !== dsDoc.chunkCount) {
      dsDoc.chunkCount = savedChunkCount;
      await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'datasets', id), { chunkCount: savedChunkCount });
    }
    const projSnap = await getDoc(doc(firestore, 'users', safeUid, 'projects', projectId));
    const currentActive = projSnap.exists() ? (projSnap.data() as StoredProjectDoc).activeDatasetId : null;
    const shouldActivate = options?.setActive || !currentActive;
    if (shouldActivate) {
      await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId), { activeDatasetId: id, updatedAt: now });
    } else {
      await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId), { updatedAt: now });
    }
    return toDatasetRecord(dsDoc, shouldActivate ? id : currentActive);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function repoSaveMapping(
  uid: string | null,
  projectId: string,
  datasetId: string,
  mapping: DatasetMapping
): Promise<DatasetRecord> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const rows = await repoGetDatasetRows(safeUid, projectId, datasetId);
  const validation = await validateDatasetOnServer(rows, mapping);
  const now = new Date().toISOString();

  const path = `users/${safeUid}/projects/${projectId}/datasets/${datasetId}`;
  try {
    await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'datasets', datasetId), {
      mapping,
      validation,
      dateMin: validation.dateRange.min,
      dateMax: validation.dateRange.max,
      regions: validation.regions,
      updatedAt: now,
    });
    const list = await repoListDatasets(safeUid, projectId);
    const found = list.find((d) => d.id === datasetId);
    if (!found) throw new Error('Dataset not found after saving mapping.');
    return found;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function repoRenameDataset(
  uid: string | null,
  projectId: string,
  datasetId: string,
  name: string
): Promise<DatasetRecord> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const trimmed = name.trim().slice(0, 120);
  const now = new Date().toISOString();
  const path = `users/${safeUid}/projects/${projectId}/datasets/${datasetId}`;
  try {
    await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'datasets', datasetId), { name: trimmed, updatedAt: now });
    const list = await repoListDatasets(safeUid, projectId);
    const found = list.find((d) => d.id === datasetId);
    if (!found) throw new Error('Dataset not found.');
    return found;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function repoCommitDatasetUpdate(
  uid: string | null,
  projectId: string,
  dataset: DatasetRecord,
  incomingRows: StoredRow[],
  filename: string,
  mode: 'append' | 'replace_overlap' | 'replace_all',
  analysis: DatasetUpdateAnalysis
): Promise<DatasetRecord> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const existingRows = await repoGetDatasetRows(safeUid, projectId, dataset.id);
  const dateCol = dataset.mapping?.dateColumn || 'date';
  const regionCol = dataset.mapping?.regionColumn || null;
  const rowKey = (r: StoredRow) => `${String(r[dateCol] ?? '')}||${regionCol ? String(r[regionCol] ?? 'National').trim() : 'National'}`;

  let mergedRows: StoredRow[];
  let changeSummary: string;
  if (mode === 'append') {
    const seen = new Set(existingRows.map(rowKey));
    const additions = incomingRows.filter((r) => !seen.has(rowKey(r)));
    mergedRows = [...existingRows, ...additions];
    changeSummary = `Appended ${additions.length} new rows (kept ${analysis.overlappingKeys} overlapping keys)`;
  } else if (mode === 'replace_overlap') {
    const incMap = new Map(incomingRows.map((r) => [rowKey(r), r]));
    const kept = existingRows.filter((r) => !incMap.has(rowKey(r)));
    mergedRows = [...kept, ...incomingRows];
    changeSummary = `Merged update: replaced ${analysis.overlappingKeys} overlapping keys and added ${analysis.newKeys} new rows`;
  } else {
    mergedRows = incomingRows;
    changeSummary = `Replaced dataset with ${incomingRows.length} rows from ${filename}`;
  }

  const mapping = dataset.mapping!;
  const validation = await validateDatasetOnServer(mergedRows, mapping);
  const now = new Date().toISOString();
  const nextVersion = dataset.version + 1;
  const versions = [
    {
      id: makeId(),
      version: nextVersion,
      filename,
      rowCount: mergedRows.length,
      dateMin: validation.dateRange.min,
      dateMax: validation.dateRange.max,
      changeSummary,
      createdAt: now,
    },
    ...(dataset.versions || []),
  ].slice(0, 50);

  const path = `users/${safeUid}/projects/${projectId}/datasets/${dataset.id}`;
  try {
    const chunkCount = await saveDatasetChunksFirestore(safeUid, projectId, dataset.id, mergedRows);
    await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'datasets', dataset.id), {
      originalFilename: filename.slice(0, 240),
      rowCount: mergedRows.length,
      chunkCount,
      dateMin: validation.dateRange.min,
      dateMax: validation.dateRange.max,
      regions: validation.regions,
      version: nextVersion,
      validation,
      versions,
      updatedAt: now,
    });
    const list = await repoListDatasets(safeUid, projectId);
    const found = list.find((d) => d.id === dataset.id);
    if (!found) throw new Error('Dataset not found.');
    return found;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function repoDeleteDataset(uid: string | null, projectId: string, datasetId: string): Promise<void> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/datasets/${datasetId}`;
  try {
    const chSnap = await getDocs(query(collection(firestore, 'users', safeUid, 'projects', projectId, 'datasets', datasetId, 'chunks'), where('ownerId', '==', safeUid), limit(250)));
    for (const ch of chSnap.docs) await deleteDoc(ch.ref);
    await deleteDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'datasets', datasetId));
    const projSnap = await getDoc(doc(firestore, 'users', safeUid, 'projects', projectId));
    if (projSnap.exists() && (projSnap.data() as StoredProjectDoc).activeDatasetId === datasetId) {
      const rem = await repoListDatasets(safeUid, projectId);
      await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId), {
        activeDatasetId: rem[0]?.id ?? null,
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Models ----------

export async function repoListModels(uid: string | null, projectId: string): Promise<ModelSummary[]> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/models`;
  try {
    const snap = await getDocs(query(collection(firestore, 'users', safeUid, 'projects', projectId, 'models'), where('ownerId', '==', safeUid), limit(50)));
    return snap.docs
      .map((d) => d.data() as StoredModelDoc)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toModelSummary);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function repoGetModelWithResults(
  uid: string | null,
  projectId: string,
  modelId: string
): Promise<(ModelSummary & { results: ModelResults }) | null> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/models/${modelId}`;
  try {
    const snap = await getDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'models', modelId));
    if (!snap.exists()) return null;
    const found = snap.data() as StoredModelDoc;
    if (!found.results) return null;
    return { ...toModelSummary(found), results: found.results };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function repoSaveTrainedModel(
  uid: string | null,
  projectId: string,
  datasetId: string,
  config: ModelConfig,
  results: ModelResults
): Promise<ModelSummary> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const now = new Date().toISOString();
  const id = makeId();
  const mDoc: StoredModelDoc = {
    id,
    ownerId: safeUid,
    projectId,
    datasetId: datasetId || 'combined',
    name: (config.name || `${config.modelType === 'hierarchical' ? 'Hierarchical' : 'Base'} MMM`).slice(0, 120),
    modelType: config.modelType,
    status: 'completed',
    progress: 100,
    stageMessage: 'Training complete',
    config,
    metrics: results.metrics,
    results,
    errorMessage: null,
    startedAt: now,
    completedAt: now,
    createdAt: now,
  };
  const path = `users/${safeUid}/projects/${projectId}/models/${id}`;
  try {
    await setDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'models', id), mDoc);
    await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId), { updatedAt: now });
    return toModelSummary(mDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function repoDeleteModel(uid: string | null, projectId: string, modelId: string): Promise<void> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/models/${modelId}`;
  try {
    await deleteDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'models', modelId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Scenarios ----------

/**
 * Deterministic fingerprint capturing the project's current dataset set/versions.
 * Used to detect "Saved on older data" scenarios cleanly.
 */
export function computeDatasetFingerprint(datasets: DatasetRecord[]): string {
  if (!datasets || datasets.length === 0) return '';
  return datasets
    .map((d) => `${d.id}:v${d.version}:r${d.rowCount}:u${d.updatedAt}`)
    .sort()
    .join('|')
    .slice(0, 480);
}

export async function repoListScenarios(uid: string | null, projectId: string): Promise<SavedScenario[]> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/scenarios`;
  try {
    const snap = await getDocs(query(collection(firestore, 'users', safeUid, 'projects', projectId, 'scenarios'), where('ownerId', '==', safeUid), limit(100)));
    return snap.docs
      .map((d) => d.data() as SavedScenario)
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function repoSaveScenario(
  uid: string | null,
  projectId: string,
  payload: {
    modelId: string;
    name: string;
    scenarioType: 'optimized' | 'manual' | 'baseline' | 'analysis';
    totalBudget: number;
    planningStart?: string | null;
    planningEnd?: string | null;
    allocations: Record<string, number>;
    constraints?: ChannelConstraint[] | null;
    results: OptimizationOutput | AllocationEvaluation | Record<string, unknown>;
    analysisConfig?: AnalysisScenarioConfig | null;
    datasetFingerprint?: string | null;
  }
): Promise<SavedScenario> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const now = new Date().toISOString();
  const id = makeId();
  const sDoc: StoredScenarioDoc = {
    id,
    ownerId: safeUid,
    projectId,
    modelId: payload.modelId,
    name: payload.name.trim().slice(0, 120),
    scenarioType: payload.scenarioType,
    totalBudget: Math.max(0, payload.totalBudget),
    planningStart: payload.planningStart ?? null,
    planningEnd: payload.planningEnd ?? null,
    allocations: payload.allocations,
    constraints: payload.constraints ?? null,
    results: payload.results,
    analysisConfig: payload.analysisConfig ?? null,
    datasetFingerprint: payload.datasetFingerprint ? payload.datasetFingerprint.slice(0, 480) : null,
    createdAt: now,
    updatedAt: now,
  };
  const path = `users/${safeUid}/projects/${projectId}/scenarios/${id}`;
  try {
    await setDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'scenarios', id), sDoc);
    return sDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function repoUpdateScenario(
  uid: string | null,
  projectId: string,
  scenarioId: string,
  patch: Partial<{
    name: string;
    totalBudget: number;
    planningStart: string | null;
    planningEnd: string | null;
    allocations: Record<string, number>;
    constraints: ChannelConstraint[] | null;
    results: OptimizationOutput | AllocationEvaluation | Record<string, unknown>;
    analysisConfig: AnalysisScenarioConfig | null;
    datasetFingerprint: string | null;
  }>
): Promise<SavedScenario> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const now = new Date().toISOString();
  const path = `users/${safeUid}/projects/${projectId}/scenarios/${scenarioId}`;
  try {
    const cleanPatch: Record<string, unknown> = { updatedAt: now };
    if (patch.name !== undefined) cleanPatch.name = patch.name.trim().slice(0, 120);
    if (patch.totalBudget !== undefined) cleanPatch.totalBudget = Math.max(0, patch.totalBudget);
    if (patch.planningStart !== undefined) cleanPatch.planningStart = patch.planningStart;
    if (patch.planningEnd !== undefined) cleanPatch.planningEnd = patch.planningEnd;
    if (patch.allocations !== undefined) cleanPatch.allocations = patch.allocations;
    if (patch.constraints !== undefined) cleanPatch.constraints = patch.constraints;
    if (patch.results !== undefined) cleanPatch.results = patch.results;
    if (patch.analysisConfig !== undefined) cleanPatch.analysisConfig = patch.analysisConfig;
    if (patch.datasetFingerprint !== undefined) {
      cleanPatch.datasetFingerprint = patch.datasetFingerprint ? patch.datasetFingerprint.slice(0, 480) : null;
    }
    await updateDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'scenarios', scenarioId), cleanPatch);
    const snap = await getDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'scenarios', scenarioId));
    if (!snap.exists()) throw new Error('Scenario not found after update.');
    return snap.data() as SavedScenario;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function repoDuplicateScenario(
  uid: string | null,
  projectId: string,
  scenario: SavedScenario
): Promise<SavedScenario> {
  const copyName = `Copy of ${scenario.name}`.slice(0, 120);
  return repoSaveScenario(uid, projectId, {
    modelId: scenario.modelId,
    name: copyName,
    scenarioType: scenario.scenarioType,
    totalBudget: scenario.totalBudget,
    planningStart: scenario.planningStart,
    planningEnd: scenario.planningEnd,
    allocations: { ...(scenario.allocations || {}) },
    constraints: scenario.constraints ? scenario.constraints.map((c) => ({ ...c })) : null,
    results: JSON.parse(JSON.stringify(scenario.results ?? {})),
    analysisConfig: scenario.analysisConfig ? JSON.parse(JSON.stringify(scenario.analysisConfig)) : null,
    datasetFingerprint: scenario.datasetFingerprint ?? null,
  });
}

export async function repoDeleteScenario(uid: string | null, projectId: string, scenarioId: string): Promise<void> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/scenarios/${scenarioId}`;
  try {
    await deleteDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'scenarios', scenarioId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- AI Analyst History ----------

export async function repoListAiMessages(uid: string | null, projectId: string): Promise<AiChatMessage[]> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/aiMessages`;
  try {
    const snap = await getDocs(query(collection(firestore, 'users', safeUid, 'projects', projectId, 'aiMessages'), where('ownerId', '==', safeUid), limit(200)));
    return snap.docs.map((d) => d.data() as AiChatMessage).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function repoSaveAiMessage(
  uid: string | null,
  projectId: string,
  role: 'user' | 'assistant',
  content: string,
  contextSummary?: string | null
): Promise<AiChatMessage> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const now = new Date().toISOString();
  const id = makeId();
  const msg: StoredAiDoc = {
    id,
    ownerId: safeUid,
    projectId,
    role,
    content: content.slice(0, 19500),
    contextSummary: contextSummary ? contextSummary.slice(0, 390) : null,
    createdAt: now,
  };
  const path = `users/${safeUid}/projects/${projectId}/aiMessages/${id}`;
  try {
    await setDoc(doc(firestore, 'users', safeUid, 'projects', projectId, 'aiMessages', id), msg);
    return msg;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function repoClearAiMessages(uid: string | null, projectId: string): Promise<void> {
  const { uid: safeUid, firestore } = requireFirestoreUser(uid);
  const path = `users/${safeUid}/projects/${projectId}/aiMessages`;
  try {
    const snap = await getDocs(query(collection(firestore, 'users', safeUid, 'projects', projectId, 'aiMessages'), where('ownerId', '==', safeUid), limit(200)));
    for (const d of snap.docs) await deleteDoc(d.ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Reports Metadata (scoped per signed-in user; PDF generated statelessly) ----------

function userReportKey(projectId: string): string {
  const uid = auth?.currentUser?.uid || 'anon';
  return `reports_${uid}_${projectId}`;
}

export function repoListReportsLocal(projectId: string): ReportRecord[] {
  return readGuest<ReportRecord[]>(userReportKey(projectId), []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function repoAddReportLocal(projectId: string, record: Omit<ReportRecord, 'id' | 'createdAt'>): ReportRecord {
  const rec: ReportRecord = {
    ...record,
    id: makeId(),
    createdAt: new Date().toISOString(),
  };
  const key = userReportKey(projectId);
  const list = readGuest<ReportRecord[]>(key, []);
  writeGuest(key, [rec, ...list].slice(0, 50));
  return rec;
}

export function repoDeleteReportLocal(projectId: string, reportId: string): void {
  const key = userReportKey(projectId);
  const list = readGuest<ReportRecord[]>(key, []).filter((r) => r.id !== reportId);
  writeGuest(key, list);
}

