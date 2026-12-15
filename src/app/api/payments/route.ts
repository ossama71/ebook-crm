import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, canAccessLead, canAccessVisitor, getAllowedBrandIds } from "@/lib/accessControl";
import { sendEmail, getActiveEmailSettings } from "@/lib/email";
import { resolveStructuredAttribution, recordLeadInteraction } from "@/lib/interactionLogger";
import { sanitizePackageItems, sumPackageItems } from "@/types/packages";
import { apiErrorResponse } from "@/lib/apiError";

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = request.nextUrl;
    const leadId = searchParams.get("leadId");
    const brandId = searchParams.get("brandId");
    const status = searchParams.get("status");

    const where: Record<string, any> = {};
    if (leadId) where.leadId = leadId;
    if (brandId && brandId !== "all") where.brandId = brandId;
    if (status && status !== "all") where.status = status;

    const allowedBrands = await getAllowedBrandIds(sessionUser);
    if (allowedBrands !== null) {
      if (brandId && brandId !== "all" && !allowedBrands.includes(brandId)) {
        return NextResponse.json({ success: true, paymentLinks: [] });
      }
      if (sessionUser.role === "sales_lead") {
        where.OR = [{ brandId: { in: allowedBrands } }, { repUserId: sessionUser.id }];
      } else {
        where.repUserId = sessionUser.id;
      }
    }

    const paymentLinks = await prisma.paymentLinkRecord.findMany({
      where,
      orderBy: { sentAt: "desc" },
      take: 300,
    });

    return NextResponse.json({ success: true, paymentLinks });
  } catch (error) {
    return apiErrorResponse(error, "API payments/route.ts", "Failed to load payment links");
  }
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
      brandId,
      brandName,
      leadId,
      visitorId,
      clientName,
      clientEmail,
      clientPhone,
      title,
      paymentType = "deposit",
      amount,
      currency = "USD",
      lineItems,
      packageId,
      packageName,
      notes,
      channel = "manual", // "chat" | "email" | "email_insert" | "manual"
      emailSubject,
      emailBody,
    } = body;

    const cleanLineItems = sanitizePackageItems(lineItems);
    const numericAmount =
      cleanLineItems.length > 0 && !(Number(amount) > 0 && Number(amount) !== sumPackageItems(cleanLineItems))
        ? sumPackageItems(cleanLineItems)
        : Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return NextResponse.json({ success: false, error: "Amount must be greater than 0" }, { status: 400 });
    }

    if (!String(clientName || "").trim()) {
      return NextResponse.json({ success: false, error: "Client name is required" }, { status: 400 });
    }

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

    const referenceCode = `PAY-${Math.floor(100000 + Math.random() * 900000)}`;
    const origin = request.nextUrl?.origin || "http://localhost:3000";
    const tenantSuffix =
      sessionUser.tenantId && sessionUser.tenantId !== "omni-tenant-01"
        ? `?t=${encodeURIComponent(sessionUser.tenantId)}`
        : "";
    const paymentUrl = `${origin}/pay/${referenceCode}${tenantSuffix}`;
    const finalTitle =
      String(title || "").trim() ||
      `${paymentType === "full" ? "Full Payment" : "Project Deposit"} — ${effectiveBrandName}`;

    // Dispatch actual email if channel === "email"
    if (channel === "email") {
      const toEmail = String(clientEmail || "").trim();
      if (!toEmail || !toEmail.includes("@")) {
        return NextResponse.json(
          { success: false, error: "Valid client email is required to send payment link via email" },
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

      const formattedAmount = `$${numericAmount.toLocaleString(undefined, {
        minimumFractionDigits: numericAmount % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      })}`;
      const subj =
        (typeof emailSubject === "string" && emailSubject.trim()) ||
        `Payment Link (${formattedAmount}): ${finalTitle} — ${effectiveBrandName}`;
      const coverNote =
        (typeof emailBody === "string" && emailBody.trim()) ||
        `Hello ${String(clientName).trim()},\n\nHere is your secure payment link for ${finalTitle} (${formattedAmount} ${currency}).`;

      const lineItemsHtml =
        cleanLineItems.length > 0
          ? `<table style="width:100%;border-collapse:collapse;margin:10px 0 12px 0;background:#ffffff;border:1px solid #e2e8f0;font-size:12.5px;">
              <tbody>
                ${cleanLineItems
                  .map(
                    (li) =>
                      `<tr><td style="padding:6px 10px;border-bottom:1px solid #f1f5f9;color:#0f172a;font-weight:600;">${escapeHtml(
                        li.service
                      )}</td><td style="padding:6px 10px;border-bottom:1px solid #f1f5f9;text-align:right;font-weight:700;color:#0f172a;">$${Number(
                        li.price
                      ).toLocaleString()}</td></tr>`
                  )
                  .join("")}
              </tbody>
            </table>`
          : "";

      const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.65;color:#0f172a;">
        <p>${escapeHtml(coverNote).replace(/\n/g, "<br/>")}</p>
        <div style="margin:20px 0;padding:16px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
          <div style="font-size:12px;color:#64748b;font-weight:700;text-transform:uppercase;">${escapeHtml(
            effectiveBrandName
          )} &bull; ${escapeHtml(referenceCode)}</div>
          <div style="font-size:16px;font-weight:800;color:#0f172a;margin:4px 0;">${escapeHtml(
            finalTitle
          )}</div>
          ${lineItemsHtml}
          <div style="font-size:20px;font-weight:800;color:#047857;margin-bottom:12px;">Total: ${escapeHtml(
            formattedAmount
          )} ${escapeHtml(currency)}</div>
          <a href="${escapeHtml(
            paymentUrl
          )}" style="display:inline-block;padding:10px 20px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:13px;">View &amp; Complete Payment</a>
        </div>
        <p style="font-size:12px;color:#64748b;">Prepared by ${escapeHtml(effectivePseudonym)} &bull; ${escapeHtml(
          effectiveBrandName
        )}</p>
      </div>`;

      const clientMessageKey = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin || "").replace(/\/+$/, "");

      const dispatchRes = await sendEmail({
        to: toEmail,
        recipientName: String(clientName).trim(),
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
          { success: false, error: dispatchRes.error || "Failed to email payment link" },
          { status: 400 }
        );
      }

      const thread = await prisma.emailThread.create({
        data: {
          authorName: String(clientName).trim(),
          authorEmail: toEmail,
          authorPhone: clientPhone || null,
          brandName: effectiveBrandName,
          brandId: effectiveBrandId,
          closerPersona: effectivePseudonym,
          subject: subj,
          snippet: `Payment link (${formattedAmount}): ${finalTitle}`,
          folder: "sent",
          dealValue: numericAmount,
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
          recipientName: String(clientName).trim(),
          recipientEmail: toEmail,
          subject: subj,
          bodyHtml: html,
          status: "delivered",
          messageId: dispatchRes.messageId,
        },
      });
    }

    const created = await prisma.paymentLinkRecord.create({
      data: {
        referenceCode,
        brandId: effectiveBrandId,
        brandName: effectiveBrandName,
        leadId: resolvedLeadId,
        visitorId: visitorId || null,
        clientName: String(clientName).trim(),
        clientEmail: clientEmail ? String(clientEmail).trim() : null,
        clientPhone: clientPhone ? String(clientPhone).trim() : null,
        title: finalTitle,
        paymentType,
        amount: numericAmount,
        currency,
        lineItemsJson: JSON.stringify(cleanLineItems),
        packageId: packageId || null,
        packageName: packageName || null,
        notes: notes ? String(notes).trim() : null,
        merchantProvider: "Pending Merchant Setup",
        paymentUrl,
        status: "pending",
        channel,
        repUserId: sessionUser.id,
        repRealName: attribution.repRealName || sessionUser.realFullName,
        repPseudonym: effectivePseudonym,
      },
    });

    if (resolvedLeadId && channel !== "email_insert") {
      await recordLeadInteraction({
        leadId: resolvedLeadId,
        type: "payment_link",
        direction: "outbound",
        channel: channel === "chat" ? "Website Chat" : channel === "email" ? "Email" : "Payment",
        summary: `Sent Payment Link ($${numericAmount.toLocaleString()}): ${finalTitle}`,
        details: `Ref: ${referenceCode} • URL: ${paymentUrl}`,
        outcome: "Payment Link Sent (Pending)",
        brandId: effectiveBrandId,
        brandName: effectiveBrandName,
        repRealName: attribution.repRealName || sessionUser.realFullName,
        pseudonym: effectivePseudonym,
        actorName: attribution.actorName,
      });
    }

    return NextResponse.json({ success: true, paymentLink: created });
  } catch (error) {
    return apiErrorResponse(error, "API payments/route.ts", "Failed to create payment link");
  }
}
