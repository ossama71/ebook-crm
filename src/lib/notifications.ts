import { prisma } from "@/lib/prisma";
import { wsHub } from "@/lib/realtime/wsHub";
import { formatRepWithRealName } from "@/utils/repDisplay";

export type NotificationCategory =
  | "csat_alert"
  | "followup_checkin"
  | "followup_missed"
  | "lead_entertained"
  | "lead_coverage"
  | "chat_reroute"
  | "lead_transfer"
  | "inbound_reply"
  | "lead_online"
  | "contract_signed"
  | "payment_paid"
  | "staff_approval";

export type NotificationSeverity = "urgent" | "warning" | "info" | "success";
export type NotificationRoleScope = "user" | "owner" | "supervisor";

export async function createOrUpdateNotification(input: {
  dedupKey: string;
  recipientId?: string | null;
  roleScope?: NotificationRoleScope;
  category: NotificationCategory;
  severity?: NotificationSeverity;
  title: string;
  message: string;
  brandName?: string | null;
  leadId?: string | null;
  visitorId?: string | null;
  followupId?: string | null;
  actionPhone?: string | null;
  metadata?: Record<string, any> | null;
  actionStatus?: string | null;
}) {
  try {
    const metadataJson = input.metadata ? JSON.stringify(input.metadata) : null;
    const existing = await prisma.appNotification.findUnique({
      where: { dedupKey: input.dedupKey },
    });

    if (existing) {
      return existing;
    }

    const created = await prisma.appNotification.create({
      data: {
        dedupKey: input.dedupKey,
        recipientId: input.recipientId || null,
        roleScope: input.roleScope || (input.recipientId ? "user" : "owner"),
        category: input.category,
        severity: input.severity || "info",
        title: input.title,
        message: input.message,
        brandName: input.brandName || null,
        leadId: input.leadId || null,
        visitorId: input.visitorId || null,
        followupId: input.followupId || null,
        actionPhone: input.actionPhone || null,
        metadataJson,
        actionStatus: input.actionStatus || null,
      },
    });

    try {
      wsHub.broadcastToRoom("reps_floor", "notification:new", {
        id: created.id,
        category: created.category,
        recipientId: created.recipientId,
        roleScope: created.roleScope,
      });
    } catch {}

    return created;
  } catch (err) {
    console.warn("[Notification] createOrUpdate error:", err);
    return null;
  }
}

const lastNotificationSyncByTenant = new Map<string, number>();

/**
 * Periodic state-driven notification scanner:
 * 1. Follow-up 2-hour check-in alerts (0-2h past scheduledAt) & missed escalations (>2h past scheduledAt).
 * 2. Urgent negative CSAT ratings on LiveVisitors (for Supervisors & Owner).
 * 3. Pending team account approvals (for Owner).
 */
