import type { DataRow, DatasetMapping } from './dataService.ts';
import { toNumeric } from './dataService.ts';

export interface DatasetInputBundle {
  id: string;
  name: string;
  rows: DataRow[];
  mapping: DatasetMapping;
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

export interface CombinedObservation {
  date: string; // canonical YYYY-MM-DD
  region: string;
  kpi: number;
  media: Record<string, number>;
  controls: Record<string, number>;
  population?: number;
}

export interface CombinedDatasetResult {
  records: CombinedObservation[];
  mediaChannels: string[];
  controlColumns: string[];
  regions: string[];
  filesUsed: CombinedFileSummary[];
  cadence: 'weekly' | 'monthly' | 'irregular';
  uniquePeriodsCount: number;
  uniquePeriods: string[];
  requiredPeriods: number;
  isUnlockedForSaturation: boolean;
  lockReason: string | null;
  dateRange: { min: string | null; max: string | null };
  totalRawRows: number;
  duplicatesRemoved: number;
  invalidDateRows: number;
  missingKpiRows: number;
  dateFormatNotes: string[];
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Infers day-first vs month-first consistently across an ENTIRE column of date strings
 * so ambiguous dates like "01/02/2025" never flip between Jan 2 and Feb 1 row-by-row.
 */
export function inferColumnDateFormat(values: unknown[]): {
  order: 'DMY' | 'MDY' | 'YMD' | 'YM' | 'MIXED';
  label: string;
} {
  let ymdCount = 0;
  let ymCount = 0;
  let firstGt12 = 0;
  let secondGt12 = 0;
  let slashCount = 0;
  let dmyScore = 0;
  let mdyScore = 0;

  for (const raw of values) {
    if (raw === null || raw === undefined || raw === '') continue;
    const s = String(raw).trim();
    if (!s) continue;
    if (/^\d{4}[-/]\d{2}[-/]\d{2}/.test(s)) {
      ymdCount++;
      continue;
    }
    if (/^\d{4}[-/]\d{2}$/.test(s)) {
      ymCount++;
      continue;
    }
    const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (m) {
      slashCount++;
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (a > 12 && b <= 12) {
        firstGt12++;
        dmyScore += 10;
      } else if (b > 12 && a <= 12) {
        secondGt12++;
        mdyScore += 10;
      }
    }
  }

  if (slashCount > 0) {
    if (firstGt12 > 0 && secondGt12 === 0) return { order: 'DMY', label: 'DD/MM/YYYY (column-inferred)' };
    if (secondGt12 > 0 && firstGt12 === 0) return { order: 'MDY', label: 'MM/DD/YYYY (column-inferred)' };
    if (dmyScore > mdyScore) return { order: 'DMY', label: 'DD/MM/YYYY (majority)' };
    if (mdyScore > dmyScore) return { order: 'MDY', label: 'MM/DD/YYYY (majority)' };
    // Default ambiguous slash dates to DMY (matches INR/international reporting convention)
    return { order: 'DMY', label: 'DD/MM/YYYY (ambiguous default)' };
  }
  if (ymCount > 0 && ymdCount === 0) return { order: 'YM', label: 'YYYY-MM (monthly)' };
  if (ymdCount > 0) return { order: 'YMD', label: 'YYYY-MM-DD (ISO)' };
  return { order: 'MIXED', label: 'Auto-detected' };
}

export function parseDateConsistent(value: unknown, order: 'DMY' | 'MDY' | 'YMD' | 'YM' | 'MIXED'): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (!s) return null;

  // Excel serial date
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Math.floor(Number(s));
    if (n > 20000 && n < 80000) {
      const d = new Date((n - 25569) * 86400 * 1000);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD (with optional timestamp)
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const y = Number(iso[1]);
    const mo = Number(iso[2]);
    const da = Number(iso[3]);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      const d = new Date(Date.UTC(y, mo - 1, da));
      return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }
    return null;
  }

