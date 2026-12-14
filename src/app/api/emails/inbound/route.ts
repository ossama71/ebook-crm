import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveStructuredAttribution, recordLeadInteraction } from "@/lib/interactionLogger";
import { apiErrorResponse } from "@/lib/apiError";
import { withResolvedTenant } from "@/lib/tenantRequest";

function extractPureEmail(raw: string): string {
  const m = raw.match(/<([^>]+)>/);
  return (m ? m[1] : raw).trim().toLowerCase();
}

function extractRecipientEmails(rawTo: unknown): string[] {
  if (!rawTo) return [];
  if (Array.isArray(rawTo)) {
    return rawTo.flatMap((entry) => extractRecipientEmails(entry));
  }
  if (typeof rawTo === "object" && (rawTo as any).email) {
    const email = extractPureEmail(String((rawTo as any).email));
    return email ? [email] : [];
  }
  if (typeof rawTo === "string") {
    return rawTo
      .split(",")
      .map((part) => extractPureEmail(part))
      .filter((email) => email.includes("@"));
  }
  return [];
}

function sanitizeInboundHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<(iframe|object|embed|form)\b[^<]*(?:(?!<\/\1>)<[^<]*)*<\/\1>/gi, "")
    .replace(/<(iframe|object|embed|meta|base)\b[^>]*\/?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "blocked:");
}