export async function syncSystemNotifications(force = false) {
  const { getCurrentTenantId } = await import("@/lib/tenantContext");
  const tenantKey = getCurrentTenantId() || "omni-tenant-01";
  const nowMs = Date.now();
  const lastSync = lastNotificationSyncByTenant.get(tenantKey) || 0;
  if (!force && nowMs - lastSync < 15_000) {
    return;
  }
  lastNotificationSyncByTenant.set(tenantKey, nowMs);

  try {
    const twoHoursMs = 2 * 60 * 60 * 1000;

    // 1. Follow-up SLA check-in (0-2h) and missed escalation (>2h)
    const overdueScheduled = await prisma.followupStep.findMany({
      where: {
        status: "scheduled",
        scheduledAt: { lte: new Date(nowMs) },
      },
      include: {
        lead: {
          select: {
            id: true,
            authorName: true,
            brandName: true,
            phoneNumber: true,
            closerId: true,
            closerPersona: true,
            visitorId: true,
          },
        },
      },
      take: 60,
    });

    for (const step of overdueScheduled) {
      const lead = step.lead;
      if (!lead) continue;
      const elapsed = nowMs - new Date(step.scheduledAt).getTime();
      const scheduledLabel = new Date(step.scheduledAt).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
      const repLabel = step.closerPersona || lead.closerPersona || "Assigned Rep";

      if (elapsed < twoHoursMs) {
        // Check-in notification for rep to update what happened within 2h
        const minsAgo = Math.max(1, Math.round(elapsed / 60000));
        await createOrUpdateNotification({
          dedupKey: `flw-checkin-${step.id}`,
          recipientId: lead.closerId || null,
          roleScope: lead.closerId ? "user" : "supervisor",
          category: "followup_checkin",
          severity: "warning",
          title: `Update Follow-up Status: ${step.channel}`,
          message: `Scheduled follow-up for ${lead.authorName} (${lead.brandName}) was due ${minsAgo}m ago (${scheduledLabel}). Update status within 2 hours so it isn't marked missed.`,
          brandName: lead.brandName,
          leadId: lead.id,
          visitorId: lead.visitorId,
          followupId: step.id,
          actionPhone: lead.phoneNumber || null,
          actionStatus: "pending",
          metadata: {
            plannedAction: step.plannedAction,
            scheduledAt: step.scheduledAt.toISOString(),
            channel: step.channel,
            repName: repLabel,
          },
        });
      } else {
        // Over 2 hours with no outcome updated -> mark FollowupStep as "missed", close check-in, alert Rep + Owner!
        await prisma.followupStep
          .update({
            where: { id: step.id },
            data: {
              status: "missed",
              cancellationReason: "No status update logged within 2 hours of scheduled time",
            },
          })
          .catch(() => {});

        await prisma.appNotification
          .updateMany({
            where: { dedupKey: `flw-checkin-${step.id}` },
            data: { actionStatus: "resolved", isDismissed: true },
          })
          .catch(() => {});

        if (lead.closerId) {
          await createOrUpdateNotification({
            dedupKey: `flw-missed-rep-${step.id}`,
            recipientId: lead.closerId,
            roleScope: "user",
            category: "followup_missed",
            severity: "urgent",
            title: `Missed Follow-up (>2h): ${lead.authorName}`,
            message: `Your ${step.channel} follow-up scheduled for ${scheduledLabel} was not updated within 2 hours and is now flagged as Missed. Log what happened or reschedule.`,
            brandName: lead.brandName,
            leadId: lead.id,
            visitorId: lead.visitorId,
            followupId: step.id,
            actionPhone: lead.phoneNumber || null,
            actionStatus: "pending",
            metadata: {
              plannedAction: step.plannedAction,
              scheduledAt: step.scheduledAt.toISOString(),
              channel: step.channel,
              repName: repLabel,
            },
          });
        }

        await createOrUpdateNotification({
          dedupKey: `flw-missed-owner-${step.id}`,
          roleScope: "owner",
          category: "followup_missed",
          severity: "urgent",
          title: `Rep Missed Follow-up: ${repLabel}`,
          message: `${repLabel} did not complete or update the scheduled ${step.channel} follow-up for ${lead.authorName} (${lead.brandName}, due ${scheduledLabel}) within 2 hours.`,
          brandName: lead.brandName,
          leadId: lead.id,
          visitorId: lead.visitorId,
          followupId: step.id,
          actionPhone: lead.phoneNumber || null,
          actionStatus: "pending",
          metadata: {
            plannedAction: step.plannedAction,
            scheduledAt: step.scheduledAt.toISOString(),
            channel: step.channel,
            repName: repLabel,
          },
        });
      }
    }

    // 2. Urgent Negative CSAT Alerts (1-2 stars by default)
    const chatSettings = await prisma.chatSettings
      .findUnique({ where: { id: "global-chat-settings" } })
      .catch(() => null);

    if (chatSettings?.enableNegativeCsatAlert !== false) {
      const threshold = chatSettings?.negativeCsatThreshold ?? 2;
      const lowCsatVisitors = await prisma.liveVisitor.findMany({
        where: {
          csatRating: { not: null, lte: threshold },
        },
        select: {
          id: true,
          authorName: true,
          brandName: true,
          phone: true,
          leadId: true,
          assignedRepName: true,
          csatRating: true,
          csatComment: true,
        },
        orderBy: { lastActive: "desc" },
        take: 25,
      });

      for (const v of lowCsatVisitors) {
        await createOrUpdateNotification({
          dedupKey: `csat-${v.id}-${v.csatRating}`,
          roleScope: chatSettings?.notifySupervisorsOnly !== false ? "supervisor" : "supervisor",
          category: "csat_alert",
          severity: "urgent",
          title: `CSAT Floor Alert: ${v.csatRating}★ — ${v.authorName}`,
          message: `${v.authorName} (${v.brandName}) left a ${v.csatRating}-star rating${
            v.assignedRepName ? ` with ${v.assignedRepName}` : ""
          }.${v.csatComment ? ` Comment: "${v.csatComment}"` : ""}`,
          brandName: v.brandName,
          leadId: v.leadId,
          visitorId: v.id,
          actionPhone: v.phone || null,
          actionStatus: "pending",
          metadata: {
            csatRating: v.csatRating,
            csatComment: v.csatComment,
            assignedRepName: v.assignedRepName,
          },
        });
      }
    }

    // 3. Pending Employee Signups -> Owner Notification
    const pendingUsers = await prisma.user.findMany({
      where: { approvalStatus: "pending" },
      select: { id: true, realFullName: true, username: true, brandEmail: true, loginEmail: true, role: true },
      take: 20,
    });
    for (const u of pendingUsers) {
      const contactTag = u.username
        ? `@${u.username}`
        : u.brandEmail || (u.loginEmail.endsWith(".local") || u.loginEmail.endsWith("@pending.publishflow") ? "" : u.loginEmail);
      await createOrUpdateNotification({
        dedupKey: `staff-pending-${u.id}`,
        roleScope: "owner",
        category: "staff_approval",
        severity: "info",
        title: `New Team Signup Pending: ${u.realFullName}`,
        message: `${u.realFullName}${contactTag ? ` (${contactTag})` : ""} requested access. Review & approve in Team.`,
        metadata: { userId: u.id, username: u.username || null },
      });
    }
  } catch (err) {
    console.warn("[syncSystemNotifications] error:", err);
  }
}

