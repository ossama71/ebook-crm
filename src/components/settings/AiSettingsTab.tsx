"use client";

import React, { useEffect, useState } from "react";
import {
  Sparkles,
  Save,
  Play,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Activity,
  ShieldCheck,
} from "lucide-react";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";

interface AiModelEntry {
  provider: "gemini" | "openai" | "anthropic";
  id: string;
  label: string;
  inputPer1M: number;
  outputPer1M: number;
}

interface AiSettingsData {
  id: string;
  isEnabled: boolean;
  provider: "gemini" | "openai" | "anthropic";
  model: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  hasApiKey: boolean;
  apiKeySource: "platform" | "none";
  configuredProviders?: Record<"gemini" | "openai" | "anthropic", boolean>;
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  lastTestedAt?: string | null;
  lastTestStatus?: string | null;
  lastError?: string | null;
}

export function AiSettingsTab() {
  const [settings, setSettings] = useState<AiSettingsData | null>(null);
  const [catalog, setCatalog] = useState<AiModelEntry[]>([]);
  const [testPrompt, setTestPrompt] = useState(
    "Write a 1-sentence friendly greeting for an author visiting our publishing desk."
  );
  const [testResult, setTestResult] = useState<{
    reply: string;
    model: string;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
  } | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const showNotice = (type: "ok" | "err", text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice((c) => (c?.text === text ? null : c)), 4500);
  };

  const loadSettings = async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/settings/ai", { cache: "no-store" });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNotice("err", await extractApiErrorMessage(res, "Failed to load AI configuration.", data));
        return;
      }
      setSettings(data.settings);
      setCatalog(data.catalog || []);
    } catch (err) {
      showNotice("err", getFriendlyErrorMessage(err, "Unable to load AI settings."));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  if (isLoading || !settings) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
        <span>Loading AI Engine configuration...</span>
      </div>
    );
  }

  const providerModels = catalog.filter((m) => m.provider === settings.provider);

  const handleProviderChange = (nextProvider: AiSettingsData["provider"]) => {
    const firstModel = catalog.find((m) => m.provider === nextProvider)?.id || settings.model;
    setSettings({ ...settings, provider: nextProvider, model: firstModel });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const res = await fetch("/api/settings/ai", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isEnabled: settings.isEnabled,
          provider: settings.provider,
          model: settings.model,
          temperature: settings.temperature,
          maxTokens: settings.maxTokens,
          systemPrompt: settings.systemPrompt,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNotice("err", await extractApiErrorMessage(res, "Failed to save AI settings.", data));
        return;
      }
      setSettings(data.settings);
      showNotice("ok", "AI Engine configuration saved");
    } catch (err) {
      showNotice("err", getFriendlyErrorMessage(err, "Unable to save AI settings right now."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetUsage = async () => {
    try {
      const res = await fetch("/api/settings/ai", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetUsage: true }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setSettings(data.settings);
        showNotice("ok", "Usage counters reset");
      } else {
        showNotice("err", await extractApiErrorMessage(res, "Failed to reset usage counters.", data));
      }
    } catch (err) {
      showNotice("err", getFriendlyErrorMessage(err, "Unable to reset usage counters."));
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/ai/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: testPrompt,
          provider: settings.provider,
          model: settings.model,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNotice("err", await extractApiErrorMessage(res, "AI connection test failed.", data));
        await loadSettings();
        return;
      }
      setTestResult({
        reply: data.text,
        model: data.model,
        latencyMs: data.latencyMs,
        inputTokens: data.inputTokens,
        outputTokens: data.outputTokens,
      });
      showNotice("ok", `Live response received from ${data.model} in ${data.latencyMs}ms`);
      await loadSettings();
    } catch (err) {
      showNotice("err", getFriendlyErrorMessage(err, "Network error testing AI connection."));
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                AI Engine &amp; Model Connection
              </h3>
              <p className="text-[11px] text-slate-500">
                Connected to Google Gemini (`gemini-3.5-flash-lite` active tier) with OpenAI/Claude support and real-time cost tracking.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                settings.hasApiKey && settings.isEnabled
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : "bg-amber-50 border-amber-200 text-amber-800"
              }`}
            >
              {settings.hasApiKey && settings.isEnabled
                ? "Connected (Platform Managed)"
                : !settings.isEnabled
                ? "Disabled"
                : "Unavailable"}
            </span>
          </div>
        </div>

        {notice && (
          <div
            className={`p-3 rounded-xl border font-semibold flex items-center gap-2 ${
              notice.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-800"
            }`}
          >
            {notice.type === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Usage & Cost Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase text-slate-400">Requests</span>
            <div className="text-lg font-extrabold text-slate-900 mt-0.5">
              {settings.totalRequests.toLocaleString()}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase text-slate-400">Input Tokens</span>
            <div className="text-lg font-extrabold text-slate-900 mt-0.5">
              {settings.totalInputTokens.toLocaleString()}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase text-slate-400">Output Tokens</span>
            <div className="text-lg font-extrabold text-slate-900 mt-0.5">
              {settings.totalOutputTokens.toLocaleString()}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-start justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase text-emerald-700">Est. Cost</span>
              <div className="text-lg font-extrabold text-emerald-800 mt-0.5">
                ${settings.estimatedCostUsd.toFixed(4)}
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetUsage}
              className="p-1 text-emerald-700 hover:bg-emerald-100 rounded cursor-pointer"
              title="Reset usage counters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <span className="font-bold text-slate-800 block">Enable AI Engine</span>
              <span className="text-[11px] text-slate-500">
                Master switch for all AI API calls across the CRM.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.isEnabled}
              onChange={(e) => setSettings({ ...settings, isEnabled: e.target.checked })}
              className="w-4 h-4 accent-indigo-600 cursor-pointer"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">AI Provider</label>
              <select
                value={settings.provider}
                onChange={(e) =>
                  handleProviderChange(e.target.value as AiSettingsData["provider"])
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-900 cursor-pointer"
              >
                <option value="gemini">Google Gemini (Platform AI)</option>
                {settings.configuredProviders?.openai && <option value="openai">OpenAI (Platform AI)</option>}
                {settings.configuredProviders?.anthropic && <option value="anthropic">Anthropic Claude (Platform AI)</option>}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Model</label>
              <select
                value={
                  providerModels.some((m) => m.id === settings.model)
                    ? settings.model
                    : "__custom__"
                }
                onChange={(e) => {
                  if (e.target.value !== "__custom__") {
                    setSettings({ ...settings, model: e.target.value });
                  }
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-900 cursor-pointer"
              >
                {providerModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} (${m.inputPer1M}/${m.outputPer1M} per 1M)
                  </option>
                ))}
                {!providerModels.some((m) => m.id === settings.model) && (
                  <option value="__custom__">Custom: {settings.model}</option>
                )}
              </select>
            </div>

            <div className="sm:col-span-2 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-indigo-900">
                <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                <div>
                  <span className="font-bold block">Platform-Managed AI Credentials</span>
                  <span className="text-[11px] text-indigo-700">
                    Your workspace automatically uses the platform&apos;s built-in AI API engine. No external API key entry is required.
                  </span>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                  settings.hasApiKey
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {settings.hasApiKey ? "Active" : "Not Provisioned"}
              </span>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Temperature ({settings.temperature})
              </label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={settings.temperature}
                onChange={(e) =>
                  setSettings({ ...settings, temperature: Number(e.target.value) })
                }
                className="w-full accent-indigo-600"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Max Output Tokens</label>
              <input
                type="number"
                min={128}
                max={8192}
                value={settings.maxTokens}
                onChange={(e) =>
                  setSettings({ ...settings, maxTokens: Number(e.target.value) || 1024 })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white font-semibold"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">
                Default CRM System Instructions
              </label>
              <textarea
                rows={3}
                value={settings.systemPrompt}
                onChange={(e) => setSettings({ ...settings, systemPrompt: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>Save AI Settings</span>
            </button>
          </div>
        </form>
      </div>

      {/* Live Connection Test Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-indigo-600" />
            <span>Test Live AI Connection</span>
          </h4>
          {settings.lastTestedAt && (
            <span className="text-[11px] text-slate-500">
              Last tested: {new Date(settings.lastTestedAt).toLocaleString()} (
              <strong
                className={
                  settings.lastTestStatus === "ok" ? "text-emerald-700" : "text-rose-600"
                }
              >
                {settings.lastTestStatus || "unknown"}
              </strong>
              )
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
            className="flex-1 min-w-[240px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
          />
          <button
            type="button"
            disabled={isTesting}
            onClick={handleTestConnection}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
          >
            {isTesting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{isTesting ? "Testing..." : "Test AI Now"}</span>
          </button>
        </div>

        {testResult && (
          <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold text-emerald-800 uppercase">
              <span>Model: {testResult.model}</span>
              <span>
                {testResult.latencyMs}ms &bull; {testResult.inputTokens} in /{" "}
                {testResult.outputTokens} out tokens
              </span>
            </div>
            <p className="text-xs text-slate-900 font-medium leading-relaxed">
              {testResult.reply}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
