import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { REPORTS_DIR, getSettings } from './db.ts';
import type { ModelResults } from './mmmEngine.ts';
import type { OptimizationOutput } from './optimizer.ts';

function formatMoney(val: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: Math.abs(val) >= 1000 ? 0 : 2,
    }).format(val);
  } catch {
    return `${currency} ${val.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
}

function drawHorizontalBarChart(
  doc: PDFKit.PDFDocument,
  title: string,
  items: Array<{ label: string; value: number; color: string; valueText: string }>,
  x: number,
  y: number,
  width: number
): number {
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0F172A').text(title, x, y);
  let curY = y + 20;
  const maxVal = Math.max(1e-9, ...items.map((i) => Math.abs(i.value)));
  const labelWidth = 120;
  const valueWidth = 85;
  const barMaxWidth = Math.max(80, width - labelWidth - valueWidth - 16);

  for (const item of items) {
    if (curY > doc.page.height - 70) {
      doc.addPage();
      curY = 50;
    }
    doc.font('Helvetica').fontSize(9).fillColor('#334155').text(item.label, x, curY + 3, { width: labelWidth, ellipsis: true });
    const barW = Math.max(2, (Math.abs(item.value) / maxVal) * barMaxWidth);
    doc.rect(x + labelWidth + 6, curY + 2, barMaxWidth, 12).fill('#F1F5F9');
    doc.rect(x + labelWidth + 6, curY + 2, barW, 12).fill(item.color);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0F172A').text(item.valueText, x + labelWidth + barMaxWidth + 12, curY + 3, {
      width: valueWidth,
      align: 'right',
    });
    curY += 20;
  }
  return curY + 8;
}

function drawGroupedBarChart(
  doc: PDFKit.PDFDocument,
  title: string,
  items: Array<{ label: string; a: number; b: number; aText: string; bText: string }>,
  legendA: string,
  legendB: string,
  x: number,
  y: number,
  width: number
): number {
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0F172A').text(title, x, y);
  doc.rect(x + width - 190, y + 2, 8, 8).fill('#94A3B8');
  doc.font('Helvetica').fontSize(8).fillColor('#475569').text(legendA, x + width - 178, y + 1);
  doc.rect(x + width - 98, y + 2, 8, 8).fill('#4338CA');
  doc.font('Helvetica').fontSize(8).fillColor('#475569').text(legendB, x + width - 86, y + 1);

  let curY = y + 22;
  const maxVal = Math.max(1e-9, ...items.flatMap((i) => [Math.abs(i.a), Math.abs(i.b)]));
  const labelWidth = 115;
  const valueWidth = 95;
  const barMaxWidth = Math.max(80, width - labelWidth - valueWidth - 16);

  for (const item of items) {
    if (curY > doc.page.height - 80) {
      doc.addPage();
      curY = 50;
    }
    doc.font('Helvetica').fontSize(9).fillColor('#334155').text(item.label, x, curY + 5, { width: labelWidth, ellipsis: true });
    const wA = Math.max(2, (Math.abs(item.a) / maxVal) * barMaxWidth);
    const wB = Math.max(2, (Math.abs(item.b) / maxVal) * barMaxWidth);
    doc.rect(x + labelWidth + 6, curY, barMaxWidth, 8).fill('#F1F5F9');
    doc.rect(x + labelWidth + 6, curY, wA, 8).fill('#94A3B8');
    doc.rect(x + labelWidth + 6, curY + 10, barMaxWidth, 8).fill('#F1F5F9');
    doc.rect(x + labelWidth + 6, curY + 10, wB, 8).fill('#4338CA');
    doc.font('Helvetica').fontSize(7.5).fillColor('#475569').text(`${item.aText} / ${item.bText}`, x + labelWidth + barMaxWidth + 12, curY + 4, {
      width: valueWidth,
      align: 'right',
    });
    curY += 26;
  }
  return curY + 8;
}

export async function generatePerformancePdf(params: {
  reportId: string;
  projectName: string;
  datasetName: string;
  modelName: string;
  results: ModelResults;
  currency?: string;
}): Promise<{ filePath: string; title: string }> {
  const settings = getSettings();
  const cur = params.currency || settings.currency;
  const title = `Marketing Performance Report — ${params.projectName}`;
  const filePath = path.join(REPORTS_DIR, `${params.reportId}.pdf`);

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4', bufferPages: true });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    const pageW = doc.page.width - 96;

    // Header band
    doc.rect(0, 0, doc.page.width, 84).fill('#1E1B4B');
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#FFFFFF').text('SalesLift', 48, 24);
    doc.font('Helvetica').fontSize(10).fillColor('#C7D2FE').text('Marketing Mix Modeling · Performance Report', 48, 50);
    doc.font('Helvetica').fontSize(8.5).fillColor('#E0E7FF').text(`Generated ${new Date().toISOString().slice(0, 10)}`, 48, 32, {
      width: pageW,
      align: 'right',
    });

    let y = 108;
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#0F172A').text(params.projectName, 48, y);
    y += 18;
    doc.font('Helvetica').fontSize(9.5).fillColor('#475569').text(
      `Dataset: ${params.datasetName}  ·  Model: ${params.modelName}  ·  Coverage: ${params.results.dateRange.min} to ${params.results.dateRange.max} (${params.results.weeksCount} weeks)`,
      48,
      y
    );
    y += 14;
    doc.font('Helvetica').fontSize(8.5).fillColor('#64748B').text(`Engine: ${params.results.engineLabel}`, 48, y);
    y += 22;

    // KPI Summary Strip
    const m = params.results.metrics;
    const kpis = [
      { label: 'Model R²', value: `${(m.rSquared * 100).toFixed(1)}%` },
      { label: 'MAPE', value: `${m.mape.toFixed(2)}%` },
      { label: 'Total Media Spend', value: formatMoney(m.totalMediaSpend, cur) },
      { label: 'Blended ROI', value: `${m.blendedRoi.toFixed(2)}x` },
    ];
    const boxW = (pageW - 24) / 4;
    kpis.forEach((k, idx) => {
      const bx = 48 + idx * (boxW + 8);
      doc.rect(bx, y, boxW, 48).lineWidth(0.75).strokeColor('#CBD5E1').fillAndStroke('#F8FAFC', '#CBD5E1');
      doc.font('Helvetica').fontSize(8).fillColor('#64748B').text(k.label, bx + 10, y + 10);
      doc.font('Helvetica-Bold').fontSize(13).fillColor('#0F172A').text(k.value, bx + 10, y + 24);
    });
    y += 66;

    // Fit Diagnostics
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0F172A').text('Model Fit & Attribution Summary', 48, y);
    y += 16;
    doc.font('Helvetica').fontSize(9).fillColor('#334155').text(
      `Actual KPI Total: ${formatMoney(m.totalActualKpi, cur)}   |   Predicted KPI Total: ${formatMoney(m.totalPredictedKpi, cur)}   |   RMSE: ${formatMoney(m.rmse, cur)}   |   Durbin-Watson: ${m.durbinWatson.toFixed(3)}`,
      48,
      y
    );
    y += 14;
    doc.text(
      `Baseline Contribution: ${formatMoney(m.totalBaselineContribution, cur)} (${params.results.baseline.sharePct.toFixed(1)}%)   |   Media Contribution: ${formatMoney(m.totalMediaContribution, cur)} (${m.mediaSharePct.toFixed(1)}%)`,
      48,
      y
    );
    y += 24;

    // Charts
    y = drawHorizontalBarChart(
      doc,
      'Channel Incremental KPI Contribution',
      params.results.channels.map((c) => ({
        label: c.channel,
        value: c.contribution,
        color: '#4338CA',
        valueText: formatMoney(c.contribution, cur),
      })),
      48,
      y,
      pageW
    );
    y += 6;
    y = drawHorizontalBarChart(
      doc,
      'Channel ROI Comparison',
      params.results.channels.map((c) => ({
        label: c.channel,
        value: c.roi,
        color: '#2563EB',
        valueText: `${c.roi.toFixed(2)}x`,
      })),
      48,
      y,
      pageW
    );

    // Channel Table
    if (y > doc.page.height - 170) {
      doc.addPage();
      y = 50;
    }
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0F172A').text('Channel Performance & Saturation Table', 48, y);
    y += 18;
    const cols = [
      { label: 'Channel', w: 110, align: 'left' as const },
      { label: 'Spend', w: 78, align: 'right' as const },
      { label: 'Contribution', w: 78, align: 'right' as const },
      { label: 'ROI', w: 46, align: 'right' as const },
      { label: 'mROI', w: 46, align: 'right' as const },
      { label: 'Adstock', w: 48, align: 'right' as const },
      { label: 'Status', w: 92, align: 'right' as const },
    ];
    let cx = 48;
    doc.rect(48, y, pageW, 20).fill('#F1F5F9');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155');
    for (const c of cols) {
      doc.text(c.label, cx + 4, y + 6, { width: c.w - 8, align: c.align });
      cx += c.w;
    }
    y += 20;

    for (const ch of params.results.channels) {
      if (y > doc.page.height - 60) {
        doc.addPage();
        y = 50;
      }
      cx = 48;
      doc.font('Helvetica').fontSize(8).fillColor('#0F172A');
      const rowVals = [
        ch.channel,
        formatMoney(ch.totalSpend, cur),
        formatMoney(ch.contribution, cur),
        `${ch.roi.toFixed(2)}x`,
        `${ch.mroi.toFixed(2)}x`,
        ch.adstockDecay.toFixed(2),
        ch.status,
      ];
      rowVals.forEach((v, idx) => {
        doc.text(v, cx + 4, y + 5, { width: cols[idx].w - 8, align: cols[idx].align, ellipsis: true });
        cx += cols[idx].w;
      });
      doc.moveTo(48, y + 19).lineTo(48 + pageW, y + 19).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
      y += 20;
    }

    // Regional breakdown if present
    if (params.results.regionalResults && params.results.regionalResults.length > 0) {
      y += 20;
      if (y > doc.page.height - 140) {
        doc.addPage();
        y = 50;
      }
      y = drawHorizontalBarChart(
        doc,
        'Regional Media ROI Summary',
        params.results.regionalResults.map((r) => ({
          label: r.region,
          value: r.roi,
          color: '#0284C7',
          valueText: `${r.roi.toFixed(2)}x`,
        })),
        48,
        y,
        pageW
      );
    }

    // Methodology & Limitations
    y += 14;
    if (y > doc.page.height - 110) {
      doc.addPage();
      y = 50;
    }
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0F172A').text('Methodology & Limitations', 48, y);
    y += 14;
    doc.font('Helvetica').fontSize(8.5).fillColor('#475569');
    for (const lim of params.results.limitations) {
      doc.text(`• ${lim}`, 48, y, { width: pageW });
      y = doc.y + 4;
    }
    for (const w of params.results.warnings) {
      doc.text(`• Warning: ${w}`, 48, y, { width: pageW });
      y = doc.y + 4;
    }

    // Page footers
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(7.5).fillColor('#94A3B8').text(
        `SalesLift Marketing Mix Modeling  ·  Page ${i + 1} of ${range.count}`,
        48,
        doc.page.height - 32,
        { width: pageW, align: 'center' }
      );
    }

    doc.end();
    stream.on('finish', () => resolve());
    stream.on('error', reject);
  });

  return { filePath, title };
}

export async function generateOptimizationPdf(params: {
  reportId: string;
  projectName: string;
  modelName: string;
  scenarioName: string;
  optimization: OptimizationOutput;
  currency?: string;
}): Promise<{ filePath: string; title: string }> {
  const settings = getSettings();
  const cur = params.currency || settings.currency;
  const title = `Budget Optimization Report — ${params.scenarioName}`;
  const filePath = path.join(REPORTS_DIR, `${params.reportId}.pdf`);

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4', bufferPages: true });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);
    const pageW = doc.page.width - 96;

    doc.rect(0, 0, doc.page.width, 84).fill('#1E1B4B');
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#FFFFFF').text('SalesLift', 48, 24);
    doc.font('Helvetica').fontSize(10).fillColor('#C7D2FE').text('Budget Optimization Report', 48, 50);
    doc.font('Helvetica').fontSize(8.5).fillColor('#E0E7FF').text(`Generated ${new Date().toISOString().slice(0, 10)}`, 48, 32, {
      width: pageW,
      align: 'right',
    });

    const opt = params.optimization;
    let y = 108;
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#0F172A').text(params.scenarioName, 48, y);
    y += 18;
    doc.font('Helvetica').fontSize(9.5).fillColor('#475569').text(
      `Workspace: ${params.projectName}  ·  Model: ${params.modelName}  ·  Horizon: ${opt.planningWeeks} weeks`,
      48,
      y
    );
    y += 24;

    const kpis = [
      { label: 'Total Budget', value: formatMoney(opt.totalBudget, cur) },
      { label: 'Expected Lift (KPI)', value: `+${formatMoney(opt.incrementalLiftKpi, cur)}` },
      { label: 'Lift % vs Baseline', value: `${opt.incrementalLiftPct >= 0 ? '+' : ''}${opt.incrementalLiftPct.toFixed(2)}%` },
      { label: 'Recommended ROI', value: `${opt.recommendedAllocation.expectedRoi.toFixed(2)}x` },
    ];
    const boxW = (pageW - 24) / 4;
    kpis.forEach((k, idx) => {
      const bx = 48 + idx * (boxW + 8);
      doc.rect(bx, y, boxW, 48).lineWidth(0.75).strokeColor('#CBD5E1').fillAndStroke('#F8FAFC', '#CBD5E1');
      doc.font('Helvetica').fontSize(8).fillColor('#64748B').text(k.label, bx + 10, y + 10);
      doc.font('Helvetica-Bold').fontSize(13).fillColor('#0F172A').text(k.value, bx + 10, y + 24);
    });
    y += 68;

    y = drawGroupedBarChart(
      doc,
      'Current vs Recommended Budget Allocation',
      opt.channelComparison.map((c) => ({
        label: c.channel,
        a: c.currentSpend,
        b: c.recommendedSpend,
        aText: formatMoney(c.currentSpend, cur),
        bText: formatMoney(c.recommendedSpend, cur),
      })),
      'Current',
      'Recommended',
      48,
      y,
      pageW
    );
    y += 10;

    if (y > doc.page.height - 170) {
      doc.addPage();
      y = 50;
    }
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0F172A').text('Channel Reallocation Table', 48, y);
    y += 18;
    const cols = [
      { label: 'Channel', w: 112, align: 'left' as const },
      { label: 'Current', w: 78, align: 'right' as const },
      { label: 'Recommended', w: 78, align: 'right' as const },
      { label: 'Change', w: 74, align: 'right' as const },
      { label: 'Exp. ROI', w: 54, align: 'right' as const },
      { label: 'Exp. mROI', w: 54, align: 'right' as const },
      { label: 'Delta %', w: 48, align: 'right' as const },
    ];
    let cx = 48;
    doc.rect(48, y, pageW, 20).fill('#F1F5F9');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155');
    for (const c of cols) {
      doc.text(c.label, cx + 4, y + 6, { width: c.w - 8, align: c.align });
      cx += c.w;
    }
    y += 20;

    for (const c of opt.channelComparison) {
      if (y > doc.page.height - 60) {
        doc.addPage();
        y = 50;
      }
      cx = 48;
      doc.font('Helvetica').fontSize(8).fillColor('#0F172A');
      const vals = [
        c.channel,
        formatMoney(c.currentSpend, cur),
        formatMoney(c.recommendedSpend, cur),
        `${c.deltaSpend >= 0 ? '+' : ''}${formatMoney(c.deltaSpend, cur)}`,
        `${c.recommendedRoi.toFixed(2)}x`,
        `${c.recommendedMroi.toFixed(2)}x`,
        `${c.deltaPct >= 0 ? '+' : ''}${c.deltaPct.toFixed(1)}%`,
      ];
      vals.forEach((v, idx) => {
        doc.text(v, cx + 4, y + 5, { width: cols[idx].w - 8, align: cols[idx].align, ellipsis: true });
        cx += cols[idx].w;
      });
      doc.moveTo(48, y + 19).lineTo(48 + pageW, y + 19).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
      y += 20;
    }

    y += 18;
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0F172A').text('Assumptions & Solver Notes', 48, y);
    y += 14;
    doc.font('Helvetica').fontSize(8.5).fillColor('#475569');
    doc.text(`• Solver: ${opt.solverMethod}`, 48, y, { width: pageW });
    y = doc.y + 4;
    for (const a of opt.assumptions) {
      doc.text(`• ${a}`, 48, y, { width: pageW });
      y = doc.y + 4;
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(7.5).fillColor('#94A3B8').text(
        `SalesLift Budget Optimization Report  ·  Page ${i + 1} of ${range.count}`,
        48,
        doc.page.height - 32,
        { width: pageW, align: 'center' }
      );
    }

    doc.end();
    stream.on('finish', () => resolve());
    stream.on('error', reject);
  });

  return { filePath, title };
}
