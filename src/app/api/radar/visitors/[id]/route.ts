import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, canAccessVisitor, safeJsonParse } from "@/lib/accessControl";
import { wsHub } from "@/lib/realtime/wsHub";
import { summarizeAndSaveVisitorChat } from "@/lib/chatSummarizer";
import { createOrUpdateNotification, notifyLeadEntertained } from "@/lib/notifications";
import { apiErrorResponse } from "@/lib/apiError";

async function hasVisitorBrandAccess(
  sessionUser: {
    id: string;
    role: string;
    canChat?: boolean;
    assignedBrandId?: string | null;
    assignedBrandIds?: string | null;
    leadAssignedBrandIds?: string | null;
  },
  visitor: { brandId: string | null | undefined; assignedRepId?: string | null; joinedRepsJson?: string | null }
): Promise<boolean> {
  return canAccessVisitor(sessionUser, visitor);
}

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
      include: {
        chatMessages: {
          where: { isWhisper: false },
          orderBy: { createdAt: "asc" },
        },
        brand: {
          include: { chatConfig: true },
        },
      },
    });

    if (!visitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }

    if (!(await hasVisitorBrandAccess(sessionUser, visitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Access denied" }, { status: 403 });
    }

    const matchingLead = await prisma.lead.findFirst({
      where: {
        ...(visitor.brandId
          ? { brandId: visitor.brandId }
          : visitor.brandName
          ? { brandName: visitor.brandName }
          : {}),
        OR: [
          { visitorId: visitor.id },
          ...(visitor.email ? [{ emailAddress: visitor.email }] : []),
          ...(visitor.phone ? [{ phoneNumber: visitor.phone }] : []),
        ],
      },
      include: { books: true },
    });

    let authorName = matchingLead?.authorName || visitor.authorName;
    if (!matchingLead && (!authorName || /^Visitor\s*#?\d+/i.test(authorName))) {
      const refDigits = (visitor.referenceNumber || "").match(/\d{3,6}/)?.[0];
      if (refDigits) {
        authorName = `Visitor #${refDigits}`;
      }
    }

    let manuscript = undefined;
    if (visitor.manuscriptJson) {
      try {
        manuscript = JSON.parse(visitor.manuscriptJson);
      } catch {}
    } else if (matchingLead && (matchingLead.genre || matchingLead.wordCount > 0)) {
      manuscript = {
        genre: matchingLead.genre,
        estimatedWordCount: matchingLead.wordCount || 0,
        publishingGoal: matchingLead.books?.[0]?.publishingGoal || "",
        currentStage: matchingLead.pipelineStage || "",
      };
    }
    const leadRecord = matchingLead ? {
      id: matchingLead.id,
      visitorId: matchingLead.visitorId || visitor.id,
      fullName: matchingLead.authorName,
      phoneNumber: matchingLead.phoneNumber,
      emailAddress: matchingLead.emailAddress,
      locationCity: matchingLead.locationCity || visitor.locationCity,
      locationState: matchingLead.locationState || visitor.locationStateOrCountry,
      timeZone: matchingLead.timeZone || visitor.localTimeZone,
      genre: matchingLead.genre,
      currentWordCount: matchingLead.wordCount,
      targetWordCount: matchingLead.wordCount,
      dealValue: matchingLead.dealValue,
      depositRequirement: matchingLead.depositRequirement,
      targetBrand: matchingLead.brandName,
      assignedPersona: matchingLead.closerPersona,
      leadSource: matchingLead.leadSource,
      referralSource: (matchingLead as any).referralSource || visitor.referralSource || null,
      searchKeyword: (matchingLead as any).searchKeyword || visitor.searchKeyword || null,
      landingUrl: (matchingLead as any).landingUrl || visitor.currentUrl || null,
      firstVisitAt: (matchingLead as any).firstVisitAt ? new Date((matchingLead as any).firstVisitAt).toISOString() : visitor.createdAt.toISOString(),
      visitMetadataJson: (matchingLead as any).visitMetadataJson || null,
      routingDestination: matchingLead.routingDestination,
      pipelineStage: matchingLead.pipelineStage,
      keyHurdleNote: matchingLead.keyHurdleNote || "",
      followupSlaDeadline: matchingLead.followupSlaDeadline ? matchingLead.followupSlaDeadline.toISOString() : undefined,
      chatHistory: matchingLead.chatHistory || undefined,
      books: matchingLead.books ? matchingLead.books.map((b: any) => ({
        id: b.id,
        title: b.title,
        genre: b.genre,
        currentStage: b.currentStage,
        estimatedWordCount: b.estimatedWordCount,
        targetWordCount: b.targetWordCount,
      })) : undefined,
    } : undefined;

    let followupReminder = undefined;
    if (visitor.followupJson) {
      try {
        followupReminder = JSON.parse(visitor.followupJson);
      } catch {}
    }

    let books = matchingLead?.books ? matchingLead.books.map((b: any) => ({
      id: b.id,
      title: b.title,
      genre: b.genre,
      currentStage: b.currentStage,
      estimatedWordCount: b.estimatedWordCount,
      targetWordCount: b.targetWordCount,
    })) : undefined;

    if (!books && visitor.booksJson) {
      try {
        books = JSON.parse(visitor.booksJson);
      } catch {}
    }

    const formattedVisitor = {
      id: visitor.id,
      brandId: visitor.brandId || "",
      brandName: visitor.brandName,
      brandColor: (visitor as any).brand?.chatConfig?.widgetPrimaryColor || (visitor as any).brand?.primaryColor || "#4f46e5",
      authorName,
      leadRecord,
      email: visitor.email || undefined,
      phone: visitor.phone || undefined,
      locationCity: visitor.locationCity,
      locationStateOrCountry: visitor.locationStateOrCountry,
      flagEmoji: visitor.flagEmoji,
      localTimeZone: visitor.localTimeZone,
      currentUrl: visitor.currentUrl,
      currentSection: visitor.currentSection || undefined,
      lastActivityDescription: visitor.lastActivityDesc || undefined,
      ...(() => {
        const presence = typeof wsHub?.getVisitorPresence === "function" ? wsHub.getVisitorPresence(visitor.id) : undefined;
        const isOnline = presence ? presence.isOnline : (visitor.isOnline && (Date.now() - new Date(visitor.lastActive).getTime() < 300000) && visitor.status !== "closed");
        const isTabFocused = presence ? presence.isTabFocused : (isOnline ? true : false);
        const tabStatus: "active" | "away" | "offline" = !isOnline ? "offline" : (isTabFocused ? "active" : "away");
        return { isOnline, isTabFocused, tabStatus };
      })(),
      dwellTimeSeconds: visitor.dwellTimeSeconds,
      scrollDepthPercentage: visitor.scrollDepthPercentage,
      intentLevel: visitor.intentLevel,
      referralSource: visitor.referralSource,
      searchKeyword: visitor.searchKeyword || undefined,
      assignedRepId: visitor.assignedRepId || undefined,
      assignedRepName: visitor.assignedRepName || undefined,
      status: visitor.status,
      manuscript,
      books,
      followupReminder,
      closerNotes: visitor.closerNotes || matchingLead?.keyHurdleNote || undefined,
      resolutionDisposition: visitor.resolutionDisposition || undefined,
      resolutionNotes: visitor.resolutionNotes || undefined,
      preChatDataJson: visitor.preChatDataJson || undefined,
      leadId: visitor.leadId || matchingLead?.id || undefined,
      lastActive: visitor.lastActive.toISOString(),
      joinedReps: (() => {
        const isClaimedChat = Boolean((visitor.leadId || matchingLead?.id) && visitor.assignedRepId);
        if (!isClaimedChat || !visitor.joinedRepsJson) return undefined;
        try {
          const parsed = JSON.parse(visitor.joinedRepsJson);
          if (!Array.isArray(parsed)) return undefined;
          const cleaned = parsed.filter((r: any) => r?.userId && r.userId !== visitor.assignedRepId);
          return cleaned.length > 0 ? cleaned : undefined;
        } catch {
          return undefined;
        }
      })(),
      repTyping: (visitor.repTypingAt && Date.now() - new Date(visitor.repTypingAt).getTime() < 4000) ? {
        isTyping: true,
        repName: visitor.repTypingName || visitor.assignedRepName || "Representative",
      } : undefined,
      entertainedAt: visitor.entertainedAt ? visitor.entertainedAt.toISOString() : undefined,
      entertainedBy: visitor.entertainedBy || undefined,
      entertainedById: visitor.entertainedById || undefined,
      leadOwnerRepId: matchingLead?.closerId || undefined,
      leadOwnerRepName: matchingLead?.closerPersona || undefined,
      isCoveringForOfflineRep: Boolean(
        matchingLead?.closerPersona &&
        (!visitor.assignedRepId || visitor.assignedRepId !== matchingLead.closerId)
      ),
      messages: visitor.chatMessages.map(m => ({
        id: m.id,
        chatId: m.visitorId,
        senderType: m.senderType,
        senderName: m.senderName,
        content: m.content,
        timestamp: m.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        fileAttachment: m.fileAttachmentJson ? safeJsonParse(m.fileAttachmentJson, undefined) : undefined,
      })),
    };

    if (sessionUser.role === "sales_rep") {
      const isClaimedAny = Boolean(formattedVisitor.assignedRepId);
      const isMine = formattedVisitor.assignedRepId === sessionUser.id;
      const isJoined =
        Array.isArray(formattedVisitor.joinedReps) &&
        formattedVisitor.joinedReps.some((r: any) => r.userId === sessionUser.id);
      const isCovering = Boolean(formattedVisitor.isCoveringForOfflineRep);
      if (isClaimedAny && !isMine && !isJoined && !isCovering) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Chat is assigned to another representative" },
          { status: 403 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      visitor: formattedVisitor,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/route.ts", "Failed to load visitor");
  }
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
    const visitor = await prisma.liveVisitor.findUnique({
      where: { id },
      include: { chatMessages: true },
    });

    if (!visitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }

    if (!(await hasVisitorBrandAccess(sessionUser, visitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Access denied" }, { status: 403 });
    }

    const body = await request.json();
    const action = body.action;

    // Resolve rep's brand-aware pseudonym persona
    let personaName = sessionUser.realFullName;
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
        personaName = brandPersona.pseudonymName;
      } else {
        const userRec = await prisma.user.findUnique({
          where: { id: sessionUser.id },
          select: { westernPersonaName: true },
        });
        if (userRec?.westernPersonaName && userRec.westernPersonaName !== "Pending Assignment") {
          personaName = userRec.westernPersonaName;
        }
      }
    } else if (sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment") {
      personaName = sessionUser.westernPersonaName;
    }

    // Action 0: Open / Entertain Visitor (dismisses unentertained notification across all accounts)
    if (action === "entertain" || action === "open") {
      const updatedVisitor = await prisma.liveVisitor.update({
        where: { id },
        data: {
          entertainedAt: new Date(),
          entertainedBy: personaName,
          entertainedById: sessionUser.id,
          // Transition browsing / chat_initiated to active_chat
          status: visitor.status === "browsing" || visitor.status === "chat_initiated" ? "active_chat" : visitor.status,
        },
      });

      try {
        wsHub.broadcastToRoom("reps_floor", "chat:entertained", {
          visitorId: id,
          entertainedById: sessionUser.id,
          entertainedBy: personaName,
        });
        wsHub.broadcastToRoom("reps_floor", "visitor:update", updatedVisitor);
      } catch (wsErr) {
        console.error("[WebSocket] Entertain broadcast error:", wsErr);
      }

      // Notify lead owner (and Agency Owner for coverage) if a different rep entertained their lead
      try {
        const ownerLead = visitor.leadId
          ? await prisma.lead.findUnique({ where: { id: visitor.leadId }, select: { id: true, closerId: true, closerPersona: true, authorName: true, brandName: true } })
          : await prisma.lead.findFirst({
              where: {
                OR: [
                  { visitorId: id },
                  ...(visitor.email ? [{ emailAddress: visitor.email }] : []),
                  ...(visitor.phone ? [{ phoneNumber: visitor.phone }] : []),
                ],
              },
              select: { id: true, closerId: true, closerPersona: true, authorName: true, brandName: true },
            });
        if (sessionUser.role !== "owner" && ownerLead?.closerId && ownerLead.closerId !== sessionUser.id) {
          await notifyLeadEntertained({
            visitorId: id,
            visitorName: ownerLead.authorName || visitor.authorName,
            brandName: ownerLead.brandName || visitor.brandName,
            leadId: ownerLead.id,
            leadOwnerId: ownerLead.closerId,
            leadOwnerName: ownerLead.closerPersona,
            actorUserId: sessionUser.id,
            actorPersonaName: personaName,
            actorRealName: sessionUser.realFullName,
            actionKind: "entertained",
          });
        }
      } catch {}

      return NextResponse.json({
        success: true,
        visitor: {
          id: updatedVisitor.id,
          entertainedAt: updatedVisitor.entertainedAt?.toISOString(),
          entertainedBy: updatedVisitor.entertainedBy,
          entertainedById: updatedVisitor.entertainedById,
          status: updatedVisitor.status,
        },
      });
    }

    // Action 1: Claim Inbound Chat (atomic conditional update for non-owners to prevent double-claim races)
    if (action === "claim") {
      if (sessionUser.role !== "owner") {
        const claimRes = await prisma.liveVisitor.updateMany({
          where: {
            id,
            OR: [{ assignedRepId: null }, { assignedRepId: sessionUser.id }],
          },
          data: {
            assignedRepId: sessionUser.id,
            assignedRepName: personaName,
            status: "active_chat",
            joinedRepsJson: null,
            entertainedAt: new Date(),
            entertainedBy: personaName,
            entertainedById: sessionUser.id,
          },
        });
        if (claimRes.count === 0) {
          return NextResponse.json(
            {
              success: false,
              error: `This conversation is already claimed by ${visitor.assignedRepName || "another closer"}. It must be released to the floor queue before another rep can claim it.`,
            },
            { status: 409 }
          );
        }
      } else {
        await prisma.liveVisitor.update({
          where: { id },
          data: {
            assignedRepId: sessionUser.id,
            assignedRepName: personaName,
            status: "active_chat",
            joinedRepsJson: null,
            entertainedAt: new Date(),
            entertainedBy: personaName,
            entertainedById: sessionUser.id,
          },
        });
      }

      const updatedVisitor = await prisma.liveVisitor.findUnique({ where: { id } });
      if (!updatedVisitor) {
        return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
      }

      // Synchronize lead ownership to the claiming rep (scoped by brandId)
      let assignedLead = null;
      try {
        let leadToAssign = visitor.leadId
          ? await prisma.lead.findUnique({ where: { id: visitor.leadId } })
          : await prisma.lead.findFirst({
              where: {
                ...(visitor.brandId ? { brandId: visitor.brandId } : {}),
                OR: [
                  { visitorId: id },
                  ...(visitor.email ? [{ emailAddress: visitor.email }] : []),
                  ...(visitor.phone ? [{ phoneNumber: visitor.phone }] : []),
                  ...(visitor.authorName && visitor.authorName !== "Visitor" && !visitor.authorName.startsWith("Visitor #")
                    ? [{ authorName: visitor.authorName }]
                    : []),
                ],
              },
            });

        // If no lead exists yet but visitor submitted pre-chat data, create official lead now
        if (!leadToAssign && visitor.preChatDataJson) {
          try {
            const preData = JSON.parse(visitor.preChatDataJson);
            leadToAssign = await prisma.lead.create({
              data: {
                visitorId: id,
                brandId: visitor.brandId || null,
                authorName: preData.name || visitor.authorName,
                emailAddress: preData.email || visitor.email || "",
                phoneNumber: preData.phone || visitor.phone || "",
                genre: preData.genre || "General Publishing",
                brandName: visitor.brandName || "Publishing Desk",
                closerId: sessionUser.id,
                closerPersona: personaName,
                routingDestination: "assigned",
                pipelineStage: "Hot Assigned",
                dealValue: 3500,
                depositRequirement: 1750,
                leadSource: "Live Chat Inbound",
                referralSource: visitor.referralSource || null,
                searchKeyword: visitor.searchKeyword || null,
                landingUrl: visitor.currentUrl || null,
                firstVisitAt: visitor.createdAt || new Date(),
                visitMetadataJson: JSON.stringify({
                  ispOrOrg: visitor.ispOrOrg || null,
                  currentSection: visitor.currentSection || null,
                  dwellTimeSeconds: visitor.dwellTimeSeconds || 0,
                  scrollDepthPercentage: visitor.scrollDepthPercentage || 0,
                  intentLevel: visitor.intentLevel || null,
                }),
              },
            });
          } catch (pErr) {
            console.error("Error creating lead from preChatDataJson on claim:", pErr);
          }
        }

        if (leadToAssign) {
          // Compile all existing messages for this visitor
          const allVisitorMessages = await prisma.chatMessage.findMany({
            where: { visitorId: id, isWhisper: false },
            orderBy: { createdAt: "asc" },
          }).catch(() => []);

          const fullTranscript = allVisitorMessages.map(m => {
            const t = (m.createdAt instanceof Date ? m.createdAt : new Date(m.createdAt)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            return `[${t}] ${m.senderName}: ${m.content}`;
          }).join("\n");

          const isCoveringExistingLead = Boolean(leadToAssign.closerId && leadToAssign.closerId !== sessionUser.id);
          assignedLead = await prisma.lead.update({
            where: { id: leadToAssign.id },
            data: {
              ...(!isCoveringExistingLead ? {
                closerId: sessionUser.id,
                closerPersona: personaName,
              } : {}),
              routingDestination: "assigned",
              pipelineStage: (leadToAssign.pipelineStage === "Cold Lead Pool" || leadToAssign.pipelineStage === "Hot Lead")
                ? "Hot Assigned"
                : leadToAssign.pipelineStage,
              ...(fullTranscript ? { chatHistory: fullTranscript } : {}),
            },
          });
          if (visitor.leadId !== assignedLead.id) {
            await prisma.liveVisitor.update({
              where: { id },
              data: { leadId: assignedLead.id },
            });
          }
        }
      } catch (leadClaimErr) {
        console.error("Failed to sync lead assignment on chat claim:", leadClaimErr);
      }

      // If chat thread has no greeting from rep, post an initial greeting
      const repMessages = visitor.chatMessages.filter(m => m.senderType === "rep");
      if (repMessages.length === 0) {
        const greetingContent = `Hello ${visitor.authorName}! Welcome to ${visitor.brandName}. I'm ${personaName}, Senior Publishing Specialist. How can I help with your manuscript today?`;
        const greetingMsg = await prisma.chatMessage.create({
          data: {
            visitorId: id,
            userId: sessionUser.id,
            senderType: "rep",
            senderName: personaName,
            content: greetingContent,
          },
        });

        if (assignedLead?.id) {
          const timeStr = greetingMsg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const lineToAppend = `[${timeStr}] ${personaName}: ${greetingContent}`;
          const currentHist = assignedLead.chatHistory || "";
          await prisma.lead.update({
            where: { id: assignedLead.id },
            data: {
              chatHistory: currentHist ? `${currentHist}\n${lineToAppend}` : lineToAppend,
              updatedAt: new Date(),
            },
          }).catch(() => {});
        }
      }

      try {
        wsHub.broadcastToRoom("reps_floor", "chat:claimed", {
          visitorId: id,
          repId: sessionUser.id,
          repName: personaName,
          visitor: updatedVisitor,
        });
        wsHub.broadcastToRoom("reps_floor", "visitor:update", updatedVisitor);
      } catch (wsErr) {
        console.error("[WebSocket] Claim broadcast error:", wsErr);
      }

      return NextResponse.json({
        success: true,
        message: `Claimed chat as ${personaName}`,
        visitor: updatedVisitor,
        assignedPersona: personaName,
        assignedLead,
      });
    }

    // Action 1b: Release Claimed Chat Back to the Floor
    if (action === "release") {
      if (
        visitor.assignedRepId &&
        visitor.assignedRepId !== sessionUser.id &&
        sessionUser.role !== "owner" &&
        sessionUser.role !== "sales_lead"
      ) {
        return NextResponse.json(
          { success: false, error: "Only the assigned closer or a supervisor can release this chat" },
          { status: 403 }
        );
      }

      if (!visitor.assignedRepId) {
        return NextResponse.json({
          success: true,
          message: "Chat is already in floor queue",
          visitor,
        });
      }

      const updatedVisitor = await prisma.liveVisitor.update({
        where: { id },
        data: {
          assignedRepId: null,
          assignedRepName: null,
          status: "chat_initiated",
          joinedRepsJson: null,
          repTypingAt: null,
          repTypingName: null,
          entertainedAt: null,
          entertainedBy: null,
          entertainedById: null,
        },
      });

      // Synchronize lead ownership release back to floor pool ONLY if caller owns the lead or is a supervisor
      try {
        const canReleaseLeadOwnership = (targetLead: { closerId?: string | null }) =>
          sessionUser.role === "owner" ||
          sessionUser.role === "sales_lead" ||
          !targetLead.closerId ||
          targetLead.closerId === sessionUser.id;

        if (visitor.leadId) {
          const linkedLead = await prisma.lead.findUnique({
            where: { id: visitor.leadId },
            select: { id: true, closerId: true },
          });
          if (linkedLead && canReleaseLeadOwnership(linkedLead)) {
            await prisma.lead.update({
              where: { id: linkedLead.id },
              data: {
                closerId: null,
                closerPersona: "Unassigned",
                routingDestination: "pool",
                pipelineStage: "Cold Lead Pool",
                releasedToPoolAt: new Date(),
                releaseReason: "Released back to floor from live chat",
              },
            });
          }
        } else if (visitor.email || visitor.phone) {
          const matchingLead = await prisma.lead.findFirst({
            where: {
              ...(visitor.brandId ? { brandId: visitor.brandId } : {}),
              OR: [
                ...(visitor.email ? [{ emailAddress: visitor.email }] : []),
                ...(visitor.phone ? [{ phoneNumber: visitor.phone }] : []),
              ],
            },
          });
          if (matchingLead && canReleaseLeadOwnership(matchingLead)) {
            await prisma.lead.update({
              where: { id: matchingLead.id },
              data: {
                closerId: null,
                closerPersona: "Unassigned",
                routingDestination: "pool",
                pipelineStage: "Cold Lead Pool",
                releasedToPoolAt: new Date(),
                releaseReason: "Released back to floor from live chat",
              },
            });
          }
        }
      } catch (leadReleaseErr) {
        console.warn("Lead release sync bypassed:", leadReleaseErr);
      }

      const recentReleaseMsg = await prisma.chatMessage.findFirst({
        where: {
          visitorId: id,
          content: { startsWith: "Chat released back to floor queue" },
          createdAt: { gte: new Date(Date.now() - 15000) },
        },
      });

      if (!recentReleaseMsg) {
        await prisma.chatMessage.create({
          data: {
            visitorId: id,
            userId: sessionUser.id,
            senderType: "system",
            senderName: "Floor Dispatch",
            content: `Chat released back to floor queue by ${personaName}`,
            isWhisper: true,
          },
        });
      }

      try {
        wsHub.broadcastToRoom("reps_floor", "chat:released", {
          visitorId: id,
          releasedByName: personaName,
          visitor: updatedVisitor,
        });
        wsHub.broadcastToRoom("reps_floor", "visitor:update", updatedVisitor);
      } catch (wsErr) {
        console.error("[WebSocket] Release broadcast error:", wsErr);
      }

      return NextResponse.json({
        success: true,
        message: "Chat released back to floor queue",
        visitor: updatedVisitor,
      });
    }

    // Action 1c: Join Chat as Co-Agent / Supervisor
    if (action === "join") {
      let joinedList: any[] = [];
      if (visitor.joinedRepsJson) {
        try {
          joinedList = JSON.parse(visitor.joinedRepsJson);
        } catch {}
      }

      const alreadyJoined = joinedList.some((r: any) => r.userId === sessionUser.id);
      if (!visitor.leadId || !visitor.assignedRepId || visitor.assignedRepId === sessionUser.id) {
        return NextResponse.json({
          success: true,
          message: "Unclaimed or own chat — no co-agent join required",
          joinedReps: [],
        });
      }

      if (!alreadyJoined && visitor.assignedRepId !== sessionUser.id) {
        const recentJoinMsg = await prisma.chatMessage.findFirst({
          where: {
            visitorId: id,
            userId: sessionUser.id,
            content: { contains: "joined the chat" },
            createdAt: { gte: new Date(Date.now() - 15000) },
          },
        });

        joinedList.push({
          userId: sessionUser.id,
          repName: personaName,
          realName: sessionUser.realFullName,
          role: sessionUser.role,
          joinedAt: new Date().toISOString(),
        });

        await prisma.liveVisitor.update({
          where: { id },
          data: {
            joinedRepsJson: JSON.stringify(joinedList),
          },
        });

        if (!recentJoinMsg) {
          await prisma.chatMessage.create({
            data: {
              visitorId: id,
              userId: sessionUser.id,
              senderType: "system",
              senderName: "System",
              content: `${personaName} joined the chat`,
              isWhisper: false,
            },
          });
        }

        // Notify lead owner when another rep joins as co-agent
        try {
          const ownerLead = visitor.leadId
            ? await prisma.lead.findUnique({ where: { id: visitor.leadId }, select: { id: true, closerId: true, closerPersona: true, authorName: true, brandName: true } })
            : null;
          if (ownerLead?.closerId && ownerLead.closerId !== sessionUser.id) {
            await notifyLeadEntertained({
              visitorId: id,
              visitorName: ownerLead.authorName || visitor.authorName,
              brandName: ownerLead.brandName || visitor.brandName,
              leadId: ownerLead.id,
              leadOwnerId: ownerLead.closerId,
              leadOwnerName: ownerLead.closerPersona,
              actorUserId: sessionUser.id,
              actorPersonaName: personaName,
              actorRealName: sessionUser.realFullName,
              actionKind: "joined",
            });
          }
        } catch {}
      }

      return NextResponse.json({
        success: true,
        message: `${personaName} joined the chat`,
        joinedReps: joinedList,
      });
    }

    // Action 1d: Leave or Close Chat Window
    if (action === "leave" || action === "close_chat") {
      let joinedList: any[] = [];
      if (visitor.joinedRepsJson) {
        try {
          joinedList = JSON.parse(visitor.joinedRepsJson);
        } catch {}
      }

      const wasInJoinedList = joinedList.some((r: any) => r.userId === sessionUser.id);
      const wasAssignedRep = visitor.assignedRepId === sessionUser.id;
      const wasEntertaining = visitor.entertainedById === sessionUser.id;

      // Only broadcast 'left the chat' if rep was participating (assigned closer, joined co-agent, or active covering rep)
      if (wasInJoinedList || wasAssignedRep || wasEntertaining) {
        const updatedList = joinedList.filter((r: any) => r.userId !== sessionUser.id);

        await prisma.liveVisitor.update({
          where: { id },
          data: {
            joinedRepsJson: updatedList.length > 0 ? JSON.stringify(updatedList) : null,
            repTypingName: visitor.repTypingName === personaName ? null : visitor.repTypingName,
            repTypingAt: visitor.repTypingName === personaName ? null : visitor.repTypingAt,
          },
        });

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

        const canAnnounceLeft =
          Boolean(latestUserActivity) &&
          !(latestUserActivity!.senderType === "system" && /left the chat/i.test(latestUserActivity!.content));

        if (canAnnounceLeft) {
          const leftRecord = await prisma.chatMessage.create({
            data: {
              visitorId: id,
              userId: sessionUser.id,
              senderType: "system",
              senderName: "System",
              content: `${personaName} left the chat`,
              isWhisper: false, // Visible to customer and on CRM side
            },
          });

          try {
            const leftPayload = {
              id: leftRecord.id,
              chatId: id,
              senderType: leftRecord.senderType,
              senderName: leftRecord.senderName,
              content: leftRecord.content,
              timestamp: leftRecord.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            };
            wsHub.broadcastToRoom(`visitor_${id}`, "chat:message", leftPayload);
            wsHub.broadcastToRoom("reps_floor", "chat:message", leftPayload);
          } catch {}
        }

        return NextResponse.json({
          success: true,
          message: canAnnounceLeft ? `${personaName} left the chat` : "Already left",
          leftAnnounced: canAnnounceLeft,
          joinedReps: updatedList,
        });
      }

      return NextResponse.json({
        success: true,
        leftAnnounced: false,
      });
    }

    // Action 1e: Sales Rep Typing Indicator Heartbeat (purely ephemeral — never auto-joins co-agents)
    if (action === "typing") {
      const isTyping = Boolean(body.isTyping);

      await prisma.liveVisitor.update({
        where: { id },
        data: {
          repTypingName: isTyping ? personaName : null,
          repTypingAt: isTyping ? new Date() : null,
        },
      });

      try {
        wsHub.broadcastToRoom(`visitor_${id}`, "chat:typing", {
          visitorId: id,
          senderType: "rep",
          senderName: personaName,
          isTyping,
        });
      } catch (wsErr) {
        console.error("[WebSocket] Rep typing broadcast error:", wsErr);
      }

      return NextResponse.json({
        success: true,
        typingRecorded: isTyping,
        justJoined: false,
      });
    }

    // Action 2: Transfer Chat to Another Team Member
    if (action === "transfer") {
      if (
        visitor.assignedRepId &&
        visitor.assignedRepId !== sessionUser.id &&
        sessionUser.role !== "owner" &&
        sessionUser.role !== "sales_lead"
      ) {
        const joinedList = safeJsonParse<any[]>(visitor.joinedRepsJson, []);
        if (!joinedList.some((r) => r?.userId === sessionUser.id)) {
          return NextResponse.json(
            { success: false, error: "Only the assigned closer or a supervisor can transfer this chat." },
            { status: 403 }
          );
        }
      }

      const targetUserId = body.targetUserId;
      const transferNote = body.note || "";

      if (!targetUserId) {
        return NextResponse.json(
          { success: false, error: "Target recipient user ID is required" },
          { status: 400 }
        );
      }

      const targetUser = await prisma.user.findUnique({
        where: { id: targetUserId },
        include: { brandPersonas: true },
      });

      if (!targetUser || !targetUser.isActive || targetUser.approvalStatus !== "approved") {
        return NextResponse.json(
          { success: false, error: "Destination staff member is not active or approved" },
          { status: 404 }
        );
      }

      if (
        (targetUser.role === "marketer" && !targetUser.canChat) ||
        !(await canAccessBrand(targetUser, visitor.brandId))
      ) {
        return NextResponse.json(
          { success: false, error: "Destination staff member does not have chat access to this brand." },
          { status: 400 }
        );
      }

      // Resolve destination closer's persona for this brand
      let targetPersonaName = targetUser.realFullName;
      if (visitor.brandId) {
        const matchingPersona = targetUser.brandPersonas.find(p => p.brandId === visitor.brandId);
        if (matchingPersona?.pseudonymName) {
          targetPersonaName = matchingPersona.pseudonymName;
        } else if (targetUser.westernPersonaName && targetUser.westernPersonaName !== "Pending Assignment") {
          targetPersonaName = targetUser.westernPersonaName;
        }
      }

      const updatedVisitor = await prisma.liveVisitor.update({
        where: { id },
        data: {
          assignedRepId: targetUser.id,
          assignedRepName: targetPersonaName,
        },
      });

      // Post transfer system message
      await prisma.chatMessage.create({
        data: {
          visitorId: id,
          userId: sessionUser.id,
          senderType: "system",
          senderName: "Floor Dispatch",
          content: `Chat transferred to ${targetPersonaName} by ${personaName}.${transferNote ? ` Note: "${transferNote}"` : ""}`,
          isWhisper: true,
        },
      });

      await createOrUpdateNotification({
        dedupKey: `transfer-${id}-${targetUser.id}-${Date.now()}`,
        recipientId: targetUser.id,
        roleScope: "user",
        category: "lead_transfer",
        severity: "info",
        title: `Chat Transferred to You: ${visitor.authorName}`,
        message: `${personaName} transferred ${visitor.authorName} (${visitor.brandName}) to you.${transferNote ? ` Note: "${transferNote}"` : ""}`,
        brandName: visitor.brandName,
        leadId: visitor.leadId || null,
        visitorId: id,
        actionPhone: visitor.phone || null,
      });

      return NextResponse.json({
        success: true,
        message: `Chat transferred to ${targetPersonaName}`,
        visitor: updatedVisitor,
      });
    }

    // Action 3: Close Chat (With Optional Disposition & Notes)
    if (action === "close") {
      const { disposition, notes } = body;
      const updatedVisitor = await prisma.liveVisitor.update({
        where: { id },
        data: {
          status: "closed",
          isOnline: false,
          resolutionDisposition: disposition || undefined,
          resolutionNotes: notes || undefined,
        },
      });

      if (disposition) {
        await prisma.chatMessage.create({
          data: {
            visitorId: id,
            senderType: "system",
            senderName: "Sales Floor System",
            content: `Chat resolved with outcome: "${disposition}" by ${personaName}.${notes ? ` Notes: "${notes}"` : ""}`,
            isWhisper: true,
          },
        });
      }

      // Synchronize disposition and notes to linked CRM Lead
      try {
        const leadToSync = visitor.leadId
          ? await prisma.lead.findUnique({ where: { id: visitor.leadId } })
          : (visitor.email
              ? await prisma.lead.findFirst({
                  where: {
                    ...(visitor.brandId ? { brandId: visitor.brandId } : {}),
                    emailAddress: visitor.email,
                  },
                })
              : (visitor.phone
                  ? await prisma.lead.findFirst({
                      where: {
                        ...(visitor.brandId ? { brandId: visitor.brandId } : {}),
                        phoneNumber: visitor.phone,
                      },
                    })
                  : null));

        if (leadToSync) {
          let targetStage: string | undefined = undefined;
          let targetDestination: string | undefined = undefined;
          let hurdleNote: string | undefined = undefined;

          const disp = (disposition || "").toLowerCase();
          if (disp.includes("won") || disp.includes("agreement") || disp.includes("deposit")) {
            targetStage = "Closed-Won";
          } else if (disp.includes("follow-up") || disp.includes("scheduled")) {
            targetStage = "Hot Assigned";
          } else if (disp.includes("price") || disp.includes("objection")) {
            targetStage = "Proposal Sent";
            hurdleNote = notes ? `Price Objection: ${notes}` : "Price Objection recorded during chat resolution";
          } else if (disp.includes("spam") || disp.includes("unresponsive") || disp.includes("unqualified") || disp.includes("not fit")) {
            targetStage = "Cold Lead Pool";
            targetDestination = "general_pool";
          }

          await prisma.lead.update({
            where: { id: leadToSync.id },
            data: {
              pipelineStage: targetStage || leadToSync.pipelineStage,
              routingDestination: targetDestination || leadToSync.routingDestination,
              keyHurdleNote: hurdleNote || (notes ? `Chat Notes: ${notes}` : leadToSync.keyHurdleNote),
            },
          });
        }
      } catch (dispSyncErr) {
        console.error("Failed to sync disposition to lead:", dispSyncErr);
      }

      // Check autoEmailTranscriptOnResolve setting and auto wrap-up state
      const chatSettings = await prisma.chatSettings.findUnique({
        where: { id: "global-chat-settings" },
      });

      // Auto-transition closer to Wrap-Up State
      if (chatSettings?.enableGranularRepStatus !== false) {
        try {
          await prisma.user.update({
            where: { id: sessionUser.id },
            data: {
              floorAvailability: "wrap_up",
              floorStatusUpdatedAt: new Date(),
            },
          });
        } catch (wrapErr) {
          console.error("Failed to auto-transition closer to wrap_up status:", wrapErr);
        }
      }

      if (chatSettings?.autoEmailTranscriptOnResolve && visitor.email) {
        await prisma.liveVisitor.update({
          where: { id },
          data: { transcriptEmailed: true },
        });
        await prisma.chatMessage.create({
          data: {
            visitorId: id,
            senderType: "system",
            senderName: "Transcript Dispatcher",
            content: `[Auto-Transcript Dispatched]: Full conversation transcript automatically dispatched to ${visitor.email} from ${chatSettings.transcriptReplyToEmail || "editorial@agency.com"} upon resolution.`,
          },
        });
      }

      // Automatically generate & append a conversation summary timeline point upon ending the chat
      await summarizeAndSaveVisitorChat({
        visitorId: id,
        reason: "resolved",
        disposition: disposition || null,
        notes: notes || null,
        repName: personaName,
      });

      return NextResponse.json({
        success: true,
        message: "Chat closed successfully",
        visitor: updatedVisitor,
      });
    }

    // Action 4: Update Activity / Page Section / Dwell Time
    if (action === "update_activity") {
      const {
        dwellTimeSeconds,
        scrollDepthPercentage,
        currentUrl,
        currentSection,
        lastActivityDesc,
        isOnline,
      } = body;

      const updatedVisitor = await prisma.liveVisitor.update({
        where: { id },
        data: {
          dwellTimeSeconds: dwellTimeSeconds !== undefined ? Number(dwellTimeSeconds) : undefined,
          scrollDepthPercentage: scrollDepthPercentage !== undefined ? Number(scrollDepthPercentage) : undefined,
          currentUrl: currentUrl || undefined,
          currentSection: currentSection || undefined,
          lastActivityDesc: lastActivityDesc || undefined,
          isOnline: isOnline !== undefined ? Boolean(isOnline) : undefined,
          lastActive: new Date(),
        },
      });

      return NextResponse.json({
        success: true,
        visitor: updatedVisitor,
      });
    }

    return NextResponse.json(
      { success: false, error: "Invalid action specified" },
      { status: 400 }
    );
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/route.ts", "Failed to update visitor");
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || sessionUser.role !== "owner") {
      return NextResponse.json({ success: false, error: "Only the Agency Owner can remove visitors" }, { status: 403 });
    }

    const { id } = await params;
    await prisma.chatMessage.deleteMany({ where: { visitorId: id } });
    await prisma.liveVisitor.delete({ where: { id } });

    return NextResponse.json({ success: true, message: "Visitor removed successfully" });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/route.ts", "Failed to delete visitor");
  }
}
