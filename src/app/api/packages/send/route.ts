import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, canAccessLead, canAccessVisitor } from "@/lib/accessControl";
import { sendEmail, getActiveEmailSettings } from "@/lib/email";
import { resolveStructuredAttribution, recordLeadInteraction } from "@/lib/interactionLogger";
import { apiErrorResponse } from "@/lib/apiError";
import {
  sanitizePackageItems,
  sumPackageItems,
  formatPackageEmailHtml,
} from "@/types/packages";

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const {
      packageName,
      items,
      notes,
      brandId,
      brandName,
      leadId,
      visitorId,
      clientName,
      clientEmail,
      channel = "chat", // "chat" | "email" | "copy"
      emailSubject,
      emailBody,
    } = body;

    const cleanItems = sanitizePackageItems(items);
    if (cleanItems.length === 0) {
      return NextResponse.json(
        { success: false, error: "Package must contain at least one service item" },
        { status: 400 }
      );
    }
    const totalAmount = sumPackageItems(cleanItems);

    const attribution = await resolveStructuredAttribution({
      sessionUser,
      brandId: brandId || null,
      brandName: brandName || null,
    });
    const effectiveBrandId = attribution.brandId || brandId || null;
    if (!(await canAccessBrand(sessionUser, effectiveBrandId))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    if (visitorId) {
      const targetVisitor = await prisma.liveVisitor.findUnique({
        where: { id: String(visitorId) },
        select: { id: true, brandId: true, assignedRepId: true, joinedRepsJson: true },
      });
      if (!targetVisitor || !(await canAccessVisitor(sessionUser, targetVisitor))) {
        return NextResponse.json({ success: false, error: "Forbidden: Visitor access denied" }, { status: 403 });
      }
    }

    if (leadId) {
      const targetLead = await prisma.lead.findUnique({
        where: { id: String(leadId) },
        select: { id: true, brandId: true, closerId: true, pipelineStage: true },
      });
      if (!targetLead || !(await canAccessLead(sessionUser, targetLead))) {
        return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
      }
    }

    const effectiveBrandName = attribution.brandName || brandName || "Publishing Desk";
    const effectivePseudonym = attribution.pseudonym || sessionUser.realFullName;

    let resolvedLeadId: string | null = leadId || null;
    if (!resolvedLeadId && visitorId) {
      const matched = await prisma.lead
        .findFirst({ where: { visitorId: String(visitorId) }, select: { id: true } })
        .catch(() => null);
      if (matched) resolvedLeadId = matched.id;
    }

    if (channel === "email") {
      const toEmail = String(clientEmail || "").trim();
      if (!toEmail || !toEmail.includes("@")) {
        return NextResponse.json(
          { success: false, error: "Valid client email is required to send package email" },
          { status: 400 }
        );
      }

      const { settings, brandAccount, personaAccount } = await getActiveEmailSettings(
        effectiveBrandId || undefined,
        sessionUser.id
      );
      const fromEmail =
        personaAccount?.brandEmail ||
        brandAccount?.fromEmail ||
        settings.defaultFromEmail ||
        "";
      const replyTo =
        personaAccount?.brandEmail || brandAccount?.replyToEmail || fromEmail;

      const subj =
        (typeof emailSubject === "string" && emailSubject.trim()) ||
        `Service Package Proposal: ${packageName} ($${totalAmount.toLocaleString()}) — ${effectiveBrandName}`;
      const cover =
        (typeof emailBody === "string" && emailBody.trim()) ||
        `Hello ${
          String(clientName || "").trim() || "there"
        },\n\nHere is your customized service package breakdown prepared for your project:`;

      const packageCardHtml = formatPackageEmailHtml({
        packageName: packageName || "Custom Package",
        items: cleanItems,
        totalAmount,
        notes,
        brandName: effectiveBrandName,
        repPseudonym: effectivePseudonym,
      });

      const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.65;color:#0f172a;">
        <p>${escapeHtml(cover).replace(/\n/g, "<br/>")}</p>
        ${packageCardHtml}
      </div>`;

      const clientMessageKey = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin || "").replace(/\/+$/, "");

      const dispatchRes = await sendEmail({
        to: toEmail,
        recipientName: String(clientName || "Client").trim(),
        subject: subj,
        html,
        fromName: effectivePseudonym,
        fromEmail,
        replyTo,
        brandId: effectiveBrandId || undefined,
        brandName: effectiveBrandName,
        senderUserId: sessionUser.id,
        trackingMessageId: clientMessageKey,
        appBaseUrl,
      });

      if (!dispatchRes.success) {
        return NextResponse.json(
          { success: false, error: dispatchRes.error || "Failed to send package email" },
          { status: 400 }
        );
      }

      const thread = await prisma.emailThread.create({
        data: {
          authorName: String(clientName || "Client").trim(),
          authorEmail: toEmail,
          brandName: effectiveBrandName,
          brandId: effectiveBrandId,
          closerPersona: effectivePseudonym,
          subject: subj,
          snippet: `${packageName} — $${totalAmount.toLocaleString()} (${cleanItems.length} services)`,
          folder: "sent",
          dealValue: totalAmount,
          leadId: resolvedLeadId,
          unread: false,
        },
      });

      await prisma.emailMessage.create({
        data: {
          id: clientMessageKey,
          threadId: thread.id,
          senderType: "closer",
          senderName: effectivePseudonym,
          senderEmail: fromEmail,
          recipientName: String(clientName || "Client").trim(),
          recipientEmail: toEmail,
          subject: subj,
          bodyHtml: html,
          status: "delivered",
          messageId: dispatchRes.messageId,
        },
      });
    }

    if (resolvedLeadId) {
      const breakdown = cleanItems
        .map((i) => `${i.service}: $${i.price.toLocaleString()}`)
        .join(", ");
      await recordLeadInteraction({
        leadId: resolvedLeadId,
        type: "proposal_sent",
        direction: "outbound",
        channel: channel === "chat" ? "Website Chat" : channel === "email" ? "Email" : "Proposal",
        summary: `Sent Package ($${totalAmount.toLocaleString()}): ${packageName || "Custom Package"}`,
        details: breakdown + (notes?.trim() ? ` • Notes: ${notes.trim()}` : ""),
        outcome: `Package Sent (${channel})`,
        brandId: effectiveBrandId,
        brandName: effectiveBrandName,
        repRealName: attribution.repRealName || sessionUser.realFullName,
        pseudonym: effectivePseudonym,
        actorName: attribution.actorName,
      });
    }

    return NextResponse.json({ success: true, totalAmount });
  } catch (error) {
    return apiErrorResponse(error, "API packages/send/route.ts", "Failed to send package");
  }
}
