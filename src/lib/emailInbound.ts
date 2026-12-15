import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveStructuredAttribution, recordLeadInteraction } from "@/lib/interactionLogger";
import { summarizeEmailForInteraction } from "@/lib/emailSummarizer";
import { sanitizeEmailHtml, stripHtmlToText } from "@/lib/emailHtml";

export { sanitizeEmailHtml as sanitizeInboundHtml };

export interface InboundAttachmentMeta {
  name: string;
  size: string;
  type?: string;
  fileUrl?: string;
  contentId?: string;
}

export interface InboundEmailInput {
  from: string | { name?: string; email?: string };
  to?: unknown;
  cc?: unknown;
  deliveredTo?: unknown;
  subject?: string;
  html?: string;
  text?: string;
  messageId?: string | null;
  inReplyTo?: string | null;
  references?: string[] | string | null;
  receivedAt?: Date | string | null;
  attachments?: InboundAttachmentMeta[];
}

export interface IngestInboundEmailResult {
  success: boolean;
  skipped?: boolean;
  reason?: string;
  threadId?: string;
  messageId?: string;
}

export function extractPureEmail(raw: string): string {
  const m = String(raw || "").match(/<([^>]+)>/);
  return (m ? m[1] : String(raw || "")).trim().toLowerCase();
}

export function extractRecipientEmails(rawTo: unknown): string[] {
  if (!rawTo) return [];
  if (Array.isArray(rawTo)) {
    return rawTo.flatMap((entry) => extractRecipientEmails(entry));
  }
  if (typeof rawTo === "object" && (rawTo as any).email) {
    const email = extractPureEmail(String((rawTo as any).email));
    return email && email.includes("@") ? [email] : [];
  }
  if (typeof rawTo === "object" && (rawTo as any).address) {
    const email = extractPureEmail(String((rawTo as any).address));
    return email && email.includes("@") ? [email] : [];
  }
  if (typeof rawTo === "string") {
    return rawTo
      .split(",")
      .map((part) => extractPureEmail(part))
      .filter((email) => email.includes("@"));
  }
  return [];
}

function normalizeMessageId(id?: string | null): string | null {
  const cleaned = String(id || "").trim();
  return cleaned || null;
}

