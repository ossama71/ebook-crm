import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessLead } from "@/lib/accessControl";
import { resolveRepDisplayFromLabel } from "@/lib/repIdentity";
import { apiErrorResponse } from "@/lib/apiError";
import {
  recordLeadInteraction,
  resolveStructuredAttribution,
  syncEmailMessagesToInteractionsForLead,
} from "@/lib/interactionLogger";
import {
  summarizeManualTranscript,
  syncChatSummariesToLeadInteractionsForLead,
  syncInteractionToChatSummary,
} from "@/lib/chatSummarizer";
import { formatClientLocalTime } from "@/utils/timezoneWindow";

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
    const lead = await prisma.lead.findUnique({
      where: { id },
      select: {
        id: true,
        visitorId: true,
        emailAddress: true,
        phoneNumber: true,
        timeZone: true,
        locationState: true,
        locationCountry: true,
        brandId: true,
        brandName: true,
        closerId: true,
        closerPersona: true,
        pipelineStage: true,
      },
    });

    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }
    if (!(await canAccessLead(sessionUser, lead))) {
      return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
    }

    await syncEmailMessagesToInteractionsForLead(lead);
    await syncChatSummariesToLeadInteractionsForLead(lead);

    const rawInteractions = await prisma.leadInteraction.findMany({
      where: { leadId: id, type: { not: "lifecycle" } },
      orderBy: { occurredAt: "desc" },
    });

    const interactions = await Promise.all(
      rawInteractions.map(async (inter) => ({
        ...inter,
        brandName: inter.brandName || lead?.brandName || null,
        clientLocalTimeLabel: formatClientLocalTime(inter.occurredAt || inter.createdAt, lead).clientTimeLabel,
        actorName:
          inter.direction === "inbound" &&
          (inter.type === "email_received" ||
            inter.type === "website_chat" ||
            inter.type === "sms_inbound")
            ? inter.actorName
            : await resolveRepDisplayFromLabel(inter.actorName, inter.brandId || lead?.brandId),
      }))
    );

    return NextResponse.json({ success: true, interactions });
  } catch (error) {
    return apiErrorResponse(error, "API leads/[id]/interactions/route.ts", "Failed to load interactions");
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }
    if (!(await canAccessLead(sessionUser, lead))) {
      return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
    }

    const body = await request.json();
    const {
      type = "call_outbound",
      direction = "outbound",
      channel = "Phone Call",
      summary,
      details,
      rawTranscript,
      outcome,
      sentiment,
      objectionCategory,
      campaignSegment,
      campaignName,
      brandId: reqBrandId,
      brandName: reqBrandName,
      promoteToFollowups,
      callbackAt,
      callbackTimeOptional,
      occurredAt,
    } = body;

    const cleanRawTranscript = typeof rawTranscript === "string" ? rawTranscript.trim() : "";
    const rawDetailsStr = typeof details === "string" ? details.trim() : "";
    const notesForAi = rawDetailsStr
      .replace(/(?:\s*•\s*)?Duration:\s*\d+s\s*$/i, "")
      .trim();
    const contentToSummarize =
      cleanRawTranscript || (notesForAi.length >= 4 ? notesForAi : "");

    if (!summary?.trim() && !outcome?.trim() && !cleanRawTranscript && !rawDetailsStr) {
      return NextResponse.json({ success: false, error: "Interaction outcome, summary, or transcript is required" }, { status: 400 });
    }

    const attr = await resolveStructuredAttribution({
      sessionUser,
      brandId: reqBrandId || lead.brandId,
      brandName: reqBrandName || lead.brandName,
      explicitPersona: lead.closerPersona,
    });

    const parsedDate =
      occurredAt && !isNaN(new Date(occurredAt).getTime()) ? new Date(occurredAt) : new Date();

    let aiSummaryResult: Awaited<ReturnType<typeof summarizeManualTranscript>> | null = null;
    if (contentToSummarize) {
      aiSummaryResult = await summarizeManualTranscript({
        channel,
        brandName: attr.brandName || lead.brandName,
        authorName: lead.authorName,
        repName: attr.actorName,
        direction,
        outcome: outcome?.trim() || null,
        notes: cleanRawTranscript && notesForAi ? notesForAi : null,
        rawTranscript: contentToSummarize,
      });
    }

    const aiPointsBlock =
      aiSummaryResult && aiSummaryResult.points.length > 0
        ? aiSummaryResult.points.map((p) => `• ${p}`).join("\n")
        : "";

    const combinedDetails = [
      aiPointsBlock || null,
      rawDetailsStr && (!aiPointsBlock || rawDetailsStr !== contentToSummarize)
        ? rawDetailsStr
        : null,
    ]
      .filter(Boolean)
      .join("\n\n");

    const finalSummary =
      aiSummaryResult?.title
        ? `${channel}: ${aiSummaryResult.title}`
        : summary?.trim() || `${channel} — ${outcome?.trim() || "Recorded"}`;

    const finalOutcome = outcome?.trim() || aiSummaryResult?.outcome || null;

    const interaction = await recordLeadInteraction({
      leadId: id,
      type,
      direction,
      channel,
      summary: finalSummary,
      details: combinedDetails || null,
      outcome: finalOutcome,
      sentiment: sentiment?.trim() || null,
      objectionCategory: objectionCategory?.trim() || null,
      campaignSegment: campaignSegment?.trim() || null,
      campaignName: campaignName?.trim() || null,
      brandId: attr.brandId,
      brandName: attr.brandName || lead.brandName,
      repRealName: attr.repRealName,
      pseudonym: attr.pseudonym,
      actorName: attr.actorName,
      rawTranscript: cleanRawTranscript || (notesForAi.length >= 4 ? notesForAi : null),
      aiSummaryPointsJson:
        aiSummaryResult && aiSummaryResult.points.length > 0
          ? JSON.stringify(aiSummaryResult.points)
          : null,
      occurredAt: parsedDate,
    });

    // Sync any pasted Call/SMS/detailed summary into the ChatSummary timeline as well
    if (aiSummaryResult && aiSummaryResult.points.length > 0) {
      await syncInteractionToChatSummary({
        lead,
        interaction: {
          id: interaction.id,
          channel,
          direction,
          summary: finalSummary,
          outcome: finalOutcome,
          brandId: attr.brandId,
          brandName: attr.brandName || lead.brandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          occurredAt: parsedDate,
          rawTranscript: cleanRawTranscript || contentToSummarize,
        },
        title: aiSummaryResult.title,
        points: aiSummaryResult.points,
        aiModel: aiSummaryResult.aiModel,
      }).catch((err) => {
        console.warn("[POST /interactions] syncInteractionToChatSummary warning:", err);
      });
    }

    if (callbackAt || callbackTimeOptional) {
      const parsedCb = callbackAt ? new Date(callbackAt) : null;
      const fallbackTomorrow = new Date();
      fallbackTomorrow.setDate(fallbackTomorrow.getDate() + 1);
      fallbackTomorrow.setHours(10, 0, 0, 0);
      const scheduledDate =
        parsedCb && !Number.isNaN(parsedCb.getTime()) ? parsedCb : fallbackTomorrow;

      await prisma.followupStep.create({
        data: {
          leadId: lead.id,
          authorName: lead.authorName,
          brandName: attr.brandName || lead.brandName,
          closerPersona: attr.pseudonym || lead.closerPersona,
          channel,
          purpose: callbackTimeOptional
            ? "Callback Requested (Time Optional / Flexible)"
            : `Scheduled Follow-up (${channel})`,
          priority: "High",
          campaignTag: campaignName || campaignSegment || undefined,
          scheduledAt: scheduledDate,
          plannedAction: callbackTimeOptional
            ? `Follow up (${channel} — Time Optional)`
            : `Follow up via ${channel} at ${scheduledDate.toLocaleString()}`,
          status: "scheduled",
          notes: details?.trim() || undefined,
        },
      });
    }

    if (promoteToFollowups && sessionUser.role !== "marketer") {
      await prisma.lead.update({
        where: { id: lead.id },
        data: {
          pipelineStage: "Hot Assigned",
          campaignCategoryId: null,
          routingDestination: "myself",
        },
      });
    }

    return NextResponse.json({ success: true, interaction });
  } catch (error) {
    return apiErrorResponse(error, "API leads/[id]/interactions/route.ts", "Failed to record interaction");
  }
}
