import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessVisitor, safeJsonParse } from "@/lib/accessControl";
import { wsHub } from "@/lib/realtime/wsHub";
import { notifyLeadEntertained } from "@/lib/notifications";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const visitor = await prisma.liveVisitor.findUnique({
      where: { id },
      select: { id: true, brandId: true, assignedRepId: true },
    });
    if (!visitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }
    if (!(await canAccessVisitor(sessionUser, visitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Access denied" }, { status: 403 });
    }

    const messages = await prisma.chatMessage.findMany({
      where: {
        visitorId: id,
      },
      orderBy: { createdAt: "asc" },
    });

    const deduplicated = [];
    const staffPresenceState = new Map<string, "joined" | "left">();
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      const actorKey = (m.userId || "").trim() || m.senderName?.trim().toLowerCase() || "";
      if (m.senderType === "rep" || m.senderType === "file_attachment") {
        if (actorKey) staffPresenceState.set(actorKey, "joined");
      } else if (m.senderType === "system") {
        const lower = (m.content || "").trim().toLowerCase();
        const nameMatch = lower.match(/^(.+?)\s+(joined|left)\s+the\s+chat$/i);
        if (nameMatch) {
          const eventKey = (m.userId || "").trim() || nameMatch[1].trim();
          const stateKind = nameMatch[2] === "joined" ? "joined" : "left";
          if (staffPresenceState.get(eventKey) === stateKind) {
            continue;
          }
          staffPresenceState.set(eventKey, stateKind);
        }
      }

      const prev = deduplicated[deduplicated.length - 1];
      if (
        prev &&
        m.senderType === "system" &&
        prev.senderType === "system" &&
        m.content?.trim().toLowerCase() === prev.content?.trim().toLowerCase() &&
        (/left the chat|joined the chat/i.test(m.content || "") ||
          Math.abs(new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime()) < 30000)
      ) {
        continue;
      }
      deduplicated.push(m);
    }

    const formattedMessages = deduplicated.map(m => {
      let fileAttachment = undefined;
      if (m.fileAttachmentJson) {
        try {
          fileAttachment = JSON.parse(m.fileAttachmentJson);
        } catch {
          fileAttachment = undefined;
        }
      }
      return {
        id: m.id,
        chatId: m.visitorId,
        senderType: m.senderType,
        senderName: m.senderName,
        content: m.content,
        timestamp: m.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        fileAttachment,
      };
    });

    return NextResponse.json({
      success: true,
      messages: formattedMessages,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/messages/route.ts", "Failed to load messages");
  }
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
    const visitor = await prisma.liveVisitor.findUnique({
      where: { id },
    });

    if (!visitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }
    if (!(await canAccessVisitor(sessionUser, visitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid JSON request body" }, { status: 400 });
    }
    const {
      content,
      senderType = "rep",
      fileAttachment,
    } = body;

    if (!content?.trim() && !fileAttachment) {
      return NextResponse.json(
        { success: false, error: "Message content or attachment is required" },
        { status: 400 }
      );
    }

    if (senderType === "author") {
      return NextResponse.json(
        { success: false, error: "Staff cannot spoof visitor messages" },
        { status: 403 }
      );
    }

    let finalSenderType = senderType === "file_attachment" ? "file_attachment" : "rep";
    let finalSenderName = sessionUser.realFullName;

    {
      // 1. Guardrail: If conversation is recorded as a lead assigned to another rep, ensure caller is assigned rep or joined co-agent
      const isLeadRecorded = Boolean(visitor.leadId);
      if (visitor.assignedRepId && isLeadRecorded) {
        let joinedList: any[] = [];
        if (visitor.joinedRepsJson) {
          try {
            joinedList = JSON.parse(visitor.joinedRepsJson);
          } catch {}
        }
        const isAssigned = visitor.assignedRepId === sessionUser.id;
        const isJoined = joinedList.some((r: any) => r.userId === sessionUser.id);
        let isAssignedOwnerOffline = false;
        if (!isAssigned && !isJoined && sessionUser.role !== "owner" && sessionUser.role !== "sales_lead") {
          const assignedUser = await prisma.user.findUnique({
            where: { id: visitor.assignedRepId },
            select: { floorAvailability: true, isActive: true },
          });
          isAssignedOwnerOffline = Boolean(
            !assignedUser || !assignedUser.isActive || assignedUser.floorAvailability === "offline"
          );
        }

        if (!isAssigned && !isJoined && !isAssignedOwnerOffline && sessionUser.role !== "owner" && sessionUser.role !== "sales_lead") {
          return NextResponse.json(
            {
              success: false,
              error: `This conversation is assigned to ${visitor.assignedRepName || "another closer"}. You must join the chat to participate.`,
            },
            { status: 403 }
          );
        }
      }

      finalSenderType = fileAttachment ? "file_attachment" : "rep";

      // 3. Resolve rep's brand pseudonym
      if (visitor.brandId) {
        const brandPersona = await prisma.brandPersona.findUnique({
          where: {
            userId_brandId: {
              userId: sessionUser.id,
              brandId: visitor.brandId,
            },
          },
        });
        if (brandPersona?.pseudonymName) {
          finalSenderName = brandPersona.pseudonymName;
        } else if (sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment") {
          finalSenderName = sessionUser.westernPersonaName;
        }
      } else if (sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment") {
        finalSenderName = sessionUser.westernPersonaName;
      }
    }

    let formattedJoinMessage: any = undefined;
    if (finalSenderType !== "author") {
      // Announce "<Rep> joined the chat" when stepping in for the first time, covering an offline rep, or returning after leaving
      const latestUserActivity = await prisma.chatMessage.findFirst({
        where: {
          visitorId: id,
          userId: sessionUser.id,
          OR: [
            { senderType: { in: ["rep", "file_attachment"] } },
            { senderType: "system", content: { contains: "joined the chat" } },
            { senderType: "system", content: { contains: "left the chat" } },
          ],
        },
        orderBy: { createdAt: "desc" },
      });

      const needsJoinAnnouncement =
        !latestUserActivity ||
        (latestUserActivity.senderType === "system" && /left the chat/i.test(latestUserActivity.content));

      if (needsJoinAnnouncement) {
        const joinRecord = await prisma.chatMessage.create({
          data: {
            visitorId: id,
            userId: sessionUser.id,
            senderType: "system",
            senderName: "System",
            content: `${finalSenderName} joined the chat`,
            isWhisper: false,
          },
        });
        formattedJoinMessage = {
          id: joinRecord.id,
          chatId: joinRecord.visitorId,
          senderType: joinRecord.senderType,
          senderName: joinRecord.senderName,
          content: joinRecord.content,
          timestamp: joinRecord.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        try {
          wsHub.broadcastToRoom(`visitor_${id}`, "chat:message", formattedJoinMessage);
          wsHub.broadcastToRoom("reps_floor", "chat:message", formattedJoinMessage);
        } catch {}
      }
    }

    const newMsg = await prisma.chatMessage.create({
      data: {
        visitorId: id,
        userId: sessionUser.id,
        senderType: finalSenderType,
        senderName: finalSenderName,
        content: typeof content === "string" ? content.trim() : "",
        isWhisper: false,
        fileAttachmentJson: fileAttachment ? JSON.stringify(fileAttachment) : null,
      },
    });

    // Calculate First Response Time (FRT) if this is the rep's first response
    let frtToUpdate: number | undefined = undefined;
    if ((finalSenderType === "rep" || finalSenderType === "file_attachment") && visitor.firstResponseTimeSeconds === null) {
      const firstAuthorMsg = await prisma.chatMessage.findFirst({
        where: { visitorId: id, senderType: "author" },
        orderBy: { createdAt: "asc" },
      });
      if (firstAuthorMsg) {
        frtToUpdate = Math.max(1, Math.round((newMsg.createdAt.getTime() - firstAuthorMsg.createdAt.getTime()) / 1000));
      }
    }

    // Update FRT, clear rep typing heartbeat, and update lastActive ONLY if author sent the message
    await prisma.liveVisitor.update({
      where: { id },
      data: {
        ...(finalSenderType === "author" ? { lastActive: new Date() } : {}),
        ...(finalSenderType === "rep" || finalSenderType === "file_attachment"
          ? {
              entertainedAt: new Date(),
              entertainedBy: finalSenderName,
              entertainedById: sessionUser.id,
            }
          : {}),
        status: visitor.status === "browsing" ? "chat_initiated" : visitor.status,
        repTypingAt: null,
        repTypingName: null,
        ...(frtToUpdate !== undefined ? { firstResponseTimeSeconds: frtToUpdate } : {}),
      },
    });

    const formattedMessage = {
      id: newMsg.id,
      chatId: newMsg.visitorId,
      senderType: newMsg.senderType,
      senderName: newMsg.senderName,
      content: newMsg.content,
      timestamp: newMsg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      fileAttachment: newMsg.fileAttachmentJson ? safeJsonParse(newMsg.fileAttachmentJson, undefined) : undefined,
    };

    // Instant WebSocket broadcast to visitor and floor before slower lead syncing
    try {
      wsHub.broadcastToRoom(`visitor_${id}`, "chat:message", formattedMessage);
      wsHub.broadcastToRoom("reps_floor", "chat:message", formattedMessage);
    } catch (wsErr) {
      console.error("[WebSocket] Failed to broadcast rep message:", wsErr);
    }

    // Continuously sync new message line into any linked Lead records
    try {
      const timeStr = newMsg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const lineToAppend = `[${timeStr}] ${finalSenderName}: ${newMsg.content}`;

      const linkedLeadConditions: any[] = [{ visitorId: id }];
      if (visitor.leadId) linkedLeadConditions.push({ id: visitor.leadId });
      if (visitor.email?.trim()) linkedLeadConditions.push({ emailAddress: visitor.email.trim().toLowerCase() });
      if (visitor.phone?.trim()) linkedLeadConditions.push({ phoneNumber: visitor.phone.trim() });

      const linkedLeads = await prisma.lead.findMany({
        where: {
          ...(visitor.brandId
            ? { brandId: visitor.brandId }
            : visitor.brandName
            ? { brandName: visitor.brandName }
            : {}),
          OR: linkedLeadConditions,
        },
      });

      for (const lead of linkedLeads) {
        const updatedChatHistory = lead.chatHistory
          ? `${lead.chatHistory}\n${lineToAppend}`
          : lineToAppend;
        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            chatHistory: updatedChatHistory,
            updatedAt: new Date(),
          },
        });
        if (lead.closerId && lead.closerId !== sessionUser.id) {
          await notifyLeadEntertained({
            visitorId: id,
            visitorName: lead.authorName || visitor.authorName,
            brandName: lead.brandName || visitor.brandName,
            leadId: lead.id,
            leadOwnerId: lead.closerId,
            leadOwnerName: lead.closerPersona,
            actorUserId: sessionUser.id,
            actorPersonaName: finalSenderName,
            actorRealName: sessionUser.realFullName,
            actionKind: "replied",
          });
        }
      }
    } catch (leadSyncErr) {
      console.error("Failed to append chat message to linked lead:", leadSyncErr);
    }

    return NextResponse.json({
      success: true,
      message: formattedMessage,
      ...(formattedJoinMessage ? { joinMessage: formattedJoinMessage } : {}),
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/messages/route.ts", "Failed to send message");
  }
}
