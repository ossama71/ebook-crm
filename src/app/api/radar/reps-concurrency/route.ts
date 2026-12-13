import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getAllowedBrandIds, safeParseStringArray } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";

const repsConcurrencyCache = new Map<string, { data: any; expiry: number }>();

function filterPayloadForUser(
  payload: any,
  userId: string,
  allowedBrandIds: string[] | null
) {
  if (allowedBrandIds === null) {
    return {
      ...payload,
      reps: (payload.reps || []).map(({ brandIds: _b, ...rest }: any) => rest),
    };
  }
  const filteredReps = (payload.reps || [])
    .filter(
      (r: any) =>
        r.userId === userId ||
        r.role === "owner" ||
        (Array.isArray(r.brandIds) && r.brandIds.some((bid: string) => allowedBrandIds.includes(bid)))
    )
    .map(({ brandIds: _b, ...rest }: any) => rest);
  return {
    ...payload,
    reps: filteredReps,
  };
}

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const tenantKey = sessionUser.tenantId || "omni-tenant-01";
    const allowedBrands = await getAllowedBrandIds(sessionUser);

    const now = Date.now();
    const cached = repsConcurrencyCache.get(tenantKey);
    if (cached && cached.expiry > now) {
      return NextResponse.json(filterPayloadForUser(cached.data, sessionUser.id, allowedBrands));
    }

    // Touch current user's presence heartbeat (throttled to once every 30s to avoid DB write thrashing)
    const existingUser = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: { floorStatusUpdatedAt: true },
    });
    const lastTouch = existingUser?.floorStatusUpdatedAt ? new Date(existingUser.floorStatusUpdatedAt).getTime() : 0;
    if (now - lastTouch > 30000) {
      await prisma.user.update({
        where: { id: sessionUser.id },
        data: { floorStatusUpdatedAt: new Date() },
      }).catch(() => {});
    }

    // Load active settings for capacity cap
    let settings = await prisma.chatSettings.findUnique({
      where: { id: "global-chat-settings" },
    });
    const maxCapacity = settings?.maxConcurrentChatsPerRep || 3;

    // Get active users (closers/reps/leads)
    const activeStaff = await prisma.user.findMany({
      where: { isActive: true, approvalStatus: "approved" },
      select: {
        id: true,
        realFullName: true,
        westernPersonaName: true,
        role: true,
        assignedBrandId: true,
        assignedBrandIds: true,
        leadAssignedBrandIds: true,
        floorAvailability: true,
        floorStatusNote: true,
        floorStatusUpdatedAt: true,
      },
    });

    // Count currently active chats per rep
    const activeChatsGroup = await prisma.liveVisitor.groupBy({
      by: ["assignedRepId"],
      where: {
        status: { in: ["chat_initiated", "active_chat"] },
        assignedRepId: { not: null },
      },
      _count: { id: true },
    });

    const activeMap = new Map<string, number>();
    for (const g of activeChatsGroup) {
      if (g.assignedRepId) activeMap.set(g.assignedRepId, g._count.id);
    }

    // Calculate today's FRT and CSAT metrics
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const visitorsToday = await prisma.liveVisitor.findMany({
      where: {
        createdAt: { gte: startOfToday },
        assignedRepId: { not: null },
      },
      select: {
        assignedRepId: true,
        firstResponseTimeSeconds: true,
        csatRating: true,
      },
    });

    const frtSumMap = new Map<string, { sum: number; count: number }>();
    const csatSumMap = new Map<string, { sum: number; count: number }>();
    const totalHandledMap = new Map<string, number>();

    for (const v of visitorsToday) {
      if (!v.assignedRepId) continue;
      totalHandledMap.set(v.assignedRepId, (totalHandledMap.get(v.assignedRepId) || 0) + 1);

      if (v.firstResponseTimeSeconds !== null && v.firstResponseTimeSeconds !== undefined) {
        const cur = frtSumMap.get(v.assignedRepId) || { sum: 0, count: 0 };
        frtSumMap.set(v.assignedRepId, { sum: cur.sum + v.firstResponseTimeSeconds, count: cur.count + 1 });
      }

      if (v.csatRating !== null && v.csatRating !== undefined) {
        const cur = csatSumMap.get(v.assignedRepId) || { sum: 0, count: 0 };
        csatSumMap.set(v.assignedRepId, { sum: cur.sum + v.csatRating, count: cur.count + 1 });
      }
    }

    const reps: any[] = activeStaff.map(staff => {
      const activeCount = activeMap.get(staff.id) || 0;
      const frtData = frtSumMap.get(staff.id);
      const csatData = csatSumMap.get(staff.id);

      const avgFrt = frtData && frtData.count > 0 ? Math.round(frtData.sum / frtData.count) : null;
      const avgCsat = csatData && csatData.count > 0 ? Number((csatData.sum / csatData.count).toFixed(1)) : null;

      const availability = staff.floorAvailability || "online";

      let status: "online" | "away" | "busy" | "offline" = "online";
      if (availability === "offline") {
        status = "offline";
      } else if (availability === "on_call" || availability === "break" || availability === "wrap_up") {
        status = "away";
      } else if (activeCount >= maxCapacity) {
        status = "busy";
      } else if (activeCount === 0) {
        status = "online";
      }

      const staffBrandIds = Array.from(
        new Set([
          ...(staff.assignedBrandId ? [staff.assignedBrandId] : []),
          ...safeParseStringArray(staff.assignedBrandIds),
          ...(staff.role === "sales_lead" ? safeParseStringArray(staff.leadAssignedBrandIds) : []),
        ])
      );

      return {
        userId: staff.id,
        realFullName: staff.realFullName,
        westernPersonaName: staff.westernPersonaName || staff.realFullName,
        role: staff.role,
        brandIds: staffBrandIds,
        isOnline: availability !== "offline",
        status,
        floorAvailability: availability,
        floorStatusNote: staff.floorStatusNote || null,
        activeChatCount: activeCount,
        maxCapacity,
        avgFrtSeconds: avgFrt,
        chatsHandledToday: totalHandledMap.get(staff.id) || 0,
        csatAvg: avgCsat,
      };
    });

    const responsePayload = {
      success: true,
      reps,
      settings: {
        targetFrtSeconds: settings?.targetFrtSeconds || 30,
        criticalFrtAlertSeconds: settings?.criticalFrtAlertSeconds || 60,
        showFloorLeaderboardToReps: settings?.showFloorLeaderboardToReps ?? true,
        enableGranularRepStatus: settings?.enableGranularRepStatus ?? true,
        enableNegativeCsatAlert: settings?.enableNegativeCsatAlert ?? true,
        negativeCsatThreshold: settings?.negativeCsatThreshold || 2,
        enableChatDispositions: settings?.enableChatDispositions ?? true,
        requireDispositionOnResolve: settings?.requireDispositionOnResolve ?? false,
        customDispositionTags: settings?.customDispositionTags || "Agreement Reached / Deal Won,Follow-up Scheduled,Price Objection,Out of Scope / Not Fit,Spam / Unresponsive,Competitor Scout,Information Only",
        enableRepeatVisitorHistory: settings?.enableRepeatVisitorHistory ?? true,
        maxPastSessionsDisplay: settings?.maxPastSessionsDisplay || 5,
        negativeCsatAlertSound: settings?.negativeCsatAlertSound ?? true,
        notifySupervisorsOnly: settings?.notifySupervisorsOnly ?? false,
      },
    };
    repsConcurrencyCache.set(tenantKey, { data: responsePayload, expiry: Date.now() + 3000 });

    return NextResponse.json(filterPayloadForUser(responsePayload, sessionUser.id, allowedBrands));
  } catch (error) {
    return apiErrorResponse(error, "API radar/reps-concurrency/route.ts", "Failed to load rep concurrency metrics");
  }
}
