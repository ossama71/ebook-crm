import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { wsHub } from "@/lib/realtime/wsHub";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: {
        id: true,
        floorAvailability: true,
        floorStatusNote: true,
        floorStatusUpdatedAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      availability: user?.floorAvailability || "online",
      note: user?.floorStatusNote || null,
      updatedAt: user?.floorStatusUpdatedAt || null,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/rep-status/route.ts", "Failed to load rep status");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { availability, note } = body;

    const validStates = ["online", "on_call", "break", "wrap_up", "offline"];
    if (availability && !validStates.includes(availability)) {
      return NextResponse.json({ success: false, error: "Invalid availability state" }, { status: 400 });
    }

    const updated = await prisma.user.update({
      where: { id: sessionUser.id },
      data: {
        floorAvailability: availability || "online",
        floorStatusNote: note !== undefined ? note : undefined,
        floorStatusUpdatedAt: new Date(),
      },
      select: {
        id: true,
        floorAvailability: true,
        floorStatusNote: true,
        floorStatusUpdatedAt: true,
      },
    });

    try {
      wsHub.broadcastToRoom("reps_floor", "rep:availability", {
        userId: sessionUser.id,
        availability: updated.floorAvailability,
        note: updated.floorStatusNote,
        updatedAt: updated.floorStatusUpdatedAt,
      });
    } catch (wsErr) {
      console.error("[WebSocket] rep:availability broadcast error:", wsErr);
    }

    return NextResponse.json({
      success: true,
      availability: updated.floorAvailability,
      note: updated.floorStatusNote,
      updatedAt: updated.floorStatusUpdatedAt,
      message: `Status updated to ${updated.floorAvailability}`,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/rep-status/route.ts", "Failed to update rep status");
  }
}
