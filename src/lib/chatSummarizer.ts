import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { generateAiText } from "@/lib/ai";
import { getCurrentTenantId } from "@/lib/tenantContext";
import { withResolvedTenant } from "@/lib/tenantRequest";
import {
  CHAT_SUMMARY_SYSTEM_PROMPT,
  buildChatSummaryPrompt,
  CALL_TRANSCRIPT_SUMMARY_SYSTEM_PROMPT,
  buildCallSummaryPrompt,
  SMS_THREAD_SUMMARY_SYSTEM_PROMPT,
  buildSmsSummaryPrompt,
  GENERAL_INTERACTION_SUMMARY_SYSTEM_PROMPT,
  buildGeneralInteractionSummaryPrompt,
} from "@/lib/aiPrompts";
import { recordLeadInteraction, resolveStructuredAttribution } from "@/lib/interactionLogger";

export type SummaryTriggerReason =
  | "resolved"
  | "visitor_left"
  | "csat"
  | "converted"
  | "manual_call"
  | "manual_sms";

const MANUAL_SUMMARY_CACHE = new Map<
  string,
  {
    result: { title: string; outcome: string | null; points: string[]; aiModel: string | null };
    expiresAt: number;
  }
>();

function withAiTimeout<T>(promise: Promise<T>, timeoutMs = 7000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("AI summarization timed out")), timeoutMs);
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

function getTenantScopedVisitorKey(visitorId: string, explicitTenantId?: string): string {
  const tenantId = explicitTenantId || getCurrentTenantId() || "omni-tenant-01";
  return `${tenantId}:${visitorId}`;
}

// Prevent concurrent duplicate summarizations for the same tenant + visitorId
const inFlightVisitors = new Set<string>();

// Debounced timers when a visitor closes/leaves a browser tab so normal
// page-to-page navigations (where visitor returns within ~20s) do NOT trigger AI calls.
const pendingLeaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

const LEAVE_SUMMARY_DELAY_MS = 20_000;

/**
 * Cancels any pending visitor_left auto-summary timer (called whenever the
 * visitor returns, polls, navigates pages, or sends a new message).
 */
export function cancelPendingVisitorLeaveSummary(visitorId: string, explicitTenantId?: string) {
  const key = getTenantScopedVisitorKey(visitorId, explicitTenantId);
  const existing = pendingLeaveTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    pendingLeaveTimers.delete(key);
  }
}

/**
 * Schedules a delayed auto-summary when the visitor's browser sends `leave_page`.
 * If the visitor stays offline after 20 seconds and has unsummarized dialogue,
 * a new timeline point is created automatically inside the visitor's tenant DB context.
 */
export function scheduleVisitorLeaveSummary(visitorId: string, explicitTenantId?: string) {
  const tenantId = explicitTenantId || getCurrentTenantId() || "omni-tenant-01";
  const key = getTenantScopedVisitorKey(visitorId, tenantId);
  cancelPendingVisitorLeaveSummary(visitorId, tenantId);

  const timer = setTimeout(async () => {
    pendingLeaveTimers.delete(key);
    try {
      await withResolvedTenant(tenantId, async () => {
        const visitor = await prisma.liveVisitor.findUnique({
          where: { id: visitorId },
          select: { id: true, isOnline: true, lastActive: true },
        });
        if (!visitor) return;

        const msSinceActive = Date.now() - new Date(visitor.lastActive).getTime();
        if (visitor.isOnline && msSinceActive < 15_000) {
          return;
        }

        await summarizeAndSaveVisitorChat({
          visitorId,
          reason: "visitor_left",
        });
      });
    } catch (err) {
      console.warn("[AutoChatSummary] Deferred visitor_left summary skipped:", err);
    }
  }, LEAVE_SUMMARY_DELAY_MS);

  if (typeof (timer as any).unref === "function") {
    (timer as any).unref();
  }
  pendingLeaveTimers.set(key, timer);
}

/**
 * Finds all visitor IDs (and any resolved Lead ID) belonging to the same person
 * across sessions so website chats, calls, and SMS stay in one unified timeline.
 */
