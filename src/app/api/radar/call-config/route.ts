import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";

export async function GET(request: NextRequest) {
  const iceServers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
  ];

  const turnUrl = process.env.TURN_URL || process.env.NEXT_PUBLIC_TURN_URL;
  const turnUsername = process.env.TURN_USERNAME || process.env.NEXT_PUBLIC_TURN_USERNAME;
  const turnCredential = process.env.TURN_CREDENTIAL || process.env.NEXT_PUBLIC_TURN_CREDENTIAL;

  let canIssueTurn = false;
  const sessionUser = await getSessionUser().catch(() => null);
  if (sessionUser) {
    canIssueTurn = true;
  } else {
    const visitorId = request.nextUrl.searchParams.get("visitorId")?.trim();
    if (visitorId) {
      const exists = await withResolvedTenant(request, async () =>
        prisma.liveVisitor.findUnique({ where: { id: visitorId }, select: { id: true } })
      ).catch(() => null);
      if (exists) canIssueTurn = true;
    }
  }

  if (turnUrl && canIssueTurn) {
    iceServers.push({
      urls: turnUrl.split(",").map((u) => u.trim()).filter(Boolean),
      ...(turnUsername ? { username: turnUsername } : {}),
      ...(turnCredential ? { credential: turnCredential } : {}),
    });
  }

  return NextResponse.json({
    success: true,
    iceServers,
    hasTurn: Boolean(turnUrl && canIssueTurn),
  });
}
