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

export interface SystemStatus {
  geminiConfigured: boolean;
  databaseEngine: string;
  databasePath: string;
  databaseSizeBytes: number;
  uploadSizeBytes: number;
  projectCount: number;
  datasetCount: number;
  appVersion: string;
  modelingEngine: string;
}

export interface ModelMetrics {
  rSquared: number;
  adjustedRSquared: number;
  mape: number;
  rmse: number;
  mae: number;
  nrmse: number;
  durbinWatson: number;
  totalActualKpi: number;
  totalPredictedKpi: number;
  totalMediaSpend: number;
  totalBaselineContribution: number;
  totalMediaContribution: number;
  mediaSharePct: number;
  blendedRoi: number;
  weeksCount: number;
  regionsCount: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  isFavorite: boolean;
  activeDatasetId: string | null;
  activeDataset: {
    id: string;
    name: string;
    rowCount: number;
    dateMin: string | null;
    dateMax: string | null;
    version: number;
  } | null;
  datasetCount: number;
  modelCount: number;
  latestModel: {
    id: string;
    name: string;
    status: 'queued' | 'running' | 'completed' | 'failed';
    modelType: 'national' | 'hierarchical';
    progress: number;
    stageMessage: string;
    completedAt: string | null;
    metrics: ModelMetrics | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface ColumnProfile {
  name: string;
  dtype: 'date' | 'number' | 'string' | 'boolean';
  missingCount: number;
  missingPct: number;
  uniqueCount: number;
  sampleValues: Array<string | number | null>;
  min?: number;
  max?: number;
  negativeCount?: number;
  suggestedRole?: string;
}

export interface DatasetMapping {
  format: 'wide' | 'long';
  dateColumn: string;
  kpiColumn: string;
  regionColumn?: string | null;
  populationColumn?: string | null;
  mediaColumns: string[];
  controlColumns: string[];
  channelNameColumn?: string | null;
  spendValueColumn?: string | null;
}

export interface ValidationIssue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  title: string;
  detail: string;
  column?: string;
}

export interface ValidationReport {
  isValidForNational: boolean;
  isValidForHierarchical: boolean;
  rowCount: number;
  uniqueWeeks: number;
  duplicateRows: number;
  duplicateDateRegionKeys: number;
  dateRange: { min: string | null; max: string | null };
  weeklyIntervalGaps: number;
  regions: string[];
  missingRegionWeeks: number;
  issues: ValidationIssue[];
  summary: { errors: number; warnings: number; infos: number };
}

export interface DatasetVersion {
  id: string;
  version: number;
  filename: string;
  rowCount: number;
  dateMin: string | null;
  dateMax: string | null;
  changeSummary: string;
  createdAt: string;
}

export interface DatasetRecord {
  id: string;
  projectId: string;
  name: string;
  originalFilename: string;
  rowCount: number;
  columns: ColumnProfile[];
  dateMin: string | null;
  dateMax: string | null;
  regions: string[];
  version: number;
  mapping: DatasetMapping | null;
  validation: ValidationReport | null;
  isActive: boolean;
  versions: DatasetVersion[];
  createdAt: string;
  updatedAt: string;
}

export interface DatasetUpdateAnalysis {
  compatible: boolean;
  missingColumns: string[];
  extraColumns: string[];
  existingRows: number;
  incomingRows: number;
  overlappingKeys: number;
  changedHistoricalKeys: number;
  newKeys: number;
  existingDateRange: { min: string | null; max: string | null };
  incomingDateRange: { min: string | null; max: string | null };
  sampleChanges: Array<{ key: string; column: string; oldValue: string | number | null; newValue: string | number | null }>;
}

export interface ModelConfig {
  name?: string;
  modelType: 'national' | 'hierarchical';
  kpiColumn: string;
  mediaChannels: string[];
  controlColumns: string[];
  startDate?: string | null;
  endDate?: string | null;
  adstockMaxLag: number;
  adstockDecayMin: number;
  adstockDecayMax: number;
  saturationSlopeMin: number;
  saturationSlopeMax: number;
  includeTrend: boolean;
  includeSeasonality: boolean;
  seasonalityHarmonics: number;
  ridgeAlpha: number;
  hierarchicalShrinkage: number;
  marginalThreshold?: number;
}

export interface CombinedFileSummary {
  id: string;
  name: string;
  rawRows: number;
  acceptedRows: number;
  dateMin: string | null;
  dateMax: string | null;
  uniquePeriods: number;
  dateFormatDetected: string;
}

export interface CombinedDatasetSummary {
  filesUsed: CombinedFileSummary[];
  cadence: 'weekly' | 'monthly' | 'irregular';
  uniquePeriodsCount: number;
  requiredPeriods: number;
  isUnlockedForSaturation: boolean;
  lockReason: string | null;
  dateRange: { min: string | null; max: string | null };
  totalRawRows: number;
  duplicatesRemoved: number;
  invalidDateRows?: number;
  missingKpiRows?: number;
  mediaChannels: string[];
  controlColumns: string[];
  regions: string[];
  dateFormatNotes: string[];
}

export interface SaturationGateSummary {
  isUnlocked: boolean;
  cadence: 'weekly' | 'monthly' | 'irregular';
  uniquePeriodsCount: number;
  requiredPeriods: number;
  duplicatesRemoved: number;
  filesUsed: Array<{
    id: string;
    name: string;
    rawRows: number;
    dateMin: string | null;
    dateMax: string | null;
    uniquePeriods: number;
  }>;
  combinedDateRange: { min: string | null; max: string | null };
  lockReason: string | null;
}

export interface ModelSummary {
  id: string;
  projectId: string;
  datasetId: string;
  name: string;
  modelType: 'national' | 'hierarchical';
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  stageMessage: string;
  config: ModelConfig | null;
  metrics: ModelMetrics | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ChannelResult {
  channel: string;
  totalSpend: number;
  avgWeeklySpend: number;
  maxWeeklySpend: number;
  spendSharePct: number;
  contribution: number;
  contributionSharePct: number;
  roi: number;
  roas?: number;
  mroi: number;
  coefficient: number;
  adstockDecay: number;
  halfSaturationK: number;
  saturationSlope: number;
  saturationPct: number;
  inflectionSpend: number;
  saturationThresholdSpend?: number | null;
  saturationThresholdReached?: boolean;
  saturationThresholdLabel?: string;
  marginalThresholdUsed?: number;
  saturationLevel?: 'Below saturation' | 'Near saturation' | 'Above saturation';
  saturationExplanation?: string;
  status: 'Underinvested' | 'Optimal Range' | 'Approaching Saturation' | 'Saturated';
  saturationCurve: Array<{
    spend: number;
    totalPeriodSpend: number;
    incrementalKpi: number;
    ciLow?: number;
    ciHigh?: number;
    roi: number;
    mroi: number;
  }>;
  dataPoints?: Array<{
    date: string;
    spend: number;
    sales: number;
  }>;
  weeklySeries: Array<{
    date: string;
    spend: number;
    adstockedSpend: number;
    contribution: number;
  }>;
  reliabilityNote?: string;
}

export interface RegionalResult {
  region: string;
  weeksCount?: number;
  isLowData?: boolean;
  lowDataReason?: string | null;
  totalKpi: number;
  predictedKpi: number;
  totalSpend: number;
  baselineContribution: number;
  mediaContribution: number;
  roi: number;
  roas?: number;
  avgSaturationPct?: number;
  rSquared: number;
  mape: number;
  rmse: number;
  plainExplanation?: string;
  weeklySeries: Array<{ date: string; actual: number; predicted: number; baseline: number; media: number }>;
  channels: Array<{
    channel: string;
    totalSpend: number;
    avgWeeklySpend?: number;
    contribution: number;
    roi: number;
    roas?: number;
    mroi: number;
    saturationPct?: number;
    saturationSpend?: number | null;
    coefficient: number;
  }>;
}

export interface ModelResults {
  engineLabel: string;
  methodologyNote: string;
  modelType: 'national' | 'hierarchical';
  kpiColumn: string;
  dateRange: { min: string; max: string };
  weeksCount: number;
  cadence?: 'weekly' | 'monthly' | 'irregular';
  regions: string[];
  marginalThreshold?: number;
  saturationGate?: SaturationGateSummary;
  metrics: ModelMetrics;
  timeSeries: Array<{
    date: string;
    actual: number;
    predicted: number;
    baseline: number;
    trendComponent: number;
    seasonalityComponent: number;
    controlsComponent: number;
    totalMediaSpend: number;
    totalMediaContribution: number;
    residual: number;
    channelContributions: Record<string, number>;
    channelSpends: Record<string, number>;
  }>;
  channels: ChannelResult[];
  controls: Array<{ name: string; coefficient: number; contribution: number }>;
  baseline: { intercept: number; totalContribution: number; sharePct: number };
  regionalResults?: RegionalResult[];
  hierarchicalExplanation?: string;
  warnings: string[];
  limitations: string[];
}

export interface ChannelConstraint {
  channel: string;
  minSpend: number;
  maxSpend: number;
  included: boolean;
}

export interface AllocationEvaluation {
  totalBudget: number;
  allocatedBudget: number;
  remainingBudget: number;
  planningWeeks: number;
  expectedMediaContribution: number;
  expectedMediaContributionLow?: number;
  expectedMediaContributionHigh?: number;
  expectedBaselineKpi: number;
  expectedTotalKpi: number;
  expectedTotalKpiLow?: number;
  expectedTotalKpiHigh?: number;
  confidenceLevelPct?: number;
  uncertaintyNote?: string;
  expectedRoi: number;
  channels: Array<{
    channel: string;
    spend: number;
    weeklySpend: number;
    sharePct: number;
    expectedContribution: number;
    expectedRoi: number;
    expectedMroi: number;
    saturationPct: number;
  }>;
}

export interface OptimizationOutput {
  feasible: boolean;
  statusMessage: string;
  solverMethod: string;
  planningWeeks: number;
  totalBudget: number;
  baselineAllocation: AllocationEvaluation;
  recommendedAllocation: AllocationEvaluation;
  incrementalLiftKpi: number;
  incrementalLiftPct: number;
  roiDelta: number;
  channelComparison: Array<{
    channel: string;
    currentSpend: number;
    recommendedSpend: number;
    deltaSpend: number;
    deltaPct: number;
    currentContribution: number;
    recommendedContribution: number;
    currentRoi: number;
    recommendedRoi: number;
    currentMroi: number;
    recommendedMroi: number;
  }>;
  regionalBreakdown: Array<{
    region: string;
    sharePct: number;
    allocatedBudget: number;
    expectedContribution: number;
    expectedRoi: number;
  }>;
  assumptions: string[];
}

export interface AnalysisScenarioConfig {
  activeTab: 'basic' | 'hierarchical' | 'saturation';
  modelType: 'national' | 'hierarchical';
  dateRange: { start: string | null; end: string | null };
  selectedRegions: string[];
  selectedChannels: string[];
  chartTypes: {
    fitChart: 'line' | 'area' | 'bar';
    decompositionChart: 'area' | 'bar';
    contributionChart: 'bar' | 'line';
  };
  filters: Record<string, string | number | boolean | null>;
  summaryMetrics?: {
    rSquared: number;
    mape: number;
    blendedRoi: number;
    totalMediaSpend: number;
    mediaSharePct: number;
    weeksCount: number;
  };
}

export interface SavedScenario {
  id: string;
  projectId: string;
  modelId: string;
  name: string;
  scenarioType: 'optimized' | 'manual' | 'baseline' | 'analysis';
  totalBudget: number;
  planningStart: string | null;
  planningEnd: string | null;
  allocations: Record<string, number>;
  constraints: ChannelConstraint[] | null;
  results: OptimizationOutput | AllocationEvaluation | Record<string, unknown>;
  analysisConfig?: AnalysisScenarioConfig | null;
  datasetFingerprint?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  contextSummary?: string | null;
  createdAt: string;
}

export interface ReportRecord {
  id: string;
  projectId: string;
  modelId: string | null;
  scenarioId: string | null;
  reportType: 'performance' | 'optimization';
  title: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}