export async function resolveRelatedVisitorIds(visitorId: string): Promise<{
  currentVisitor: Awaited<ReturnType<typeof prisma.liveVisitor.findUnique>>;
  relatedVisitorIds: string[];
  resolvedLeadId: string | null;
}> {
  const currentVisitor = await prisma.liveVisitor.findUnique({
    where: { id: visitorId },
  });

  if (!currentVisitor) {
    return { currentVisitor: null, relatedVisitorIds: [visitorId], resolvedLeadId: null };
  }

  let resolvedLeadId: string | null = currentVisitor.leadId || null;
  if (!resolvedLeadId && (currentVisitor.email || currentVisitor.phone)) {
    const matchedLead = await prisma.lead
      .findFirst({
        where: {
          ...(currentVisitor.brandId
            ? { brandId: currentVisitor.brandId }
            : currentVisitor.brandName
            ? { brandName: currentVisitor.brandName }
            : {}),
          OR: [
            { visitorId: currentVisitor.id },
            ...(currentVisitor.email ? [{ emailAddress: currentVisitor.email }] : []),
            ...(currentVisitor.phone ? [{ phoneNumber: currentVisitor.phone }] : []),
          ],
        },
        select: { id: true },
      })
      .catch(() => null);
    if (matchedLead) {
      resolvedLeadId = matchedLead.id;
    }
  }

  const orConditions: any[] = [];
  if (resolvedLeadId) orConditions.push({ leadId: resolvedLeadId });
  if (currentVisitor.email) orConditions.push({ email: currentVisitor.email });
  if (currentVisitor.phone) orConditions.push({ phone: currentVisitor.phone });

  if (orConditions.length === 0) {
    return {
      currentVisitor,
      relatedVisitorIds: [currentVisitor.id],
      resolvedLeadId,
    };
  }

  const related = await prisma.liveVisitor.findMany({
    where: {
      ...(currentVisitor.brandId
        ? { brandId: currentVisitor.brandId }
        : currentVisitor.brandName
        ? { brandName: currentVisitor.brandName }
        : {}),
      OR: orConditions,
    },
    select: { id: true },
  });

  const ids = Array.from(
    new Set([
      currentVisitor.id,
      ...related.map((v) => v.id),
      ...(resolvedLeadId ? [`lead-${resolvedLeadId}`] : []),
    ])
  );
  return { currentVisitor, relatedVisitorIds: ids, resolvedLeadId };
}

function parseAiSummaryJson(
  rawText: string,
  fallbackTitle: string,
  fallbackOutcome?: string | null
): { title: string; outcome: string | null; points: string[] } {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const tryExtractJson = (candidate: string) => {
    const parsed = JSON.parse(candidate);
    const title = String(parsed?.title || fallbackTitle).trim() || fallbackTitle;
    const outcomeRaw = parsed?.outcome ?? fallbackOutcome ?? null;
    const outcome = outcomeRaw ? String(outcomeRaw).trim() : null;
    const points = Array.isArray(parsed?.points)
      ? parsed.points
          .map((p: unknown) =>
            String(p || "")
              .replace(/^[-•*\d.)\s]+/, "")
              .trim()
          )
          .filter(Boolean)
          .slice(0, 8)
      : [];

    if (points.length > 0) {
      return { title, outcome, points };
    }
    return null;
  };

  try {
    const direct = tryExtractJson(cleaned);
    if (direct) return direct;
  } catch {
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        const inner = tryExtractJson(cleaned.slice(first, last + 1));
        if (inner) return inner;
      } catch {}
    }
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*\d.)\s]+/, "").trim())
    .filter((line) => line.length > 4)
    .slice(0, 6);

  return {
    title: fallbackTitle,
    outcome: fallbackOutcome || null,
    points: lines.length > 0 ? lines : ["Conversation concluded without detailed notes."],
  };
}

/**
 * Mirrors a ChatSummary (usually auto-created when a live chat ends) into
 * LeadInteraction so Lead cards & Negotiation Timeline always stay 100% synced.
 */
