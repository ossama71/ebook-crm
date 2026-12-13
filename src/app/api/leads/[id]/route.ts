import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessLead } from "@/lib/accessControl";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveSessionActorLabel } from "@/lib/repIdentity";
import { apiErrorResponse } from "@/lib/apiError";
import {
  recordLeadInteraction,
  recordLeadLifecycleEvent,
  resolveStructuredAttribution,
} from "@/lib/interactionLogger";

function parseSafeStepDate(raw?: any, fallback?: Date): Date {
  const defaultDate = fallback || new Date();
  if (!raw) return defaultDate;
  const direct = new Date(raw);
  if (!isNaN(direct.getTime())) return direct;
  const str = String(raw).toLowerCase();
  if (str.includes("tomorrow")) {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setHours(11, 0, 0, 0);
    return d;
  }
  if (str.includes("next week")) {
    const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    d.setHours(11, 0, 0, 0);
    return d;
  }
  return defaultDate;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();

    const existingLead = await prisma.lead.findUnique({
      where: { id },
      include: { stepsHistory: true, books: true },
    });

    if (!existingLead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    if (!(await canAccessLead(sessionUser, existingLead))) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this lead." },
        { status: 403 }
      );
    }

    const {
      pipelineStage,
      campaignCategoryId,
      dealValue,
      depositRequirement,
      closerId,
      closerPersona,
      releasedToPoolAt,
      releasedByPersona,
      releaseReason,
      handOffNotes,
      completedStep,
      completeFollowupStepId,
      markExistingScheduledDone,
      newNextStep,
      chatHistory,
      authorName,
      phoneNumber,
      emailAddress,
      locationCity,
      locationState,
      locationCountry,
      timeZone,
      expectedPurchaseDate,
      expectedPurchaseNote,
      purchaseIntent,
      paymentType,
      paymentPlanTbd,
      paymentPlanTenure,
      paymentPlanMilestones,
      publishingPlatforms,
      bookStages,
    } = body;

    const isChangingCloser =
      closerId !== undefined && closerId !== existingLead.closerId;
    const isReassigningToSomeoneElse =
      isChangingCloser && closerId !== null && closerId !== sessionUser.id;
    const isReleasingClaim =
      isChangingCloser && closerId === null && pipelineStage !== "Cold Lead Pool";

    if (
      (isReassigningToSomeoneElse || isReleasingClaim) &&
      sessionUser.role !== "owner" &&
      sessionUser.role !== "sales_lead" &&
      !sessionUser.canReassignLeads
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have permission to reassign leads." },
        { status: 403 }
      );
    }

    if (isReassigningToSomeoneElse && closerId) {
      const targetUser = await prisma.user.findUnique({
        where: { id: String(closerId) },
        select: { id: true, isActive: true, approvalStatus: true },
      });
      if (!targetUser || !targetUser.isActive || targetUser.approvalStatus !== "approved") {
        return NextResponse.json(
          { success: false, error: "Destination closer is not an active approved team member." },
          { status: 400 }
        );
      }
    }

    // 1. Prepare Lead data update
    const leadUpdateData: any = {};

    if (pipelineStage !== undefined) leadUpdateData.pipelineStage = pipelineStage;
    if (campaignCategoryId !== undefined) leadUpdateData.campaignCategoryId = campaignCategoryId;
    if (dealValue !== undefined) leadUpdateData.dealValue = Number(dealValue);
    if (depositRequirement !== undefined) leadUpdateData.depositRequirement = Number(depositRequirement);
    if (closerId !== undefined) leadUpdateData.closerId = closerId;
    if (closerPersona !== undefined) leadUpdateData.closerPersona = closerPersona;
    if (chatHistory !== undefined) leadUpdateData.chatHistory = chatHistory;
    if (authorName !== undefined || body.fullName !== undefined) {
      leadUpdateData.authorName = String(authorName !== undefined ? authorName : body.fullName).trim();
    }
    if (phoneNumber !== undefined) leadUpdateData.phoneNumber = phoneNumber;
    if (emailAddress !== undefined) leadUpdateData.emailAddress = emailAddress;
    if (locationCity !== undefined) leadUpdateData.locationCity = locationCity;
    if (locationState !== undefined) leadUpdateData.locationState = locationState;
    if (locationCountry !== undefined) leadUpdateData.locationCountry = locationCountry;
    if (timeZone !== undefined) leadUpdateData.timeZone = timeZone;
    if (expectedPurchaseDate !== undefined) {
      leadUpdateData.expectedPurchaseDate = expectedPurchaseDate ? new Date(expectedPurchaseDate) : null;
    }
    if (expectedPurchaseNote !== undefined) leadUpdateData.expectedPurchaseNote = expectedPurchaseNote;
    if (purchaseIntent !== undefined) leadUpdateData.purchaseIntent = purchaseIntent;
    if (paymentType !== undefined) leadUpdateData.paymentType = paymentType;
    if (paymentPlanTbd !== undefined) leadUpdateData.paymentPlanTbd = Boolean(paymentPlanTbd);
    if (paymentPlanTenure !== undefined) leadUpdateData.paymentPlanTenure = paymentPlanTenure;
    if (paymentPlanMilestones !== undefined) leadUpdateData.paymentPlanMilestones = paymentPlanMilestones;
    if (publishingPlatforms !== undefined) {
      leadUpdateData.publishingPlatforms = Array.isArray(publishingPlatforms)
        ? JSON.stringify(publishingPlatforms)
        : publishingPlatforms;
    }
    if (bookStages !== undefined) {
      leadUpdateData.bookStagesJson = typeof bookStages === "string" ? bookStages : JSON.stringify(bookStages);
    }

    // Cold Pool fields
    if (releasedToPoolAt !== undefined) {
      leadUpdateData.releasedToPoolAt = releasedToPoolAt ? new Date(releasedToPoolAt) : new Date();
    }
    if (releasedByPersona !== undefined) leadUpdateData.releasedByPersona = releasedByPersona;
    if (releaseReason !== undefined) leadUpdateData.releaseReason = releaseReason;
    if (handOffNotes !== undefined) leadUpdateData.handOffNotes = handOffNotes;

    const actorDisplayLabel = await resolveSessionActorLabel(
      sessionUser,
      existingLead.brandId,
      existingLead.closerPersona
    );

    // Cold Pool / Snooze / Won SLA & Ownership handling
    if (pipelineStage === "Cold Lead Pool") {
      leadUpdateData.followupSlaDeadline = null;
      leadUpdateData.campaignCategoryId = null;
      if (releasedToPoolAt === undefined) {
        leadUpdateData.releasedToPoolAt = new Date();
      }
      leadUpdateData.releasedByPersona = actorDisplayLabel;
    } else if (pipelineStage === "Closed-Won" || pipelineStage === "Drafting / Cold Snooze") {
      leadUpdateData.followupSlaDeadline = null;
      leadUpdateData.campaignCategoryId = null;
    } else if (pipelineStage === "Hot Assigned" || pipelineStage === "In Negotiation") {
      if (campaignCategoryId === undefined) {
        leadUpdateData.campaignCategoryId = null;
      }
    }

    // 2. Handle Completed Step (if logging outcome)
    if (completedStep) {
      const existingStep = completedStep.id && !completedStep.id.startsWith("flw-")
        ? await prisma.followupStep.findFirst({
            where: { id: completedStep.id, leadId: existingLead.id },
          }).catch(() => null)
        : null;

      if (existingStep) {
        await prisma.followupStep.update({
          where: { id: completedStep.id },
          data: {
            status: completedStep.status || "completed",
            outcomeType: completedStep.outcomeType || "Completed",
            notes: completedStep.notes || null,
            cancellationReason: completedStep.cancellationReason || null,
            loggedAt: new Date(),
          },
        });
        await prisma.appNotification
          .updateMany({
            where: {
              followupId: completedStep.id,
              actionStatus: "pending",
            },
            data: { actionStatus: "resolved", isRead: true, isDismissed: true },
          })
          .catch(() => {});
      } else {
        await prisma.followupStep.create({
          data: {
            leadId: existingLead.id,
            authorName: existingLead.authorName,
            brandName: existingLead.brandName,
            closerPersona: actorDisplayLabel,
            channel: completedStep.channel || "Phone Call",
            scheduledAt: parseSafeStepDate(completedStep.scheduledAt, new Date()),
            plannedAction: completedStep.plannedAction || "Touchpoint",
            status: completedStep.status || "completed",
            outcomeType: completedStep.outcomeType || "Completed",
            notes: completedStep.notes || null,
            cancellationReason: completedStep.cancellationReason || null,
            loggedAt: new Date(),
          },
        });
      }

      // Also record completed Follow-up contact as an Interaction with Brand + Rep + Pseudonym attribution
      const outcomeLabel = String(completedStep.outcomeType || "Completed");
      if (completedStep.status !== "missed" && !/rescheduled|skipped/i.test(outcomeLabel)) {
        try {
          const ch = String(completedStep.channel || "Phone Call");
          const mappedType = /email/i.test(ch)
            ? "email_sent"
            : /sms|text/i.test(ch)
            ? "sms_outbound"
            : /payment/i.test(ch)
            ? "payment_link"
            : /proposal/i.test(ch)
            ? "proposal_sent"
            : "call_outbound";
          const attr = await resolveStructuredAttribution({
            sessionUser,
            brandId: existingLead.brandId,
            brandName: existingLead.brandName,
            explicitPersona: existingLead.closerPersona,
          });
          await recordLeadInteraction({
            leadId: existingLead.id,
            type: mappedType,
            direction: "outbound",
            channel: ch,
            summary: `${ch} Follow-up — ${outcomeLabel}`,
            details: completedStep.notes || completedStep.plannedAction || null,
            outcome: outcomeLabel,
            brandId: attr.brandId,
            brandName: attr.brandName || existingLead.brandName,
            repRealName: attr.repRealName,
            pseudonym: attr.pseudonym,
            actorName: attr.actorName,
            occurredAt: new Date(),
            skipBroadcast: true,
          });
        } catch {}
      }
    }

    // 2b. Mark an existing scheduled follow-up reminder completed cleanly
    if (completeFollowupStepId && !String(completeFollowupStepId).startsWith("flw-")) {
      await prisma.followupStep.updateMany({
        where: { id: completeFollowupStepId, leadId: existingLead.id },
        data: {
          status: "completed",
          outcomeType: "Completed",
          closerPersona: actorDisplayLabel,
          loggedAt: new Date(),
        },
      }).catch(() => {});
      leadUpdateData.followupSlaDeadline = null;
    }

    // 2c. If scheduling a replacement reminder, mark prior scheduled reminders completed
    if (markExistingScheduledDone) {
      await prisma.followupStep.updateMany({
        where: { leadId: existingLead.id, status: "scheduled" },
        data: {
          status: "completed",
          outcomeType: "Completed / Rescheduled",
          loggedAt: new Date(),
        },
      }).catch(() => {});
    }

    // 3. Handle New Next Step (if scheduling next)
    if (newNextStep) {
      const scheduledDateObj = parseSafeStepDate(
        newNextStep.scheduledAt,
        new Date(Date.now() + 24 * 60 * 60 * 1000)
      );

      leadUpdateData.followupSlaDeadline = scheduledDateObj;

      await prisma.followupStep.create({
        data: {
          leadId: existingLead.id,
          authorName: existingLead.authorName,
          brandName: existingLead.brandName,
          closerPersona: actorDisplayLabel,
          channel: newNextStep.channel || "Phone Call (Outbound)",
          purpose: newNextStep.purpose || null,
          priority: newNextStep.priority || null,
          campaignTag: newNextStep.campaignTag || null,
          scheduledAt: scheduledDateObj,
          plannedAction: newNextStep.plannedAction || "Scheduled Follow-up",
          status: "scheduled",
          notes: newNextStep.notes || null,
        },
      });
    }

    // 4. Update the Lead record
    const updatedLead = await prisma.lead.update({
      where: { id },
      data: leadUpdateData,
      include: {
        books: true,
        campaignCategory: true,
        stepsHistory: {
          orderBy: { scheduledAt: "desc" },
        },
        interactions: {
          where: { type: { not: "lifecycle" } },
          orderBy: { occurredAt: "desc" },
        },
      },
    });

    // 4b. Record lifecycle transition strictly in Timeline (LeadLifecycleEvent)
    if (pipelineStage && pipelineStage !== existingLead.pipelineStage) {
      try {
        const attr = await resolveStructuredAttribution({
          sessionUser,
          brandId: updatedLead.brandId,
          brandName: updatedLead.brandName,
          explicitPersona: updatedLead.closerPersona,
        });
        await recordLeadLifecycleEvent({
          leadId: updatedLead.id,
          eventType:
            pipelineStage === "Cold Lead Pool"
              ? "released"
              : "stage_changed",
          channel: "Pipeline",
          title:
            pipelineStage === "Cold Lead Pool"
              ? `Released to Lead Pool (${releaseReason || "Lead gone cold"})`
              : pipelineStage === "Closed-Won"
              ? "Marked Closed-Won"
              : pipelineStage === "Drafting / Cold Snooze"
              ? "Moved to Drafting / Cold Snooze"
              : `Moved stage to ${pipelineStage}`,
          details: handOffNotes || expectedPurchaseNote || null,
          outcome: pipelineStage,
          brandName: updatedLead.brandName || attr.brandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          actorName: attr.actorName || actorDisplayLabel,
          occurredAt: new Date(),
          skipBroadcast: true,
        });
      } catch {}
    }

    // 5. If visitorId or email or phone exists, keep LiveVisitor synced
    const syncedAuthorName = leadUpdateData.authorName as string | undefined;
    if ((syncedAuthorName || pipelineStage) && (existingLead.visitorId || existingLead.emailAddress || existingLead.phoneNumber)) {
      const matchConditions: any[] = [];
      if (existingLead.visitorId) matchConditions.push({ id: existingLead.visitorId });
      if (existingLead.emailAddress) matchConditions.push({ email: existingLead.emailAddress });
      if (existingLead.phoneNumber) matchConditions.push({ phone: existingLead.phoneNumber });

      if (matchConditions.length > 0) {
        await prisma.liveVisitor.updateMany({
          where: {
            ...(existingLead.brandId ? { brandId: existingLead.brandId } : {}),
            OR: matchConditions,
          },
          data: {
            ...(syncedAuthorName ? { authorName: syncedAuthorName } : {}),
            ...(pipelineStage === "Cold Lead Pool"
              ? { assignedRepId: null, assignedRepName: null }
              : {
                  ...(closerPersona ? { assignedRepName: closerPersona } : {}),
                  ...(closerId !== undefined ? { assignedRepId: closerId } : {}),
                }),
          },
        });
      }
    }

    try {
      wsHub.broadcastToRoom("reps_floor", "lead:updated", {
        leadId: updatedLead.id,
        visitorId: updatedLead.visitorId || null,
        pipelineStage: updatedLead.pipelineStage,
      });
      if (updatedLead.visitorId) {
        wsHub.broadcastToRoom("reps_floor", "visitor:update", {
          id: updatedLead.visitorId,
          leadId: updatedLead.id,
        });
      }
    } catch {}

    return NextResponse.json({ success: true, lead: updatedLead });
  } catch (error) {
    return apiErrorResponse(error, "API leads/[id]/route.ts", "Failed to update lead");
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can delete lead records." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const existing = await prisma.lead.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    await prisma.appNotification.deleteMany({ where: { leadId: id } }).catch(() => {});
    if (existing.visitorId) {
      await prisma.liveVisitor
        .updateMany({
          where: { id: existing.visitorId },
          data: {
            leadId: null,
            assignedRepId: null,
            assignedRepName: null,
            joinedRepsJson: null,
          },
        })
        .catch(() => {});
    }

    await prisma.lead.delete({ where: { id } });

    try {
      wsHub.broadcastToRoom("reps_floor", "lead:deleted", { leadId: id });
    } catch {}

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API leads/[id]/route.ts", "Failed to delete lead");
  }
}
