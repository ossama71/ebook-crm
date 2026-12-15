import { prisma } from "@/lib/prisma";
import { wsHub } from "@/lib/realtime/wsHub";
import { formatRepWithRealName } from "@/utils/repDisplay";
import { summarizeEmailForInteraction } from "@/lib/emailSummarizer";

export interface ResolvedAttribution {
  brandId: string | null;
  brandName: string | null;
  repRealName: string | null;
  pseudonym: string | null;
  actorName: string;
}

export async function resolveStructuredAttribution(params: {
  sessionUser?: {
    id?: string | null;
    realFullName?: string | null;
    westernPersonaName?: string | null;
  } | null;
  userId?: string | null;
  brandId?: string | null;
  brandName?: string | null;
  explicitPersona?: string | null;
}): Promise<ResolvedAttribution> {
  let resolvedBrandId = params.brandId || null;
  let resolvedBrandName = params.brandName?.trim() || null;

  if (!resolvedBrandId && resolvedBrandName) {
    const b = await prisma.brand
      .findFirst({ where: { name: resolvedBrandName }, select: { id: true, name: true } })
      .catch(() => null);
    if (b) {
      resolvedBrandId = b.id;
      resolvedBrandName = b.name;
    }
  } else if (resolvedBrandId && !resolvedBrandName) {
    const b = await prisma.brand
      .findUnique({ where: { id: resolvedBrandId }, select: { name: true } })
      .catch(() => null);
    if (b) resolvedBrandName = b.name;
  }

  let uid = params.sessionUser?.id || params.userId || null;
  let realFullName = params.sessionUser?.realFullName?.trim() || null;
  let userFallbackPseudo = params.sessionUser?.westernPersonaName?.trim() || null;

  if (uid && !realFullName) {
    const u = await prisma.user
      .findUnique({
        where: { id: uid },
        select: { realFullName: true, westernPersonaName: true },
      })
      .catch(() => null);
    if (u) {
      realFullName = u.realFullName?.trim() || null;
      userFallbackPseudo = u.westernPersonaName?.trim() || userFallbackPseudo;
    }
  }

  let brandPseudo: string | null = null;
  if (uid && resolvedBrandId) {
    const bp = await prisma.brandPersona
      .findUnique({
        where: { userId_brandId: { userId: uid, brandId: resolvedBrandId } },
        select: { pseudonymName: true },
      })
      .catch(() => null);
    if (bp?.pseudonymName) brandPseudo = bp.pseudonymName.trim();
  }

  const cleanExplicit =
    params.explicitPersona &&
    params.explicitPersona !== "Pending Assignment" &&
    params.explicitPersona !== "Agency Owner"
      ? params.explicitPersona.trim()
      : null;

  const cleanUserPseudo =
    userFallbackPseudo && userFallbackPseudo !== "Pending Assignment"
      ? userFallbackPseudo
      : null;

  const pseudonym = brandPseudo || cleanExplicit || cleanUserPseudo || null;
  const actorName = formatRepWithRealName(pseudonym, realFullName);

  return {
    brandId: resolvedBrandId,
    brandName: resolvedBrandName,
    repRealName: realFullName,
    pseudonym,
    actorName,
  };
}

export async function recordLeadInteraction(input: {
  leadId: string;
  type: string;
  direction?: "inbound" | "outbound" | "internal";
  channel: string;
  summary: string;
  details?: string | null;
  outcome?: string | null;
  sentiment?: string | null;
  objectionCategory?: string | null;
  campaignSegment?: string | null;
  campaignName?: string | null;
  brandId?: string | null;
  brandName?: string | null;
  repRealName?: string | null;
  pseudonym?: string | null;
  actorName: string;
  rawTranscript?: string | null;
  aiSummaryPointsJson?: string | null;
  sourceChatSummaryId?: string | null;
  occurredAt?: Date;
  skipBroadcast?: boolean;
}) {
  if (input.type === "lifecycle") {
    return recordLeadLifecycleEvent({
      leadId: input.leadId,
      eventType: "lifecycle",
      channel: input.channel,
      title: input.summary,
      details: input.details,
      outcome: input.outcome,
      brandName: input.brandName,
      repRealName: input.repRealName,
      pseudonym: input.pseudonym,
      actorName: input.actorName,
      occurredAt: input.occurredAt,
      skipBroadcast: input.skipBroadcast,
    });
  }

  const created = await prisma.leadInteraction.create({
    data: {
      leadId: input.leadId,
      type: input.type,
      direction: input.direction || "outbound",
      channel: input.channel,
      summary: input.summary,
      details: input.details || null,
      outcome: input.outcome || null,
      sentiment: input.sentiment || null,
      objectionCategory: input.objectionCategory || null,
      campaignSegment: input.campaignSegment || null,
      campaignName: input.campaignName || null,
      brandId: input.brandId || null,
      brandName: input.brandName || null,
      repRealName: input.repRealName || null,
      pseudonym: input.pseudonym || null,
      actorName: input.actorName,
      rawTranscript: input.rawTranscript || null,
      aiSummaryPointsJson: input.aiSummaryPointsJson || null,
      sourceChatSummaryId: input.sourceChatSummaryId || null,
      occurredAt: input.occurredAt || new Date(),
    },
  });

  if (!input.skipBroadcast) {
    try {
      wsHub.broadcastToRoom("reps_floor", "lead:updated", { leadId: input.leadId });
    } catch {}
  }

  return created;
}