export async function syncSingleChatSummaryToLeadInteraction(
  summary: {
    id: string;
    visitorId: string;
    leadId: string | null;
    interactionId: string | null;
    brandId: string | null;
    brandName: string;
    authorName: string;
    repPseudonym: string | null;
    repRealName: string | null;
    channel: string;
    direction: string | null;
    title: string;
    summaryPointsJson: string;
    rawTranscript: string | null;
    outcome: string | null;
    endedAt: Date;
  },
  explicitLeadId?: string | null
) {
  const targetLeadId = explicitLeadId || summary.leadId;
  if (!targetLeadId) return null;

  // Already mirrored either forward (interactionId) or reverse (sourceChatSummaryId)
  if (summary.interactionId) return null;

  const existing = await prisma.leadInteraction
    .findFirst({
      where: {
        leadId: targetLeadId,
        sourceChatSummaryId: summary.id,
      },
      select: { id: true },
    })
    .catch(() => null);

  if (existing) {
    await prisma.chatSummary
      .update({
        where: { id: summary.id },
        data: { interactionId: existing.id, leadId: targetLeadId },
      })
      .catch(() => {});
    return existing;
  }

  let points: string[] = [];
  try {
    const parsed = JSON.parse(summary.summaryPointsJson || "[]");
    if (Array.isArray(parsed)) points = parsed.map(String).filter(Boolean);
  } catch {}

  const detailsText =
    points.length > 0 ? points.map((p) => `• ${p}`).join("\n") : summary.title;

  const actorLabel =
    summary.repPseudonym && summary.repRealName
      ? `${summary.repPseudonym} (${summary.repRealName})`
      : summary.repPseudonym || summary.repRealName || summary.authorName;

  const created = await recordLeadInteraction({
    leadId: targetLeadId,
    type:
      summary.channel === "Phone Call"
        ? summary.direction === "inbound"
          ? "call_inbound"
          : "call_outbound"
        : summary.channel === "Text / SMS"
        ? summary.direction === "inbound"
          ? "sms_inbound"
          : "sms_outbound"
        : "website_chat",
    direction: (summary.direction as any) || "inbound",
    channel: summary.channel || "Website Chat",
    summary: `Chat Summary: ${summary.title}`,
    details: detailsText,
    outcome: summary.outcome || "Conversation Completed",
    brandId: summary.brandId,
    brandName: summary.brandName,
    repRealName: summary.repRealName,
    pseudonym: summary.repPseudonym,
    actorName: actorLabel,
    rawTranscript: summary.rawTranscript,
    aiSummaryPointsJson: summary.summaryPointsJson,
    sourceChatSummaryId: summary.id,
    occurredAt: summary.endedAt,
  });

  await prisma.chatSummary
    .update({
      where: { id: summary.id },
      data: { interactionId: created.id, leadId: targetLeadId },
    })
    .catch(() => {});

  return created;
}

/**
 * Ensures all ChatSummary records for a Lead (including chats summarized
 * before conversion) appear inside that Lead's Interactions & Timeline.
 */
export async function syncChatSummariesToLeadInteractionsForLead(lead: {
  id: string;
  visitorId?: string | null;
  emailAddress?: string | null;
  phoneNumber?: string | null;
  brandId?: string | null;
  brandName?: string | null;
}) {
  if (!lead?.id) return;
  try {
    const visitorMatches: any[] = [{ leadId: lead.id }];
    if (lead.visitorId?.trim()) visitorMatches.push({ id: lead.visitorId.trim() });
    if (lead.emailAddress?.trim()) {
      visitorMatches.push({ email: lead.emailAddress.trim().toLowerCase() });
    }
    if (lead.phoneNumber?.trim()) {
      visitorMatches.push({ phone: lead.phoneNumber.trim() });
    }

    const matchedVisitors = await prisma.liveVisitor
      .findMany({
        where: {
          ...(lead.brandId
            ? { brandId: lead.brandId }
            : lead.brandName
            ? { brandName: lead.brandName }
            : {}),
          OR: visitorMatches,
        },
        select: { id: true },
      })
      .catch(() => []);

    const visitorIds = Array.from(
      new Set([
        ...(lead.visitorId ? [lead.visitorId] : []),
        ...matchedVisitors.map((v) => v.id),
      ])
    );

    const summaries = await prisma.chatSummary.findMany({
      where: {
        interactionId: null,
        OR: [
          { leadId: lead.id },
          ...(visitorIds.length > 0 ? [{ visitorId: { in: visitorIds } }] : []),
        ],
      },
      orderBy: { endedAt: "asc" },
    });

    for (const cs of summaries) {
      await syncSingleChatSummaryToLeadInteraction(cs, lead.id);
    }
  } catch (err) {
    console.warn("[syncChatSummariesToLeadInteractionsForLead] warning:", err);
  }
}

const lastGlobalChatSummarySyncByTenant = new Map<string, number>();

