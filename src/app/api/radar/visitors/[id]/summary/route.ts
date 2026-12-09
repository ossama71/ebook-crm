import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessVisitor } from "@/lib/accessControl";
import { resolveRelatedVisitorIds } from "@/lib/chatSummarizer";
import { formatClientLocalTime } from "@/utils/timezoneWindow";
import { formatRepWithRealName } from "@/utils/repDisplay";
import { apiErrorResponse } from "@/lib/apiError";

/**
 * Read-only endpoint returning the unified chronological timeline of
 * AI summaries (Website Chats + Phone Calls + Text / SMS) for a visitor and
 * their linked CRM Lead / sessions. Intentionally exposes GET only so reps
 * cannot manually regenerate or spam AI credits.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const { currentVisitor, relatedVisitorIds, resolvedLeadId } =
      await resolveRelatedVisitorIds(id);

    if (!currentVisitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }
    if (!(await canAccessVisitor(sessionUser, currentVisitor as any))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    const linkedLead = resolvedLeadId
      ? await prisma.lead
          .findUnique({
            where: { id: resolvedLeadId },
            select: {
              id: true,
              authorName: true,
              brandName: true,
              timeZone: true,
              locationState: true,
              locationCountry: true,
              phoneNumber: true,
            },
          })
          .catch(() => null)
      : null;

    const clientLoc = linkedLead
      ? {
          timeZone: linkedLead.timeZone || currentVisitor.localTimeZone,
          locationState: linkedLead.locationState,
          locationCountry: linkedLead.locationCountry,
          locationStateOrCountry: currentVisitor.locationStateOrCountry,
          phoneNumber: linkedLead.phoneNumber || currentVisitor.phone,
        }
      : {
          timeZone: currentVisitor.localTimeZone,
          locationStateOrCountry: currentVisitor.locationStateOrCountry,
          phoneNumber: currentVisitor.phone,
        };

    const summaries = await prisma.chatSummary.findMany({
      where: {
        OR: [
          { visitorId: { in: relatedVisitorIds } },
          ...(resolvedLeadId ? [{ leadId: resolvedLeadId }] : []),
        ],
      },
      orderBy: [{ endedAt: "asc" }, { createdAt: "asc" }],
    });

    const formatted = summaries.map((s, idx) => {
      let points: string[] = [];
      try {
        const parsed = JSON.parse(s.summaryPointsJson || "[]");
        if (Array.isArray(parsed)) {
          points = parsed.map((p) => String(p)).filter(Boolean);
        }
      } catch {
        points = [];
      }

      const clientLocal = formatClientLocalTime(s.endedAt, clientLoc);
      const repDisplay = formatRepWithRealName(s.repPseudonym, s.repRealName);

      return {
        id: s.id,
        visitorId: s.visitorId,
        leadId: s.leadId,
        interactionId: s.interactionId,
        brandName: s.brandName,
        authorName: s.authorName,
        channel: s.channel || "Website Chat",
        direction: s.direction || "inbound",
        repPseudonym: s.repPseudonym,
        repRealName: s.repRealName,
        repDisplay,
        conversationNumber: idx + 1,
        title: s.title,
        points,
        rawTranscript: s.rawTranscript,
        outcome: s.outcome,
        triggerReason: s.triggerReason,
        messageCount: s.messageCount,
        aiModel: s.aiModel,
        endedAt: s.endedAt.toISOString(),
        clientLocalTimeLabel: clientLocal.clientTimeLabel,
        clientLocalTimeZone: clientLocal.ianaZone,
        createdAt: s.createdAt.toISOString(),
      };
    });

    return NextResponse.json({
      success: true,
      visitorName: linkedLead?.authorName || currentVisitor.authorName,
      brandName: linkedLead?.brandName || currentVisitor.brandName,
      leadId: resolvedLeadId,
      summaries: formatted,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/summary/route.ts", "Failed to load chat summaries");
  }
}