  // YYYY-MM
  const ym = s.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ym) {
    const y = Number(ym[1]);
    const mo = Number(ym[2]);
    if (mo >= 1 && mo <= 12) {
      return `${y}-${String(mo).padStart(2, '0')}-01`;
    }
  }

  // DD-MMM-YYYY or DD MMM YYYY
  const dmmmy = s.match(/^(\d{1,2})[\s/-]+([A-Za-z]+)[\s/-]+(\d{4})$/);
  if (dmmmy) {
    const da = Number(dmmmy[1]);
    const mo = MONTH_NAMES[dmmmy[2].toLowerCase()];
    const y = Number(dmmmy[3]);
    if (mo && da >= 1 && da <= 31) {
      const d = new Date(Date.UTC(y, mo - 1, da));
      return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }
  }

  // MMM YYYY or MMM-YYYY
  const my = s.match(/^([A-Za-z]+)[\s/-]+(\d{4})$/);
  if (my) {
    const mo = MONTH_NAMES[my[1].toLowerCase()];
    const y = Number(my[2]);
    if (mo) return `${y}-${String(mo).padStart(2, '0')}-01`;
  }

  // DD/MM/YYYY or MM/DD/YYYY (column-order enforced!)
  const slash = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const y = Number(slash[3]);
    let mo: number;
    let da: number;
    if (a > 12 && b <= 12) {
      da = a;
      mo = b;
    } else if (b > 12 && a <= 12) {
      mo = a;
      da = b;
    } else if (order === 'MDY') {
      mo = a;
      da = b;
    } else {
      da = a;
      mo = b;
    }
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      const d = new Date(Date.UTC(y, mo - 1, da));
      return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }
    return null;
  }

  // DD/MM/YY
  const slashShort = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/);
  if (slashShort) {
    const a = Number(slashShort[1]);
    const b = Number(slashShort[2]);
    const y = 2000 + Number(slashShort[3]);
    const da = order === 'MDY' && a <= 12 ? b : a;
    const mo = order === 'MDY' && a <= 12 ? a : b;
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      const d = new Date(Date.UTC(y, mo - 1, da));
      return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }
  }

  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

export function detectCadence(sortedDates: string[]): {
  cadence: 'weekly' | 'monthly' | 'irregular';
  requiredPeriods: number;
  medianGapDays: number;
} {
  if (sortedDates.length < 2) {
    return { cadence: 'weekly', requiredPeriods: 52, medianGapDays: 7 };
  }
  const gaps: number[] = [];
  for (let i = 1; i < sortedDates.length; i++) {
    const d1 = Date.parse(sortedDates[i - 1] + 'T00:00:00Z');
    const d2 = Date.parse(sortedDates[i] + 'T00:00:00Z');
    const diff = Math.round((d2 - d1) / 86400000);
    if (diff > 0) gaps.push(diff);
  }
  if (gaps.length === 0) return { cadence: 'weekly', requiredPeriods: 52, medianGapDays: 7 };
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  if (median >= 25 && median <= 35) {
    return { cadence: 'monthly', requiredPeriods: 12, medianGapDays: median };
  }
  if (median >= 5 && median <= 10) {
    return { cadence: 'weekly', requiredPeriods: 52, medianGapDays: median };
  }
  return { cadence: median >= 20 ? 'monthly' : 'weekly', requiredPeriods: median >= 20 ? 12 : 52, medianGapDays: median };
}

/**
 * Combines ALL datasets in a project into a single canonical time-series panel.
 * Removes ONLY true duplicates: identical (date, region, channel) observations.
 * Counts UNIQUE time periods (never rows or files).
 */