export async function notifyLeadEntertained(params: {
  visitorId: string;
  visitorName: string;
  brandName: string;
  leadId?: string | null;
  leadOwnerId?: string | null;
  leadOwnerName?: string | null;
  actorUserId: string;
  actorPersonaName: string;
  actorRealName?: string | null;
  actionKind?: "entertained" | "joined" | "replied";
}) {
  if (!params.leadOwnerId || params.leadOwnerId === params.actorUserId) {
    return;
  }

  const actorDisplay = formatRepWithRealName(params.actorPersonaName, params.actorRealName);
  let resolvedOwnerName =
    params.leadOwnerName && params.leadOwnerName !== "Pending Assignment"
      ? params.leadOwnerName.trim()
      : "";
  if (!resolvedOwnerName) {
    const ownerUser = await prisma.user
      .findUnique({
        where: { id: params.leadOwnerId },
        select: { westernPersonaName: true, realFullName: true },
      })
      .catch(() => null);
    resolvedOwnerName =
      (ownerUser?.westernPersonaName && ownerUser.westernPersonaName !== "Pending Assignment"
        ? ownerUser.westernPersonaName
        : ownerUser?.realFullName) || "Assigned Rep";
  }
  const hourBucket = new Date().toISOString().slice(0, 13);
  const verb =
    params.actionKind === "joined"
      ? "joined the chat of"
      : params.actionKind === "replied"
      ? "sent a chat reply to"
      : "entertained";

  // Notify Lead Owner Rep
  await createOrUpdateNotification({
    dedupKey: `lead-entertain-${params.visitorId}-${params.actorUserId}-${hourBucket}`,
    recipientId: params.leadOwnerId,
    roleScope: "user",
    category: "lead_entertained",
    severity: "info",
    title: `${actorDisplay} ${verb} your lead`,
    message: `${actorDisplay} ${verb} ${params.visitorName} (${params.brandName}) on live chat.`,
    brandName: params.brandName,
    leadId: params.leadId || null,
    visitorId: params.visitorId,
    metadata: {
      actorUserId: params.actorUserId,
      actorDisplay,
      actionKind: params.actionKind || "entertained",
    },
  });

  // Notify Agency Owner about floor coverage activity
  await createOrUpdateNotification({
    dedupKey: `lead-coverage-owner-${params.visitorId}-${params.actorUserId}-${hourBucket}`,
    roleScope: "owner",
    category: "lead_coverage",
    severity: "info",
    title: `Floor Coverage: ${actorDisplay} assisted ${resolvedOwnerName}'s lead`,
    message: `${actorDisplay} ${verb} ${params.visitorName} (${params.brandName}) while ${resolvedOwnerName} was away.`,
    brandName: params.brandName,
    leadId: params.leadId || null,
    visitorId: params.visitorId,
  });
}
