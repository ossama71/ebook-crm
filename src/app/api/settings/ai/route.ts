import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import {
  AI_MODEL_CATALOG,
  getConfiguredPlatformProviders,
  getOrCreateAiSettings,
  resolveEffectiveApiKey,
} from "@/lib/ai";

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can view AI engine settings." },
        { status: 403 }
      );
    }

    const s = await getOrCreateAiSettings();
    const configuredProviders = getConfiguredPlatformProviders();
    const effectiveProvider = configuredProviders[s.provider as "gemini" | "openai" | "anthropic"]
      ? s.provider
      : "gemini";
    const resolved = resolveEffectiveApiKey(effectiveProvider);

    return NextResponse.json({
      success: true,
      settings: {
        id: s.id,
        isEnabled: s.isEnabled,
        provider: effectiveProvider,
        model: s.model,
        temperature: s.temperature,
        maxTokens: s.maxTokens,
        systemPrompt: s.systemPrompt,
        hasApiKey: Boolean(resolved.apiKey),
        apiKeySource: resolved.source,
        configuredProviders,
        totalRequests: s.totalRequests,
        totalInputTokens: s.totalInputTokens,
        totalOutputTokens: s.totalOutputTokens,
        estimatedCostUsd: s.estimatedCostUsd,
        lastTestedAt: s.lastTestedAt,
        lastTestStatus: s.lastTestStatus,
        lastError: s.lastError,
      },
      catalog: AI_MODEL_CATALOG,
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/ai/route.ts", "Failed to load AI settings");
  }
}

export async function PUT(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json({ success: false, error: "Owner permission required" }, { status: 403 });
    }

    const current = await getOrCreateAiSettings();
    const body = await request.json();

    if (body.resetUsage) {
      await prisma.aiSettings.update({
        where: { id: "global-ai-settings" },
        data: {
          totalRequests: 0,
          totalInputTokens: 0,
          totalOutputTokens: 0,
          estimatedCostUsd: 0,
          lastError: null,
        },
      });
    } else {
      await prisma.aiSettings.update({
        where: { id: "global-ai-settings" },
        data: {
          isEnabled: body.isEnabled !== undefined ? Boolean(body.isEnabled) : current.isEnabled,
          provider: body.provider ? String(body.provider).trim() : current.provider,
          model: body.model ? String(body.model).trim() : current.model,
          apiKey: null,
          temperature:
            body.temperature !== undefined
              ? Math.max(0, Math.min(1.5, Number(body.temperature) || 0.4))
              : current.temperature,
          maxTokens:
            body.maxTokens !== undefined
              ? Math.max(128, Math.min(8192, Number(body.maxTokens) || 1024))
              : current.maxTokens,
          systemPrompt:
            body.systemPrompt !== undefined ? String(body.systemPrompt) : current.systemPrompt,
        },
      });
    }

    const updated = await getOrCreateAiSettings();
    const configuredProviders = getConfiguredPlatformProviders();
    const resolved = resolveEffectiveApiKey(updated.provider);

    return NextResponse.json({
      success: true,
      settings: {
        id: updated.id,
        isEnabled: updated.isEnabled,
        provider: updated.provider,
        model: updated.model,
        temperature: updated.temperature,
        maxTokens: updated.maxTokens,
        systemPrompt: updated.systemPrompt,
        hasApiKey: Boolean(resolved.apiKey),
        apiKeySource: resolved.source,
        configuredProviders,
        totalRequests: updated.totalRequests,
        totalInputTokens: updated.totalInputTokens,
        totalOutputTokens: updated.totalOutputTokens,
        estimatedCostUsd: updated.estimatedCostUsd,
        lastTestedAt: updated.lastTestedAt,
        lastTestStatus: updated.lastTestStatus,
        lastError: updated.lastError,
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/ai/route.ts", "Failed to save AI settings");
  }
}
