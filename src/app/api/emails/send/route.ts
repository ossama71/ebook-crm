import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendEmail, getActiveEmailSettings } from "@/lib/email";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, canAccessEmailThread, canAccessLead } from "@/lib/accessControl";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveSessionActorLabel } from "@/lib/repIdentity";
import { resolveStructuredAttribution, recordLeadInteraction } from "@/lib/interactionLogger";
import { summarizeEmailForInteraction } from "@/lib/emailSummarizer";
import { apiErrorResponse } from "@/lib/apiError";
import { readUploadedObject, saveUploadedObject } from "@/lib/objectStorage";
import { sanitizeEmailHtml, stripHtmlToText } from "@/lib/emailHtml";
import crypto from "crypto";
import path from "path";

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
      threadId,
      leadId,
      to,
      cc,
      bcc,
      recipientName,
      subject,
      html,
      fromName,
      fromEmail,
      replyTo,
      brandName,
      brandId,
      attachments,
      isDraft,
      scheduledFor,
      dealValue,
      depositAmount,
      genre,
      wordCount,
      authorPhone,
    } = body;

    const cleanTo = String(to || "").trim();
    const safeHtml = sanitizeEmailHtml(String(html || ""));
    if (!isDraft && (!cleanTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo))) {
      return NextResponse.json(
        { success: false, error: "A valid recipient email address ('to') is required." },
        { status: 400 }
      );
    }
    if (!safeHtml && (!Array.isArray(attachments) || attachments.length === 0)) {
      return NextResponse.json(
        { success: false, error: "Email body or attachment is required." },
        { status: 400 }
      );
    }

    let activeThreadId = threadId;
    let resolvedBrandId = brandId || null;
    let resolvedBrandName = brandName || "";
    let previousMessageId: string | undefined;

    if (activeThreadId) {
      const existingThread = await prisma.emailThread.findUnique({
        where: { id: activeThreadId },
        include: { messages: { orderBy: { sentAt: "desc" }, take: 1 } },
      });
      if (!existingThread) {
        return NextResponse.json({ success: false, error: "Thread not found" }, { status: 404 });
      }
      if (!(await canAccessEmailThread(sessionUser, existingThread))) {
        return NextResponse.json({ success: false, error: "Forbidden: Thread access denied" }, { status: 403 });
      }
      if (existingThread.brandId) resolvedBrandId = existingThread.brandId;
      if (existingThread.brandName) resolvedBrandName = existingThread.brandName;
      previousMessageId = existingThread.messages[0]?.messageId || undefined;
    }

    if (!resolvedBrandId && resolvedBrandName) {
      const targetNameLower = resolvedBrandName.trim().toLowerCase();
      const allBrands = await prisma.brand.findMany({ select: { id: true, name: true } });
      const matchedBrand = allBrands.find((b) => b.name.trim().toLowerCase() === targetNameLower);
      if (matchedBrand) resolvedBrandId = matchedBrand.id;
    }

    if (!resolvedBrandId && sessionUser?.assignedBrandId) {
      resolvedBrandId = sessionUser.assignedBrandId;
      if (!resolvedBrandName && sessionUser.assignedBrandName) {
        resolvedBrandName = sessionUser.assignedBrandName;
      }
    }

    if (!resolvedBrandName && resolvedBrandId) {
      const b = await prisma.brand.findUnique({ where: { id: resolvedBrandId }, select: { name: true } });
      if (b) resolvedBrandName = b.name;
    }

    if (!resolvedBrandId && sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "A valid Brand selection is required to send emails." },
        { status: 400 }
      );
    }

    if (!(await canAccessBrand(sessionUser, resolvedBrandId))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    if (leadId) {
      const targetLead = await prisma.lead.findUnique({
        where: { id: String(leadId) },
        select: { id: true, brandId: true, closerId: true, pipelineStage: true, emailOptOut: true },
      });
      if (!targetLead) {
        return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
      }
      if (!(await canAccessLead(sessionUser, targetLead))) {
        return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
      }
      if (!isDraft && targetLead.emailOptOut) {
        return NextResponse.json(
          { success: false, error: "This lead has unsubscribed from emails (opt-out active)." },
          { status: 400 }
        );
      }
    } else if (!isDraft) {
      const checkEmails = Array.from(
        new Set(
          [cleanTo, ...(typeof cc === "string" ? cc.split(",") : []), ...(typeof bcc === "string" ? bcc.split(",") : [])]
            .map((e) => e.trim().toLowerCase())
            .filter((e) => e.includes("@"))
        )
      );
      if (checkEmails.length > 0) {
        const optOutCandidates = await prisma.lead.findMany({
          where: {
            ...(resolvedBrandId ? { brandId: resolvedBrandId } : {}),
            emailOptOut: true,
          },
          select: { id: true, emailAddress: true },
          take: 500,
        });
        const optOutMatch = optOutCandidates.find((l) =>
          checkEmails.includes(l.emailAddress.trim().toLowerCase())
        );
        if (optOutMatch) {
          return NextResponse.json(
            {
              success: false,
              error: `Recipient (${optOutMatch.emailAddress}) has unsubscribed from emails for this brand.`,
            },
            { status: 400 }
          );
        }
      }
    }

    const finalBrandName = resolvedBrandName || "Sales Desk";

    // Look up session rep's brand-specific persona & email for this brand
    const { settings, brandAccount, personaAccount } = await getActiveEmailSettings(
      resolvedBrandId || undefined,
      sessionUser?.id
    );

    const isOwnerActor = sessionUser.role === "owner";

    // Strict sender enforcement: non-owners send ONLY from their assigned brand email & pseudonym.
    if (!isDraft && !isOwnerActor && !personaAccount?.brandEmail) {
      return NextResponse.json(
        {
          success: false,
          error: `No brand email is assigned to your account for ${finalBrandName}. Ask your Company Owner to assign one in Settings → Email Infrastructure.`,
        },
        { status: 403 }
      );
    }

    const resolvedFromName = isOwnerActor
      ? fromName ||
        personaAccount?.pseudonymName ||
        (sessionUser?.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment"
          ? sessionUser.westernPersonaName
          : null) ||
        brandAccount?.fromName ||
        settings.defaultFromName
      : personaAccount?.pseudonymName ||
        (sessionUser?.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment"
          ? sessionUser.westernPersonaName
          : sessionUser.realFullName);

    const resolvedFromEmail = isOwnerActor
      ? personaAccount?.brandEmail || fromEmail || (brandAccount?.useCustomSmtp ? brandAccount.fromEmail : "") || settings.defaultFromEmail
      : personaAccount?.brandEmail || "";

    const resolvedReplyTo = isOwnerActor
      ? personaAccount?.replyToEmail || personaAccount?.brandEmail || replyTo || brandAccount?.replyToEmail || resolvedFromEmail
      : personaAccount?.replyToEmail || personaAccount?.brandEmail || resolvedFromEmail;

    if (!isDraft && (!resolvedFromEmail || !resolvedFromEmail.includes("@"))) {
      return NextResponse.json(
        {
          success: false,
          error: `No sender email address is assigned for ${finalBrandName}. Assign an email in Settings → Email Infrastructure.`,
        },
        { status: 400 }
      );
    }

    const parsedScheduledDate =
      !isDraft && scheduledFor ? new Date(scheduledFor) : null;
    const isScheduledSend = Boolean(
      parsedScheduledDate &&
        !Number.isNaN(parsedScheduledDate.getTime()) &&
        parsedScheduledDate.getTime() > Date.now() + 10_000
    );

    const stripSnippet = stripHtmlToText(safeHtml).slice(0, 140);
    const targetFolder = isDraft ? "drafts" : isScheduledSend ? "scheduled" : "sent";
    const clientMessageKey = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // 1. Dispatch via SMTP first when sending (never fake success on SMTP failure)
    let sendResult: {
      success: boolean;
      messageId: string;
      mode: "smtp" | "failed" | "draft" | "scheduled";
      error?: string;
    } = {
      success: true,
      messageId: isScheduledSend ? `sched-${Date.now()}` : `draft-${Date.now()}`,
      mode: isScheduledSend ? "scheduled" : "draft",
    };

    // Convert uploaded or local Work Sample attachment descriptors into Nodemailer-safe attachments
    // and persist uploaded base64 attachments into tenant objectStorage so they stay downloadable
    const rawAttachments: any[] = Array.isArray(attachments) ? attachments : [];
    const smtpAttachments: Array<{ filename: string; content?: string | Buffer; contentType?: string }> = [];
    const dbAttachmentsMeta: Array<{
      name: string;
      size: string;
      type?: string;
      fileUrl?: string;
      dataUrl?: string;
      isOfficial: boolean;
    }> = [];

    for (const a of rawAttachments) {
      if (!a) continue;
      const filename = a.name || a.filename || "attachment";
      let resolvedFileUrl: string | undefined = a.fileUrl || undefined;

      if (typeof a.dataUrl === "string" && a.dataUrl.includes("base64,")) {
        const [meta, b64] = a.dataUrl.split("base64,");
        const mime = meta.match(/data:([^;]+)/)?.[1] || a.type || "application/octet-stream";
        const buf = Buffer.from(b64, "base64");
        smtpAttachments.push({ filename, content: buf, contentType: mime });

        if (!resolvedFileUrl && buf.length <= 10 * 1024 * 1024) {
          try {
            const safeBase = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
            const ext = path.extname(safeBase) || "";
            const stored = await saveUploadedObject({
              tenantId: sessionUser.tenantId,
              fileName: `att_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${ext}`,
              buffer: buf,
              contentType: mime,
            });
            resolvedFileUrl = stored.url;
          } catch {}
        }
      } else if (typeof a.fileUrl === "string" && a.fileUrl.includes("/uploads/")) {
        try {
          const cleanPath = a.fileUrl.split("?")[0];
          const safeFile = cleanPath.split("/").pop() || "";
          if (safeFile && /^[a-zA-Z0-9._-]+$/.test(safeFile)) {
            const diskBuf = await readUploadedObject({
              tenantId: sessionUser.tenantId,
              fileName: safeFile,
            });
            smtpAttachments.push({ filename, content: diskBuf, contentType: a.type || undefined });
          }
        } catch {
          // skip unreadable sample file without crashing whole send
        }
      } else if (a.content) {
        smtpAttachments.push({ filename, content: a.content, contentType: a.type || undefined });
      }

      dbAttachmentsMeta.push({
        name: filename,
        size: a.size || "File",
        type: a.type,
        fileUrl: resolvedFileUrl,
        ...(!resolvedFileUrl && (isScheduledSend || isDraft) && a.dataUrl ? { dataUrl: a.dataUrl } : {}),
        isOfficial: Boolean(a.isOfficial),
      });
    }

    if (!isDraft && !isScheduledSend) {
      const dispatch = await sendEmail({
        to: cleanTo,
        cc: typeof cc === "string" && cc.trim() ? cc.trim() : undefined,
        bcc: typeof bcc === "string" && bcc.trim() ? bcc.trim() : undefined,
        recipientName,
        subject: subject || "Follow-up",
        html: safeHtml,
        fromName: resolvedFromName,
        fromEmail: resolvedFromEmail,
        replyTo: resolvedReplyTo,
        brandId: resolvedBrandId || undefined,
        brandName: finalBrandName,
        senderUserId: sessionUser?.id,
        inReplyTo: previousMessageId,
        trackingMessageId: clientMessageKey,
        appBaseUrl: (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin || "").replace(/\/+$/, ""),
        attachments: smtpAttachments.length > 0 ? smtpAttachments : undefined,
      });

      if (!dispatch.success) {
        return NextResponse.json(
          {
            success: false,
            mode: "failed",
            error: dispatch.error || "SMTP delivery failed",
          },
          { status: 400 }
        );
      }

      sendResult = {
        success: true,
        messageId: dispatch.messageId,
        mode: "smtp",
      };
    }

    // 2. Upsert or find Thread (cleaning prior draft copy if resuming/sending a draft)
    let wasDraftThread = false;
    if (activeThreadId) {
      const currThread = await prisma.emailThread.findUnique({ where: { id: activeThreadId } });
      wasDraftThread = currThread?.folder === "drafts";
      // Keep active inbox conversations in inbox when replying (only move drafts/scheduled to targetFolder)
      const nextThreadFolder =
        currThread?.folder === "inbox" || (isDraft && currThread?.folder === "sent")
          ? currThread.folder
          : targetFolder;
      await prisma.emailThread.update({
        where: { id: activeThreadId },
        data: {
          lastMessageAt: new Date(),
          snippet: stripSnippet,
          folder: nextThreadFolder,
          unread: false,
          ...(wasDraftThread
            ? {
                authorName: recipientName || (cleanTo ? cleanTo.split("@")[0].replace(/\./g, " ") : "Draft"),
                authorEmail: cleanTo.toLowerCase(),
                subject: subject || "Publishing Proposal",
                brandName: finalBrandName,
                brandId: resolvedBrandId || null,
                closerPersona: resolvedFromName,
                leadId: leadId || currThread?.leadId || null,
              }
            : {}),
        },
      });
      if (wasDraftThread) {
        await prisma.emailMessage.deleteMany({
          where: { threadId: activeThreadId, status: "draft" },
        });
      }
    } else {
      const newThread = await prisma.emailThread.create({
        data: {
          authorName: recipientName || (cleanTo ? cleanTo.split("@")[0].replace(/\./g, " ") : "Draft"),
          authorEmail: cleanTo.toLowerCase(),
          authorPhone: authorPhone || null,
          brandName: finalBrandName,
          brandId: resolvedBrandId || null,
          closerPersona: resolvedFromName,
          subject: subject || "Publishing Proposal",
          snippet: stripSnippet,
          folder: targetFolder,
          dealValue: Number(dealValue) || 0,
          depositAmount: Number(depositAmount) || 0,
          genre: genre || "Non-Fiction",
          wordCount: Number(wordCount) || 0,
          leadId: leadId || null,
          unread: false,
        },
      });
      activeThreadId = newThread.id;
    }

    const scheduledMetaPayload = isScheduledSend
      ? JSON.stringify({
          tenantId: sessionUser.tenantId || "omni-tenant-01",
          cc: typeof cc === "string" && cc.trim() ? cc.trim() : undefined,
          bcc: typeof bcc === "string" && bcc.trim() ? bcc.trim() : undefined,
          brandId: resolvedBrandId || undefined,
          brandName: finalBrandName,
          senderUserId: sessionUser?.id,
          actorName: sessionUser
            ? await resolveSessionActorLabel(sessionUser, resolvedBrandId, resolvedFromName)
            : resolvedFromName,
          fromName: resolvedFromName,
          fromEmail: resolvedFromEmail,
          replyTo: resolvedReplyTo,
          inReplyTo: previousMessageId,
        })
      : null;

    // 3. Create EmailMessage using clientMessageKey as ID for reliable open tracking
    const newMsg = await prisma.emailMessage.create({
      data: {
        id: clientMessageKey,
        threadId: activeThreadId,
        senderType: "closer",
        senderName: resolvedFromName,
        senderEmail: resolvedFromEmail,
        recipientName: recipientName || (cleanTo ? cleanTo.split("@")[0] : "Draft"),
        recipientEmail: cleanTo,
        subject: subject || "Publishing Proposal",
        bodyHtml: safeHtml,
        status: isDraft ? "draft" : isScheduledSend ? "queued" : "delivered",
        scheduledFor: isScheduledSend ? parsedScheduledDate : null,
        scheduledMetaJson: scheduledMetaPayload,
        attachmentsJson: dbAttachmentsMeta.length > 0 ? JSON.stringify(dbAttachmentsMeta) : null,
        messageId: sendResult.messageId,
      },
    });

    // 4. Record outbound email interaction for Lead when actually dispatched (scheduled ones log on dispatch)
    if (!isDraft && !isScheduledSend) {
      try {
        let resolvedLeadId = leadId || null;
        if (!resolvedLeadId && to) {
          const cleanTo = to.trim().toLowerCase();
          const leadCandidates = await prisma.lead.findMany({
            where: {
              emailAddress: { contains: cleanTo },
              ...(resolvedBrandId ? { brandId: resolvedBrandId } : {}),
            },
            select: { id: true, emailAddress: true },
            take: 10,
          });
          const matchedLead = leadCandidates.find(
            (l) => l.emailAddress.trim().toLowerCase() === cleanTo
          );
          if (matchedLead) {
            resolvedLeadId = matchedLead.id;
            await prisma.emailThread
              .update({
                where: { id: activeThreadId },
                data: { leadId: resolvedLeadId },
              })
              .catch(() => {});
          }
        }
        if (resolvedLeadId) {
          const attr = await resolveStructuredAttribution({
            sessionUser,
            brandId: resolvedBrandId,
            brandName: finalBrandName,
            explicitPersona: resolvedFromName,
          });
          const emailDigest = await summarizeEmailForInteraction({
            direction: "outbound",
            subject: subject || "Follow-up",
            bodyHtml: safeHtml,
            bodyText: stripSnippet,
            senderName: attr.pseudonym || resolvedFromName,
            senderEmail: resolvedFromEmail,
            recipientName: recipientName || cleanTo,
            recipientEmail: to,
            brandName: attr.brandName || finalBrandName,
          });
          await recordLeadInteraction({
            leadId: resolvedLeadId,
            type: "email_sent",
            direction: "outbound",
            channel: "Email",
            summary: `Email Sent: ${subject || "Follow-up"}`,
            details: emailDigest.detailsText || stripSnippet || null,
            outcome: emailDigest.outcome
              ? `${emailDigest.outcome} (${resolvedFromEmail})`
              : `Delivered (${resolvedFromEmail})`,
            brandId: attr.brandId,
            brandName: attr.brandName || finalBrandName,
            repRealName: attr.repRealName,
            pseudonym: attr.pseudonym || resolvedFromName,
            actorName: attr.actorName,
            rawTranscript: emailDigest.rawText || null,
            aiSummaryPointsJson: emailDigest.summaryPointsJson,
            occurredAt: new Date(),
          });
        }
      } catch (leadSyncErr) {
        console.warn("[Failed to log email interaction for lead]:", leadSyncErr);
      }
    }

    return NextResponse.json({
      success: true,
      messageId: sendResult.messageId,
      mode: sendResult.mode,
      fromEmail: resolvedFromEmail,
      fromName: resolvedFromName,
      threadId: activeThreadId,
      message: newMsg,
    });
  } catch (error) {
    return apiErrorResponse(error, "API emails/send/route.ts", "Failed to send email");
  }
}
