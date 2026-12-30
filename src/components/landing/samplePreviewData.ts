// Isolated sample data strictly for the signed-out landing page previews.
// Never imported by workspace pages, never written to Firestore, never calls any API or AI.

export const SAMPLE_PROJECTS = [
  {
    id: 'sample-1',
    name: 'Consumer Brand Mix (Sample)',
    description: 'Weekly spend and revenue across 4 channels and 3 regions.',
    dataset: 'brand_weekly_2025.csv',
    updated: '2h ago',
    model: 'Model trained · R² 88.4%',
    favorite: true,
  },
  {
    id: 'sample-2',
    name: 'Festive Campaign Review',
    description: 'Combined H1 and H2 media spreadsheets for saturation check.',
    dataset: 'festive_combined_v2.xlsx',
    updated: 'Yesterday',
    model: 'Model trained · R² 84.9%',
    favorite: false,
  },
  {
    id: 'sample-3',
    name: 'Regional Launch Draft',
    description: 'Testing channel caps before locking quarterly spend.',
    dataset: 'No dataset uploaded',
    updated: '3d ago',
    model: 'No trained model',
    favorite: false,
  },
];

export const SAMPLE_UPLOAD_ROWS = [
  { date: '2025-01-06', region: 'North', search: '₹2,40,000', video: '₹1,80,000', social: '₹95,000', sales: '₹18,40,000' },
  { date: '2025-01-06', region: 'South', search: '₹1,90,000', video: '₹1,25,000', social: '₹80,000', sales: '₹14,20,000' },
  { date: '2025-01-13', region: 'North', search: '₹2,60,000', video: '₹1,95,000', social: '₹1,10,000', sales: '₹19,65,000' },
  { date: '2025-01-13', region: 'West', search: '₹2,15,000', video: '₹1,60,000', social: '₹88,000', sales: '₹16,10,000' },
];

export const SAMPLE_FIT_SERIES = [
  { week: 'W1', actual: 14.2, predicted: 14.6 },
  { week: 'W5', actual: 15.8, predicted: 15.5 },
  { week: 'W9', actual: 16.4, predicted: 16.9 },
  { week: 'W13', actual: 18.1, predicted: 17.7 },
  { week: 'W17', actual: 17.2, predicted: 17.4 },
  { week: 'W21', actual: 19.4, predicted: 19.0 },
  { week: 'W25', actual: 20.6, predicted: 20.2 },
  { week: 'W29', actual: 18.9, predicted: 19.3 },
  { week: 'W33', actual: 21.5, predicted: 21.1 },
  { week: 'W37', actual: 22.8, predicted: 22.4 },
  { week: 'W41', actual: 20.3, predicted: 20.8 },
  { week: 'W45', actual: 24.1, predicted: 23.6 },
  { week: 'W49', actual: 25.0, predicted: 24.7 },
  { week: 'W52', actual: 23.4, predicted: 23.8 },
];

export const SAMPLE_CHANNEL_CONTRIBUTION = [
  { channel: 'Search', contribution: 2.8, roas: 3.1, color: '#4f46e5' },
  { channel: 'Video', contribution: 2.2, roas: 2.4, color: '#2563eb' },
  { channel: 'Social', contribution: 1.5, roas: 1.9, color: '#0ea5e9' },
  { channel: 'Display', contribution: 0.7, roas: 1.1, color: '#64748b' },
];

// Deterministic Hill saturation curve points (in ₹ lakhs spend vs incremental sales)
function hill(x: number, beta: number, k: number, s: number): number {
  const xs = Math.pow(x, s);
  const ks = Math.pow(k, s);
  return beta * (xs / (ks + xs));
}

export const SAMPLE_SATURATION_CURVE = Array.from({ length: 18 }, (_, i) => {
  const spend = Number((i * 0.45).toFixed(2)); // 0 to 7.65 lakhs/week
  const fitted = Number(hill(spend, 10.5, 2.3, 1.45).toFixed(2));
  const ci = 0.45 + spend * 0.06;
  return {
    spend,
    fitted,
    band: [Number(Math.max(0, fitted - ci).toFixed(2)), Number((fitted + ci).toFixed(2))],
    bandLow: Number(Math.max(0, fitted - ci).toFixed(2)),
    bandSpan: Number((ci * 2).toFixed(2)),
  };
});

export const SAMPLE_SATURATION_POINTS = [
  { spend: 0.9, sales: 2.3 },
  { spend: 1.35, sales: 3.6 },
  { spend: 1.8, sales: 4.1 },
  { spend: 2.15, sales: 5.2 },
  { spend: 2.6, sales: 5.8 },
  { spend: 3.25, sales: 6.4 },
  { spend: 3.9, sales: 7.4 },
  { spend: 4.6, sales: 7.9 },
  { spend: 5.5, sales: 8.1 },
];

export const SAMPLE_BUDGET_CHANNELS = [
  { channel: 'Search', baseline: 28, optimized: 34, saturationSpend: 40, color: '#4f46e5', status: 'Below saturation' as const },
  { channel: 'Video', baseline: 22, optimized: 24, saturationSpend: 25, color: '#2563eb', status: 'Near saturation' as const },
  { channel: 'Social', baseline: 18, optimized: 16, saturationSpend: 16, color: '#0ea5e9', status: 'Near saturation' as const },
  { channel: 'Display', baseline: 12, optimized: 6, saturationSpend: 7, color: '#64748b', status: 'Above saturation' as const },
];

export const SAMPLE_SAVED_SCENARIOS = [
  {
    id: 'sc-1',
    name: 'Q4 Balanced Plan',
    type: 'Optimized Budget',
    budget: '₹80.0L · 12 weeks',
    updated: '2h ago',
    stale: false,
  },
  {
    id: 'sc-2',
    name: 'Video Cap Test',
    type: 'Manual Budget',
    budget: '₹80.0L · 12 weeks',
    updated: '1d ago',
    stale: false,
  },
  {
    id: 'sc-3',
    name: 'Early H1 Draft',
    type: 'Optimized Budget',
    budget: '₹65.0L · 10 weeks',
    updated: '2w ago',
    stale: true,
  },
];