export function combineProjectDatasets(datasets: DatasetInputBundle[]): CombinedDatasetResult {
  const mediaSet = new Set<string>();
  const controlSet = new Set<string>();
  const regionSet = new Set<string>();
  const filesUsed: CombinedFileSummary[] = [];
  const dateFormatNotes: string[] = [];

  // Deduplication keyed strictly by (date, region, channel) for media spend,
  // and (date, region) for KPI/controls/population.
  const seenChannelKeys = new Set<string>();
  const seenKpiKeys = new Set<string>();
  const panelMap = new Map<string, CombinedObservation>();

  let totalRawRows = 0;
  let duplicatesRemoved = 0;
  let invalidDateRows = 0;
  let missingKpiRows = 0;

  for (const ds of datasets) {
    const { mapping, rows } = ds;
    totalRawRows += rows.length;

    const dateValues = rows.map((r) => r[mapping.dateColumn]);
    const inferred = inferColumnDateFormat(dateValues);
    dateFormatNotes.push(`${ds.name}: ${inferred.label}`);

    const dsDates = new Set<string>();
    let accepted = 0;

    for (const row of rows) {
      const isoDate = parseDateConsistent(row[mapping.dateColumn], inferred.order);
      if (!isoDate) {
        invalidDateRows++;
        continue;
      }
      const kpi = toNumeric(row[mapping.kpiColumn]);
      if (kpi === null) {
        missingKpiRows++;
        continue;
      }
      const region = mapping.regionColumn
        ? String(row[mapping.regionColumn] ?? 'National').trim() || 'National'
        : 'National';
      const panelKey = `${isoDate}||${region}`;
      regionSet.add(region);
      dsDates.add(isoDate);
      accepted++;

      let obs = panelMap.get(panelKey);
      if (!obs) {
        obs = { date: isoDate, region, kpi, media: {}, controls: {} };
        panelMap.set(panelKey, obs);
      }

      if (mapping.format === 'long' && mapping.channelNameColumn && mapping.spendValueColumn) {
        const channel = String(row[mapping.channelNameColumn] ?? '').trim();
        const spend = Math.max(0, toNumeric(row[mapping.spendValueColumn]) ?? 0);
        if (channel) {
          mediaSet.add(channel);
          const chKey = `${isoDate}||${region}||${channel.toLowerCase()}`;
          if (seenChannelKeys.has(chKey)) {
            duplicatesRemoved++;
            continue;
          }
          seenChannelKeys.add(chKey);
          obs.media[channel] = spend;
        }
        // Only record KPI once per (date, region)
        if (!seenKpiKeys.has(panelKey)) {
          seenKpiKeys.add(panelKey);
          obs.kpi = kpi;
        }
      } else {
        // Wide format: check each channel independently so only true (date, region, channel) duplicates are dropped
        let anyNewChannel = false;
        let allChannelsDuplicate = mapping.mediaColumns.length > 0;
        for (const ch of mapping.mediaColumns) {
          if (!ch) continue;
          mediaSet.add(ch);
          const chKey = `${isoDate}||${region}||${ch.toLowerCase()}`;
          if (seenChannelKeys.has(chKey)) {
            continue;
          }
          anyNewChannel = true;
          allChannelsDuplicate = false;
          seenChannelKeys.add(chKey);
          obs.media[ch] = Math.max(0, toNumeric(row[ch]) ?? 0);
        }
        if (allChannelsDuplicate && seenKpiKeys.has(panelKey)) {
          duplicatesRemoved++;
          continue;
        }
        if (!seenKpiKeys.has(panelKey) || anyNewChannel) {
          if (!seenKpiKeys.has(panelKey)) {
            seenKpiKeys.add(panelKey);
            obs.kpi = kpi;
          }
        }
      }

      for (const c of mapping.controlColumns) {
        controlSet.add(c);
        const cv = toNumeric(row[c]);
        if (cv !== null && obs.controls[c] === undefined) obs.controls[c] = cv;
      }
      if (mapping.populationColumn) {
        const pop = toNumeric(row[mapping.populationColumn]);
        if (pop !== null && obs.population === undefined) obs.population = pop;
      }
    }

    const sortedDsDates = Array.from(dsDates).sort();
    filesUsed.push({
      id: ds.id,
      name: ds.name,
      rawRows: rows.length,
      acceptedRows: accepted,
      dateMin: sortedDsDates[0] ?? null,
      dateMax: sortedDsDates[sortedDsDates.length - 1] ?? null,
      uniquePeriods: sortedDsDates.length,
      dateFormatDetected: inferred.label,
    });
  }

  const mediaChannels = Array.from(mediaSet).sort();
  const controlColumns = Array.from(controlSet).sort();
  const records = Array.from(panelMap.values())
    .map((obs) => {
      const normalizedMedia: Record<string, number> = {};
      for (const ch of mediaChannels) normalizedMedia[ch] = obs.media[ch] ?? 0;
      const normalizedControls: Record<string, number> = {};
      for (const c of controlColumns) normalizedControls[c] = obs.controls[c] ?? 0;
      return { ...obs, media: normalizedMedia, controls: normalizedControls };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.region.localeCompare(b.region));

  const uniquePeriods = Array.from(new Set(records.map((r) => r.date))).sort();
  const { cadence, requiredPeriods } = detectCadence(uniquePeriods);
  const uniquePeriodsCount = uniquePeriods.length;

  const isUnlockedForSaturation =
    (cadence === 'monthly' && uniquePeriodsCount >= 12) ||
    (cadence !== 'monthly' && uniquePeriodsCount >= 52);

  let lockReason: string | null = null;
  if (!isUnlockedForSaturation) {
    const unit = cadence === 'monthly' ? 'months' : 'weeks';
    const remaining = requiredPeriods - uniquePeriodsCount;
    lockReason = `Saturation analysis requires at least ${requiredPeriods} unique ${unit} across your combined project datasets. After combining ${filesUsed.length} file(s) and removing ${duplicatesRemoved} true duplicate(s), only ${uniquePeriodsCount} unique ${unit} are available (${remaining} more ${unit} needed).`;
  }

  return {
    records,
    mediaChannels,
    controlColumns,
    regions: Array.from(regionSet).sort(),
    filesUsed,
    cadence,
    uniquePeriodsCount,
    uniquePeriods,
    requiredPeriods,
    isUnlockedForSaturation,
    lockReason,
    dateRange: {
      min: uniquePeriods[0] ?? null,
      max: uniquePeriods[uniquePeriods.length - 1] ?? null,
    },
    totalRawRows,
    duplicatesRemoved,
    invalidDateRows,
    missingKpiRows,
    dateFormatNotes,
  };
}
