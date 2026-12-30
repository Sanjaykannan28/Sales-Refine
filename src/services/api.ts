import type {
  AiChatMessage,
  AllocationEvaluation,
  AppSettings,
  ChannelConstraint,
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

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Projects
  listProjects: () => request<ProjectSummary[]>('/api/projects'),
  createProject: (payload: { name: string; description?: string; isFavorite?: boolean }) =>
    request<ProjectSummary>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),
  getProject: (projectId: string) => request<ProjectSummary>(`/api/projects/${projectId}`),
  updateProject: (projectId: string, payload: Partial<{ name: string; description: string; isFavorite: boolean; activeDatasetId: string | null }>) =>
    request<ProjectSummary>(`/api/projects/${projectId}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteProject: (projectId: string) => request<{ deleted: boolean }>(`/api/projects/${projectId}`, { method: 'DELETE' }),

  // Datasets
  listDatasets: (projectId: string) => request<DatasetRecord[]>(`/api/projects/${projectId}/datasets`),
  uploadDataset: (projectId: string, file: File, options?: { name?: string; setActive?: boolean }) => {
    const fd = new FormData();
    fd.append('file', file);
    if (options?.name) fd.append('name', options.name);
    if (options?.setActive !== undefined) fd.append('setActive', String(options.setActive));
    return request<DatasetRecord>(`/api/projects/${projectId}/datasets/upload`, { method: 'POST', body: fd });
  },
  renameDataset: (datasetId: string, name: string) =>
    request<DatasetRecord>(`/api/datasets/${datasetId}`, { method: 'PUT', body: JSON.stringify({ name }) }),
  previewDataset: (datasetId: string, limit = 50) =>
    request<{ columns: string[]; rows: Array<Record<string, string | number | null>>; totalRows: number }>(`/api/datasets/${datasetId}/preview?limit=${limit}`),
  getValidation: (datasetId: string) => request<ValidationReport>(`/api/datasets/${datasetId}/validation`),
  saveMapping: (datasetId: string, mapping: DatasetMapping) =>
    request<DatasetRecord>(`/api/datasets/${datasetId}/mapping`, { method: 'POST', body: JSON.stringify(mapping) }),
  inspectDatasetUpdate: (datasetId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', 'inspect');
    return request<{ analysis: DatasetUpdateAnalysis }>(`/api/datasets/${datasetId}/update`, { method: 'POST', body: fd });
  },
  commitDatasetUpdate: (datasetId: string, file: File, mode: 'append' | 'replace_overlap' | 'replace_all') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', mode);
    return request<{ dataset: DatasetRecord; analysis: DatasetUpdateAnalysis }>(`/api/datasets/${datasetId}/update`, { method: 'POST', body: fd });
  },
  deleteDataset: (datasetId: string) => request<{ deleted: boolean }>(`/api/datasets/${datasetId}`, { method: 'DELETE' }),

  // Models
  listModels: (projectId: string) => request<ModelSummary[]>(`/api/projects/${projectId}/models`),
  trainModel: (projectId: string, payload: ModelConfig & { datasetId?: string }) =>
    request<ModelSummary>(`/api/projects/${projectId}/models/train`, { method: 'POST', body: JSON.stringify(payload) }),
  getModelStatus: (modelId: string) => request<ModelSummary>(`/api/models/${modelId}/status`),
  getModelResults: (modelId: string) => request<ModelSummary & { results: ModelResults }>(`/api/models/${modelId}/results`),
  deleteModel: (modelId: string) => request<{ deleted: boolean }>(`/api/models/${modelId}`, { method: 'DELETE' }),

  // Optimization & Scenarios
  optimizeBudget: (
    modelId: string,
    payload: { totalBudget: number; planningWeeks: number; targetRegions?: string[]; objective: 'maximize_kpi' | 'maximize_roi'; constraints: ChannelConstraint[] }
  ) => request<OptimizationOutput>(`/api/models/${modelId}/optimize`, { method: 'POST', body: JSON.stringify(payload) }),
  predictAllocation: (
    modelId: string,
    payload: { totalBudget: number; planningWeeks: number; targetRegions?: string[]; allocations: Record<string, number> }
  ) => request<AllocationEvaluation>(`/api/models/${modelId}/predict-allocation`, { method: 'POST', body: JSON.stringify(payload) }),
  listScenarios: (projectId: string) => request<SavedScenario[]>(`/api/projects/${projectId}/scenarios`),
  saveScenario: (
    projectId: string,
    payload: {
      modelId: string;
      name: string;
      scenarioType: 'optimized' | 'manual' | 'baseline';
      totalBudget: number;
      planningStart?: string | null;
      planningEnd?: string | null;
      allocations: Record<string, number>;
      constraints?: ChannelConstraint[] | null;
      results: unknown;
    }
  ) => request<SavedScenario>(`/api/projects/${projectId}/scenarios`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteScenario: (scenarioId: string) => request<{ deleted: boolean }>(`/api/scenarios/${scenarioId}`, { method: 'DELETE' }),

  // AI Analyst
  getAiHistory: (projectId: string) =>
    request<{ configured: boolean; messages: AiChatMessage[] }>(`/api/projects/${projectId}/ai/history`),
  clearAiHistory: (projectId: string) =>
    request<{ cleared: boolean }>(`/api/projects/${projectId}/ai/history`, { method: 'DELETE' }),
  askAi: (projectId: string, message: string) =>
    request<{ userMessage: AiChatMessage; assistantMessage: AiChatMessage }>(`/api/projects/${projectId}/ai/chat`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  // Reports
  listReports: (projectId: string) => request<ReportRecord[]>(`/api/projects/${projectId}/reports`),
  generateReport: (projectId: string, payload: { reportType: 'performance' | 'optimization'; modelId: string; scenarioId?: string }) =>
    request<ReportRecord>(`/api/projects/${projectId}/reports/generate`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteReport: (reportId: string) => request<{ deleted: boolean }>(`/api/reports/${reportId}`, { method: 'DELETE' }),

  // Settings
  getSettings: () => request<{ settings: AppSettings; status: SystemStatus }>('/api/settings'),
  updateSettings: (settings: Partial<AppSettings>) =>
    request<{ settings: AppSettings }>('/api/settings', { method: 'PUT', body: JSON.stringify(settings) }),
};
