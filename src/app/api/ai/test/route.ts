import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { generateAiText, type AiProvider } from "@/lib/ai";
import { AI_CONNECTION_TEST_PROMPT } from "@/lib/aiPrompts";
import { resolveServerError } from "@/lib/apiError";

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can test AI engine configuration." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const prompt =
      String(body.prompt || "").trim() || AI_CONNECTION_TEST_PROMPT;

    const result = await generateAiText({
      prompt,
      providerOverride: body.provider as AiProvider | undefined,
      modelOverride: body.model ? String(body.model).trim() : undefined,
    });

    await prisma.aiSettings
      .update({
        where: { id: "global-ai-settings" },
        data: {
          lastTestedAt: new Date(),
          lastTestStatus: "ok",
          lastError: null,
        },
      })
      .catch(() => {});

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("[API Error - POST /api/ai/test]:", error);
    const resolved = resolveServerError(error, "AI connection test failed. Please verify your API key and model settings.");
    await prisma.aiSettings
      .update({
        where: { id: "global-ai-settings" },
        data: {
          lastTestedAt: new Date(),
          lastTestStatus: "error",
          lastError: resolved.message,
        },
      })
      .catch(() => {});

    return NextResponse.json({ success: false, error: resolved.message, code: resolved.code }, { status: 400 });
  }
}
