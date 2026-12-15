import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, canAccessLead, canAccessVisitor, safeJsonParse } from "@/lib/accessControl";
import { generateFilledContractPdf } from "@/lib/contractPdf";
import { sendEmail, getActiveEmailSettings } from "@/lib/email";
import { resolveStructuredAttribution, recordLeadInteraction } from "@/lib/interactionLogger";
import type { ContractPlaceholderField } from "@/types/contracts";
import { apiErrorResponse } from "@/lib/apiError";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const { id } = await params;
    const template = await prisma.contractTemplate.findUnique({ where: { id } });
    if (!template) {
      return NextResponse.json({ success: false, error: "Contract template not found" }, { status: 404 });
    }

    const body = await request.json();
    const {
      brandId,
      brandName,
      leadId,
      visitorId,
      recipientName,
      recipientEmail,
      values = {},
      customTerms,
      appendTermsAddendum,
      channel = "download", // "chat" | "email" | "email_attach" | "download" | "preview"
      emailSubject,
      emailBody,
      signatureDataUrl: overrideSignatureDataUrl,
      repPseudonym: overrideRepPseudonym,
    } = body;

    const placeholders: ContractPlaceholderField[] = safeJsonParse<ContractPlaceholderField[]>(
      template.placeholdersJson,
      []
    );

    const effectiveBrandId = brandId || template.brandId || undefined;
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
    const [brandRecord, userSetup, defaultSetup, brandPersona] = await Promise.all([
      effectiveBrandId
        ? prisma.brand.findUnique({ where: { id: effectiveBrandId } }).catch(() => null)
        : null,
      effectiveBrandId
        ? prisma.contractBrandSetup
            .findFirst({ where: { brandId: effectiveBrandId, userId: sessionUser.id } })
            .catch(() => null)
        : null,
      effectiveBrandId
        ? prisma.contractBrandSetup
            .findFirst({ where: { brandId: effectiveBrandId, userId: null } })
            .catch(() => null)
        : null,
      effectiveBrandId
        ? prisma.brandPersona
            .findUnique({
              where: { userId_brandId: { userId: sessionUser.id, brandId: effectiveBrandId } },
            })
            .catch(() => null)
        : null,
    ]);

    const setup = userSetup || defaultSetup;
    const effectiveBrandName =
      brandRecord?.name ||
      (typeof brandName === "string" && brandName.trim()) ||
      "Publishing Desk";

    const attribution = await resolveStructuredAttribution({
      sessionUser,
      brandId: effectiveBrandId || null,
      brandName: effectiveBrandName,
      explicitPersona:
        overrideRepPseudonym ||
        setup?.repPseudonym ||
        brandPersona?.pseudonymName ||
        values.rep_pseudonym,
    });

    const effectiveRepPseudonym =
      (typeof overrideRepPseudonym === "string" && overrideRepPseudonym.trim()) ||
      setup?.repPseudonym ||
      attribution.pseudonym ||
      brandPersona?.pseudonymName ||
      sessionUser.realFullName;

    const effectiveSignatureDataUrl =
      overrideSignatureDataUrl !== undefined
        ? overrideSignatureDataUrl
        : setup?.signatureDataUrl || null;

    const effectiveRecipientName =
      (typeof recipientName === "string" && recipientName.trim()) ||
      values.client_name ||
      "Client";

    const generated = await generateFilledContractPdf({
      templateFileUrl: template.fileUrl,
      contractTitle: template.title,
      placeholders,
      values: typeof values === "object" && values ? values : {},
      customTerms: typeof customTerms === "string" ? customTerms : undefined,
      appendTermsAddendum: Boolean(appendTermsAddendum),
      repPseudonym: effectiveRepPseudonym,
      brandName: effectiveBrandName,
      recipientName: effectiveRecipientName,
      signatureDataUrl: effectiveSignatureDataUrl,
    });

    if (channel === "preview") {
      return NextResponse.json({
        success: true,
        fileUrl: generated.fileUrl,
        fileName: generated.fileName,
        fileSize: generated.fileSize,
      });
    }

    // Resolve leadId from visitorId if chat visitor already has a Lead
    let resolvedLeadId: string | null = leadId || null;
    if (!resolvedLeadId && visitorId) {
      const matchedLead = await prisma.lead
        .findFirst({ where: { visitorId: String(visitorId) }, select: { id: true } })
        .catch(() => null);
      if (matchedLead) resolvedLeadId = matchedLead.id;
    }

    // If channel === "email", dispatch actual email with filled PDF attached
    if (channel === "email") {
      const targetEmail = String(recipientEmail || values.client_email || "").trim();
      if (!targetEmail || !targetEmail.includes("@")) {
        return NextResponse.json(
          { success: false, error: "Valid recipient email address is required to email the contract" },
          { status: 400 }
        );
      }

      const { settings, brandAccount } = await getActiveEmailSettings(
        effectiveBrandId,
        sessionUser.id
      );
      const fromEmail =
        setup?.repEmail ||
        brandPersona?.brandEmail ||
        brandAccount?.fromEmail ||
        settings.defaultFromEmail ||
        "";
      const replyTo =
        setup?.repEmail ||
        brandPersona?.brandEmail ||
        brandAccount?.replyToEmail ||
        fromEmail;

      const finalSubject =
        (typeof emailSubject === "string" && emailSubject.trim()) ||
        `${template.title} — ${effectiveBrandName}`;
      const finalBodyText =
        (typeof emailBody === "string" && emailBody.trim()) ||
        `Hello ${effectiveRecipientName},\n\nPlease find attached your ${template.title} prepared by ${effectiveRepPseudonym} (${effectiveBrandName}).\n\nLet me know if you have any questions before signing.\n\nBest regards,\n${effectiveRepPseudonym}\n${effectiveBrandName}`;
      const isHtmlBody = /<[a-z][\s\S]*>/i.test(finalBodyText);
      const html = isHtmlBody
        ? finalBodyText
        : `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.65;color:#0f172a;">${finalBodyText
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\n/g, "<br/>")}</div>`;

      const clientMessageKey = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin || "").replace(/\/+$/, "");

      const dispatchRes = await sendEmail({
        to: targetEmail,
        recipientName: effectiveRecipientName,
        subject: finalSubject,
        html,
        fromName: effectiveRepPseudonym,
        fromEmail,
        replyTo,
        brandId: effectiveBrandId,
        brandName: effectiveBrandName,
        senderUserId: sessionUser.id,
        trackingMessageId: clientMessageKey,
        appBaseUrl,
        attachments: [
          {
            filename: generated.fileName,
            content: Buffer.from(generated.bytes),
            contentType: "application/pdf",
          },
        ],
      });

      if (!dispatchRes.success) {
        return NextResponse.json(
          { success: false, error: dispatchRes.error || "Failed to send contract email" },
          { status: 400 }
        );
      }

      const dbAttachmentMeta = [
        {
          name: generated.fileName,
          size: generated.fileSize,
          type: "application/pdf",
          fileUrl: generated.fileUrl,
          isOfficial: true,
        },
      ];

      const leadRecord = resolvedLeadId
        ? await prisma.lead.findUnique({ where: { id: resolvedLeadId } }).catch(() => null)
        : null;

      const thread = await prisma.emailThread.create({
        data: {
          authorName: effectiveRecipientName,
          authorEmail: targetEmail,
          authorPhone: leadRecord?.phoneNumber || values.client_phone || null,
          brandName: effectiveBrandName,
          brandId: effectiveBrandId || null,
          closerPersona: effectiveRepPseudonym,
          subject: finalSubject,
          snippet: `Contract sent: ${generated.fileName}`,
          folder: "sent",
          dealValue: Number(leadRecord?.dealValue) || 0,
          depositAmount: Number(leadRecord?.depositRequirement) || 0,
          genre: leadRecord?.genre || "Publishing",
          wordCount: Number(leadRecord?.wordCount) || 0,
          leadId: resolvedLeadId,
          unread: false,
        },
      });

      await prisma.emailMessage.create({
        data: {
          id: clientMessageKey,
          threadId: thread.id,
          senderType: "closer",
          senderName: effectiveRepPseudonym,
          senderEmail: fromEmail,
          recipientName: effectiveRecipientName,
          recipientEmail: targetEmail,
          subject: finalSubject,
          bodyHtml: html,
          status: "delivered",
          attachmentsJson: JSON.stringify(dbAttachmentMeta),
          messageId: dispatchRes.messageId,
        },
      });
    }

    const dispatchLog = await prisma.contractDispatchLog.create({
      data: {
        contractTemplateId: template.id,
        contractTitle: template.title,
        brandId: effectiveBrandId || null,
        brandName: effectiveBrandName,
        leadId: resolvedLeadId,
        visitorId: visitorId || null,
        recipientName: effectiveRecipientName,
        recipientEmail: recipientEmail || values.client_email || null,
        repUserId: sessionUser.id,
        repRealName: attribution.repRealName || sessionUser.realFullName,
        repPseudonym: effectiveRepPseudonym,
        channel,
        customTermsApplied: typeof customTerms === "string" && customTerms.trim() ? customTerms.trim() : null,
        filledValuesJson: JSON.stringify(values || {}),
        generatedPdfUrl: generated.fileUrl,
        generatedFileName: generated.fileName,
      },
    });

    if (resolvedLeadId && channel !== "email_attach") {
      await recordLeadInteraction({
        leadId: resolvedLeadId,
        type: "proposal_sent",
        direction: "outbound",
        channel: channel === "chat" ? "Website Chat" : channel === "email" ? "Email" : "Proposal",
        summary: `Sent Contract: ${template.title}`,
        details: [
          `File: ${generated.fileName}`,
          customTerms?.trim() ? `Custom Terms Applied: ${customTerms.trim().slice(0, 180)}` : null,
        ]
          .filter(Boolean)
          .join(" • "),
        outcome: `Contract Sent (${channel})`,
        brandId: attribution.brandId || effectiveBrandId || null,
        brandName: effectiveBrandName,
        repRealName: attribution.repRealName || sessionUser.realFullName,
        pseudonym: effectiveRepPseudonym,
        actorName: attribution.actorName,
      });
    }

    return NextResponse.json({
      success: true,
      fileUrl: generated.fileUrl,
      fileName: generated.fileName,
      fileSize: generated.fileSize,
      dispatchLog,
    });
  } catch (error) {
    return apiErrorResponse(error, "API contracts/[id]/generate/route.ts", "Failed to generate contract PDF");
  }
}
