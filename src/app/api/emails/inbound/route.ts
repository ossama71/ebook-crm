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

export async function POST(request: NextRequest) {
  try {
    return await withResolvedTenant(request, async () => {
    const settings = await prisma.emailSettings.findUnique({
      where: { id: "global-email-settings" },
    });

    const providedSecret =
      request.headers.get("x-webhook-secret") ||
      request.nextUrl.searchParams.get("secret");

    if (settings?.inboundWebhookSecret) {
      if (!providedSecret || providedSecret !== settings.inboundWebhookSecret) {
        return NextResponse.json({ success: false, error: "Invalid webhook secret" }, { status: 401 });
      }
    } else {
      const sessionUser = await getSessionUser();
      if (!sessionUser || sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Inbound webhook secret is not configured." },
          { status: 403 }
        );
      }
    }

    const body = await request.json();
    const { from, to, subject, html, text } = body;

    if (!from || (!html && !text)) {
      return NextResponse.json({ success: false, error: "Missing required inbound fields" }, { status: 400 });
    }

    const rawFrom = typeof from === "string" ? from : `${from.name || ""} <${from.email || ""}>`;
    const senderEmail = extractPureEmail(typeof from === "string" ? from : from.email || "");
    const senderName =
      typeof from === "object" && from.name
        ? from.name
        : rawFrom.split("<")[0].replace(/"/g, "").trim() || senderEmail;
    const recipientEmail = extractPureEmail(
      typeof to === "string" ? to : Array.isArray(to) ? to[0] || "" : to?.email || ""
    );

    const bodyContent = html || `<p>${String(text).replace(/\n/g, "<br/>")}</p>`;
    const snippet = (text || html.replace(/<[^>]*>/g, "")).trim().slice(0, 140);

    // Match brand & rep persona from recipient address (`to`)
    let matchedBrandId: string | null = null;
    let matchedBrandName = "Publishing Desk";
    let matchedPersona = "Acquisitions Team";

    if (recipientEmail) {
      const personaMatch = await prisma.brandPersona.findFirst({
        where: { brandEmail: recipientEmail },
        include: { brand: true },
      });
      if (personaMatch) {
        matchedBrandId = personaMatch.brandId;
        matchedBrandName = personaMatch.brand.name;
        matchedPersona = personaMatch.pseudonymName;
      } else {
        const mailboxMatch = await prisma.brandMailbox
          .findFirst({
            where: { email: recipientEmail, isActive: true },
            include: { brand: true },
          })
          .catch(() => null);
        if (mailboxMatch) {
          matchedBrandId = mailboxMatch.brandId;
          matchedBrandName = mailboxMatch.brand?.name || mailboxMatch.brandName;
          matchedPersona = mailboxMatch.fromName;
        } else {
          const brandAccMatch = await prisma.brandEmailAccount.findFirst({
            where: { OR: [{ fromEmail: recipientEmail }, { replyToEmail: recipientEmail }] },
          });
          if (brandAccMatch) {
            matchedBrandId = brandAccMatch.brandId;
            matchedBrandName = brandAccMatch.brandName;
            matchedPersona = brandAccMatch.fromName;
          } else {
            const brandMatch = await prisma.brand.findFirst({
              where: {
                OR: [
                  { officialSupportEmail: recipientEmail },
                  { officialContractsEmail: recipientEmail },
                ],
              },
            });
            if (brandMatch) {
              matchedBrandId = brandMatch.id;
              matchedBrandName = brandMatch.name;
            }
          }
        }
      }
    }

    // Match lead by sender email (and brand if resolved)
    const matchedLead = await prisma.lead.findFirst({
      where: {
        emailAddress: senderEmail,
        ...(matchedBrandId ? { brandId: matchedBrandId } : {}),
      },
      orderBy: { updatedAt: "desc" },
    });

    if (matchedLead) {
      if (!matchedBrandId && matchedLead.brandId) matchedBrandId = matchedLead.brandId;
      matchedBrandName = matchedLead.brandName || matchedBrandName;
      matchedPersona = matchedLead.closerPersona || matchedPersona;
    }

    // Find existing thread by authorEmail + brand
    let thread = await prisma.emailThread.findFirst({
      where: {
        authorEmail: { contains: senderEmail },
        ...(matchedBrandId ? { brandId: matchedBrandId } : {}),
      },
      orderBy: { lastMessageAt: "desc" },
    });

    if (!thread) {
      thread = await prisma.emailThread.create({
        data: {
          authorName: matchedLead?.authorName || senderName,
          authorEmail: senderEmail,
          brandId: matchedBrandId,
          brandName: matchedBrandName,
          closerPersona: matchedPersona,
          leadId: matchedLead?.id || null,
          subject: subject || "Inbound Author Message",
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
        recipientEmail: recipientEmail || "publishing@apexpublishers.com",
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

      // Mark latest sent campaign log for this lead as replied
      await prisma.campaignExecutionLog.updateMany({
        where: { leadId: resolvedLeadId, channel: "email", status: "sent" },
        data: { status: "replied", outcome: "Inbound Reply Received" },
      });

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
