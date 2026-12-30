import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { AlertCircle, Send, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  askAiOnServer,
  checkServerHealth,
  repoClearAiMessages,
  repoGetModelWithResults,
  repoListAiMessages,
  repoListDatasets,
  repoListModels,
  repoListScenarios,
  repoSaveAiMessage,
} from '../services/dataRepository';
import type { AiChatMessage } from '../types';

const SUGGESTED_QUESTIONS = [
  'Which marketing channel has the highest ROI?',
  'Which channels are approaching saturation?',
  'Which channel should receive more budget?',
  'What are the major insights from this model?',
  'Which region is performing best and worst?',
  'Explain my budget optimization results and risks.',
];

export function AiAnalystPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { settings, activeUid, showToast } = useApp();

  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    Promise.all([checkServerHealth(), repoListAiMessages(activeUid, projectId)])
      .then(([health, msgs]) => {
        setConfigured(health.geminiConfigured);
        setMessages(msgs);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load AI history'))
      .finally(() => setLoading(false));
  }, [activeUid, projectId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  async function buildContext(pid: string) {
    const [datasets, models, scenarios] = await Promise.all([
      repoListDatasets(activeUid, pid),
      repoListModels(activeUid, pid),
      repoListScenarios(activeUid, pid),
    ]);
    const latest = models.find((m) => m.status === 'completed');
    const latestWithResults = latest ? await repoGetModelWithResults(activeUid, pid, latest.id) : null;
    const summaryParts = [`${datasets.length} dataset(s)`];
    const ctx: Record<string, unknown> = {
      currency: settings.currency,
      datasets: datasets.map((d) => ({
        name: d.name,
        rowCount: d.rowCount,
        dateRange: { min: d.dateMin, max: d.dateMax },
        regions: d.regions,
        validation: d.validation
          ? {
              uniqueWeeks: d.validation.uniqueWeeks,
              duplicateRows: d.validation.duplicateRows,
              isValidForNational: d.validation.isValidForNational,
              isValidForHierarchical: d.validation.isValidForHierarchical,
            }
          : null,
      })),
    };
    if (latestWithResults?.results) {
      const r = latestWithResults.results;
      summaryParts.push(`Model "${latestWithResults.name}" (R² ${(r.metrics.rSquared * 100).toFixed(1)}%)`);
      ctx.trainedModel = {
        name: latestWithResults.name,
        engineLabel: r.engineLabel,
        modelType: r.modelType,
        dateRange: r.dateRange,
        weeksCount: r.weeksCount,
        metrics: r.metrics,
        baseline: r.baseline,
        saturationGate: r.saturationGate,
        marginalThreshold: r.marginalThreshold,
        channels: r.channels.map((c) => ({
          channel: c.channel,
          totalSpend: c.totalSpend,
          avgWeeklySpend: c.avgWeeklySpend,
          contribution: c.contribution,
          roas: c.roas ?? c.roi,
          mroi: c.mroi,
          saturationPct: c.saturationPct,
          saturationLevel: c.saturationLevel,
          saturationThresholdLabel: c.saturationThresholdLabel,
          status: c.status,
        })),
        regionalSummary: r.regionalResults?.map((reg) => ({
          region: reg.region,
          weeksCount: reg.weeksCount,
          isLowData: reg.isLowData,
          lowDataReason: reg.lowDataReason,
          roas: reg.roas ?? reg.roi,
          avgSaturationPct: reg.avgSaturationPct,
          rSquared: reg.rSquared,
          mape: reg.mape,
          mediaContribution: reg.mediaContribution,
          totalSpend: reg.totalSpend,
        })) ?? null,
        warnings: r.warnings,
      };
    } else {
      summaryParts.push('No trained model yet');
      ctx.trainedModel = null;
    }
    if (scenarios.length > 0) {
      summaryParts.push(`${scenarios.length} scenario(s)`);
      ctx.savedScenarios = scenarios.slice(0, 5).map((s) => ({
        name: s.name,
        scenarioType: s.scenarioType,
        totalBudget: s.totalBudget,
        results: s.results,
      }));
    }
    return { contextJson: ctx, summaryLine: summaryParts.join(' · ') };
  }

  async function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || !projectId || sending) return;
    setError(null);
    setSending(true);
    setInput('');
    try {
      const { contextJson, summaryLine } = await buildContext(projectId);
      const history = messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
      const aiRes = await askAiOnServer({
        contextJson,
        summaryLine,
        question: trimmed,
        history,
        currency: settings.currency,
        aiModel: settings.aiModel,
      });
      const userMsg = await repoSaveAiMessage(activeUid, projectId, 'user', trimmed, null);
      const assistantMsg = await repoSaveAiMessage(
        activeUid,
        projectId,
        'assistant',
        aiRes.answer,
        `${aiRes.contextSummary} · ${aiRes.modelUsed}`
      );
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Analyst request failed.');
    } finally {
      setSending(false);
    }
  }

  async function handleClear() {
    if (!projectId) return;
    try {
      await repoClearAiMessages(activeUid, projectId);
      setMessages([]);
      setError(null);
      showToast('Chat history cleared', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear history', 'error');
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-120px)] max-h-[820px] min-h-[540px] space-y-4">
      <div className="flex items-start justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">AI Analyst</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Grounded strictly in this workspace&rsquo;s uploaded datasets, trained model results, saturation curves, and saved scenarios.
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear chat
          </button>
        )}
      </div>

      {!configured && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-xs text-amber-800 dark:text-amber-200 shrink-0">
          Gemini API key is not configured on the server. Add <span className="font-mono">GEMINI_API_KEY</span> in <strong>Settings &gt; Secrets</strong> to enable the AI Analyst.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 p-3.5 flex items-center gap-2.5 text-xs text-red-700 dark:text-red-300 shrink-0">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden min-h-0">
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="text-sm text-slate-500">Loading conversation...</div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto py-8">
              <div className="w-11 h-11 rounded-lg accent-soft-bg flex items-center justify-center mb-4">
                <Sparkles className="w-5 h-5" />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Ask about your Marketing Mix Model
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                Responses cite exact figures retrieved from your workspace database and disclose missing data rather than inventing numbers.
              </p>
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendQuestion(q)}
                    className="text-left px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 transition-colors cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[82%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'accent-btn'
                      : 'bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  {msg.role === 'assistant' ? (
                    <div className="prose prose-sm dark:prose-invert max-w-none [&_p]:my-1.5 [&_ul]:my-1.5 [&_ul]:pl-5 [&_ul]:list-disc [&_ol]:pl-5 [&_ol]:list-decimal [&_h1]:text-base [&_h2]:text-sm [&_h3]:text-sm [&_h2]:font-semibold [&_h3]:font-semibold [&_h2]:mt-3 [&_strong]:font-semibold">
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <span>{msg.content}</span>
                  )}
                  {msg.contextSummary && (
                    <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Context: {msg.contextSummary}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-xl px-4 py-3 text-sm bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-500">
                Analyzing workspace data...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5 shrink-0"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about channel ROI, saturation, regions, or budget allocation..."
            disabled={sending}
            className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-medium accent-btn disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" /> Send
          </button>
        </form>
      </div>
    </div>
  );
}