export async function syncAllPendingChatSummaryInteractions(force = false) {
  const { getCurrentTenantId } = await import("@/lib/tenantContext");
  const tenantKey = getCurrentTenantId() || "omni-tenant-01";
  const now = Date.now();
  const lastSync = lastGlobalChatSummarySyncByTenant.get(tenantKey) || 0;
  if (!force && now - lastSync < 12_000) return;
  lastGlobalChatSummarySyncByTenant.set(tenantKey, now);

  try {
    const unlinked = await prisma.chatSummary.findMany({
      where: { interactionId: null },
      orderBy: { endedAt: "desc" },
      take: 30,
    });

    for (const cs of unlinked) {
      let resolvedLeadId = cs.leadId;
      if (!resolvedLeadId) {
        const vis = await prisma.liveVisitor
          .findUnique({
            where: { id: cs.visitorId },
            select: { leadId: true, email: true, phone: true, brandId: true, brandName: true },
          })
          .catch(() => null);
        if (vis?.leadId) {
          resolvedLeadId = vis.leadId;
        } else if (vis && (vis.email || vis.phone)) {
          const leadMatch = await prisma.lead
            .findFirst({
              where: {
                OR: [
                  { visitorId: cs.visitorId },
                  ...(vis.email ? [{ emailAddress: vis.email }] : []),
                  ...(vis.phone ? [{ phoneNumber: vis.phone }] : []),
                ],
              },
              select: { id: true },
            })
            .catch(() => null);
          if (leadMatch) resolvedLeadId = leadMatch.id;
        }
      }

      if (resolvedLeadId) {
        await syncSingleChatSummaryToLeadInteraction(cs, resolvedLeadId);
      }
    }
  } catch (err) {
    console.warn("[syncAllPendingChatSummaryInteractions] error:", err);
  }
}

/**
 * Automatically summarizes newly held dialogue for a visitor whenever their
 * conversation ends (`resolved`, `visitor_left`, or `csat`), appending one
 * new timeline entry ONLY if there are unsummarized messages, and syncing to LeadInteraction.
 */