export async function recordLeadLifecycleEvent(input: {
  leadId: string;
  eventType: string;
  channel?: string | null;
  title: string;
  details?: string | null;
  outcome?: string | null;
  brandName?: string | null;
  repRealName?: string | null;
  pseudonym?: string | null;
  actorName: string;
  occurredAt?: Date;
  skipBroadcast?: boolean;
}) {
  const created = await prisma.leadLifecycleEvent.create({
    data: {
      leadId: input.leadId,
      eventType: input.eventType,
      channel: input.channel || "System",
      title: input.title,
      details: input.details || null,
      outcome: input.outcome || null,
      brandName: input.brandName || null,
      repRealName: input.repRealName || null,
      pseudonym: input.pseudonym || null,
      actorName: input.actorName,
      occurredAt: input.occurredAt || new Date(),
    },
  });

  if (!input.skipBroadcast) {
    try {
      wsHub.broadcastToRoom("reps_floor", "lead:updated", { leadId: input.leadId });
    } catch {}
  }

  return created;
}

/**
 * Ensures any EmailMessage (sent or inbound reply) stored on EmailThreads matching this lead
 * is persisted once inside LeadInteraction with Brand + Rep + Pseudonym attribution.
 */
export async function syncEmailMessagesToInteractionsForLead(lead: {
  id: string;
  emailAddress?: string | null;
  brandId?: string | null;
  brandName?: string | null;
  closerId?: string | null;
  closerPersona?: string | null;
}) {
  const emailLower = (lead.emailAddress || "").trim().toLowerCase();
  if (!lead.id || (!emailLower && !lead.id)) return;

  try {
    const threads = await prisma.emailThread.findMany({
      where: {
        OR: [
          { leadId: lead.id },
          ...(emailLower ? [{ authorEmail: emailLower }] : []),
        ],
      },
      include: {
        messages: {
          where: { status: { notIn: ["draft", "queued", "failed"] } },
          orderBy: { sentAt: "asc" },
        },
      },
    });

    if (threads.length === 0) return;

    const existingEmailInteractions = await prisma.leadInteraction.findMany({
      where: {
        leadId: lead.id,
        type: { in: ["email_sent", "email_received"] },
      },
      select: { type: true, summary: true, occurredAt: true, details: true },
    });

    const existingKeys = new Set(
      existingEmailInteractions.map((i) => {
        const minuteBucket = Math.floor(new Date(i.occurredAt).getTime() / 60000);
        return `${i.type}:${(i.summary || "").toLowerCase()}:${minuteBucket}`;
      })
    );
    const existingSubjectDir = new Set(
      existingEmailInteractions.map((i) => {
        const cleanSummary = (i.summary || "")
          .replace(/^\[Campaign:[^\]]+\]\s*/i, "")
          .toLowerCase();
        return `${i.type}:${cleanSummary}`;
      })
    );

    const assignedRepAttr = await resolveStructuredAttribution({
      userId: lead.closerId || undefined,
      brandId: lead.brandId || undefined,
      brandName: lead.brandName || undefined,
      explicitPersona: lead.closerPersona || undefined,
    });

    for (const thread of threads) {
      const threadBrandName = thread.brandName || lead.brandName || assignedRepAttr.brandName;
      const threadBrandId = thread.brandId || lead.brandId || assignedRepAttr.brandId;

      for (const msg of thread.messages || []) {
        const isInbound = msg.senderType === "author";
        const type = isInbound ? "email_received" : "email_sent";
        const subj = msg.subject || thread.subject || "Email";
        const summary = isInbound ? `Email Received: ${subj}` : `Email Sent: ${subj}`;
        const occurredAt = new Date(msg.sentAt || msg.createdAt);
        const minuteBucket = Math.floor(occurredAt.getTime() / 60000);
        const bucketKey = `${type}:${summary.toLowerCase()}:${minuteBucket}`;
        const fallbackKey = `${type}:${summary.toLowerCase()}`;

        if (existingKeys.has(bucketKey) || existingSubjectDir.has(fallbackKey)) {
          continue;
        }

        const msgPersona =
          (!isInbound ? msg.senderName : msg.recipientName) ||
          thread.closerPersona ||
          assignedRepAttr.pseudonym ||
          lead.closerPersona ||
          null;

        const emailDigest = await summarizeEmailForInteraction({
          direction: isInbound ? "inbound" : "outbound",
          subject: subj,
          bodyHtml: msg.bodyHtml,
          senderName: msg.senderName,
          senderEmail: msg.senderEmail,
          recipientName: msg.recipientName,
          recipientEmail: msg.recipientEmail,
          brandName: threadBrandName,
        });

        await prisma.leadInteraction.create({
          data: {
            leadId: lead.id,
            type,
            direction: isInbound ? "inbound" : "outbound",
            channel: "Email",
            summary,
            details: emailDigest.detailsText || thread.snippet || null,
            outcome:
              emailDigest.outcome ||
              (isInbound ? "Email Reply Received" : `Sent (${msg.senderEmail})`),
            sentiment: isInbound ? "Warm — Interested & Engaged" : null,
            brandId: threadBrandId,
            brandName: threadBrandName,
            repRealName: assignedRepAttr.repRealName,
            pseudonym: msgPersona,
            actorName: isInbound
              ? msg.senderName || msg.senderEmail
              : formatRepWithRealName(msgPersona, assignedRepAttr.repRealName),
            rawTranscript: emailDigest.rawText || null,
            aiSummaryPointsJson: emailDigest.summaryPointsJson,
            occurredAt,
          },
        });

        existingKeys.add(bucketKey);
        existingSubjectDir.add(fallbackKey);
      }
    }
  } catch (err) {
    console.warn("[syncEmailMessagesToInteractionsForLead] error:", err);
  }
}

