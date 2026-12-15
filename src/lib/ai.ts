import { prisma } from "@/lib/prisma";
import { DEFAULT_CRM_SYSTEM_PROMPT } from "@/lib/aiPrompts";

export type AiProvider = "gemini" | "openai" | "anthropic";

export const AI_MODEL_CATALOG: Array<{
  provider: AiProvider;
  id: string;
  label: string;
  inputPer1M: number;
  outputPer1M: number;
}> = [
  {
    provider: "gemini",
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite (Recommended — Active Lite)",
    inputPer1M: 0.1,
    outputPer1M: 0.4,
  },
  {
    provider: "gemini",
    id: "gemini-flash-lite-latest",
    label: "Gemini Flash-Lite Latest (Auto Alias)",
    inputPer1M: 0.1,
    outputPer1M: 0.4,
  },
  {
    provider: "gemini",
    id: "gemini-3-flash-preview",
    label: "Gemini 3 Flash Preview",
    inputPer1M: 0.5,
    outputPer1M: 3.0,
  },
  {
    provider: "gemini",
    id: "gemini-3.1-pro-preview",
    label: "Gemini 3.1 Pro Preview (Heavy Reasoning)",
    inputPer1M: 1.25,
    outputPer1M: 10.0,
  },
  {
    provider: "openai",
    id: "gpt-4o-mini",
    label: "OpenAI GPT-4o Mini",
    inputPer1M: 0.15,
    outputPer1M: 0.6,
  },
  {
    provider: "openai",
    id: "gpt-4.1-mini",
    label: "OpenAI GPT-4.1 Mini",
    inputPer1M: 0.4,
    outputPer1M: 1.6,
  },
  {
    provider: "anthropic",
    id: "claude-haiku-4-5",
    label: "Anthropic Claude Haiku 4.5",
    inputPer1M: 1.0,
    outputPer1M: 5.0,
  },
  {
    provider: "anthropic",
    id: "claude-sonnet-4-5",
    label: "Anthropic Claude Sonnet 4.5",
    inputPer1M: 3.0,
    outputPer1M: 15.0,
  },
];

export function maskApiKey(key?: string | null): string {
  const k = (key || "").trim();
  if (!k) return "";
  if (k.length <= 10) return "••••••••";
  return `${k.slice(0, 6)}••••••${k.slice(-4)}`;
}

export async function getOrCreateAiSettings() {
  let settings = await prisma.aiSettings.findUnique({
    where: { id: "global-ai-settings" },
  });
  if (!settings) {
    settings = await prisma.aiSettings.create({
      data: {
        id: "global-ai-settings",
        isEnabled: true,
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        temperature: 0.4,
        maxTokens: 1024,
        systemPrompt: DEFAULT_CRM_SYSTEM_PROMPT,
      },
    });
  }
  return settings;
}

export function resolveEffectiveApiKey(
  provider: string,
  _savedKey?: string | null
): { apiKey: string; source: "platform" | "none" } {
  const envKey =
    provider === "openai"
      ? process.env.OPENAI_API_KEY
      : provider === "anthropic"
      ? process.env.ANTHROPIC_API_KEY
      : process.env.GEMINI_API_KEY;
  if (envKey && envKey.trim()) {
    return { apiKey: envKey.trim(), source: "platform" };
  }
  return { apiKey: "", source: "none" };
}

export function getConfiguredPlatformProviders(): Record<AiProvider, boolean> {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
  };
}

function estimateCostUsd(modelId: string, inputTokens: number, outputTokens: number): number {
  const entry = AI_MODEL_CATALOG.find((m) => m.id === modelId);
  const inRate = entry?.inputPer1M ?? 0.1;
  const outRate = entry?.outputPer1M ?? 0.4;
  return (inputTokens / 1_000_000) * inRate + (outputTokens / 1_000_000) * outRate;
}

export interface GenerateAiParams {
  prompt: string;
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  providerOverride?: AiProvider;
  modelOverride?: string;
  apiKeyOverride?: string;
}

export interface GenerateAiResult {
  text: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}

