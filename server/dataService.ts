import fs from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';

export type DataRow = Record<string, string | number | null>;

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
  suggestedRole?: 'date' | 'region' | 'kpi' | 'media_spend' | 'media_exposure' | 'control' | 'population' | 'channel_name' | 'spend_value' | 'ignore';
}

export interface DatasetMapping {
  format: 'wide' | 'long';
  dateColumn: string;
  kpiColumn: string;
  regionColumn?: string | null;
  populationColumn?: string | null;
  mediaColumns: string[];
  controlColumns: string[];
  // For long-format datasets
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
  summary: {
    errors: number;
    warnings: number;
    infos: number;
  };
}

export function parseSpreadsheetFile(filePath: string, originalFilename: string): { rows: DataRow[]; columns: string[] } {
  const ext = path.extname(originalFilename).toLowerCase();
  if (ext === '.csv' || ext === '.txt' || ext === '.tsv') {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = Papa.parse<Record<string, unknown>>(raw, {
      header: true,
      skipEmptyLines: 'greedy',
      dynamicTyping: true,
      transformHeader: (h) => h.trim(),
    });
    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      throw new Error(`CSV parse error: ${parsed.errors[0].message}`);
    }
    const columns = (parsed.meta.fields ?? []).map((c) => c.trim()).filter(Boolean);
    const rows: DataRow[] = parsed.data.map((r) => {
      const clean: DataRow = {};
      for (const col of columns) {
        const val = r[col];
        if (val === undefined || val === null || val === '') {
          clean[col] = null;
        } else if (typeof val === 'number' && Number.isFinite(val)) {
          clean[col] = val;
        } else if (typeof val === 'boolean') {
          clean[col] = val ? 1 : 0;
        } else {
          const str = String(val).trim();
          clean[col] = str === '' ? null : str;
        }
      }
      return clean;
    });
    return { rows, columns };
  }

  if (ext === '.xlsx' || ext === '.xls') {
    const wb = XLSX.readFile(filePath, { cellDates: true });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('Uploaded Excel workbook contains no worksheets.');
    }
    const sheet = wb.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null, raw: true });
    if (jsonRows.length === 0) {
      throw new Error('Uploaded Excel worksheet contains no data rows.');
    }
    const columns = Object.keys(jsonRows[0]).map((c) => c.trim()).filter(Boolean);
    const rows: DataRow[] = jsonRows.map((r) => {
      const clean: DataRow = {};
      for (const col of columns) {
        const val = r[col];
        if (val instanceof Date && !Number.isNaN(val.getTime())) {
          clean[col] = val.toISOString().slice(0, 10);
        } else if (val === undefined || val === null || val === '') {
          clean[col] = null;
        } else if (typeof val === 'number' && Number.isFinite(val)) {
          clean[col] = val;
        } else if (typeof val === 'boolean') {
          clean[col] = val ? 1 : 0;
        } else {
          const str = String(val).trim();
          clean[col] = str === '' ? null : str;
        }
      }
      return clean;
    });
    return { rows, columns };
  }

  throw new Error(`Unsupported file format "${ext}". Please upload a CSV or Excel (.xlsx/.xls) file.`);
}

export function writeRowsToCsv(filePath: string, columns: string[], rows: DataRow[]): void {
  const csv = Papa.unparse({ fields: columns, data: rows.map((r) => columns.map((c) => r[c] ?? '')) });
  fs.writeFileSync(filePath, csv, 'utf-8');
}

export function parseDateToIso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (!s) return null;

  // Excel serial date number guard
  if (/^\d{5}$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) {
      const utcDays = n - 25569;
      const d = new Date(utcDays * 86400 * 1000);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
  }

  // ISO yyyy-mm-dd
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s.slice(0, 10) + 'T00:00:00Z');
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }

  // dd/mm/yyyy or mm/dd/yyyy
  const slashMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const y = Number(slashMatch[3]);
    let m = a;
    let dNum = b;
    if (a > 12 && b <= 12) {
      dNum = a;
      m = b;
    }
    const d = new Date(Date.UTC(y, m - 1, dNum));
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }

  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

