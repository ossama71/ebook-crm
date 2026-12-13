import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessVisitor, getAllowedBrandIds } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer" && !sessionUser.canChat) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const showInactive = searchParams.get("showInactive") === "true";

    const entries = await prisma.blacklistEntry.findMany({
      where: showInactive ? {} : { isActive: true },
      orderBy: { createdAt: "desc" },
    });

    const allowedBrands = await getAllowedBrandIds(sessionUser);
    if (allowedBrands === null) {
      return NextResponse.json({ success: true, entries });
    }

    const visitorIds = entries.map((e) => e.visitorId).filter((v): v is string => Boolean(v));
    const visitors = visitorIds.length
      ? await prisma.liveVisitor.findMany({
          where: { id: { in: visitorIds } },
          select: { id: true, brandId: true },
        })
      : [];
    const visitorBrandMap = new Map(visitors.map((v) => [v.id, v.brandId]));

    const scopedEntries = entries.filter((e) => {
      if (!e.visitorId) return sessionUser.role === "sales_lead";
      const bId = visitorBrandMap.get(e.visitorId);
      return bId ? allowedBrands.includes(bId) : false;
    });

    return NextResponse.json({ success: true, entries: scopedEntries });
  } catch (error) {
    return apiErrorResponse(error, "API radar/blacklist/route.ts", "Failed to load blacklist");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer" && !sessionUser.canChat) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const { ipAddress, email, visitorId, reason = "Troll / Abusive", notes } = body;

    let targetIp = ipAddress;
    let targetEmail = email;

    if (!visitorId && sessionUser.role !== "owner" && sessionUser.role !== "sales_lead") {
      return NextResponse.json(
        { success: false, error: "Only supervisors can add manual IP/email blacklist rules without an active visitor." },
        { status: 403 }
      );
    }

    // If visitorId is provided, verify access, lookup their IP and email, and terminate their active chat
    if (visitorId) {
      const visitor = await prisma.liveVisitor.findUnique({
        where: { id: visitorId },
      });
      if (!visitor) {
        return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
      }
      if (!(await canAccessVisitor(sessionUser, visitor))) {
        return NextResponse.json({ success: false, error: "Forbidden: Visitor access denied" }, { status: 403 });
      }
      if (!targetEmail && visitor.email) targetEmail = visitor.email;
      await prisma.liveVisitor.update({
        where: { id: visitorId },
        data: {
          status: "closed",
          isOnline: false,
          closerNotes: notes ? `[BLOCKED - ${reason}] ${notes}` : `[BLOCKED - ${reason}]`,
        },
      });

      await prisma.chatMessage.create({
        data: {
          visitorId,
          senderType: "system",
          senderName: "Security Shield",
          content: `Visitor blacklisted and session terminated by ${sessionUser.westernPersonaName || sessionUser.realFullName}. Reason: ${reason}.`,
        },
      });
    }

    const entry = await prisma.blacklistEntry.create({
      data: {
        ipAddress: targetIp || null,
        email: targetEmail ? targetEmail.toLowerCase().trim() : null,
        visitorId: visitorId || null,
        reason,
        notes: notes || null,
        blockedBy: sessionUser.westernPersonaName || sessionUser.realFullName || "Floor Closer",
        isActive: true,
      },
    });

    return NextResponse.json({ success: true, entry });
  } catch (error) {
    return apiErrorResponse(error, "API radar/blacklist/route.ts", "Failed to add blacklist entry");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can remove blacklist entries." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { id } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: "id is required" }, { status: 400 });
    }

    await prisma.blacklistEntry.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, message: "Entry unbanned and removed from blacklist." });
  } catch (error) {
    return apiErrorResponse(error, "API radar/blacklist/route.ts", "Failed to remove blacklist entry");
  }
}
