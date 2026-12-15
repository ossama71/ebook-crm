import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { getSessionUser } from "@/lib/auth";
import { canAccessEmailThread } from "@/lib/accessControl";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveStructuredAttribution, recordLeadInteraction } from "@/lib/interactionLogger";
import { summarizeEmailForInteraction } from "@/lib/emailSummarizer";
import { apiErrorResponse } from "@/lib/apiError";
import { readUploadedObject } from "@/lib/objectStorage";
import { listActiveTenantIds, withResolvedTenant } from "@/lib/tenantRequest";

const INTERNAL_CRON_SECRET =
  process.env.INTERNAL_CRON_SECRET ||
  process.env.JWT_SECRET ||
  (process.env.NODE_ENV !== "production" ? "omnipublish-internal-cron" : "");

async function dispatchDueMessages(targetThreadId?: string, allowRetryFailed = false, appBaseUrl?: string) {
  const now = new Date();
  const staleCutoff = new Date(Date.now() - 5 * 60 * 1000);
  // Recover any stuck "sending" messages whose worker died mid-request
  await prisma.emailMessage
    .updateMany({
      where: { status: "sending", createdAt: { lte: staleCutoff } },
      data: { status: "queued" },
    })
    .catch(() => {});

  const statusFilter = allowRetryFailed && targetThreadId ? { in: ["queued", "failed"] } : "queued";
  const whereClause: any = targetThreadId
    ? { threadId: targetThreadId, status: statusFilter }
    : { status: "queued", scheduledFor: { lte: now } };

  const dueMessages = await prisma.emailMessage.findMany({
    where: whereClause,
    include: { thread: true },
    orderBy: { scheduledFor: "asc" },
    take: 25,
  });

  let dispatched = 0;
  let failed = 0;

  for (const msg of dueMessages) {
    // Atomic claim to avoid double-sending when cron tick and manual trigger overlap
    const claim = await prisma.emailMessage.updateMany({
      where: { id: msg.id, status: allowRetryFailed && targetThreadId ? { in: ["queued", "failed"] } : "queued" },
      data: { status: "sending" },
    });
    if (claim.count === 0) continue;

    let meta: any = {};
    if (msg.scheduledMetaJson) {
      try {
        meta = JSON.parse(msg.scheduledMetaJson);
      } catch {}
    }

    let rawAttachments: any[] = [];
    if (msg.attachmentsJson) {
      try {
        rawAttachments = JSON.parse(msg.attachmentsJson);
      } catch {}
    }

    const smtpAttachments: Array<{ filename: string; content?: string | Buffer; contentType?: string }> = [];
    for (const a of rawAttachments) {
      if (!a) continue;
      const filename = a.name || a.filename || "attachment";
      if (typeof a.dataUrl === "string" && a.dataUrl.includes("base64,")) {
        const [dataHeader, b64] = a.dataUrl.split("base64,");
        const mime = dataHeader.match(/data:([^;]+)/)?.[1] || a.type || undefined;
        smtpAttachments.push({ filename, content: Buffer.from(b64, "base64"), contentType: mime });
      } else if (typeof a.fileUrl === "string" && a.fileUrl.includes("/uploads/")) {
        try {
          const safeFile = path.basename(a.fileUrl.split("?")[0]);
          if (safeFile && /^[a-zA-Z0-9._-]+$/.test(safeFile)) {
            const buf = await readUploadedObject({ tenantId: meta.tenantId, fileName: safeFile });
            smtpAttachments.push({ filename, content: buf, contentType: a.type || undefined });
          }
        } catch {}
      }
    }

    const compactAttachments = rawAttachments.map((a) => ({
      name: a.name || a.filename || "attachment",
      size: a.size || "File",
      type: a.type,
      fileUrl: a.fileUrl || undefined,
      isOfficial: Boolean(a.isOfficial),
    }));

    // Verify recipient has not opted out between scheduling and dispatch
    const cleanRecipient = msg.recipientEmail.trim().toLowerCase();
    const optedOutCheck = await prisma.lead
      .findMany({
        where: {
          emailAddress: { contains: cleanRecipient },
          emailOptOut: true,
        },
        select: { emailAddress: true, brandId: true },
        take: 10,
      })
      .catch(() => []);
    const isOptedOut = optedOutCheck.some(
      (l) =>
        l.emailAddress.trim().toLowerCase() === cleanRecipient &&
        (!msg.thread.brandId || !l.brandId || l.brandId === msg.thread.brandId)
    );
    if (isOptedOut) {
      failed++;
      await prisma.emailMessage.update({
        where: { id: msg.id },
        data: {
          status: "failed",
          scheduledMetaJson: JSON.stringify({
            ...meta,
            lastError: "Recipient unsubscribed before scheduled send time.",
          }),
        },
      });
      continue;
    }

    const dispatch = await sendEmail({
      to: msg.recipientEmail,
      cc: meta.cc,
      bcc: meta.bcc,
      recipientName: msg.recipientName,
      subject: msg.subject,
      html: msg.bodyHtml,
      fromName: meta.fromName || msg.senderName,
      fromEmail: meta.fromEmail || msg.senderEmail,
      replyTo: meta.replyTo || meta.fromEmail || msg.senderEmail,
      brandId: meta.brandId || msg.thread.brandId || undefined,
      brandName: meta.brandName || msg.thread.brandName,
      senderUserId: meta.senderUserId,
      inReplyTo: meta.inReplyTo,
      trackingMessageId: msg.id,
      appBaseUrl:
        appBaseUrl ||
        (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, ""),
      attachments: smtpAttachments.length > 0 ? smtpAttachments : undefined,
    });

    if (dispatch.success) {
      dispatched++;
      await prisma.emailMessage.update({
        where: { id: msg.id },
        data: {
          status: "delivered",
          messageId: dispatch.messageId,
          sentAt: new Date(),
          scheduledMetaJson: null,
          attachmentsJson: compactAttachments.length > 0 ? JSON.stringify(compactAttachments) : null,
        },
      });

      const resolvedLeadId =
        msg.thread.leadId ||
        (
          await prisma.lead
            .findMany({
              where: {
                ...(msg.thread.brandId ? { brandId: msg.thread.brandId } : {}),
                emailAddress: { contains: msg.recipientEmail.trim().toLowerCase() },
              },
              select: { id: true, emailAddress: true },
              take: 10,
            })
            .catch(() => [])
        ).find(
          (l) => l.emailAddress.trim().toLowerCase() === msg.recipientEmail.trim().toLowerCase()
        )?.id ||
        null;

      const nextFolder = msg.thread.folder === "inbox" ? "inbox" : "sent";
      await prisma.emailThread.update({
        where: { id: msg.threadId },
        data: {
          folder: nextFolder,
          lastMessageAt: new Date(),
          ...(resolvedLeadId && !msg.thread.leadId ? { leadId: resolvedLeadId } : {}),
        },
      });

      if (resolvedLeadId) {
        const attr = await resolveStructuredAttribution({
          userId: meta.senderUserId,
          brandId: meta.brandId || msg.thread.brandId,
          brandName: meta.brandName || msg.thread.brandName,
          explicitPersona: meta.fromName || msg.senderName || msg.thread.closerPersona,
        });
        const emailDigest = await summarizeEmailForInteraction({
          direction: "outbound",
          subject: msg.subject,
          bodyHtml: msg.bodyHtml,
          senderName: attr.pseudonym || msg.senderName || msg.thread.closerPersona,
          senderEmail: meta.fromEmail || msg.senderEmail,
          recipientName: msg.recipientName,
          recipientEmail: msg.recipientEmail,
          brandName: attr.brandName || msg.thread.brandName,
        });
        await recordLeadInteraction({
          leadId: resolvedLeadId,
          type: "email_sent",
          direction: "outbound",
          channel: "Email",
          summary: `Scheduled Email Sent: ${msg.subject}`,
          details: emailDigest.detailsText || msg.thread.snippet || null,
          outcome: emailDigest.outcome
            ? `${emailDigest.outcome} (${meta.fromEmail || msg.senderEmail})`
            : `Delivered (${meta.fromEmail || msg.senderEmail})`,
          brandId: attr.brandId,
          brandName: attr.brandName || msg.thread.brandName || null,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym || msg.senderName || msg.thread.closerPersona || null,
          actorName: attr.actorName || meta.actorName || msg.senderName,
          rawTranscript: emailDigest.rawText || null,
          aiSummaryPointsJson: emailDigest.summaryPointsJson,
          occurredAt: new Date(),
        });
        try {
          wsHub.broadcastToRoom("reps_floor", "lead:updated", { leadId: resolvedLeadId });
        } catch {}
      }
    } else {
      failed++;
      await prisma.emailMessage.update({
        where: { id: msg.id },
        data: {
          status: "failed",
          scheduledMetaJson: JSON.stringify({ ...meta, lastError: dispatch.error }),
        },
      });
    }
  }

  return { checked: dueMessages.length, dispatched, failed };
}

