import type { AppSettings } from '../types';

export function formatCurrency(value: number | null | undefined, settings: Pick<AppSettings, 'currency' | 'numberFormat' | 'decimalPrecision'>): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const locale = settings.currency === 'INR' ? 'en-IN' : 'en-US';
  const abs = Math.abs(value);

  if (settings.numberFormat === 'compact') {
    if (abs >= 1e9) {
      return `${currencySymbol(settings.currency)}${(value / 1e9).toFixed(Math.min(2, settings.decimalPrecision))}B`;
    }
    if (abs >= 1e6) {
      return `${currencySymbol(settings.currency)}${(value / 1e6).toFixed(Math.min(2, settings.decimalPrecision))}M`;
    }
    if (abs >= 1e3) {
      return `${currencySymbol(settings.currency)}${(value / 1e3).toFixed(Math.min(1, settings.decimalPrecision))}K`;
    }
  }

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: settings.currency,
      minimumFractionDigits: abs >= 100 ? 0 : Math.min(2, settings.decimalPrecision),
      maximumFractionDigits: abs >= 100 ? 0 : settings.decimalPrecision,
    }).format(value);
  } catch {
    return `${settings.currency} ${value.toFixed(settings.decimalPrecision)}`;
  }
}

export function currencySymbol(currency: string): string {
  switch (currency) {
    case 'USD':
      return '$';
    case 'INR':
      return '₹';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'JPY':
      return '¥';
    case 'AUD':
      return 'A$';
    case 'CAD':
      return 'C$';
    default:
      return `${currency} `;
  }
}

export function formatNumber(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}%`;
}

export function formatRoi(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}x`;
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const PALETTES: Record<AppSettings['chartPalette'], string[]> = {
  indigo: ['#4f46e5', '#2563eb', '#0284c7', '#0d9488', '#6366f1', '#7c3aed', '#0891b2', '#334155'],
  ocean: ['#0369a1', '#0284c7', '#0891b2', '#0d9488', '#1d4ed8', '#1e40af', '#0e7490', '#475569'],
  contrast: ['#4338ca', '#dc2626', '#059669', '#d97706', '#2563eb', '#9333ea', '#0f766e', '#475569'],
};

export function getChannelColor(channel: string, index: number, settings: Pick<AppSettings, 'chartPalette' | 'channelColors'>): string {
  if (settings.channelColors?.[channel]) return settings.channelColors[channel];
  const palette = PALETTES[settings.chartPalette] ?? PALETTES.indigo;
  return palette[index % palette.length];
}

export function cleanLabel(raw: string): string {
  return raw
    .replace(/_/g, ' ')
    .replace(/\b(spend|inr|usd|eur|gbp|cost)\b/gi, (m) => m.toUpperCase() === m ? m : m)
    .replace(/\s+/g, ' ')
    .trim();
}
