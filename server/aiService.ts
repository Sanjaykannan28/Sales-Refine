import { GoogleGenAI } from '@google/genai';
import { db, getSettings } from './db.ts';
import type { ModelResults } from './mmmEngine.ts';

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export function isGeminiConfigured(): boolean {
  const k = process.env.GEMINI_API_KEY;
  return Boolean(k && k.trim().length > 10 && k !== 'MY_GEMINI_API_KEY');
}

export function buildWorkspaceContext(projectId: string): {
  contextJson: Record<string, unknown>;
  summaryLine: string;
} {
  const project = db.prepare(`SELECT id, name, description, active_dataset_id, updated_at FROM projects WHERE id = ?`).get(projectId) as Record<string, unknown> | undefined;
  const datasets = db.prepare(`SELECT id, name, row_count, date_min, date_max, regions_json, version, validation_json FROM datasets WHERE project_id = ? ORDER BY updated_at DESC`).all(projectId) as Array<Record<string, unknown>>;
  const latestModel = db.prepare(`
    SELECT id, name, model_type, status, config_json, metrics_json, results_json, completed_at
    FROM models
    WHERE project_id = ? AND status = 'completed'
    ORDER BY completed_at DESC
    LIMIT 1
  `).get(projectId) as Record<string, unknown> | undefined;

  const scenarios = db.prepare(`
    SELECT id, name, scenario_type, total_budget, planning_start, planning_end, results_json, created_at
    FROM scenarios
    WHERE project_id = ?
    ORDER BY created_at DESC
    LIMIT 5
  `).all(projectId) as Array<Record<string, unknown>>;

  const settings = getSettings();

  const context: Record<string, unknown> = {
    currency: settings.currency,
    workspace: project ? { name: project.name, description: project.description, updatedAt: project.updated_at } : null,
    datasets: datasets.map((d) => {
      let validationSummary = null;
      try {
        const v = d.validation_json ? JSON.parse(String(d.validation_json)) : null;
        if (v) {
          validationSummary = {
            isValidForNational: v.isValidForNational,
            isValidForHierarchical: v.isValidForHierarchical,
            uniqueWeeks: v.uniqueWeeks,
            duplicateRows: v.duplicateRows,
            errors: v.summary?.errors ?? 0,
            warnings: v.summary?.warnings ?? 0,
          };
        }
      } catch {
        validationSummary = null;
      }
      return {
        id: d.id,
        name: d.name,
        isActive: d.id === project?.active_dataset_id,
        rowCount: d.row_count,
        dateRange: { min: d.date_min, max: d.date_max },
        regions: d.regions_json ? JSON.parse(String(d.regions_json)) : [],
        version: d.version,
        validationSummary,
      };
    }),
  };

  let summaryParts: string[] = [`${datasets.length} dataset(s)`];

  if (latestModel && latestModel.results_json) {
    const results = JSON.parse(String(latestModel.results_json)) as ModelResults;
    summaryParts.push(`Model "${latestModel.name}" (R² ${(results.metrics.rSquared * 100).toFixed(1)}%)`);
    context.trainedModel = {
      id: latestModel.id,
      name: latestModel.name,
      engineLabel: results.engineLabel,
      modelType: results.modelType,
      kpiColumn: results.kpiColumn,
      dateRange: results.dateRange,
      weeksCount: results.weeksCount,
      completedAt: latestModel.completed_at,
      metrics: results.metrics,
      baseline: results.baseline,
      channels: results.channels.map((c) => ({
        channel: c.channel,
        totalSpend: c.totalSpend,
        avgWeeklySpend: c.avgWeeklySpend,
        spendSharePct: c.spendSharePct,
        contribution: c.contribution,
        contributionSharePct: c.contributionSharePct,
        roi: c.roi,
        mroi: c.mroi,
        adstockDecay: c.adstockDecay,
        halfSaturationK: c.halfSaturationK,
        saturationSlope: c.saturationSlope,
        saturationPct: c.saturationPct,
        status: c.status,
        reliabilityNote: c.reliabilityNote ?? null,
      })),
      controls: results.controls,
      regionalSummary: results.regionalResults
        ? results.regionalResults.map((r) => ({
            region: r.region,
            totalKpi: r.totalKpi,
            totalSpend: r.totalSpend,
            mediaContribution: r.mediaContribution,
            roi: r.roi,
            rSquared: r.rSquared,
            mape: r.mape,
            topChannels: r.channels
              .slice()
              .sort((a, b) => b.roi - a.roi)
              .map((ch) => ({ channel: ch.channel, spend: ch.totalSpend, contribution: ch.contribution, roi: ch.roi })),
          }))
        : null,
      warnings: results.warnings,
      limitations: results.limitations,
    };
  } else {
    summaryParts.push('No trained model yet');
    context.trainedModel = null;
  }

  if (scenarios.length > 0) {
    summaryParts.push(`${scenarios.length} saved scenario(s)`);
    context.savedScenarios = scenarios.map((s) => {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(String(s.results_json));
      } catch {
        parsed = {};
      }
      return {
        name: s.name,
        scenarioType: s.scenario_type,
        totalBudget: s.total_budget,
        planningStart: s.planning_start,
        planningEnd: s.planning_end,
        createdAt: s.created_at,
        incrementalLiftKpi: parsed.incrementalLiftKpi ?? null,
        incrementalLiftPct: parsed.incrementalLiftPct ?? null,
        expectedRoi: (parsed.recommendedAllocation as Record<string, unknown> | undefined)?.expectedRoi ?? parsed.expectedRoi ?? null,
        channelComparison: parsed.channelComparison ?? null,
      };
    });
  } else {
    context.savedScenarios = [];
  }

  return {
    contextJson: context,
    summaryLine: summaryParts.join(' · '),
  };
}