export async function GET(request: NextRequest) {
  try {
    const headerSecret = request.headers.get("x-internal-cron-secret");
    const isInternalCron = Boolean(INTERNAL_CRON_SECRET && headerSecret && headerSecret === INTERNAL_CRON_SECRET);
    let targetTenantIds: string[] = [];

    if (isInternalCron) {
      targetTenantIds = await listActiveTenantIds();
    } else {
      const sessionUser = await getSessionUser();
      if (!sessionUser) {
        return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
      }
      if (sessionUser.role === "marketer") {
        return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
      }
      targetTenantIds = [sessionUser.tenantId || "omni-tenant-01"];
    }

    let checked = 0;
    let dispatched = 0;
    let failed = 0;

    for (const tenantId of targetTenantIds) {
      try {
        const res = await withResolvedTenant(tenantId, () => dispatchDueMessages());
        checked += res.checked;
        dispatched += res.dispatched;
        failed += res.failed;
      } catch {
        // Isolate tenant scheduler failures so one offline client DB never halts other workspaces
      }
    }

    return NextResponse.json({ success: true, checked, dispatched, failed });
  } catch (error) {
    return apiErrorResponse(error, "API emails/scheduled/run/route.ts", "Scheduler run failed");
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

    const body = await request.json().catch(() => ({}));
    const { threadId, action } = body;

    return await withResolvedTenant(sessionUser.tenantId || "omni-tenant-01", async () => {
      if (action === "cancel" && !threadId) {
        return NextResponse.json(
          { success: false, error: "threadId is required to cancel a scheduled email." },
          { status: 400 }
        );
      }

      if (threadId) {
        const targetThread = await prisma.emailThread.findUnique({
          where: { id: String(threadId) },
          select: { id: true, brandId: true, brandName: true, leadId: true, closerPersona: true },
        });
        if (!targetThread) {
          return NextResponse.json({ success: false, error: "Thread not found" }, { status: 404 });
        }
        if (!(await canAccessEmailThread(sessionUser, targetThread))) {
          return NextResponse.json({ success: false, error: "Forbidden: Thread access denied" }, { status: 403 });
        }
      } else if (sessionUser.role !== "owner" && sessionUser.role !== "sales_lead") {
        return NextResponse.json(
          { success: false, error: "Only supervisors can manually flush the entire email queue." },
          { status: 403 }
        );
      }

      if (action === "cancel" && threadId) {
        await prisma.emailMessage.updateMany({
          where: { threadId: String(threadId), status: { in: ["queued", "failed"] } },
          data: { status: "draft", scheduledFor: null, scheduledMetaJson: null },
        });
        await prisma.emailThread.update({
          where: { id: String(threadId) },
          data: { folder: "drafts", lastMessageAt: new Date() },
        });
        return NextResponse.json({ success: true, cancelled: true });
      }

      const originUrl = (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin || "").replace(/\/+$/, "");
      const summary = await dispatchDueMessages(threadId ? String(threadId) : undefined, Boolean(threadId), originUrl);
      return NextResponse.json({ success: true, ...summary });
    });
  } catch (error) {
    return apiErrorResponse(error, "API emails/scheduled/run/route.ts", "Scheduled send failed");
  }
}