const lastGlobalEmailSyncByTenant = new Map<string, number>();

/**
 * Throttled background-safe pass syncing any sent/inbound EmailMessages
 * on EmailThreads linked to CRM Leads into LeadInteraction records.
 */
export async function syncAllPendingEmailInteractions(force = false) {
  const { getCurrentTenantId } = await import("@/lib/tenantContext");
  const tenantKey = getCurrentTenantId() || "omni-tenant-01";
  const now = Date.now();
  const lastSync = lastGlobalEmailSyncByTenant.get(tenantKey) || 0;
  if (!force && now - lastSync < 12_000) {
    return;
  }
  lastGlobalEmailSyncByTenant.set(tenantKey, now);

  try {
    const recentThreads = await prisma.emailThread.findMany({
      orderBy: { lastMessageAt: "desc" },
      take: 40,
      select: { leadId: true, authorEmail: true },
    });

    const leadIds = new Set<string>();
    const emails = new Set<string>();
    for (const t of recentThreads) {
      if (t.leadId) leadIds.add(t.leadId);
      else if (t.authorEmail) emails.add(t.authorEmail.trim().toLowerCase());
    }

    if (leadIds.size === 0 && emails.size === 0) return;

    const matchedLeads = await prisma.lead.findMany({
      where: {
        OR: [
          ...(leadIds.size > 0 ? [{ id: { in: Array.from(leadIds) } }] : []),
          ...(emails.size > 0 ? [{ emailAddress: { in: Array.from(emails) } }] : []),
        ],
      },
      select: {
        id: true,
        emailAddress: true,
        brandId: true,
        brandName: true,
        closerId: true,
        closerPersona: true,
      },
    });

    for (const l of matchedLeads) {
      await syncEmailMessagesToInteractionsForLead(l);
    }
  } catch (err) {
    console.warn("[syncAllPendingEmailInteractions] error:", err);
  }
}
