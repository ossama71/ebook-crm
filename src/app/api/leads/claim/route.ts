import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveSessionActorLabel } from "@/lib/repIdentity";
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
      closerPersona,
      destination = "campaigns",
      targetStage,
      categoryId = null,
      newCategoryName,
      newCategoryDescription,
    } = body;

    if (!Array.isArray(leadIds) || leadIds.length === 0) {
      return NextResponse.json({ success: false, error: "leadIds array is required" }, { status: 400 });
    }

    const assignedPersona =
      (closerPersona && closerPersona !== "Pending Assignment" ? closerPersona : null) ||
      (sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment"
        ? sessionUser.westernPersonaName
        : null) ||
      sessionUser.realFullName ||
      "Senior Acquisitions Director";

    const isFollowups = destination === "followups" || targetStage === "Hot Assigned";
    const resolvedStage = isFollowups ? "Hot Assigned" : "Campaigns";

    // Resolve or create campaign category if routing to Campaigns
    let resolvedCategoryId: string | null = null;
    let resolvedCategoryName: string = "Unassigned";

    if (!isFollowups) {
      const trimmedNewCat = typeof newCategoryName === "string" ? newCategoryName.trim() : "";
      if (trimmedNewCat) {
        const existingCat = await prisma.campaignCategory.findFirst({
          where: { name: trimmedNewCat },
        });
        if (existingCat) {
          resolvedCategoryId = existingCat.id;
          resolvedCategoryName = existingCat.name;
        } else {
          const creatorLabel = await resolveSessionActorLabel(sessionUser, null, assignedPersona);
          const createdCat = await prisma.campaignCategory.create({
            data: {
              name: trimmedNewCat,
              description: typeof newCategoryDescription === "string" && newCategoryDescription.trim() ? newCategoryDescription.trim() : null,
              color: "indigo",
              createdById: sessionUser.id,
              createdByName: creatorLabel,
            },
          });
          resolvedCategoryId = createdCat.id;
          resolvedCategoryName = createdCat.name;
        }
      } else if (categoryId && categoryId !== "unassigned") {
        const cat = await prisma.campaignCategory.findUnique({ where: { id: categoryId } });
        if (cat) {
          resolvedCategoryId = cat.id;
          resolvedCategoryName = cat.name;
        }
      }
    }

    // 1. Update lead records in DB
    const updateResult = await prisma.lead.updateMany({
      where: { id: { in: leadIds } },
      data: {
        pipelineStage: resolvedStage,
        campaignCategoryId: resolvedCategoryId,
        closerId: sessionUser.id,
        closerPersona: assignedPersona,
        routingDestination: isFollowups ? "myself" : "campaigns",
      },
    });

    // 2. Fetch the updated leads to record claim interaction
    const updatedLeads = await prisma.lead.findMany({
      where: { id: { in: leadIds } },
      select: { id: true, authorName: true, brandName: true, brandId: true },
    });

    const actorDisplayLabel = await resolveSessionActorLabel(
      sessionUser,
      updatedLeads[0]?.brandId,
      assignedPersona
    );

    const destLabel = isFollowups
      ? "Follow-ups Pipeline"
      : `Campaigns (${resolvedCategoryName})`;

    // 3. Record Lead Pool Claim strictly in Timeline (LeadLifecycleEvent)
    await prisma.leadLifecycleEvent.createMany({
      data: updatedLeads.map((lead) => ({
        leadId: lead.id,
        eventType: "claimed",
        channel: "Lead Pool",
        title: `Claimed from Lead Pool into ${destLabel} by ${actorDisplayLabel}`,
        details: `Claimed by ${actorDisplayLabel} and routed to ${destLabel}.`,
        outcome: isFollowups ? "Claimed to Follow-ups" : `Campaigns: ${resolvedCategoryName}`,
        brandName: lead.brandName,
        pseudonym: assignedPersona,
        repRealName: sessionUser.realFullName || null,
        actorName: actorDisplayLabel,
        occurredAt: new Date(),
      })),
    });

    try {
      wsHub.broadcastToRoom("reps_floor", "lead:updated", {
        leadIds,
        targetStage: resolvedStage,
        campaignCategoryId: resolvedCategoryId,
      });
    } catch {}

    return NextResponse.json({
      success: true,
      count: updateResult.count,
      claimedPersona: assignedPersona,
      destination: isFollowups ? "followups" : "campaigns",
      targetStage: resolvedStage,
      categoryId: resolvedCategoryId,
      categoryName: resolvedCategoryName,
    });
  } catch (error) {
    console.error("Batch claim leads error:", error);
    return apiErrorResponse(error, "API leads/claim/route.ts", "Failed to claim leads");
  }
}