export function toNumeric(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const cleaned = String(value).replace(/[,$₹€£\s]/g, '').replace(/%$/, '');
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function suggestRole(name: string, dtype: ColumnProfile['dtype']): ColumnProfile['suggestedRole'] {
  const n = name.toLowerCase();
  if (dtype === 'date' || /^(week|date|ds|time|period|day|month)/.test(n)) return 'date';
  if (/(region|geo|state|market|country|city|zone|dma|location)/.test(n)) return 'region';
  if (/(population|pop\b|households)/.test(n)) return 'population';
  if (/(channel|media_channel|platform|source)$/.test(n) && dtype === 'string') return 'channel_name';
  if (/^(spend|cost|media_spend)$/.test(n) && dtype === 'number') return 'spend_value';
  if (dtype === 'number' && /(sales|revenue|gmv|kpi|orders|conversions|income|turnover)/.test(n) && !/(spend|cost|ad|marketing)/.test(n)) return 'kpi';
  if (dtype === 'number' && /(spend|cost|budget|ad_|_ad|youtube|tv|radio|print|search|google|meta|facebook|instagram|tiktok|social|display|video|digital|ooh|outdoor|email|affiliate|influencer|sem|paid|brand|podcast|linkedin|bing|snapchat)/.test(n)) return 'media_spend';
  if (dtype === 'number' && /(impression|click|reach|grp|trp|view)/.test(n)) return 'media_exposure';
  if (dtype === 'number' && /(price|promo|promotion|discount|holiday|event|temp|weather|season|cpi|unemployment|competitor)/.test(n)) return 'control';
  if (dtype === 'number') return 'control';
  return 'ignore';
}

export function profileDataset(columns: string[], rows: DataRow[]): {
  profiles: ColumnProfile[];
  dateMin: string | null;
  dateMax: string | null;
  regions: string[];
  suggestedMapping: DatasetMapping;
} {
  const total = rows.length || 1;
  const profiles: ColumnProfile[] = columns.map((name) => {
    let missingCount = 0;
    let numCount = 0;
    let dateCount = 0;
    let negativeCount = 0;
    let minVal = Infinity;
    let maxVal = -Infinity;
    const unique = new Set<string>();
    const samples: Array<string | number | null> = [];

    for (const row of rows) {
      const v = row[name];
      if (v === null || v === undefined || v === '') {
        missingCount++;
        continue;
      }
      if (samples.length < 5) samples.push(v);
      unique.add(String(v));

      const num = toNumeric(v);
      if (num !== null) {
        numCount++;
        if (num < 0) negativeCount++;
        if (num < minVal) minVal = num;
        if (num > maxVal) maxVal = num;
      } else {
        const dt = parseDateToIso(v);
        if (dt !== null && /\d{4}|\d{1,2}[/-]\d{1,2}/.test(String(v))) {
          dateCount++;
        }
      }
    }

    const nonMissing = rows.length - missingCount;
    let dtype: ColumnProfile['dtype'] = 'string';
    if (nonMissing > 0 && dateCount / nonMissing >= 0.8) {
      dtype = 'date';
    } else if (nonMissing > 0 && numCount / nonMissing >= 0.85) {
      dtype = 'number';
    }

    const profile: ColumnProfile = {
      name,
      dtype,
      missingCount,
      missingPct: Number(((missingCount / total) * 100).toFixed(2)),
      uniqueCount: unique.size,
      sampleValues: samples,
      suggestedRole: suggestRole(name, dtype),
    };
    if (dtype === 'number' && Number.isFinite(minVal) && Number.isFinite(maxVal)) {
      profile.min = Number(minVal.toFixed(4));
      profile.max = Number(maxVal.toFixed(4));
      profile.negativeCount = negativeCount;
    }
    return profile;
  });

  // Build initial mapping suggestion
  const dateCol = profiles.find((p) => p.suggestedRole === 'date')?.name ?? columns[0] ?? '';
  const kpiCol = profiles.find((p) => p.suggestedRole === 'kpi')?.name
    ?? profiles.find((p) => p.dtype === 'number' && p.suggestedRole !== 'media_spend')?.name
    ?? '';
  const regionCol = profiles.find((p) => p.suggestedRole === 'region')?.name ?? null;
  const populationCol = profiles.find((p) => p.suggestedRole === 'population')?.name ?? null;
  const channelNameCol = profiles.find((p) => p.suggestedRole === 'channel_name')?.name ?? null;
  const spendValueCol = profiles.find((p) => p.suggestedRole === 'spend_value')?.name ?? null;

  const isLong = Boolean(channelNameCol && spendValueCol);
  const mediaCols = isLong
    ? []
    : profiles.filter((p) => (p.suggestedRole === 'media_spend' || p.suggestedRole === 'media_exposure') && p.name !== kpiCol).map((p) => p.name);
  const controlCols = profiles
    .filter((p) => p.dtype === 'number' && p.name !== kpiCol && p.name !== populationCol && p.name !== spendValueCol && !mediaCols.includes(p.name) && p.suggestedRole === 'control')
    .map((p) => p.name);

  let dateMin: string | null = null;
  let dateMax: string | null = null;
  if (dateCol) {
    const dates = rows.map((r) => parseDateToIso(r[dateCol])).filter((d): d is string => Boolean(d)).sort();
    if (dates.length > 0) {
      dateMin = dates[0];
      dateMax = dates[dates.length - 1];
    }
  }

  let regions: string[] = [];
  if (regionCol) {
    const set = new Set<string>();
    for (const r of rows) {
      const val = r[regionCol];
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        set.add(String(val).trim());
      }
    }
    regions = Array.from(set).sort();
  }

  return {
    profiles,
    dateMin,
    dateMax,
    regions,
    suggestedMapping: {
      format: isLong ? 'long' : 'wide',
      dateColumn: dateCol,
      kpiColumn: kpiCol,
      regionColumn: regionCol,
      populationColumn: populationCol,
      mediaColumns: mediaCols,
      controlColumns: controlCols,
      channelNameColumn: channelNameCol,
      spendValueColumn: spendValueCol,
    },
  };
}

