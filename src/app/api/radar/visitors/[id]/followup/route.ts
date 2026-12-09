import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessVisitor } from "@/lib/accessControl";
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

    const { id } = await params;
    const visitor = await prisma.liveVisitor.findUnique({
      where: { id },
    });

    if (!visitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }
    if (!(await canAccessVisitor(sessionUser, visitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    const body = await request.json();
    const { scheduledAt, actionType, priority, notes, setByPersona } = body;

    const followup = {
      id: `flw-${Date.now()}`,
      scheduledAt: scheduledAt || "Tomorrow, 10:00 AM",
      actionType: actionType || "Follow-up Call (Virtual DID)",
      priority: priority || "high",
      notes: notes || "",
      setByPersona: setByPersona || sessionUser.realFullName,
      createdAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    // 1. Persist directly onto LiveVisitor in PostgreSQL
    await prisma.liveVisitor.update({
      where: { id },
      data: {
        followupJson: JSON.stringify(followup),
        lastActive: new Date(),
      },
    });

    // 2. If visitor is linked to an existing Lead, also persist FollowupStep and update SLA deadline
    const matchingLead = await prisma.lead.findFirst({
      where: {
        ...(visitor.brandId ? { brandId: visitor.brandId } : {}),
        OR: [
          { visitorId: visitor.id },
          ...(visitor.email ? [{ emailAddress: visitor.email }] : []),
          ...(visitor.phone ? [{ phoneNumber: visitor.phone }] : []),
        ],
      },
    });

    let scheduledDateObj = new Date();
    // Try to parse scheduledAt or default to 24h from now
    try {
      const parsed = new Date(scheduledAt);
      if (!isNaN(parsed.getTime())) {
        scheduledDateObj = parsed;
      } else {
        scheduledDateObj = new Date(Date.now() + 24 * 60 * 60 * 1000);
      }
    } catch {
      scheduledDateObj = new Date(Date.now() + 24 * 60 * 60 * 1000);
    }

    if (matchingLead) {
      await prisma.lead.update({
        where: { id: matchingLead.id },
        data: {
          followupSlaDeadline: scheduledDateObj,
        },
      });

      await prisma.followupStep.create({
        data: {
          leadId: matchingLead.id,
          authorName: matchingLead.authorName,
          brandName: matchingLead.brandName,
          closerPersona: setByPersona || matchingLead.closerPersona || sessionUser.realFullName,
          channel: actionType?.includes("Call") ? "Phone Call" : actionType?.includes("Email") ? "Email" : "Phone Call",
          scheduledAt: scheduledDateObj,
          plannedAction: `${actionType || "Follow-up Call"}${notes ? `: ${notes}` : ""}`,
          status: "scheduled",
          notes: notes || undefined,
        },
      });
    }

    return NextResponse.json({
      success: true,
      followup,
      leadLinked: Boolean(matchingLead),
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/followup/route.ts", "Failed to save follow-up");
  }
}
