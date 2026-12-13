import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessVisitor } from "@/lib/accessControl";
import { wsHub } from "@/lib/realtime/wsHub";
import { recordLeadInteraction, resolveStructuredAttribution } from "@/lib/interactionLogger";
import { apiErrorResponse } from "@/lib/apiError";

const loggedCallIds = new Set<string>();

function formatSecondsCompact(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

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
    const body = await request.json().catch(() => ({}));
    const {
      callId,
      outcome = "completed",
      durationSeconds = 0,
      callerPersona,
    } = body as {
      callId?: string;
      outcome?: "completed" | "declined" | "no_answer" | "cancelled" | "failed" | "busy" | "offline" | string;
      durationSeconds?: number;
      callerPersona?: string;
    };

    if (!callId) {
      return NextResponse.json({ success: false, error: "callId is required" }, { status: 400 });
    }

    const scopedCallKey = `${sessionUser.tenantId || "omni-tenant-01"}:${callId}`;
    if (loggedCallIds.has(scopedCallKey)) {
      return NextResponse.json({ success: true, deduplicated: true });
    }
    loggedCallIds.add(scopedCallKey);
    if (loggedCallIds.size > 2000) {
      const oldest = loggedCallIds.values().next().value;
      if (oldest) loggedCallIds.delete(oldest);
    }

    const visitor = await prisma.liveVisitor.findUnique({
      where: { id },
    });
    if (!visitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }
    if (!(await canAccessVisitor(sessionUser, visitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    let repDisplay = callerPersona?.trim() || sessionUser.realFullName;
    if (!callerPersona && visitor.brandId) {
      const bp = await prisma.brandPersona.findUnique({
        where: { userId_brandId: { userId: sessionUser.id, brandId: visitor.brandId } },
      }).catch(() => null);
      if (bp?.pseudonymName) repDisplay = bp.pseudonymName;
    }

    const durLabel = formatSecondsCompact(durationSeconds);
    let systemContent = `📞 [Voice Call]: Online voice call with ${repDisplay} ended (${durLabel})`;
    let interactionOutcome = "Attended Call / Completed";

    switch (outcome) {
      case "completed":
        systemContent = `📞 [Voice Call]: Online voice call by ${repDisplay} completed (${durLabel})`;
        interactionOutcome = "Attended Call / Completed";
        break;
      case "declined":
        systemContent = `📞 [Voice Call]: Visitor declined incoming voice call from ${repDisplay}`;
        interactionOutcome = "Call Cancelled by Author";
        break;
      case "no_answer":
        systemContent = `📞 [Voice Call]: Missed online voice call from ${repDisplay} (No answer)`;
        interactionOutcome = "No Answer / Unanswered";
        break;
      case "cancelled":
        systemContent = `📞 [Voice Call]: ${repDisplay} cancelled outgoing voice call before answer`;
        interactionOutcome = "Cancelled";
        break;
      case "offline":
      case "busy":
      case "failed":
        systemContent = `📞 [Voice Call]: Online voice call could not connect (${outcome})`;
        interactionOutcome = "Connection Failed";
        break;
    }

    const sysMsg = await prisma.chatMessage.create({
      data: {
        visitorId: id,
        userId: sessionUser.id,
        senderType: "system",
        senderName: "Voice Call",
        content: systemContent,
        isWhisper: false,
      },
    });

    const formattedMsg = {
      id: sysMsg.id,
      chatId: sysMsg.visitorId,
      senderType: sysMsg.senderType,
      senderName: sysMsg.senderName,
      content: sysMsg.content,
      timestamp: sysMsg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    try {
      wsHub.broadcastToRoom(`visitor_${id}`, "chat:message", formattedMsg);
      wsHub.broadcastToRoom("reps_floor", "chat:message", formattedMsg);
    } catch {}

    // Log into linked Lead Timeline / Interactions if visitor is converted or matches a Lead
    try {
      const linkedLead = visitor.leadId
        ? await prisma.lead.findUnique({ where: { id: visitor.leadId } })
        : await prisma.lead.findFirst({
            where: {
              ...(visitor.brandId ? { brandId: visitor.brandId } : {}),
              OR: [
                { visitorId: id },
                ...(visitor.email ? [{ emailAddress: visitor.email }] : []),
                ...(visitor.phone ? [{ phoneNumber: visitor.phone }] : []),
              ],
            },
          });

      if (linkedLead) {
        const attr = await resolveStructuredAttribution({
          sessionUser,
          brandId: linkedLead.brandId,
          brandName: linkedLead.brandName,
          explicitPersona: repDisplay,
        });
        await recordLeadInteraction({
          leadId: linkedLead.id,
          type: "call_outbound",
          direction: "outbound",
          channel: "Website Voice Call",
          summary:
            outcome === "completed"
              ? `Online Website Voice Call (${durLabel})`
              : `Online Website Voice Call — ${interactionOutcome}`,
          details: systemContent.replace(/^📞\s*\[Voice Call\]:\s*/i, ""),
          outcome: interactionOutcome,
          brandId: attr.brandId,
          brandName: attr.brandName || linkedLead.brandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          actorName: attr.actorName || repDisplay,
          occurredAt: new Date(),
        });
      }
    } catch (logErr) {
      console.warn("Failed to log voice call to lead interactions:", logErr);
    }

    return NextResponse.json({
      success: true,
      message: formattedMsg,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/call/route.ts", "Failed to log voice call");
  }
}