export function normalizeRowsWithMapping(
  rows: DataRow[],
  mapping: DatasetMapping
): {
  records: Array<{
    date: string;
    region: string;
    kpi: number;
    media: Record<string, number>;
    controls: Record<string, number>;
    population?: number;
  }>;
  mediaChannels: string[];
  regions: string[];
  invalidDateRows: number;
  missingKpiRows: number;
  negativeSpendCount: number;
  duplicateKeys: number;
} {
  let invalidDateRows = 0;
  let missingKpiRows = 0;
  let negativeSpendCount = 0;

  if (mapping.format === 'long' && mapping.channelNameColumn && mapping.spendValueColumn) {
    const bucket = new Map<string, {
      date: string;
      region: string;
      kpiValues: number[];
      media: Record<string, number>;
      controls: Record<string, number>;
      population?: number;
    }>();
    const channelSet = new Set<string>();
    const regionSet = new Set<string>();

    for (const r of rows) {
      const dt = parseDateToIso(r[mapping.dateColumn]);
      if (!dt) {
        invalidDateRows++;
        continue;
      }
      const kpi = toNumeric(r[mapping.kpiColumn]);
      if (kpi === null) {
        missingKpiRows++;
        continue;
      }
      const region = mapping.regionColumn ? String(r[mapping.regionColumn] ?? 'National').trim() || 'National' : 'National';
      const channel = String(r[mapping.channelNameColumn] ?? '').trim();
      const spend = toNumeric(r[mapping.spendValueColumn]) ?? 0;
      if (spend < 0) negativeSpendCount++;
      regionSet.add(region);

      const key = `${dt}||${region}`;
      let entry = bucket.get(key);
      if (!entry) {
        entry = { date: dt, region, kpiValues: [], media: {}, controls: {} };
        bucket.set(key, entry);
      }
      entry.kpiValues.push(kpi);
      if (channel) {
        channelSet.add(channel);
        entry.media[channel] = (entry.media[channel] ?? 0) + spend;
      }
      for (const c of mapping.controlColumns) {
        const cv = toNumeric(r[c]);
        if (cv !== null) entry.controls[c] = cv;
      }
      if (mapping.populationColumn) {
        const pop = toNumeric(r[mapping.populationColumn]);
        if (pop !== null) entry.population = pop;
      }
    }

    const mediaChannels = Array.from(channelSet).sort();
    const records = Array.from(bucket.values())
      .map((e) => {
        const media: Record<string, number> = {};
        for (const ch of mediaChannels) media[ch] = e.media[ch] ?? 0;
        const avgKpi = e.kpiValues.reduce((a, b) => a + b, 0) / e.kpiValues.length;
        return { date: e.date, region: e.region, kpi: avgKpi, media, controls: e.controls, population: e.population };
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.region.localeCompare(b.region));

    return {
      records,
      mediaChannels,
      regions: Array.from(regionSet).sort(),
      invalidDateRows,
      missingKpiRows,
      negativeSpendCount,
      duplicateKeys: 0,
    };
  }

  // Wide format
  const mediaChannels = mapping.mediaColumns.filter(Boolean);
  const regionSet = new Set<string>();
  const keyCounts = new Map<string, number>();
  const records: Array<{
    date: string;
    region: string;
    kpi: number;
    media: Record<string, number>;
    controls: Record<string, number>;
    population?: number;
  }> = [];

  for (const r of rows) {
    const dt = parseDateToIso(r[mapping.dateColumn]);
    if (!dt) {
      invalidDateRows++;
      continue;
    }
    const kpi = toNumeric(r[mapping.kpiColumn]);
    if (kpi === null) {
      missingKpiRows++;
      continue;
    }
    const region = mapping.regionColumn ? String(r[mapping.regionColumn] ?? 'National').trim() || 'National' : 'National';
    regionSet.add(region);

    const key = `${dt}||${region}`;
    keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);

    const media: Record<string, number> = {};
    for (const ch of mediaChannels) {
      const val = toNumeric(r[ch]);
      if (val !== null && val < 0) negativeSpendCount++;
      media[ch] = val ?? 0;
    }
    const controls: Record<string, number> = {};
    for (const c of mapping.controlColumns) {
      const val = toNumeric(r[c]);
      controls[c] = val ?? 0;
    }
    const population = mapping.populationColumn ? toNumeric(r[mapping.populationColumn]) ?? undefined : undefined;
    records.push({ date: dt, region, kpi, media, controls, population });
  }

  records.sort((a, b) => a.date.localeCompare(b.date) || a.region.localeCompare(b.region));
  let duplicateKeys = 0;
  for (const count of keyCounts.values()) {
    if (count > 1) duplicateKeys += count - 1;
  }

  return {
    records,
    mediaChannels,
    regions: Array.from(regionSet).sort(),
    invalidDateRows,
    missingKpiRows,
    negativeSpendCount,
    duplicateKeys,
  };
}

