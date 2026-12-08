import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveStructuredAttribution } from "@/lib/interactionLogger";
import { apiErrorResponse } from "@/lib/apiError";

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      leadIds,
      targetCategoryId,
      targetAction = "assign_category", // "assign_category" | "move_to_followups" | "release_to_pool"
      releaseReason,
    } = body;

    if (!Array.isArray(leadIds) || leadIds.length === 0) {
      return NextResponse.json({ success: false, error: "leadIds array is required" }, { status: 400 });
    }

    const leads = await prisma.lead.findMany({
      where: { id: { in: leadIds } },
      select: { id: true, brandId: true, brandName: true, closerPersona: true },
    });
    const attr = await resolveStructuredAttribution({
      sessionUser,
      brandId: leads[0]?.brandId,
      brandName: leads[0]?.brandName,
      explicitPersona: leads[0]?.closerPersona,
    });
    const actorLabel = attr.actorName;

    if (targetAction === "move_to_followups") {
      await prisma.lead.updateMany({
        where: { id: { in: leadIds } },
        data: {
          pipelineStage: "Hot Assigned",
          campaignCategoryId: null,
          routingDestination: "myself",
        },
      });
      await prisma.leadLifecycleEvent.createMany({
        data: leads.map((l) => ({
          leadId: l.id,
          eventType: "stage_changed",
          channel: "Campaigns",
          title: `Moved to Follow-ups by ${actorLabel}`,
          details: `Promoted from Campaigns to active Follow-ups pipeline.`,
          outcome: "Moved to Follow-ups",
          brandName: l.brandName || attr.brandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          actorName: actorLabel,
          occurredAt: new Date(),
        })),
      });
    } else if (targetAction === "release_to_pool") {
      await prisma.lead.updateMany({
        where: { id: { in: leadIds } },
        data: {
          pipelineStage: "Cold Lead Pool",
          campaignCategoryId: null,
          releasedToPoolAt: new Date(),
          releasedByPersona: actorLabel,
          releaseReason: releaseReason || "Released from Campaigns",
        },
      });
      await prisma.leadLifecycleEvent.createMany({
        data: leads.map((l) => ({
          leadId: l.id,
          eventType: "released",
          channel: "Lead Pool",
          title: `Released to Lead Pool by ${actorLabel}`,
          details: releaseReason || "Returned to shared Lead Pool from Campaigns.",
          outcome: "Cold Lead Pool",
          brandName: l.brandName || attr.brandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          actorName: actorLabel,
          occurredAt: new Date(),
        })),
      });
    } else {
      const resolvedCatId =
        targetCategoryId && targetCategoryId !== "unassigned" ? targetCategoryId : null;
      let categoryName = "Unassigned";
      if (resolvedCatId) {
        const cat = await prisma.campaignCategory.findUnique({ where: { id: resolvedCatId } });
        if (!cat) {
          return NextResponse.json({ success: false, error: "Target category not found" }, { status: 404 });
        }
        categoryName = cat.name;
      }

      await prisma.lead.updateMany({
        where: { id: { in: leadIds } },
        data: {
          pipelineStage: "Campaigns",
          campaignCategoryId: resolvedCatId,
        },
      });

      await prisma.leadLifecycleEvent.createMany({
        data: leads.map((l) => ({
          leadId: l.id,
          eventType: "category_assigned",
          channel: "Campaigns",
          title: `Assigned to Category "${categoryName}" by ${actorLabel}`,
          outcome: categoryName,
          brandName: l.brandName || attr.brandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          actorName: actorLabel,
          occurredAt: new Date(),
        })),
      });
    }

    try {
      wsHub.broadcastToRoom("reps_floor", "lead:updated", { leadIds, targetAction, targetCategoryId });
    } catch {}

    return NextResponse.json({ success: true, count: leads.length });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/assign/route.ts", "Failed to reassign leads");
  }
}
