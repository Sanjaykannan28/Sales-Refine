import * as XLSX from 'xlsx';
import { currencySymbol } from './format';
import type {
  AllocationEvaluation,
  AppSettings,
  ChannelConstraint,
  ModelResults,
  OptimizationOutput,
  SavedScenario,
} from '../types';

export interface ScenarioExportInput {
  scenarioName: string;
  scenarioType: 'optimized' | 'manual' | 'baseline' | 'analysis';
  savedDate?: string | null;
  planningStart?: string | null;
  planningEnd?: string | null;
  planningWeeks: number;
  totalBudget: number;
  evaluation: AllocationEvaluation;
  optimization?: OptimizationOutput | null;
  constraints?: ChannelConstraint[] | null;
  modelResults?: ModelResults | null;
  currency: AppSettings['currency'];
  isStale?: boolean;
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return cleaned || 'scenario';
}

function csvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  // Delay revoke slightly so mobile Safari/Chrome finish initiating the download
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

function round2(val: number | null | undefined): number {
  if (val === null || val === undefined || !Number.isFinite(val)) return 0;
  return Number(val.toFixed(2));
}

function round4(val: number | null | undefined): number {
  if (val === null || val === undefined || !Number.isFinite(val)) return 0;
  return Number(val.toFixed(4));
}

export function extractEvaluationFromScenario(scenario: SavedScenario): {
  evaluation: AllocationEvaluation | null;
  optimization: OptimizationOutput | null;
} {
  if (scenario.scenarioType === 'analysis' || !scenario.results || typeof scenario.results !== 'object') {
    return { evaluation: null, optimization: null };
  }
  if ('recommendedAllocation' in scenario.results) {
    const opt = scenario.results as OptimizationOutput;
    return { evaluation: opt.recommendedAllocation, optimization: opt };
  }
  if ('channels' in scenario.results && 'expectedTotalKpi' in scenario.results) {
    return { evaluation: scenario.results as AllocationEvaluation, optimization: null };
  }
  return { evaluation: null, optimization: null };
}