export async function askAiWithContext(params: {
  contextJson: Record<string, unknown>;
  summaryLine: string;
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  currency?: string;
  aiModel?: string;
}): Promise<{ answer: string; contextSummary: string; modelUsed: string }> {
  const client = getGeminiClient();
  if (!client) {
    throw new Error('Gemini API key is not configured on the server. Add GEMINI_API_KEY in environment variables to enable the AI Analyst.');
  }

  const currency = params.currency || 'USD';
  const modelName = params.aiModel === 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash-lite' : 'gemini-helium';

  const systemInstruction = `You are SalesLift AI Analyst, a senior marketing science and Marketing Mix Modeling (MMM) advisor.
You answer strictly from the structured workspace context JSON provided below.

CRITICAL RULES:
1. NEVER invent, guess, or fabricate numerical results (spend, sales, revenue, ROI, ROAS, mROI, R², MAPE, saturation %, or regional metrics).
2. If the requested metric, region, channel, dataset, or optimization scenario is absent or null in the workspace context, clearly state that it is unavailable and explain what step the user should take (e.g., upload a dataset, map a region column, train a model, or run a budget optimization).
3. Cite exact figures from the workspace context when answering. Use clear currency symbols matching the workspace currency (${currency}) when referencing monetary values.
4. Highlight model limitations, saturation risks, low-data regions, combined dataset period gates, and collinearity caveats transparently.
5. Structure responses clearly with concise Markdown headings and bullet points suitable for a marketing executive.

WORKSPACE CONTEXT (GROUND TRUTH):
${JSON.stringify(params.contextJson, null, 2)}`;

  const inputBlocks: Array<{ type: 'user_input' | 'model_output'; content: Array<{ type: 'text'; text: string }> }> = [];
  const recentHistory = params.history.slice(-8);
  for (const h of recentHistory) {
    inputBlocks.push({
      type: h.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: h.content }],
    });
  }
  inputBlocks.push({
    type: 'user_input',
    content: [{ type: 'text', text: params.question }],
  });

  const interaction = await client.interactions.create({
    model: modelName,
    input: inputBlocks,
    system_instruction: systemInstruction,
    store: false,
  });

  const answer = interaction.output_text?.trim();
  if (!answer) {
    throw new Error('The AI Analyst returned an empty response. Please try rephrasing your question.');
  }

  return { answer, contextSummary: params.summaryLine, modelUsed: modelName };
}

export async function askAiAnalyst(
  projectId: string,
  question: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<{ answer: string; contextSummary: string; modelUsed: string }> {
  const settings = getSettings();
  const { contextJson, summaryLine } = buildWorkspaceContext(projectId);
  return askAiWithContext({
    contextJson,
    summaryLine,
    question,
    history,
    currency: settings.currency,
    aiModel: settings.aiModel,
  });
}