export function validateDataset(columns: string[], rows: DataRow[], mapping: DatasetMapping): ValidationReport {
  const issues: ValidationIssue[] = [];

  // Full duplicate row count
  const seenRows = new Set<string>();
  let duplicateRows = 0;
  for (const r of rows) {
    const key = JSON.stringify(r);
    if (seenRows.has(key)) duplicateRows++;
    else seenRows.add(key);
  }
  if (duplicateRows > 0) {
    issues.push({
      severity: 'warning',
      code: 'DUPLICATE_ROWS',
      title: `${duplicateRows} exact duplicate row(s) detected`,
      detail: 'Duplicate observations can bias elasticity estimates. Remove or verify duplicate rows before training.',
    });
  }

  if (!mapping.dateColumn || !columns.includes(mapping.dateColumn)) {
    issues.push({
      severity: 'error',
      code: 'MISSING_DATE_COLUMN',
      title: 'Date / week column is required',
      detail: 'Select a valid date column in the column mapping editor.',
    });
  }

  if (!mapping.kpiColumn || !columns.includes(mapping.kpiColumn)) {
    issues.push({
      severity: 'error',
      code: 'MISSING_KPI_COLUMN',
      title: 'Target KPI column is required',
      detail: 'Select a numeric sales, revenue, or conversion KPI column.',
    });
  }

  if (mapping.format === 'wide' && mapping.mediaColumns.length === 0) {
    issues.push({
      severity: 'error',
      code: 'NO_MEDIA_CHANNELS',
      title: 'No media channels mapped',
      detail: 'Map at least one marketing spend or exposure column to train a Marketing Mix Model.',
    });
  }

  if (mapping.format === 'long' && (!mapping.channelNameColumn || !mapping.spendValueColumn)) {
    issues.push({
      severity: 'error',
      code: 'INCOMPLETE_LONG_MAPPING',
      title: 'Long-format mapping incomplete',
      detail: 'Specify both the channel name column and spend value column.',
    });
  }

  const normalized = normalizeRowsWithMapping(rows, mapping);
  if (normalized.invalidDateRows > 0) {
    issues.push({
      severity: normalized.invalidDateRows > rows.length * 0.1 ? 'error' : 'warning',
      code: 'INVALID_DATES',
      title: `${normalized.invalidDateRows} row(s) contain unparseable dates`,
      detail: 'Standardize dates to YYYY-MM-DD for accurate weekly time-series alignment.',
      column: mapping.dateColumn,
    });
  }
  if (normalized.missingKpiRows > 0) {
    issues.push({
      severity: normalized.missingKpiRows > rows.length * 0.1 ? 'error' : 'warning',
      code: 'MISSING_KPI_VALUES',
      title: `${normalized.missingKpiRows} row(s) have missing or non-numeric KPI values`,
      detail: 'Rows missing KPI values are excluded from model fitting (no synthetic imputation is applied).',
      column: mapping.kpiColumn,
    });
  }
  if (normalized.negativeSpendCount > 0) {
    issues.push({
      severity: 'error',
      code: 'NEGATIVE_SPEND',
      title: `${normalized.negativeSpendCount} negative media spend value(s) detected`,
      detail: 'Marketing spend must be non-negative for adstock and Hill saturation transformations.',
    });
  }
  if (normalized.duplicateKeys > 0) {
    issues.push({
      severity: 'warning',
      code: 'DUPLICATE_DATE_REGION',
      title: `${normalized.duplicateKeys} duplicate date-region key(s) detected`,
      detail: 'National aggregation sums values per date; verify whether duplicates represent sub-campaigns or accidental copies.',
    });
  }

  // Check zero-variance media channels
  for (const ch of normalized.mediaChannels) {
    const vals = normalized.records.map((rec) => rec.media[ch] ?? 0);
    const nonZero = vals.filter((v) => v > 0).length;
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum === 0) {
      issues.push({
        severity: 'error',
        code: 'ZERO_SPEND_CHANNEL',
        title: `Channel "${ch}" has zero total spend`,
        detail: 'Remove zero-spend channels from modeling because their response curve cannot be identified.',
        column: ch,
      });
    } else if (nonZero < 4) {
      issues.push({
        severity: 'warning',
        code: 'SPARSE_CHANNEL',
        title: `Channel "${ch}" has very sparse activity (${nonZero} non-zero observations)`,
        detail: 'Sparse media spend produces wide uncertainty on saturation parameters.',
        column: ch,
      });
    }
  }

  // Weekly interval consistency
  const uniqueDates = Array.from(new Set(normalized.records.map((r) => r.date))).sort();
  let weeklyIntervalGaps = 0;
  for (let i = 1; i < uniqueDates.length; i++) {
    const prev = Date.parse(uniqueDates[i - 1] + 'T00:00:00Z');
    const curr = Date.parse(uniqueDates[i] + 'T00:00:00Z');
    const diffDays = Math.round((curr - prev) / 86400000);
    if (diffDays > 10 || diffDays < 5) {
      weeklyIntervalGaps++;
    }
  }
  if (weeklyIntervalGaps > 0) {
    issues.push({
      severity: 'warning',
      code: 'IRREGULAR_INTERVALS',
      title: `${weeklyIntervalGaps} non-weekly date gap(s) detected`,
      detail: 'Standard MMM expects regular 7-day weekly intervals. Irregular gaps may weaken adstock decay estimates.',
      column: mapping.dateColumn,
    });
  }

  // Historical coverage
  if (uniqueDates.length < 12) {
    issues.push({
      severity: 'error',
      code: 'INSUFFICIENT_HISTORY',
      title: `Only ${uniqueDates.length} time periods found (minimum 12 required)`,
      detail: 'Marketing Mix Modeling needs sufficient time periods to separate trend, seasonality, and media effects. At least 52 weeks is recommended.',
    });
  } else if (uniqueDates.length < 36) {
    issues.push({
      severity: 'warning',
      code: 'SHORT_HISTORY',
      title: `Short historical coverage (${uniqueDates.length} weeks)`,
      detail: 'Using 52–104+ weeks improves seasonal control and saturation curve estimation.',
    });
  } else {
    issues.push({
      severity: 'info',
      code: 'GOOD_HISTORY',
      title: `${uniqueDates.length} time periods available for modeling`,
      detail: 'Dataset meets recommended time-series coverage for MMM estimation.',
    });
  }

  // Missing region-weeks check
  let missingRegionWeeks = 0;
  if (normalized.regions.length > 1) {
    const present = new Set(normalized.records.map((r) => `${r.date}||${r.region}`));
    for (const d of uniqueDates) {
      for (const reg of normalized.regions) {
        if (!present.has(`${d}||${reg}`)) missingRegionWeeks++;
      }
    }
    if (missingRegionWeeks > 0) {
      issues.push({
        severity: 'warning',
        code: 'MISSING_REGION_WEEKS',
        title: `${missingRegionWeeks} missing region-week cell(s) detected`,
        detail: 'Unbalanced regional panels reduce precision in hierarchical geo-level pooling.',
      });
    }
  } else {
    issues.push({
      severity: 'info',
      code: 'NATIONAL_ONLY',
      title: 'Single/national time-series detected',
      detail: 'Hierarchical regional analysis requires at least 2 distinct regions mapped via the region column.',
    });
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const infos = issues.filter((i) => i.severity === 'info').length;

  const isValidForNational = errors === 0 && uniqueDates.length >= 12 && normalized.mediaChannels.length >= 1;
  const isValidForHierarchical = isValidForNational && normalized.regions.length >= 2;

  return {
    isValidForNational,
    isValidForHierarchical,
    rowCount: rows.length,
    uniqueWeeks: uniqueDates.length,
    duplicateRows,
    duplicateDateRegionKeys: normalized.duplicateKeys,
    dateRange: {
      min: uniqueDates[0] ?? null,
      max: uniqueDates[uniqueDates.length - 1] ?? null,
    },
    weeklyIntervalGaps,
    regions: normalized.regions,
    missingRegionWeeks,
    issues,
    summary: { errors, warnings, infos },
  };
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

export function analyzeDatasetUpdate(
  existingCols: string[],
  existingRows: DataRow[],
  incomingCols: string[],
  incomingRows: DataRow[],
  dateColumn: string,
  regionColumn?: string | null
): DatasetUpdateAnalysis {
  const missingColumns = existingCols.filter((c) => !incomingCols.includes(c));
  const extraColumns = incomingCols.filter((c) => !existingCols.includes(c));

  const rowKey = (r: DataRow) => {
    const dt = parseDateToIso(r[dateColumn]) ?? String(r[dateColumn] ?? '');
    const reg = regionColumn ? String(r[regionColumn] ?? 'National').trim() : 'National';
    return `${dt}||${reg}`;
  };

  const existingMap = new Map<string, DataRow>();
  for (const r of existingRows) existingMap.set(rowKey(r), r);

  let overlappingKeys = 0;
  let changedHistoricalKeys = 0;
  let newKeys = 0;
  const sampleChanges: DatasetUpdateAnalysis['sampleChanges'] = [];

  for (const r of incomingRows) {
    const k = rowKey(r);
    const old = existingMap.get(k);
    if (!old) {
      newKeys++;
    } else {
      overlappingKeys++;
      let rowChanged = false;
      for (const col of existingCols) {
        if (!incomingCols.includes(col)) continue;
        const ov = old[col];
        const nv = r[col];
        const same = ov === nv || (toNumeric(ov) !== null && toNumeric(nv) !== null && Math.abs((toNumeric(ov) as number) - (toNumeric(nv) as number)) < 1e-6);
        if (!same) {
          rowChanged = true;
          if (sampleChanges.length < 10) {
            sampleChanges.push({ key: k, column: col, oldValue: ov, newValue: nv });
          }
        }
      }
      if (rowChanged) changedHistoricalKeys++;
    }
  }

  const getDates = (rs: DataRow[]) => rs.map((r) => parseDateToIso(r[dateColumn])).filter((d): d is string => Boolean(d)).sort();
  const ed = getDates(existingRows);
  const id = getDates(incomingRows);

  return {
    compatible: missingColumns.length === 0,
    missingColumns,
    extraColumns,
    existingRows: existingRows.length,
    incomingRows: incomingRows.length,
    overlappingKeys,
    changedHistoricalKeys,
    newKeys,
    existingDateRange: { min: ed[0] ?? null, max: ed[ed.length - 1] ?? null },
    incomingDateRange: { min: id[0] ?? null, max: id[id.length - 1] ?? null },
    sampleChanges,
  };
}