async function callGeminiOnce(params: {
  model: string;
  apiKey: string;
  prompt: string;
  systemPrompt?: string;
  temperature: number;
  maxTokens: number;
  jsonMode?: boolean;
}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const payload: Record<string, any> = {
    contents: [{ role: "user", parts: [{ text: params.prompt }] }],
    generationConfig: {
      temperature: params.temperature,
      maxOutputTokens: params.maxTokens,
      ...(params.jsonMode ? { responseMimeType: "application/json" } : {}),
    },
  };

  if (params.systemPrompt?.trim()) {
    payload.systemInstruction = { parts: [{ text: params.systemPrompt.trim() }] };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateAiText(params: GenerateAiParams): Promise<GenerateAiResult> {
  const settings = await getOrCreateAiSettings();
  if (!settings.isEnabled) {
    throw new Error("AI Engine is currently disabled in Settings");
  }

  const provider = (params.providerOverride || settings.provider || "gemini") as AiProvider;
  let model = params.modelOverride || settings.model || "gemini-3.5-flash-lite";
  const resolved = resolveEffectiveApiKey(provider);

  if (!resolved.apiKey) {
    throw new Error(`Platform AI key for "${provider}" is not configured on this server.`);
  }

  const temperature = params.temperature ?? settings.temperature ?? 0.4;
  const maxTokens = params.maxTokens ?? settings.maxTokens ?? 1024;
  const sysPrompt = params.systemPrompt ?? (settings.systemPrompt || DEFAULT_CRM_SYSTEM_PROMPT);

  const startedAt = Date.now();
  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;

  if (provider === "gemini") {
    const candidateModels = Array.from(
      new Set([
        model === "gemini-2.5-flash-lite" || model === "gemini-2.5-flash"
          ? "gemini-3.5-flash-lite"
          : model,
        "gemini-flash-lite-latest",
        "gemini-3-flash-preview",
        "gemini-3.5-flash-lite",
      ])
    );

    let finalData: any = null;
    let lastErrMsg = "Gemini API request failed";

    for (let idx = 0; idx < candidateModels.length; idx++) {
      const candidate = candidateModels[idx];
      try {
        const attempt = await callGeminiOnce({
          model: candidate,
          apiKey: resolved.apiKey,
          prompt: params.prompt,
          systemPrompt: sysPrompt,
          temperature,
          maxTokens,
          jsonMode: params.jsonMode,
        });

        if (attempt.res.ok) {
          model = candidate;
          finalData = attempt.data;
          break;
        }

        lastErrMsg =
          attempt.data?.error?.message ||
          `Gemini API returned HTTP ${attempt.res.status}`;

        const retryable =
          attempt.res.status === 404 ||
          attempt.res.status === 429 ||
          attempt.res.status >= 500;
        if (!retryable) {
          break;
        }
      } catch (fetchErr: any) {
        lastErrMsg =
          fetchErr?.name === "AbortError"
            ? `Gemini model ${candidate} timed out`
            : fetchErr?.message || lastErrMsg;
      }

      if (idx < candidateModels.length - 1) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }

    if (!finalData) {
      await prisma.aiSettings
        .update({
          where: { id: "global-ai-settings" },
          data: { lastError: lastErrMsg },
        })
        .catch(() => {});
      throw new Error(lastErrMsg);
    }

    const parts = finalData?.candidates?.[0]?.content?.parts || [];
    text = parts
      .map((p: any) => p?.text || "")
      .join("")
      .trim();
    inputTokens = Number(finalData?.usageMetadata?.promptTokenCount) || 0;
    outputTokens = Number(finalData?.usageMetadata?.candidatesTokenCount) || 0;
  } else if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resolved.apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        ...(params.jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [
          ...(sysPrompt?.trim() ? [{ role: "system", content: sysPrompt.trim() }] : []),
          { role: "user", content: params.prompt },
        ],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `OpenAI API returned HTTP ${res.status}`;
      await prisma.aiSettings
        .update({ where: { id: "global-ai-settings" }, data: { lastError: msg } })
        .catch(() => {});
      throw new Error(msg);
    }
    text = String(data?.choices?.[0]?.message?.content || "").trim();
    inputTokens = Number(data?.usage?.prompt_tokens) || 0;
    outputTokens = Number(data?.usage?.completion_tokens) || 0;
  } else if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": resolved.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        ...(sysPrompt?.trim() ? { system: sysPrompt.trim() } : {}),
        messages: [{ role: "user", content: params.prompt }],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Anthropic API returned HTTP ${res.status}`;
      await prisma.aiSettings
        .update({ where: { id: "global-ai-settings" }, data: { lastError: msg } })
        .catch(() => {});
      throw new Error(msg);
    }
    text = (data?.content || [])
      .map((c: any) => c?.text || "")
      .join("")
      .trim();
    inputTokens = Number(data?.usage?.input_tokens) || 0;
    outputTokens = Number(data?.usage?.output_tokens) || 0;
  }

  const latencyMs = Date.now() - startedAt;
  const costUsd = estimateCostUsd(model, inputTokens, outputTokens);

  await prisma.aiSettings
    .update({
      where: { id: "global-ai-settings" },
      data: {
        totalRequests: { increment: 1 },
        totalInputTokens: { increment: inputTokens },
        totalOutputTokens: { increment: outputTokens },
        estimatedCostUsd: { increment: costUsd },
        lastError: null,
      },
    })
    .catch(() => {});

  return {
    text,
    provider,
    model,
    inputTokens,
    outputTokens,
    costUsd,
    latencyMs,
  };
}