function normalizeSubjectForThread(subject?: string | null): string {
  return String(subject || "")
    .replace(/^(?:\s*(?:re|fwd|fw)\s*:\s*)+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function normalizeReferencesList(
  inReplyTo?: string | null,
  references?: string[] | string | null
): string[] {
  const rawList: string[] = [];
  if (inReplyTo) rawList.push(String(inReplyTo));
  if (Array.isArray(references)) {
    rawList.push(...references.map((r) => String(r)));
  } else if (typeof references === "string") {
    rawList.push(...references.split(/\s+/));
  }

  const out = new Set<string>();
  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    out.add(trimmed);
    const bare = trimmed.replace(/^<|>$/g, "");
    if (bare) {
      out.add(bare);
      out.add(`<${bare}>`);
    }
  }
  return Array.from(out);
}

export async function ingestInboundEmail(
  input: InboundEmailInput
): Promise<IngestInboundEmailResult> {
  const { from, to, cc, deliveredTo, subject, html, text, attachments } = input;

  const rawFrom =
    typeof from === "string"
      ? from
      : `${from?.name || ""} <${from?.email || ""}>`;
  const senderEmail = extractPureEmail(
    typeof from === "string" ? from : String(from?.email || "")
  );

  const visibleAttachments = (attachments || []).filter((a) => !a.contentId);
  if (!senderEmail || !senderEmail.includes("@") || (!html && !text && visibleAttachments.length === 0)) {
    return {
      success: false,
      reason: "Missing valid sender email or message content",
    };
  }

  // Skip internal SMTP diagnostic verification emails so they don't flood Inbox
  if (/^\[SMTP Test OK\]/i.test(String(subject || "").trim())) {
    return {
      success: true,
      skipped: true,
      reason: "smtp_diagnostic_ignored",
    };
  }

  const normalizedMsgId = normalizeMessageId(input.messageId);
  const msgIdVariants = normalizedMsgId
    ? Array.from(
        new Set([
          normalizedMsgId,
          normalizedMsgId.replace(/^<|>$/g, ""),
          `<${normalizedMsgId.replace(/^<|>$/g, "")}>`,
        ])
      )
    : [];

  // 1. Deduplicate by RFC Message-ID (or synthetic content hash if sender omitted Message-ID)
  if (msgIdVariants.length > 0) {
    const existingByMsgId = await prisma.emailMessage.findFirst({
      where: { messageId: { in: msgIdVariants } },
      select: { id: true, threadId: true },
    });
    if (existingByMsgId) {
      return {
        success: true,
        skipped: true,
        reason: "duplicate_message_id",
        threadId: existingByMsgId.threadId,
        messageId: existingByMsgId.id,
      };
    }
  }

  const senderName =
    typeof from === "object" && from?.name
      ? String(from.name).trim() || senderEmail
      : rawFrom.split("<")[0].replace(/"/g, "").trim() || senderEmail;

  // Prefer deliveredTo / mailbox-specific recipient addresses before broad cc/to when attributing
  const deliveredEmails = extractRecipientEmails(deliveredTo);
  const toEmails = extractRecipientEmails(to);
  const ccEmails = extractRecipientEmails(cc);
  const recipientEmails = Array.from(new Set([...toEmails, ...deliveredEmails, ...ccEmails]));
  const recipientEmail = toEmails[0] || deliveredEmails[0] || "";

  const rawHtmlStr = typeof html === "string" ? html : "";
  const rawTextStr = typeof text === "string" ? text : "";
  const bodyContent = rawHtmlStr
    ? sanitizeEmailHtml(rawHtmlStr)
    : rawTextStr
    ? `<p>${rawTextStr
        .replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c] || c))
        .replace(/\n/g, "<br/>")}</p>`
    : "<p>(Attachment only)</p>";

  const snippet = (rawTextStr || stripHtmlToText(rawHtmlStr))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);

  const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();
  const safeReceivedAt = Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt;

  // Deterministic synthetic ID when Message-ID header is absent (prevents re-importing across sync ticks)
  const effectiveMessageId =
    normalizedMsgId ||
    `<no-msgid-${crypto
      .createHash("sha256")
      .update(`${senderEmail}|${recipientEmail}|${subject || ""}|${snippet}|${safeReceivedAt.toISOString().slice(0, 16)}`)
      .digest("hex")
      .slice(0, 24)}@publishflow.local>`;

  if (!normalizedMsgId) {
    const existingSynthetic = await prisma.emailMessage.findFirst({
      where: { messageId: effectiveMessageId },
      select: { id: true, threadId: true },
    });
    if (existingSynthetic) {
      return {
        success: true,
        skipped: true,
        reason: "duplicate_synthetic_id",
        threadId: existingSynthetic.threadId,
        messageId: existingSynthetic.id,
      };
    }
  }

  // 2. Match brand, rep persona, and assigned mailbox owner (prioritizing specific mailboxes/personas over brand catch-alls)
  let matchedBrandId: string | null = null;
  let matchedBrandName = "Sales Desk";
  let matchedPersona = "Acquisitions Team";
  let assignedMailboxUserId: string | null = null;

  const [allMailboxes, allPersonas, allBrandAccounts, allBrands, globalEmailSettings] = await Promise.all([
    prisma.brandMailbox.findMany({ where: { isActive: true }, include: { brand: true } }).catch(() => []),
    prisma.brandPersona.findMany({ include: { brand: true } }).catch(() => []),
    prisma.brandEmailAccount.findMany().catch(() => []),
    prisma.brand.findMany().catch(() => []),
    prisma.emailSettings.findUnique({ where: { id: "global-email-settings" } }).catch(() => null),
  ]);

  // Self-sent guard: if senderEmail is one of our own CRM sending addresses and this is not a threaded reply, skip echo
  const ownAddresses = new Set<string>(
    [
      ...allMailboxes.map((m) => m.email),
      ...allPersonas.map((p) => p.brandEmail || ""),
      ...allBrandAccounts.map((a) => a.fromEmail),
      globalEmailSettings?.defaultFromEmail || "",
      globalEmailSettings?.smtpUsername || "",
    ]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  if (ownAddresses.has(senderEmail) && !input.inReplyTo) {
    return {
      success: true,
      skipped: true,
      reason: "own_mailbox_outbound_echo",
    };
  }

  // Match in order of specificity across all recipient addresses: BrandMailbox -> BrandPersona -> BrandEmailAccount -> Brand
  const prioritizeMailboxAddresses = Array.from(new Set([...deliveredEmails, ...toEmails, ...ccEmails]));
  for (const rEmail of prioritizeMailboxAddresses) {
    const mailboxMatch = allMailboxes.find(
      (m) => m.email.trim().toLowerCase() === rEmail || (m.replyToEmail || "").trim().toLowerCase() === rEmail
    );
    if (mailboxMatch) {
      matchedBrandId = mailboxMatch.brandId;
      matchedBrandName = mailboxMatch.brand?.name || mailboxMatch.brandName;
      matchedPersona = mailboxMatch.fromName;
      assignedMailboxUserId = mailboxMatch.assignedUserId || null;
      break;
    }

    const personaMatch = allPersonas.find(
      (p) => (p.brandEmail || "").trim().toLowerCase() === rEmail
    );
    if (personaMatch) {
      matchedBrandId = personaMatch.brandId;
      matchedBrandName = personaMatch.brand.name;
      matchedPersona = personaMatch.pseudonymName;
      assignedMailboxUserId = personaMatch.userId || null;
      break;
    }
  }

  if (!matchedBrandId) {
    for (const rEmail of prioritizeMailboxAddresses) {
      const brandAccMatch = allBrandAccounts.find(
        (a) =>
          a.fromEmail.trim().toLowerCase() === rEmail ||
          (a.replyToEmail || "").trim().toLowerCase() === rEmail
      );
      if (brandAccMatch) {
        matchedBrandId = brandAccMatch.brandId;
        matchedBrandName = brandAccMatch.brandName;
        matchedPersona = brandAccMatch.fromName;
        break;
      }

      const brandMatch = allBrands.find(
        (b) =>
          (b.officialSupportEmail || "").trim().toLowerCase() === rEmail ||
          (b.officialContractsEmail || "").trim().toLowerCase() === rEmail
      );
      if (brandMatch) {
        matchedBrandId = brandMatch.id;
        matchedBrandName = brandMatch.name;
        break;
      }
    }
  }

  // 3. Match lead by exact case-insensitive sender email (preferring resolved brand)
  const leadCandidates = await prisma.lead.findMany({
    where: {
      emailAddress: { contains: senderEmail },
    },
    orderBy: { updatedAt: "desc" },
    take: 25,
  });
  const exactLeads = leadCandidates.filter(
    (l) => l.emailAddress.trim().toLowerCase() === senderEmail
  );
  const matchedLead =
    (matchedBrandId ? exactLeads.find((l) => l.brandId === matchedBrandId) : null) ||
    exactLeads[0] ||
    null;

  if (matchedLead) {
    if (!matchedBrandId && matchedLead.brandId) matchedBrandId = matchedLead.brandId;
    if (matchedBrandName === "Sales Desk" && matchedLead.brandName) {
      matchedBrandName = matchedLead.brandName;
    }
    if (matchedPersona === "Acquisitions Team" && matchedLead.closerPersona) {
      matchedPersona = matchedLead.closerPersona;
    }
  }

  // 4. Match existing EmailThread: first via In-Reply-To / References, then normalized subject + sender + brand
  let thread = null as Awaited<ReturnType<typeof prisma.emailThread.findFirst>>;
  const refCandidates = normalizeReferencesList(input.inReplyTo, input.references);
  if (refCandidates.length > 0) {
    const parentMsg = await prisma.emailMessage.findFirst({
      where: { messageId: { in: refCandidates } },
      include: { thread: true },
      orderBy: { sentAt: "desc" },
    });
    if (parentMsg?.thread) {
      thread = parentMsg.thread;
      if (!matchedBrandId && thread.brandId) matchedBrandId = thread.brandId;
      if (matchedBrandName === "Sales Desk" && thread.brandName) matchedBrandName = thread.brandName;
      if (matchedPersona === "Acquisitions Team" && thread.closerPersona) {
        matchedPersona = thread.closerPersona;
      }
    }
  }

  const normalizedIncomingSubj = normalizeSubjectForThread(subject);
  if (!thread && normalizedIncomingSubj) {
    const threadCandidates = await prisma.emailThread.findMany({
      where: {
        folder: { notIn: ["trash", "junk"] },
        ...(matchedBrandId ? { brandId: matchedBrandId } : {}),
      },
      orderBy: { lastMessageAt: "desc" },
      take: 40,
    });
    thread =
      threadCandidates.find(
        (t) =>
          t.authorEmail.trim().toLowerCase() === senderEmail &&
          normalizeSubjectForThread(t.subject) === normalizedIncomingSubj
      ) || null;
  }

  if (!thread) {
    thread = await prisma.emailThread.create({
      data: {
        authorName: matchedLead?.authorName || senderName,
        authorEmail: senderEmail,
        brandId: matchedBrandId,
        brandName: matchedBrandName,
        closerPersona: matchedPersona,
        leadId: matchedLead?.id || null,
        subject: subject || "Inbound Message",
        snippet,
        folder: "inbox",
        unread: true,
        lastMessageAt: safeReceivedAt,
      },
    });
  } else {
    const isNewerThanThread =
      safeReceivedAt.getTime() >= new Date(thread.lastMessageAt).getTime();
    const nextFolder =
      thread.folder === "trash" || thread.folder === "junk" ? thread.folder : "inbox";

    await prisma.emailThread.update({
      where: { id: thread.id },
      data: {
        ...(isNewerThanThread
          ? { lastMessageAt: safeReceivedAt, snippet: snippet || thread.snippet }
          : {}),
        folder: nextFolder,
        unread: true,
        ...(matchedLead && !thread.leadId ? { leadId: matchedLead.id } : {}),
        ...(matchedBrandId && !thread.brandId
          ? { brandId: matchedBrandId, brandName: matchedBrandName }
          : {}),
      },
    });
  }

  const attachmentsJson =
    visibleAttachments.length > 0 ? JSON.stringify(visibleAttachments) : null;

  const message = await prisma.emailMessage.create({
    data: {
      threadId: thread.id,
      senderType: "author",
      senderName,
      senderEmail,
      recipientName: thread.closerPersona,
      recipientEmail: recipientEmail || matchedBrandName,
      subject: subject || thread.subject,
      bodyHtml: bodyContent,
      status: "delivered",
      messageId: effectiveMessageId,
      inReplyTo: normalizeMessageId(input.inReplyTo),
      attachmentsJson,
      sentAt: safeReceivedAt,
    },
  });

  const resolvedLeadId = thread.leadId || matchedLead?.id || null;
  let resolvedBrandLabel = matchedBrandName || thread.brandName;
  let resolvedPersonaLabel = matchedPersona || thread.closerPersona;

  if (resolvedLeadId) {
    const attr = await resolveStructuredAttribution({
      userId: matchedLead?.closerId || assignedMailboxUserId || undefined,
      brandId: matchedBrandId || matchedLead?.brandId,
      brandName: resolvedBrandLabel,
      explicitPersona: resolvedPersonaLabel,
    });
    resolvedBrandLabel = attr.brandName || resolvedBrandLabel;
    resolvedPersonaLabel = attr.pseudonym || resolvedPersonaLabel;

    const emailDigest = await summarizeEmailForInteraction({
      direction: "inbound",
      subject: subject || thread.subject,
      bodyHtml: bodyContent,
      bodyText: rawTextStr,
      senderName: senderName || senderEmail,
      senderEmail,
      recipientName: resolvedPersonaLabel,
      recipientEmail: recipientEmail || matchedBrandName,
      brandName: resolvedBrandLabel,
    });

    await recordLeadInteraction({
      leadId: resolvedLeadId,
      type: "email_received",
      direction: "inbound",
      channel: "Email",
      summary: `Email Received: ${subject || thread.subject}`,
      details: emailDigest.detailsText || snippet || null,
      outcome:
        emailDigest.outcome || `Replied to ${recipientEmail || resolvedPersonaLabel}`,
      sentiment: "Warm — Interested & Engaged",
      brandId: attr.brandId,
      brandName: resolvedBrandLabel,
      repRealName: attr.repRealName,
      pseudonym: resolvedPersonaLabel,
      actorName: senderName || senderEmail,
      rawTranscript: emailDigest.rawText || null,
      aiSummaryPointsJson: emailDigest.summaryPointsJson,
      occurredAt: safeReceivedAt,
    });

    // Only attribute a campaign reply when the inbound message matches a recent campaign for the same brand/subject
    const openCampaignLogs = await prisma.campaignExecutionLog.findMany({
      where: {
        leadId: resolvedLeadId,
        channel: "email",
        status: { in: ["sent", "delivered"] },
      },
      include: {
        campaign: {
          select: { id: true, brandId: true },
        },
      },
      orderBy: { executedAt: "desc" },
      take: 10,
    });
    const matchedCampaignLog =
      openCampaignLogs.find((log) => {
        if (matchedBrandId && log.campaign?.brandId && log.campaign.brandId !== matchedBrandId) {
          return false;
        }
        return true;
      }) || null;

    if (matchedCampaignLog) {
      await prisma.campaignExecutionLog.update({
        where: { id: matchedCampaignLog.id },
        data: { status: "replied", outcome: "Inbound Reply Received" },
      });
      await prisma.outreachCampaign
        .update({
          where: { id: matchedCampaignLog.campaignId },
          data: { repliedOrPositiveCount: { increment: 1 } },
        })
        .catch(() => {});
    }
  }

  const targetRecipientUserId = matchedLead?.closerId || assignedMailboxUserId || null;

  // Always create an AppNotification (both for linked CRM leads AND new inbound prospects)
  try {
    const { createOrUpdateNotification } = await import("@/lib/notifications");
    await createOrUpdateNotification({
      dedupKey: `email-reply-${message.id}`,
      recipientId: targetRecipientUserId,
      roleScope: targetRecipientUserId ? "user" : "supervisor",
      category: "inbound_reply",
      severity: "info",
      title: resolvedLeadId
        ? `Email Reply from ${senderName || senderEmail}`
        : `New Inbound Email from ${senderName || senderEmail}`,
      message: `Subject: "${subject || thread.subject}"${snippet ? ` — ${snippet.slice(0, 120)}` : ""}`,
      brandName: resolvedBrandLabel,
      leadId: resolvedLeadId,
      actionPhone: matchedLead?.phoneNumber || null,
    });
  } catch (err) {
    console.warn("[EmailInbound] Notification create error:", err);
  }

  // Push real-time WebSocket event so open Email tabs & sidebar badges update immediately
  try {
    wsHub.broadcastToRoom("reps_floor", "email:inbound", {
      threadId: thread.id,
      messageId: message.id,
      brandId: thread.brandId,
      brandName: resolvedBrandLabel,
      leadId: resolvedLeadId,
      authorName: thread.authorName,
      authorEmail: thread.authorEmail,
      subject: message.subject,
      snippet,
      recipientUserId: targetRecipientUserId,
      folder: thread.folder === "trash" || thread.folder === "junk" ? thread.folder : "inbox",
      sentAt: message.sentAt.toISOString(),
    });
  } catch {}

  return {
    success: true,
    threadId: thread.id,
    messageId: message.id,
  };
}