export async function summarizeAndSaveVisitorChat(params: {
  visitorId: string;
  reason?: SummaryTriggerReason;
  disposition?: string | null;
  notes?: string | null;
  repName?: string | null;
}) {
  const { visitorId, reason = "resolved", disposition, notes, repName } = params;

  if (reason !== "visitor_left") {
    cancelPendingVisitorLeaveSummary(visitorId);
  }

  const inFlightKey = getTenantScopedVisitorKey(visitorId);
  if (inFlightVisitors.has(inFlightKey)) {
    return { created: false, skipped: true, reason: "in_flight" };
  }

  inFlightVisitors.add(inFlightKey);
  try {
    const visitor = await prisma.liveVisitor.findUnique({
      where: { id: visitorId },
      include: {
        chatMessages: {
          where: { isWhisper: false },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!visitor) {
      return { created: false, skipped: true, reason: "visitor_not_found" };
    }

    const aiSettings = await prisma.aiSettings
      .findUnique({ where: { id: "global-ai-settings" } })
      .catch(() => null);

    const aiDisabled = Boolean(aiSettings && !aiSettings.isEnabled);

    const latestVisitorSummary = await prisma.chatSummary.findFirst({
      where: { visitorId, channel: "Website Chat" },
      orderBy: [{ endedAt: "desc" }, { createdAt: "desc" }],
    });

    const dialogueMsgs = visitor.chatMessages.filter(
      (m) => m.senderType === "author" || m.senderType === "rep"
    );

    const unsummarizedMsgs = latestVisitorSummary?.lastMessageAt
      ? dialogueMsgs.filter(
          (m) =>
            m.createdAt.getTime() > latestVisitorSummary.lastMessageAt!.getTime() ||
            (m.createdAt.getTime() === latestVisitorSummary.lastMessageAt!.getTime() &&
              m.id !== latestVisitorSummary.lastMessageId)
        )
      : dialogueMsgs;

    if (unsummarizedMsgs.length === 0) {
      if (
        latestVisitorSummary &&
        disposition &&
        latestVisitorSummary.outcome !== disposition
      ) {
        const updated = await prisma.chatSummary.update({
          where: { id: latestVisitorSummary.id },
          data: {
            outcome: disposition,
            triggerReason: reason,
            endedAt: new Date(),
          },
        });
        if (latestVisitorSummary.interactionId) {
          await prisma.leadInteraction
            .update({
              where: { id: latestVisitorSummary.interactionId },
              data: { outcome: disposition },
            })
            .catch(() => {});
        }
        return { created: false, updated: true, summary: updated };
      }
      return { created: false, skipped: true, reason: "no_new_messages" };
    }

    const totalChars = unsummarizedMsgs.reduce(
      (acc, m) => acc + (m.content?.trim().length || 0),
      0
    );
    const hasEnoughDialogue =
      unsummarizedMsgs.length >= 2 ||
      (unsummarizedMsgs.length >= 1 && totalChars >= 25);

    if (!hasEnoughDialogue) {
      return { created: false, skipped: true, reason: "insufficient_dialogue" };
    }

    const { relatedVisitorIds, resolvedLeadId } = await resolveRelatedVisitorIds(visitorId);
    const existingCount = await prisma.chatSummary.count({
      where: {
        OR: [
          { visitorId: { in: relatedVisitorIds } },
          ...(resolvedLeadId ? [{ leadId: resolvedLeadId }] : []),
        ],
      },
    });
    const conversationNumber = existingCount + 1;

    const repAttr = await resolveStructuredAttribution({
      userId: visitor.assignedRepId || visitor.entertainedById || null,
      brandId: visitor.brandId,
      brandName: visitor.brandName,
      explicitPersona: repName || visitor.assignedRepName || visitor.entertainedBy,
    });

    const effectivePseudonym =
      repAttr.pseudonym ||
      repName ||
      visitor.assignedRepName ||
      visitor.entertainedBy ||
      "Sales Representative";
    const effectiveDisposition = disposition ?? visitor.resolutionDisposition ?? null;
    const effectiveResNotes = notes ?? visitor.resolutionNotes ?? null;

    const transcriptLines = unsummarizedMsgs.map((m) => {
      const time = m.createdAt.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      const roleTag = m.senderType === "author" ? "Author" : "Rep";
      return `[${time}] ${roleTag} (${m.senderName}): ${m.content.trim()}`;
    });
    let transcriptText = transcriptLines.join("\n");
    if (transcriptText.length > 12_000) {
      transcriptText = `...(earlier lines trimmed)\n${transcriptText.slice(-11_500)}`;
    }

    const prompt = buildChatSummaryPrompt({
      brandName: visitor.brandName,
      authorName: visitor.authorName,
      repName: effectivePseudonym,
      disposition: effectiveDisposition,
      closerNotes: visitor.closerNotes,
      resolutionNotes: effectiveResNotes,
      conversationNumber,
      transcriptText,
    });

    let parsed: { title: string; outcome: string | null; points: string[] };
    let aiModelUsed: string | null = null;

    const buildCondensedFallback = () => {
      const meaningfulAuthor = unsummarizedMsgs
        .filter(
          (m) =>
            m.senderType === "author" &&
            m.content.trim().length > 2 &&
            !/^(hi|hello|hey|ok|okay|yes|no|thanks|thank you)[!.\s]*$/i.test(m.content.trim())
        )
        .map((m) => m.content.trim());
      const topicLine =
        meaningfulAuthor.length > 0
          ? `Lead discussed: ${meaningfulAuthor.slice(0, 3).join(" • ").slice(0, 220)}`
          : `Website chat held across ${unsummarizedMsgs.length} message(s) with ${effectivePseudonym}`;
      return {
        title:
          meaningfulAuthor[0] && meaningfulAuthor[0].length <= 60
            ? `Website Chat: ${meaningfulAuthor[0]}`
            : `Website Chat #${conversationNumber} with ${visitor.authorName}`,
        outcome: effectiveDisposition || "Chat Completed",
        points: [
          topicLine,
          `Participants: ${visitor.authorName} & ${effectivePseudonym} (${unsummarizedMsgs.length} messages)`,
        ],
      };
    };

    if (!aiDisabled) {
      try {
        const aiResult = await withAiTimeout(
          generateAiText({
            systemPrompt: CHAT_SUMMARY_SYSTEM_PROMPT,
            prompt,
            temperature: 0.2,
            maxTokens: 512,
            jsonMode: true,
          }),
          15000
        );
        parsed = parseAiSummaryJson(
          aiResult.text,
          `Conversation #${conversationNumber}`,
          effectiveDisposition
        );
        aiModelUsed = aiResult.model;
      } catch (aiErr) {
        console.warn("[AutoChatSummary] AI call failed/timed out, using condensed summary:", aiErr);
        parsed = buildCondensedFallback();
      }
    } else {
      parsed = buildCondensedFallback();
    }

    const lastMsg = unsummarizedMsgs[unsummarizedMsgs.length - 1];

    const createdSummary = await prisma.chatSummary.create({
      data: {
        visitorId: visitor.id,
        leadId: resolvedLeadId,
        brandId: visitor.brandId || null,
        brandName: visitor.brandName,
        authorName: visitor.authorName,
        repPseudonym: effectivePseudonym,
        repRealName: repAttr.repRealName,
        channel: "Website Chat",
        direction: "inbound",
        conversationNumber,
        title: parsed.title,
        summaryPointsJson: JSON.stringify(parsed.points),
        rawTranscript: transcriptText,
        outcome: effectiveDisposition || parsed.outcome,
        triggerReason: reason,
        messageCount: unsummarizedMsgs.length,
        lastMessageId: lastMsg.id,
        lastMessageAt: lastMsg.createdAt,
        aiModel: aiModelUsed,
        endedAt: new Date(),
      },
    });

    // Sync into LeadInteraction if this visitor is linked to a CRM Lead
    if (resolvedLeadId) {
      await syncSingleChatSummaryToLeadInteraction(createdSummary, resolvedLeadId);
    }

    return {
      created: true,
      summary: createdSummary,
    };
  } catch (err) {
    console.warn("[AutoChatSummary] Failed to generate chat summary:", err);
    return {
      created: false,
      skipped: false,
      error: err instanceof Error ? err.message : "Summarization error",
    };
  } finally {
    inFlightVisitors.delete(inFlightKey);
  }
}

/**
 * Generates an AI bullet-point summary once for any pasted Phone Call transcript,
 * SMS/Text exchange, or detailed Meeting/Email/Interaction note when recording a Lead Interaction.
 */
export async function summarizeManualTranscript(params: {
  channel: string;
  brandName: string;
  authorName: string;
  repName?: string | null;
  direction?: string | null;
  outcome?: string | null;
  notes?: string | null;
  rawTranscript: string;
}): Promise<{
  title: string;
  outcome: string | null;
  points: string[];
  aiModel: string | null;
}> {
  const cleanTranscript = params.rawTranscript.trim();
  const isSms = /sms|text/i.test(params.channel);
  const isCall = /call|phone|voice/i.test(params.channel);
  const fallbackTitle = isSms
    ? `${params.channel} Conversation with ${params.authorName}`
    : isCall
    ? `Call with ${params.authorName}`
    : `${params.channel || "Interaction"} with ${params.authorName}`;

  if (!cleanTranscript) {
    return {
      title: fallbackTitle,
      outcome: params.outcome || null,
      points: [],
      aiModel: null,
    };
  }

  let trimmed = cleanTranscript;
  if (trimmed.length > 14_000) {
    trimmed = `...(earlier lines trimmed)\n${trimmed.slice(-13_500)}`;
  }

  const cacheKey = crypto
    .createHash("sha256")
    .update(
      `${params.channel}|${params.direction || ""}|${params.outcome || ""}|${trimmed.slice(0, 1500)}`
    )
    .digest("hex");
  const now = Date.now();
  const cached = MANUAL_SUMMARY_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }

  try {
    const systemPrompt = isSms
      ? SMS_THREAD_SUMMARY_SYSTEM_PROMPT
      : isCall
      ? CALL_TRANSCRIPT_SUMMARY_SYSTEM_PROMPT
      : GENERAL_INTERACTION_SUMMARY_SYSTEM_PROMPT;

    const promptInput = {
      brandName: params.brandName,
      authorName: params.authorName,
      repName: params.repName,
      direction: params.direction,
      selectedOutcome: params.outcome,
      repNotes: params.notes,
      pastedTranscript: trimmed,
    };

    const prompt = isSms
      ? buildSmsSummaryPrompt(promptInput)
      : isCall
      ? buildCallSummaryPrompt(promptInput)
      : buildGeneralInteractionSummaryPrompt({ ...promptInput, channel: params.channel });

    const aiResult = await withAiTimeout(
      generateAiText({
        systemPrompt,
        prompt,
        temperature: 0.2,
        maxTokens: 512,
        jsonMode: true,
      }),
      15000
    );

    const parsed = parseAiSummaryJson(
      aiResult.text,
      fallbackTitle,
      params.outcome || null
    );

    const result = {
      title: parsed.title,
      outcome: params.outcome || parsed.outcome,
      points: parsed.points,
      aiModel: aiResult.model,
    };

    if (MANUAL_SUMMARY_CACHE.size >= 100) {
      const oldestKey = MANUAL_SUMMARY_CACHE.keys().next().value;
      if (oldestKey) MANUAL_SUMMARY_CACHE.delete(oldestKey);
    }
    MANUAL_SUMMARY_CACHE.set(cacheKey, { result, expiresAt: now + 10 * 60 * 1000 });

    return result;
  } catch (err) {
    console.warn("[ManualTranscriptSummary] AI failed, saving fallback points:", err);
    const fallbackLines = cleanTranscript
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 4)
      .map((l) => (l.length > 160 ? `${l.slice(0, 157)}...` : l));
    return {
      title: fallbackTitle,
      outcome: params.outcome || null,
      points:
        fallbackLines.length > 0
          ? fallbackLines
          : ["Notes saved (AI summary unavailable)."],
      aiModel: null,
    };
  }
}

/**
 * Syncs a recorded Lead Interaction (typically a Call with transcript or SMS thread)
 * into the unified ChatSummary timeline so 3-dots -> Chat Summary shows it seamlessly.
 */
export async function syncInteractionToChatSummary(params: {
  lead: {
    id: string;
    visitorId?: string | null;
    authorName: string;
    emailAddress?: string | null;
    phoneNumber?: string | null;
    brandId?: string | null;
    brandName: string;
  };
  interaction: {
    id: string;
    channel: string;
    direction: string;
    summary: string;
    outcome?: string | null;
    brandId?: string | null;
    brandName?: string | null;
    repRealName?: string | null;
    pseudonym?: string | null;
    occurredAt: Date;
    rawTranscript?: string | null;
  };
  title: string;
  points: string[];
  aiModel?: string | null;
}) {
  const { lead, interaction, title, points, aiModel } = params;

  const existing = await prisma.chatSummary
    .findFirst({
      where: { interactionId: interaction.id },
      select: { id: true },
    })
    .catch(() => null);
  if (existing) return null;

  // Locate primary visitorId for this lead if one exists, else virtual "lead-{id}" key
  let targetVisitorId = lead.visitorId?.trim() || null;
  if (!targetVisitorId) {
    const vis = await prisma.liveVisitor
      .findFirst({
        where: {
          OR: [
            { leadId: lead.id },
            ...(lead.emailAddress ? [{ email: lead.emailAddress }] : []),
            ...(lead.phoneNumber ? [{ phone: lead.phoneNumber }] : []),
          ],
        },
        orderBy: { lastActive: "desc" },
        select: { id: true },
      })
      .catch(() => null);
    targetVisitorId = vis?.id || `lead-${lead.id}`;
  }

  const existingCount = await prisma.chatSummary.count({
    where: {
      OR: [{ leadId: lead.id }, { visitorId: targetVisitorId }],
    },
  });

  const lineCount = interaction.rawTranscript
    ? interaction.rawTranscript
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean).length
    : points.length;

  const isSms = /sms|text/i.test(interaction.channel);

  const created = await prisma.chatSummary.create({
    data: {
      visitorId: targetVisitorId,
      leadId: lead.id,
      interactionId: interaction.id,
      brandId: interaction.brandId || lead.brandId || null,
      brandName: interaction.brandName || lead.brandName,
      authorName: lead.authorName,
      repPseudonym: interaction.pseudonym || null,
      repRealName: interaction.repRealName || null,
      channel: interaction.channel,
      direction: interaction.direction,
      conversationNumber: existingCount + 1,
      title: title || interaction.summary,
      summaryPointsJson: JSON.stringify(points),
      rawTranscript: interaction.rawTranscript || null,
      outcome: interaction.outcome || null,
      triggerReason: isSms ? "manual_sms" : "manual_call",
      messageCount: lineCount,
      aiModel: aiModel || null,
      endedAt: interaction.occurredAt,
    },
  });

  return created;
}
