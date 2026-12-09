import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessLead } from "@/lib/accessControl";
import { TimelineEventItem } from "@/types/radar";
import { resolveRepDisplayFromLabel } from "@/lib/repIdentity";
import { syncChatSummariesToLeadInteractionsForLead } from "@/lib/chatSummarizer";
import { formatClientLocalTime } from "@/utils/timezoneWindow";
import { apiErrorResponse } from "@/lib/apiError";

function formatEventTime(dateInput: Date | string): string {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);
  const isToday = new Date().toDateString() === d.toDateString();
  const timeStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (isToday) return `Today at ${timeStr}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })} at ${timeStr}`;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const baseLead = await prisma.lead.findUnique({
      where: { id },
      select: {
        id: true,
        visitorId: true,
        emailAddress: true,
        phoneNumber: true,
        brandId: true,
        brandName: true,
        closerId: true,
        pipelineStage: true,
      },
    });
    if (!baseLead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }
    if (!(await canAccessLead(sessionUser, baseLead))) {
      return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
    }
    await syncChatSummariesToLeadInteractionsForLead(baseLead);

    const lead = await prisma.lead.findUnique({
      where: { id },
      include: {
        stepsHistory: { orderBy: { scheduledAt: "desc" } },
        interactions: { orderBy: { occurredAt: "desc" } },
        lifecycleEvents: { orderBy: { occurredAt: "desc" } },
      },
    });

    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const events: TimelineEventItem[] = [];

    // 1. Explicit Recorded Interactions
    const recordedEmailKeys = new Set<string>();
    const recordedChatTimestamps: number[] = [];

    for (const inter of lead.interactions || []) {
      const dt = new Date(inter.occurredAt || inter.createdAt);
      if (inter.type === "email_sent" || inter.type === "email_received") {
        recordedEmailKeys.add(`${inter.direction}:${(inter.summary || "").toLowerCase()}`);
      }
      if (inter.type === "website_chat") {
        recordedChatTimestamps.push(dt.getTime());
      }
      const segmentNotes = [
        inter.brandName ? `Brand: ${inter.brandName}` : lead.brandName ? `Brand: ${lead.brandName}` : null,
        inter.sentiment && inter.sentiment !== "N/A" ? `Sentiment: ${inter.sentiment}` : null,
        inter.objectionCategory && inter.objectionCategory !== "N/A" && inter.objectionCategory !== "None / No Objection"
          ? `Objection: ${inter.objectionCategory}`
          : null,
        inter.campaignSegment && inter.campaignSegment !== "N/A" && inter.campaignSegment !== "No Campaign Needed"
          ? `Segment: ${inter.campaignSegment}`
          : null,
      ].filter(Boolean);
      const combinedDetails = [inter.details, segmentNotes.length ? segmentNotes.join(" • ") : null]
        .filter(Boolean)
        .join("\n");

      const isInboundCustomer =
        inter.direction === "inbound" &&
        (inter.type === "email_received" || inter.type === "website_chat" || inter.type === "sms_inbound");
      const actorLabel = isInboundCustomer
        ? inter.actorName
        : await resolveRepDisplayFromLabel(inter.actorName, inter.brandId || lead.brandId, lead.closerId);

      let summaryPoints: string[] | undefined = undefined;
      if ((inter as any).aiSummaryPointsJson) {
        try {
          const parsed = JSON.parse((inter as any).aiSummaryPointsJson);
          if (Array.isArray(parsed) && parsed.length > 0) {
            summaryPoints = parsed.map(String).filter(Boolean);
          }
        } catch {}
      }

      events.push({
        id: `inter-${inter.id}`,
        category: inter.type === "lifecycle" ? "lifecycle" : "interaction",
        type: inter.type,
        direction: inter.direction,
        channel: inter.channel,
        title: inter.summary,
        description: combinedDetails || null,
        summaryPoints,
        rawTranscript: (inter as any).rawTranscript || null,
        statusOrOutcome: inter.outcome || (inter.direction === "inbound" ? "Inbound" : inter.direction === "outbound" ? "Outbound" : "System"),
        brandName: inter.brandName || lead.brandName,
        repRealName: inter.repRealName || null,
        pseudonym: inter.pseudonym || null,
        actorName: actorLabel,
        timestamp: formatEventTime(dt),
        timestampRaw: dt.toISOString(),
      });
    }

    // 1b. Dedicated Lifecycle Events (Timeline-only audit trail: Category Assignments, Claims, Stage Moves)
    for (const lc of lead.lifecycleEvents || []) {
      const dt = new Date(lc.occurredAt || lc.createdAt);
      const actorLabel = await resolveRepDisplayFromLabel(lc.actorName, lead.brandId, lead.closerId);
      events.push({
        id: `lc-${lc.id}`,
        category: "lifecycle",
        type: "lifecycle",
        direction: "internal",
        channel: lc.channel || "System",
        title: lc.title,
        description: [lc.details, lc.brandName || lead.brandName ? `Brand: ${lc.brandName || lead.brandName}` : null]
          .filter(Boolean)
          .join(" • ") || null,
        statusOrOutcome: lc.outcome || "Lifecycle",
        brandName: lc.brandName || lead.brandName,
        repRealName: lc.repRealName || null,
        pseudonym: lc.pseudonym || null,
        actorName: actorLabel,
        timestamp: formatEventTime(dt),
        timestampRaw: dt.toISOString(),
      });
    }

    // 2. Follow-ups (Scheduled Reminders & Completed/Missed Follow-up Tasks)
    for (const step of lead.stepsHistory || []) {
      const dt = new Date(step.loggedAt || step.scheduledAt || step.createdAt);
      const isPoolLifecycle =
        step.outcomeType === "Released to Cold Lead Pool" ||
        step.outcomeType === "Claimed from Cold Lead Pool" ||
        step.outcomeType === "Marked Sold (Closed-Won)";

      const isScheduled = step.status === "scheduled";
      const followupTags = [
        step.purpose && step.purpose !== "N/A" ? `Purpose: ${step.purpose}` : null,
        step.priority && step.priority !== "N/A" ? `Priority: ${step.priority}` : null,
        step.campaignTag && step.campaignTag !== "N/A" ? `Segment: ${step.campaignTag}` : null,
      ].filter(Boolean);
      const baseDesc = step.cancellationReason
        ? `Reason: ${step.cancellationReason}${step.notes ? ` — ${step.notes}` : ""}`
        : step.notes || null;
      const combinedStepDesc = [baseDesc, followupTags.length ? followupTags.join(" • ") : null]
        .filter(Boolean)
        .join("\n");

      events.push({
        id: `flw-${step.id}`,
        category: isPoolLifecycle ? "lifecycle" : "followup",
        type: isScheduled ? "followup_scheduled" : step.status === "missed" ? "followup_missed" : "followup_completed",
        direction: "internal",
        channel: step.channel,
        title: isScheduled
          ? `Follow-up Reminder Scheduled: ${step.plannedAction}`
          : step.plannedAction || `${step.channel} Follow-up`,
        description: combinedStepDesc || null,
        statusOrOutcome: isScheduled
          ? `Scheduled for ${formatEventTime(step.scheduledAt)}`
          : step.outcomeType || "Completed",
        actorName: await resolveRepDisplayFromLabel(step.closerPersona || lead.closerPersona, lead.brandId, lead.closerId),
        timestamp: formatEventTime(dt),
        timestampRaw: dt.toISOString(),
      });
    }

    // 3. Synchronized Emails from EmailThread / EmailMessage (matching leadId or emailAddress within same brand)
    const emailThreads = await prisma.emailThread.findMany({
      where: {
        ...(lead.brandId ? { brandId: lead.brandId } : lead.brandName ? { brandName: lead.brandName } : {}),
        OR: [
          { leadId: lead.id },
          ...(lead.emailAddress ? [{ authorEmail: lead.emailAddress.toLowerCase() }] : []),
        ],
      },
      include: {
        messages: { orderBy: { sentAt: "desc" } },
      },
    }).catch(() => []);

    for (const thread of emailThreads) {
      for (const msg of thread.messages || []) {
        if (msg.status === "draft") continue;
        const isInbound = msg.senderType === "author";
        const dir = isInbound ? "inbound" : "outbound";
        const titlePrefix = isInbound ? "Email Received" : "Email Sent";
        const subj = msg.subject || thread.subject || "Email";
        const dedupKey = `${dir}:${`${titlePrefix}: ${subj}`.toLowerCase()}`;
        if (recordedEmailKeys.has(dedupKey)) continue;

        const dt = new Date(msg.sentAt || msg.createdAt);
        const plainSnippet = (msg.bodyHtml || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
        const emailActorName = isInbound
          ? msg.senderName || lead.authorName
          : await resolveRepDisplayFromLabel(msg.senderName || lead.closerPersona, lead.brandId, lead.closerId);

        events.push({
          id: `email-${msg.id}`,
          category: "interaction",
          type: isInbound ? "email_received" : "email_sent",
          direction: dir,
          channel: "Email",
          title: `${titlePrefix}: ${subj}`,
          description: plainSnippet || thread.snippet || null,
          statusOrOutcome: isInbound ? "Inbound Email" : (msg.openCount > 0 ? `Opened (${msg.openCount}x)` : "Sent"),
          actorName: emailActorName,
          timestamp: formatEventTime(dt),
          timestampRaw: dt.toISOString(),
        });
      }
    }

    // 4. Website Chat Visits & Sessions from LiveVisitor
    const visitorMatches: any[] = [{ leadId: lead.id }];
    if (lead.visitorId?.trim()) visitorMatches.push({ id: lead.visitorId.trim() });
    if (lead.emailAddress?.trim()) visitorMatches.push({ email: lead.emailAddress.trim().toLowerCase() });
    if (lead.phoneNumber?.trim()) visitorMatches.push({ phone: lead.phoneNumber.trim() });

    const visitorSessions = await prisma.liveVisitor.findMany({
      where: {
        ...(lead.brandId ? { brandId: lead.brandId } : lead.brandName ? { brandName: lead.brandName } : {}),
        OR: visitorMatches,
      },
      include: {
        chatMessages: {
          where: { isWhisper: false },
          orderBy: { createdAt: "asc" },
          take: 50,
        },
      },
      orderBy: { createdAt: "desc" },
    }).catch(() => []);

    for (const vis of visitorSessions) {
      const visitDt = new Date(vis.createdAt);
      const alreadyHasNearChat = recordedChatTimestamps.some(
        (ts) => Math.abs(ts - visitDt.getTime()) < 5 * 60 * 1000
      );
      if (!alreadyHasNearChat) {
        const firstAuthorMsg = (vis.chatMessages || []).find((m) => m.senderType === "author");
        const handledByLabel = vis.assignedRepName
          ? await resolveRepDisplayFromLabel(
              vis.assignedRepName,
              vis.brandId || lead.brandId,
              vis.assignedRepId || lead.closerId
            )
          : null;
        events.push({
          id: `visit-${vis.id}`,
          category: "interaction",
          type: "website_chat",
          direction: "inbound",
          channel: "Website Chat",
          title: `Lead visited ${vis.brandName} Website${vis.chatMessages?.length ? " & Started Chat" : ""}`,
          description: firstAuthorMsg
            ? `First message: "${firstAuthorMsg.content.slice(0, 140)}"`
            : `Source: ${vis.referralSource || "Direct"}${vis.currentUrl ? ` • Page: ${vis.currentUrl}` : ""}`,
          statusOrOutcome: handledByLabel ? `Handled by ${handledByLabel}` : "Inbound Visit",
          actorName: vis.authorName || lead.authorName,
          timestamp: formatEventTime(visitDt),
          timestampRaw: visitDt.toISOString(),
        });
      }
    }

    // 5. Lead Creation Baseline Milestone (if no explicit creation/chat baseline exists at createdAt)
    const leadCreatedDt = new Date(lead.createdAt);
    const hasOriginEvent = events.some(
      (ev) => Math.abs(new Date(ev.timestampRaw).getTime() - leadCreatedDt.getTime()) < 60 * 1000
    );
    if (!hasOriginEvent) {
      const assignedRepDisplay = await resolveRepDisplayFromLabel(
        lead.closerPersona,
        lead.brandId,
        lead.closerId
      );
      events.push({
        id: `lead-created-${lead.id}`,
        category: "lifecycle",
        type: "lifecycle",
        direction: "internal",
        channel: lead.leadSource || "CRM",
        title: `Lead Registered (${lead.brandName})`,
        description: `Source: ${lead.leadSource || "Manual Intake"} • Assigned to ${assignedRepDisplay}`,
        statusOrOutcome: lead.pipelineStage,
        actorName: assignedRepDisplay,
        timestamp: formatEventTime(leadCreatedDt),
        timestampRaw: leadCreatedDt.toISOString(),
      });
    }

    // Sort newest first & attach client local time to every event
    events.sort((a, b) => new Date(b.timestampRaw).getTime() - new Date(a.timestampRaw).getTime());
    const enrichedEvents = events.map((ev) => ({
      ...ev,
      clientLocalTimeLabel: formatClientLocalTime(ev.timestampRaw, lead).clientTimeLabel,
    }));

    return NextResponse.json({
      success: true,
      events: enrichedEvents,
      lead: {
        id: lead.id,
        authorName: lead.authorName,
        brandName: lead.brandName,
        pipelineStage: lead.pipelineStage,
        closerPersona: lead.closerPersona,
        hasTranscript: Boolean(lead.chatHistory?.trim()),
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API leads/[id]/timeline/route.ts", "Failed to load timeline");
  }
}