function buildRows(input: ScenarioExportInput) {
  const sym = currencySymbol(input.currency);
  const ev = input.evaluation;
  if (!ev || !Array.isArray(ev.channels) || ev.channels.length === 0) {
    throw new Error('No budget allocation plan exists yet. Run Optimization or adjust sliders before exporting.');
  }

  const periodDate = input.savedDate ? input.savedDate.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const confPct = ev.confidenceLevelPct ?? 95;
  const estLow = ev.expectedTotalKpiLow ?? ev.expectedTotalKpi;
  const estHigh = ev.expectedTotalKpiHigh ?? ev.expectedTotalKpi;
  const mediaLow = ev.expectedMediaContributionLow ?? ev.expectedMediaContribution;
  const mediaHigh = ev.expectedMediaContributionHigh ?? ev.expectedMediaContribution;
  const fmtMoney = (n: number) => `${sym}${round2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const constraintMap = new Map<string, ChannelConstraint>();
  for (const c of input.constraints || []) constraintMap.set(c.channel, c);

  const modelChannelMap = new Map<string, ModelResults['channels'][number]>();
  for (const ch of input.modelResults?.channels || []) modelChannelMap.set(ch.channel, ch);

  const compMap = new Map<string, OptimizationOutput['channelComparison'][number]>();
  for (const row of input.optimization?.channelComparison || []) compMap.set(row.channel, row);

  const summaryRows: Array<[string, string | number]> = [
    ['Scenario Name', input.scenarioName],
    ['Scenario Type', input.scenarioType],
    ['Export / Saved Date', periodDate],
    ['Data Freshness', input.isStale ? 'Saved on older data' : 'Current'],
    ['Currency', `${input.currency} (${sym})`],
    ['Total Budget', fmtMoney(input.totalBudget)],
    ['Allocated Budget', fmtMoney(ev.allocatedBudget)],
    ['Remaining Budget', fmtMoney(ev.remainingBudget)],
    ['Duration (Weeks)', input.planningWeeks],
    ['Planning Start', input.planningStart || '—'],
    ['Planning End', input.planningEnd || '—'],
    ['Expected Total Sales (Mid)', fmtMoney(ev.expectedTotalKpi)],
    [`Expected Total Sales (${confPct}% Low)`, fmtMoney(estLow)],
    [`Expected Total Sales (${confPct}% High)`, fmtMoney(estHigh)],
    ['Expected Media Contribution (Mid)', fmtMoney(ev.expectedMediaContribution)],
    [`Expected Media Contribution (${confPct}% Low)`, fmtMoney(mediaLow)],
    [`Expected Media Contribution (${confPct}% High)`, fmtMoney(mediaHigh)],
    ['Expected Baseline Sales', fmtMoney(ev.expectedBaselineKpi)],
    ['Expected Blended ROAS', `${round2(ev.expectedRoi)}x`],
    ['Confidence Level', `${confPct}%`],
    ...(input.optimization
      ? ([
          ['Incremental Lift vs Baseline', fmtMoney(input.optimization.incrementalLiftKpi)],
          ['Incremental Lift %', `${round2(input.optimization.incrementalLiftPct)}%`],
        ] as Array<[string, string | number]>)
      : []),
    ['Uncertainty Method', ev.uncertaintyNote || `${confPct}% interval derived from fitted model error`],
  ];

  const channelHeaders = [
    'Channel',
    'Included',
    `Currency`,
    `Planned Amount (${sym})`,
    'Planned Share (%)',
    `Min Limit (${sym})`,
    `Max Limit (${sym})`,
    `Current / Baseline Amount (${sym})`,
    `Change (${sym})`,
    'Saturation (%)',
    'Saturation Status',
    `Saturation Spend (${sym}/period)`,
    `Expected Sales Contribution (${sym})`,
    'Expected ROAS',
    'Expected Marginal ROAS',
  ];

  const channelRows = ev.channels.map((ch) => {
    const c = constraintMap.get(ch.channel);
    const mc = modelChannelMap.get(ch.channel);
    const cmp = compMap.get(ch.channel);
    const satStatus =
      mc?.saturationLevel
      ?? (ch.saturationPct >= 80 ? 'Above saturation' : ch.saturationPct >= 50 ? 'Near saturation' : 'Below saturation');
    const satSpendLabel =
      mc?.saturationThresholdReached && mc.saturationThresholdSpend != null
        ? fmtMoney(mc.saturationThresholdSpend)
        : (mc?.saturationThresholdLabel || 'Not reached in your data');
    return {
      Channel: ch.channel,
      Included: c ? (c.included ? 'Yes' : 'No') : 'Yes',
      Currency: `${input.currency} (${sym})`,
      amountRaw: round2(ch.spend),
      amountDisplay: fmtMoney(ch.spend),
      sharePct: round2(ch.sharePct),
      minDisplay: c ? fmtMoney(c.minSpend) : '—',
      maxDisplay: c ? fmtMoney(c.maxSpend) : '—',
      currentDisplay: cmp ? fmtMoney(cmp.currentSpend) : '—',
      deltaDisplay: cmp ? fmtMoney(cmp.deltaSpend) : '—',
      saturationPct: round2(ch.saturationPct),
      saturationStatus: satStatus,
      saturationSpend: satSpendLabel,
      contribRaw: round2(ch.expectedContribution),
      contribDisplay: fmtMoney(ch.expectedContribution),
      roas: round4(ch.expectedRoi),
      mroas: round4(ch.expectedMroi),
    };
  });

  const dateStamp = periodDate;
  const baseName = `SalesLift_${sanitizeFilename(input.scenarioName)}_${dateStamp}`;
  return { summaryRows, channelHeaders, channelRows, baseName, sym };
}

export function buildScenarioCsvString(input: ScenarioExportInput): { csv: string; filename: string } {
  const { summaryRows, channelHeaders, channelRows, baseName } = buildRows(input);
  const lines: string[] = [];
  lines.push(['Field', 'Value'].map(csvCell).join(','));
  for (const [k, v] of summaryRows) {
    lines.push([k, v].map(csvCell).join(','));
  }
  lines.push('');
  lines.push(channelHeaders.map(csvCell).join(','));
  for (const r of channelRows) {
    lines.push(
      [
        r.Channel,
        r.Included,
        r.Currency,
        r.amountDisplay,
        `${r.sharePct}%`,
        r.minDisplay,
        r.maxDisplay,
        r.currentDisplay,
        r.deltaDisplay,
        `${r.saturationPct}%`,
        r.saturationStatus,
        r.saturationSpend,
        r.contribDisplay,
        `${r.roas}x`,
        `${r.mroas}x`,
      ]
        .map(csvCell)
        .join(',')
    );
  }
  // UTF-8 BOM guarantees Excel opens ₹, €, £, ¥ cleanly without mojibake
  const csv = '\uFEFF' + lines.join('\r\n');
  return { csv, filename: `${baseName}.csv` };
}

export function exportScenarioToCsv(input: ScenarioExportInput): string {
  const { csv, filename } = buildScenarioCsvString(input);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function buildScenarioWorkbook(input: ScenarioExportInput): { workbook: XLSX.WorkBook; filename: string } {
  const { summaryRows, channelHeaders, channelRows, baseName } = buildRows(input);
  const wb = XLSX.utils.book_new();

  // Sheet 1: Summary
  const summarySheetData = [['Metric', 'Value'], ...summaryRows];
  const wsSummary = XLSX.utils.aoa_to_sheet(summarySheetData);
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 34 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // Sheet 2: Channel Split
  const channelAoA: Array<Array<string | number>> = [
    channelHeaders,
    ...channelRows.map((r) => [
      r.Channel,
      r.Included,
      r.Currency,
      r.amountDisplay,
      r.sharePct,
      r.minDisplay,
      r.maxDisplay,
      r.currentDisplay,
      r.deltaDisplay,
      r.saturationPct,
      r.saturationStatus,
      r.saturationSpend,
      r.contribDisplay,
      r.roas,
      r.mroas,
    ]),
  ];
  const wsChannels = XLSX.utils.aoa_to_sheet(channelAoA);
  wsChannels['!cols'] = [
    { wch: 18 },
    { wch: 10 },
    { wch: 12 },
    { wch: 20 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 22 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
    { wch: 24 },
    { wch: 24 },
    { wch: 14 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsChannels, 'Channel Split');

  return { workbook: wb, filename: `${baseName}.xlsx` };
}

export function exportScenarioToExcel(input: ScenarioExportInput): string {
  const { workbook, filename } = buildScenarioWorkbook(input);
  const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, filename);
  return filename;
}
