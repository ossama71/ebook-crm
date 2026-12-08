import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { syncSystemNotifications } from "@/lib/notifications";
import { apiErrorResponse } from "@/lib/apiError";

function buildVisibilityWhere(sessionUser: { id: string; role: string }) {
  const role = sessionUser.role;
  const scopeConditions: any[] = [{ recipientId: sessionUser.id }];

  if (role === "owner") {
    scopeConditions.push({ roleScope: "owner" });
    scopeConditions.push({ roleScope: "supervisor" });
  } else if (role === "sales_lead") {
    scopeConditions.push({ roleScope: "supervisor" });
  }

  return {
    isDismissed: false,
    OR: scopeConditions,
  };
}

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const forceSync = request.nextUrl.searchParams.get("sync") === "1";
    await syncSystemNotifications(forceSync);

    const visibilityWhere = buildVisibilityWhere(sessionUser);

    const notifications = await prisma.appNotification.findMany({
      where: visibilityWhere,
      orderBy: [{ isRead: "asc" }, { createdAt: "desc" }],
      take: 150,
    });

    const unreadCount = notifications.filter((n) => !n.isRead).length;
    const urgentCount = notifications.filter(
      (n) => !n.isRead && (n.severity === "urgent" || n.category === "followup_checkin")
    ).length;

    // Live count of Active Follow-ups due today for this user (or full floor for Owner/Sales Lead)
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const isLeaderOrOwner =
      sessionUser.role === "owner" || sessionUser.role === "sales_lead";

    const todayFollowupLeads = await prisma.lead
      .findMany({
        where: {
          ...(isLeaderOrOwner ? {} : { closerId: sessionUser.id }),
          pipelineStage: {
            notIn: [
              "Closed-Won",
              "Sold",
              "Cold Lead Pool",
              "Drafting / Cold Snooze",
              "Campaigns",
              "Newly Claimed",
            ],
          },
          stepsHistory: {
            some: {
              status: "scheduled",
              scheduledAt: {
                gte: startOfToday,
                lte: endOfToday,
              },
            },
          },
        },
        select: { id: true },
      })
      .catch(() => []);

    return NextResponse.json({
      success: true,
      notifications: notifications.map((n) => ({
        ...n,
        metadata: n.metadataJson
          ? (() => {
              try {
                return JSON.parse(n.metadataJson);
              } catch {
                return null;
              }
            })()
          : null,
        createdAt: n.createdAt.toISOString(),
        updatedAt: n.updatedAt.toISOString(),
      })),
      unreadCount,
      urgentCount,
      todayFollowupsCount: todayFollowupLeads.length,
    });
  } catch (error) {
    return apiErrorResponse(error, "API notifications/route.ts", "Failed to load notifications");
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const { action, id } = body;
    const visibilityWhere = buildVisibilityWhere(sessionUser);

    if (action === "mark_all_read") {
      await prisma.appNotification.updateMany({
        where: { ...visibilityWhere, isRead: false },
        data: { isRead: true },
      });
      return NextResponse.json({ success: true });
    }

    if (action === "dismiss_read") {
      await prisma.appNotification.updateMany({
        where: { ...visibilityWhere, isRead: true },
        data: { isDismissed: true },
      });
      return NextResponse.json({ success: true });
    }

    if (!id) {
      return NextResponse.json({ success: false, error: "Notification id required" }, { status: 400 });
    }

    if (action === "mark_read") {
      await prisma.appNotification.updateMany({
        where: { id, ...visibilityWhere },
        data: { isRead: true },
      });
    } else if (action === "dismiss") {
      await prisma.appNotification.updateMany({
        where: { id, ...visibilityWhere },
        data: { isDismissed: true, isRead: true },
      });
    } else if (action === "resolve") {
      await prisma.appNotification.updateMany({
        where: { id, ...visibilityWhere },
        data: { actionStatus: "resolved", isRead: true, isDismissed: true },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API notifications/route.ts", "Failed to update notification");
  }
}
