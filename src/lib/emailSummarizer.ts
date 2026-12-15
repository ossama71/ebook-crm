import crypto from "crypto";
import { generateAiText } from "@/lib/ai";
import {
  EMAIL_INTERACTION_SUMMARY_SYSTEM_PROMPT,
  buildEmailInteractionSummaryPrompt,
} from "@/lib/aiPrompts";
import { stripHtmlToText } from "@/lib/emailHtml";

export interface EmailInteractionSummaryInput {
  direction: "inbound" | "outbound";
  subject?: string | null;
  bodyHtml?: string | null;
  bodyText?: string | null;
  senderName?: string | null;
  senderEmail?: string | null;
  recipientName?: string | null;
  recipientEmail?: string | null;
  brandName?: string | null;
}

export interface EmailInteractionSummaryResult {
  headline: string;
  outcome: string | null;
  detailsText: string;
  summaryPointsJson: string | null;
  rawText: string;
  usedAi: boolean;
}

interface CacheEntry {
  result: EmailInteractionSummaryResult;
  expiresAt: number;
}

const EMAIL_SUMMARY_CACHE = new Map<string, CacheEntry>();
const EMAIL_SUMMARY_CACHE_TTL_MS = 10 * 60 * 1000;
const AI_SUMMARY_TIMEOUT_MS = 15000;

function stripQuotedReplyChain(text: string): string {
  const markers = [
    /\n\s*On .{10,120}\bwrote:\s*\n/i,
    /\n\s*-{2,}\s*Original Message\s*-{2,}/i,
    /\n\s*-{2,}\s*Forwarded message\s*-{2,}/i,
  ];
  let trimmed = text.trim();
  for (const re of markers) {
    const match = trimmed.search(re);
    if (match > 40) {
      trimmed = trimmed.slice(0, match).trim();
    }
  }
  return trimmed || text.trim();
}

function parseSummaryJson(raw: string): {
  headline?: string;
  outcome?: string;
  points: string[];
} | null {
  const cleaned = String(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const tryParse = (candidate: string) => {
    const parsed = JSON.parse(candidate);
    if (!parsed || typeof parsed !== "object") return null;
    const points = Array.isArray(parsed.points)
      ? parsed.points
          .map((p: unknown) =>
            String(p || "")
              .replace(/^[•\-\*]\s+/, "")
              .trim()
          )
          .filter(Boolean)
          .slice(0, 6)
      : [];
    const headline =
      typeof parsed.headline === "string" ? parsed.headline.trim() : undefined;
    const outcome =
      typeof parsed.outcome === "string" ? parsed.outcome.trim() : undefined;
    if (!points.length && !headline) return null;
    return { headline, outcome, points };
  };

  try {
    return tryParse(cleaned);
  } catch {
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        return tryParse(cleaned.slice(first, last + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("AI email summarization timed out"));
    }, timeoutMs);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Generates an AI-summarized factual digest of an inbound or outbound email
 * for storage inside `LeadInteraction` (`details`, `aiSummaryPointsJson`,
 * `rawTranscript`), falling back cleanly to a normalized excerpt when AI
 * credentials are unavailable or a request times out.
 */
export async function summarizeEmailForInteraction(
  input: EmailInteractionSummaryInput
): Promise<EmailInteractionSummaryResult> {
  const subject = (input.subject || "").trim() || "(No Subject)";
  const fromHtml = input.bodyHtml ? stripHtmlToText(input.bodyHtml) : "";
  const rawBody = (input.bodyText || fromHtml || "").replace(/\s+\n/g, "\n").trim();
  const focusedBody = stripQuotedReplyChain(rawBody);
  const clippedForPrompt = focusedBody.slice(0, 3500);
  const rawTranscript = rawBody.slice(0, 4000);

  const fallbackResult: EmailInteractionSummaryResult = {
    headline: subject,
    outcome: null,
    detailsText: focusedBody ? focusedBody.slice(0, 300) : subject,
    summaryPointsJson: null,
    rawText: rawTranscript,
    usedAi: false,
  };

  if (focusedBody.length < 18) {
    return fallbackResult;
  }

  const cacheKey = crypto
    .createHash("sha256")
    .update(`${input.direction}|${subject}|${clippedForPrompt.slice(0, 1500)}`)
    .digest("hex");

  const now = Date.now();
  const cached = EMAIL_SUMMARY_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return {
      ...cached.result,
      rawText: rawTranscript || cached.result.rawText,
    };
  }

  const senderLabel = [input.senderName, input.senderEmail ? `<${input.senderEmail}>` : ""]
    .filter(Boolean)
    .join(" ")
    .trim() || (input.direction === "inbound" ? "Lead" : "Sales Representative");
  const recipientLabel = [
    input.recipientName,
    input.recipientEmail ? `<${input.recipientEmail}>` : "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim() || (input.direction === "inbound" ? "Brand Mailbox" : "Lead");

  try {
    const aiRes = await withTimeout(
      generateAiText({
        systemPrompt: EMAIL_INTERACTION_SUMMARY_SYSTEM_PROMPT,
        prompt: buildEmailInteractionSummaryPrompt({
          direction: input.direction,
          subject,
          senderLabel,
          recipientLabel,
          brandName: input.brandName,
          cleanBodyText: clippedForPrompt,
        }),
        temperature: 0.2,
        maxTokens: 350,
        jsonMode: true,
      }),
      AI_SUMMARY_TIMEOUT_MS
    );

    const parsed = parseSummaryJson(aiRes.text);
    if (!parsed) {
      return fallbackResult;
    }

    const points =
      parsed.points.length > 0
        ? parsed.points
        : parsed.headline
        ? [parsed.headline]
        : [focusedBody.slice(0, 260)];

    const detailsText =
      (parsed.headline ? `${parsed.headline}\n` : "") +
      points.map((p) => `• ${p}`).join("\n");

    const result: EmailInteractionSummaryResult = {
      headline: parsed.headline || subject,
      outcome: parsed.outcome || null,
      detailsText: detailsText.trim(),
      summaryPointsJson: JSON.stringify(points),
      rawText: rawTranscript,
      usedAi: true,
    };

    if (EMAIL_SUMMARY_CACHE.size >= 100) {
      const oldestKey = EMAIL_SUMMARY_CACHE.keys().next().value;
      if (oldestKey) EMAIL_SUMMARY_CACHE.delete(oldestKey);
    }
    EMAIL_SUMMARY_CACHE.set(cacheKey, {
      result,
      expiresAt: now + EMAIL_SUMMARY_CACHE_TTL_MS,
    });

    return result;
  } catch (err) {
    console.warn("[emailSummarizer] Falling back to clean text excerpt:", err);
    return fallbackResult;
  }
}