export async function POST(request: NextRequest) {
  try {
    return await withResolvedTenant(request, async () => {
    const settings = await prisma.emailSettings.findUnique({
      where: { id: "global-email-settings" },
    });

    const providedSecret =
      request.headers.get("x-webhook-secret") ||
      request.nextUrl.searchParams.get("secret");

    if (
      settings?.inboundWebhookSecret &&
      settings.inboundWebhookSecret !== "sec_inbound_omnicrm_2026"
    ) {
      if (!providedSecret || providedSecret !== settings.inboundWebhookSecret) {
        return NextResponse.json({ success: false, error: "Invalid webhook secret" }, { status: 401 });
      }
    } else {
      const sessionUser = await getSessionUser();
      if (!sessionUser || sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Inbound webhook secret must be generated in Settings → Email Infrastructure before accepting external webhooks." },
          { status: 403 }
        );
      }
    }

    const body = await request.json();
    const { from, to, subject, html, text } = body;

    const rawFrom = typeof from === "string" ? from : `${from?.name || ""} <${from?.email || ""}>`;
    const senderEmail = extractPureEmail(typeof from === "string" ? from : String(from?.email || ""));
    if (!senderEmail || !senderEmail.includes("@") || (!html && !text)) {
      return NextResponse.json({ success: false, error: "Missing valid sender email or message content" }, { status: 400 });
    }

    const senderName =
      typeof from === "object" && from?.name
        ? String(from.name).trim()
        : rawFrom.split("<")[0].replace(/"/g, "").trim() || senderEmail;
    const recipientEmails = extractRecipientEmails(to);
    const recipientEmail = recipientEmails[0] || "";

    const rawHtmlStr = typeof html === "string" ? html : "";
    const rawTextStr = typeof text === "string" ? text : "";
    const bodyContent = rawHtmlStr
      ? sanitizeInboundHtml(rawHtmlStr)
      : `<p>${rawTextStr.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c] || c)).replace(/\n/g, "<br/>")}</p>`;
    const snippet = (rawTextStr || rawHtmlStr.replace(/<[^>]*>/g, " "))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 140);

    // Match brand & rep persona from recipient address (`to`)
    let matchedBrandId: string | null = null;
    let matchedBrandName = "Sales Desk";
    let matchedPersona = "Acquisitions Team";

    if (recipientEmails.length > 0) {
      const [allPersonas, allMailboxes, allBrandAccounts, allBrands] = await Promise.all([
        prisma.brandPersona.findMany({ include: { brand: true } }).catch(() => []),
        prisma.brandMailbox.findMany({ where: { isActive: true }, include: { brand: true } }).catch(() => []),
        prisma.brandEmailAccount.findMany().catch(() => []),
        prisma.brand.findMany().catch(() => []),
      ]);

      for (const rEmail of recipientEmails) {
        const personaMatch = allPersonas.find(
          (p) => (p.brandEmail || "").trim().toLowerCase() === rEmail
        );
        if (personaMatch) {
          matchedBrandId = personaMatch.brandId;
          matchedBrandName = personaMatch.brand.name;
          matchedPersona = personaMatch.pseudonymName;
          break;
        }

        const mailboxMatch = allMailboxes.find(
          (m) => m.email.trim().toLowerCase() === rEmail
        );
        if (mailboxMatch) {
          matchedBrandId = mailboxMatch.brandId;
          matchedBrandName = mailboxMatch.brand?.name || mailboxMatch.brandName;
          matchedPersona = mailboxMatch.fromName;
          break;
        }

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

    // Match lead by exact case-insensitive sender email (and brand if resolved)
    const leadCandidates = await prisma.lead.findMany({
      where: {
        emailAddress: { contains: senderEmail },
        ...(matchedBrandId ? { brandId: matchedBrandId } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: 10,
    });
    const matchedLead =
      leadCandidates.find((l) => l.emailAddress.trim().toLowerCase() === senderEmail) || null;

    if (matchedLead) {
      if (!matchedBrandId && matchedLead.brandId) matchedBrandId = matchedLead.brandId;
      matchedBrandName = matchedLead.brandName || matchedBrandName;
      matchedPersona = matchedLead.closerPersona || matchedPersona;
    }

    // Find existing thread by exact case-insensitive authorEmail + brand
    const threadCandidates = await prisma.emailThread.findMany({
      where: {
        authorEmail: { contains: senderEmail },
        ...(matchedBrandId ? { brandId: matchedBrandId } : {}),
      },
      orderBy: { lastMessageAt: "desc" },
      take: 10,
    });
    let thread =
      threadCandidates.find((t) => t.authorEmail.trim().toLowerCase() === senderEmail) || null;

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
        },
      });
    } else {
      await prisma.emailThread.update({
        where: { id: thread.id },
        data: {
          lastMessageAt: new Date(),
          snippet,
          folder: "inbox",
          unread: true,
        },
      });
    }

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
      },
    });

    const resolvedLeadId = thread.leadId || matchedLead?.id || null;
    if (resolvedLeadId) {
      const attr = await resolveStructuredAttribution({
        userId: matchedLead?.closerId || undefined,
        brandId: matchedBrandId || matchedLead?.brandId,
        brandName: matchedBrandName || matchedLead?.brandName,
        explicitPersona: matchedPersona,
      });
      await recordLeadInteraction({
        leadId: resolvedLeadId,
        type: "email_received",
        direction: "inbound",
        channel: "Email",
        summary: `Email Received: ${subject || thread.subject}`,
        details: snippet || null,
        outcome: `Replied to ${recipientEmail || attr.pseudonym || matchedPersona}`,
        sentiment: "Warm — Interested & Engaged",
        brandId: attr.brandId,
        brandName: attr.brandName || matchedBrandName,
        repRealName: attr.repRealName,
        pseudonym: attr.pseudonym || matchedPersona,
        actorName: senderName || senderEmail,
        occurredAt: new Date(),
      });

      // Mark open campaign email logs for this lead as replied and increment campaign reply counts
      const pendingLogs = await prisma.campaignExecutionLog.findMany({
        where: { leadId: resolvedLeadId, channel: "email", status: { in: ["sent", "delivered"] } },
        select: { id: true, campaignId: true },
      });
      if (pendingLogs.length > 0) {
        await prisma.campaignExecutionLog.updateMany({
          where: { id: { in: pendingLogs.map((l) => l.id) } },
          data: { status: "replied", outcome: "Inbound Reply Received" },
        });
        const uniqueCampaignIds = Array.from(new Set(pendingLogs.map((l) => l.campaignId)));
        for (const cid of uniqueCampaignIds) {
          await prisma.outreachCampaign
            .update({
              where: { id: cid },
              data: { repliedOrPositiveCount: { increment: 1 } },
            })
            .catch(() => {});
        }
      }

      try {
        const { createOrUpdateNotification } = await import("@/lib/notifications");
        await createOrUpdateNotification({
          dedupKey: `email-reply-${message.id}`,
          recipientId: matchedLead?.closerId || null,
          roleScope: matchedLead?.closerId ? "user" : "owner",
          category: "inbound_reply",
          severity: "info",
          title: `Email Reply from ${senderName || senderEmail}`,
          message: `Subject: "${subject || thread.subject}"${snippet ? ` — ${snippet.slice(0, 120)}` : ""}`,
          brandName: attr.brandName || matchedBrandName,
          leadId: resolvedLeadId,
          actionPhone: matchedLead?.phoneNumber || null,
        });
      } catch {}
    }

    return NextResponse.json({ success: true, threadId: thread.id, messageId: message.id });
    });
  } catch (error) {
    return apiErrorResponse(error, "API emails/inbound/route.ts", "Inbound webhook processing error");
  }
}
