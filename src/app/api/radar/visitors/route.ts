import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand } from "@/lib/accessControl";
import { wsHub } from "@/lib/realtime/wsHub";
import { apiErrorResponse } from "@/lib/apiError";

const cachedSettingsByTenant = new Map<string, { data: any; expiry: number }>();
async function getCachedChatSettings(tenantId: string) {
  const now = Date.now();
  const cached = cachedSettingsByTenant.get(tenantId);
  if (cached && cached.expiry > now) {
    return cached.data;
  }
  const settings = await prisma.chatSettings.findUnique({
    where: { id: "global-chat-settings" },
  });
  cachedSettingsByTenant.set(tenantId, { data: settings, expiry: now + 10000 });
  return settings;
}

const cachedBrandColorMapByTenant = new Map<string, { data: Map<string, string>; expiry: number }>();
async function getCachedBrandColorMap(tenantId: string) {
  const now = Date.now();
  const cached = cachedBrandColorMapByTenant.get(tenantId);
  if (cached && cached.expiry > now) {
    return cached.data;
  }
  const allBrands = await prisma.brand.findMany({
    include: { chatConfig: true },
  });
  const map = new Map<string, string>();
  for (const b of allBrands) {
    const color = b.chatConfig?.widgetPrimaryColor || b.primaryColor || "#4f46e5";
    map.set(b.id, color);
    map.set(b.name.toLowerCase().trim(), color);
  }
  cachedBrandColorMapByTenant.set(tenantId, { data: map, expiry: now + 20000 });
  return map;
}

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const tenantId = sessionUser.tenantId || "omni-tenant-01";

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status");
    const assignedParam = searchParams.get("assigned");
    const brandIdParam = searchParams.get("brandId");

    // Check global chat settings (cached for 10s per tenant to minimize database pressure)
    const chatSettings = await getCachedChatSettings(tenantId);

    // Brand scoping: Owner sees all brands; Team Lead & Sales Rep are always restricted to their assigned brands
    let allowedBrandIds: string[] | undefined = undefined;
    if (sessionUser.role !== "owner") {
      const user = await prisma.user.findUnique({
        where: { id: sessionUser.id },
        select: { assignedBrandIds: true, assignedBrandId: true },
      });
      const parsedIds: string[] = [];
      if (user?.assignedBrandIds) {
        try {
          const list = JSON.parse(user.assignedBrandIds);
          if (Array.isArray(list)) parsedIds.push(...list);
        } catch {}
      }
      if (user?.assignedBrandId && !parsedIds.includes(user.assignedBrandId)) {
        parsedIds.push(user.assignedBrandId);
      }
      allowedBrandIds = parsedIds;
    }

    // Build Prisma where clause
    const whereClause: any = {};

    if (allowedBrandIds !== undefined) {
      whereClause.brandId = { in: allowedBrandIds };
    }

    if (brandIdParam) {
      if (allowedBrandIds !== undefined && !allowedBrandIds.includes(brandIdParam)) {
        whereClause.brandId = { in: [] };
      } else {
        whereClause.brandId = brandIdParam;
      }
    }

    if (statusParam && statusParam !== "all") {
      whereClause.status = statusParam;
    }

    if (assignedParam === "my_chats") {
      whereClause.assignedRepId = sessionUser.id;
    }

    // Check if any unanswered assigned chats exceeded rerouteTimeoutSeconds
    if (chatSettings && chatSettings.routingMode === "round_robin" && chatSettings.rerouteTimeoutSeconds > 0) {
      const timeoutThreshold = new Date(Date.now() - chatSettings.rerouteTimeoutSeconds * 1000);
      const overdueUnanswered = await prisma.liveVisitor.findMany({
        where: {
          status: "chat_initiated",
          assignedRepId: { not: null },
          firstResponseTimeSeconds: null,
          lastActive: { lt: timeoutThreshold },
        },
        select: { id: true, assignedRepName: true },
      });

      for (const overdue of overdueUnanswered) {
        await prisma.liveVisitor.update({
          where: { id: overdue.id },
          data: {
            assignedRepId: null,
            assignedRepName: null,
          },
        });
        await prisma.chatMessage.create({
          data: {
            visitorId: overdue.id,
            senderType: "system",
            senderName: "Floor Auto-Reroute",
            content: `[Auto-Reroute]: ${overdue.assignedRepName || "Closer"} did not respond within ${chatSettings.rerouteTimeoutSeconds}s. Chat released back to floor queue for immediate pickup.`,
          },
        });
        try {
          const { createOrUpdateNotification } = await import("@/lib/notifications");
          await createOrUpdateNotification({
            dedupKey: `reroute-${overdue.id}-${Math.floor(Date.now() / 60000)}`,
            roleScope: "owner",
            category: "chat_reroute",
            severity: "warning",
            title: `Chat Auto-Rerouted (${overdue.assignedRepName || "Closer"})`,
            message: `${overdue.assignedRepName || "Assigned rep"} did not respond within ${chatSettings.rerouteTimeoutSeconds}s — chat returned to floor queue.`,
            visitorId: overdue.id,
          });
        } catch {}
      }
    }

    const visitors = await prisma.liveVisitor.findMany({
      where: whereClause,
      include: {
        chatMessages: {
          orderBy: { createdAt: "asc" },
        },
        _count: {
          select: { chatMessages: true },
        },
      },
      orderBy: { lastActive: "desc" },
    });

    const brandColorMap = await getCachedBrandColorMap(tenantId);

    // Query leads ONLY for the active visitors, avoiding full database scans on 1.5s intervals
    const leadIds = visitors.map(v => v.leadId).filter(Boolean) as string[];
    const visitorIds = visitors.map(v => v.id);
    const emails = visitors.map(v => v.email?.toLowerCase().trim()).filter(Boolean) as string[];
    const phones = visitors.map(v => v.phone?.trim()).filter(Boolean) as string[];

    const leadConditions: any[] = [];
    if (leadIds.length > 0) leadConditions.push({ id: { in: leadIds } });
    if (visitorIds.length > 0) leadConditions.push({ visitorId: { in: visitorIds } });
    if (emails.length > 0) leadConditions.push({ emailAddress: { in: emails } });
    if (phones.length > 0) leadConditions.push({ phoneNumber: { in: phones } });

    const matchingLeads = leadConditions.length > 0
      ? await prisma.lead.findMany({
          where: { OR: leadConditions },
          include: { books: true },
        })
      : [];

    const allUsers = await prisma.user.findMany({
      select: { id: true, westernPersonaName: true, realFullName: true },
    });
    const userMap = new Map<string, { id: string; name: string }>();
    for (const u of allUsers) {
      const cleanName =
        u.westernPersonaName && u.westernPersonaName !== "Pending Assignment"
          ? u.westernPersonaName
          : u.realFullName;
      userMap.set(u.id, { id: u.id, name: cleanName });
    }

    const leadById = new Map<string, any>();
    const leadByVisitorId = new Map<string, any>();
    const leadByEmail = new Map<string, any>();
    const leadByPhone = new Map<string, any>();

    for (const l of matchingLeads) {
      leadById.set(l.id, l);
      if (l.visitorId) leadByVisitorId.set(l.visitorId, l);
      if (l.emailAddress) leadByEmail.set(`${l.brandId || ""}:${l.emailAddress.toLowerCase().trim()}`, l);
      if (l.phoneNumber) leadByPhone.set(`${l.brandId || ""}:${l.phoneNumber.trim()}`, l);
    }

    const formattedVisitors = visitors.map(v => {
      const candidateById = (v.leadId ? leadById.get(v.leadId) : null) || leadByVisitorId.get(v.id);
      const isSameBrand = (l: any) =>
        l && (!v.brandId || !l.brandId || l.brandId === v.brandId);

      const matchingLead =
        (isSameBrand(candidateById) ? candidateById : null) ||
        (v.email ? leadByEmail.get(`${v.brandId || ""}:${v.email.toLowerCase().trim()}`) : null) ||
        (v.phone ? leadByPhone.get(`${v.brandId || ""}:${v.phone.trim()}`) : null);

      let authorName = matchingLead?.authorName || v.authorName;
      if (!matchingLead && (!authorName || /^Visitor\s*#?\d+/i.test(authorName))) {
        const refDigits = (v.referenceNumber || "").match(/\d{3,6}/)?.[0];
        if (refDigits) {
          authorName = `Visitor #${refDigits}`;
        }
      }

      const parseJsonArray = (val: any): string[] => {
        if (!val) return [];
        if (Array.isArray(val)) return val.map(String).filter(Boolean);
        if (typeof val === "string") {
          try {
            const parsed = JSON.parse(val);
            return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
          } catch {
            return [];
          }
        }
        return [];
      };

      const parseJsonRecord = (val: any): Record<string, string> => {
        if (!val) return {};
        if (typeof val === "object" && !Array.isArray(val)) return val;
        if (typeof val === "string") {
          try {
            const parsed = JSON.parse(val);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
          } catch {
            return {};
          }
        }
        return {};
      };

      let leadRecord = undefined;
      if (matchingLead) {
        leadRecord = {
          id: matchingLead.id,
          visitorId: matchingLead.visitorId || v.id,
          fullName: matchingLead.authorName,
          isAuthor: matchingLead.isAuthor,
          clientRole: matchingLead.clientRole || undefined,
          authorNameActual: matchingLead.authorNameActual || undefined,
          contactRelationDetail: (matchingLead as any).contactRelationDetail || undefined,
          secondaryContactName: (matchingLead as any).secondaryContactName || undefined,
          secondaryContactRelation: (matchingLead as any).secondaryContactRelation || undefined,
          businessName: (matchingLead as any).businessName || undefined,
          contactDesignation: (matchingLead as any).contactDesignation || undefined,
          decisionMakerRole: (matchingLead as any).decisionMakerRole || undefined,
          phoneNumber: matchingLead.phoneNumber,
          alternatePhones: parseJsonArray(matchingLead.alternatePhones),
          emailAddress: matchingLead.emailAddress,
          alternateEmails: parseJsonArray(matchingLead.alternateEmails),
          locationCity: matchingLead.locationCity || v.locationCity,
          locationState: matchingLead.locationState || v.locationStateOrCountry,
          locationCountry: (matchingLead as any).locationCountry || undefined,
          timeZone: matchingLead.timeZone || v.localTimeZone,
          genre: matchingLead.genre,
          currentWordCount: matchingLead.currentWordCount || matchingLead.wordCount || 0,
          targetWordCount: matchingLead.wordCount,
          wordCountStatus: (matchingLead.wordCountStatus as any) || "known",
          publishingFormats: parseJsonArray((matchingLead as any).publishingFormats),
          publishingPlatforms: parseJsonArray((matchingLead as any).publishingPlatforms),
          bookCoverStatus: ((matchingLead as any).bookCoverStatus as any) || "",
          bookStages: parseJsonRecord((matchingLead as any).bookStagesJson),
          servicesSelected: parseJsonArray((matchingLead as any).servicesSelected),
          dealValue: matchingLead.dealValue,
          dealValueStatus: (matchingLead.dealValueStatus as any) || "fixed",
          depositRequirement: matchingLead.depositRequirement,
          paymentType: (matchingLead as any).paymentType || "full",
          paymentPlanTbd: Boolean((matchingLead as any).paymentPlanTbd),
          paymentPlanTenure: (matchingLead as any).paymentPlanTenure || null,
          paymentPlanMilestones: (matchingLead as any).paymentPlanMilestones || null,
          purchaseIntent: (matchingLead as any).purchaseIntent || null,
          expectedPurchaseDate: matchingLead.expectedPurchaseDate
            ? matchingLead.expectedPurchaseDate.toISOString().split("T")[0]
            : null,
          expectedPurchaseNote: matchingLead.expectedPurchaseNote || null,
          targetBrand: matchingLead.brandName,
          assignedCloserId: matchingLead.closerId || undefined,
          assignedPersona: matchingLead.closerPersona,
          leadSource: matchingLead.leadSource,
          referralSource: (matchingLead as any).referralSource || v.referralSource || null,
          searchKeyword: (matchingLead as any).searchKeyword || v.searchKeyword || null,
          landingUrl: (matchingLead as any).landingUrl || v.currentUrl || null,
          firstVisitAt: (matchingLead as any).firstVisitAt ? new Date((matchingLead as any).firstVisitAt).toISOString() : v.createdAt.toISOString(),
          visitMetadataJson: (matchingLead as any).visitMetadataJson || null,
          routingDestination: matchingLead.routingDestination as any,
          pipelineStage: matchingLead.pipelineStage,
          keyHurdleNote: matchingLead.keyHurdleNote || "",
          followupSlaDeadline: matchingLead.followupSlaDeadline
            ? matchingLead.followupSlaDeadline.toISOString()
            : undefined,
          chatHistory: matchingLead.chatHistory || undefined,
          createdAt: matchingLead.createdAt.toISOString(),
          updatedAt: matchingLead.updatedAt.toISOString(),
          books: matchingLead.books
            ? matchingLead.books.map((b: any) => ({
                id: b.id,
                title: b.title,
                genre: b.genre,
                currentStage: b.currentStage,
                estimatedWordCount: b.estimatedWordCount,
                targetWordCount: b.targetWordCount,
                publishingGoal: b.publishingGoal || undefined,
                publishingFormats: parseJsonArray(b.publishingFormats),
                publishingPlatforms: parseJsonArray(b.publishingPlatforms),
                bookCoverStatus: b.bookCoverStatus || undefined,
                bookStages: parseJsonRecord(b.bookStagesJson),
              }))
            : undefined,
        };
      }

      let manuscript = undefined;
      if (v.manuscriptJson) {
        try {
          manuscript = JSON.parse(v.manuscriptJson);
        } catch {}
      } else if (matchingLead && (matchingLead.genre || matchingLead.wordCount > 0)) {
        manuscript = {
          genre: matchingLead.genre,
          estimatedWordCount: matchingLead.wordCount || 0,
          publishingGoal: matchingLead.books?.[0]?.publishingGoal || "",
          currentStage: matchingLead.pipelineStage || "",
        };
      }

      const formattedChatMessages = (v.chatMessages || []).map((m: any) => {
        let fileAttachment = undefined;
        if (m.fileAttachmentJson) {
          try {
            fileAttachment = JSON.parse(m.fileAttachmentJson);
          } catch {}
        }
        return {
          id: m.id,
          chatId: m.visitorId,
          senderType: m.senderType as any,
          senderName: m.senderName,
          content: m.content,
          timestamp: m.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          fileAttachment,
        };
      });

      const conversationMsgs = (v.chatMessages || []).filter(
        (m: any) => !m.isWhisper && m.senderType !== "system"
      );
      const lastMsg = conversationMsgs.length > 0
        ? conversationMsgs[conversationMsgs.length - 1]
        : (v.chatMessages && v.chatMessages.length > 0
            ? v.chatMessages[v.chatMessages.length - 1]
            : undefined);

      const lastMessage = lastMsg
        ? {
            id: lastMsg.id,
            content: lastMsg.content,
            senderType: lastMsg.senderType as any,
            senderName: lastMsg.senderName,
            timestamp: lastMsg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            createdAt: lastMsg.createdAt.toISOString(),
          }
        : undefined;

      const revisitMsgs = (v.chatMessages || []).filter(
        (m: any) => m.senderType === "system" && m.content === "Visitor visited again"
      );
      const latestRevisitMs =
        revisitMsgs.length > 0
          ? new Date(revisitMsgs[revisitMsgs.length - 1].createdAt).getTime()
          : 0;
      const latestMsgMs = lastMsg ? new Date(lastMsg.createdAt).getTime() : 0;
      const lastInteractionAt = new Date(
        Math.max(v.createdAt.getTime(), latestRevisitMs, latestMsgMs)
      ).toISOString();

      let followupReminder = undefined;
      if (v.followupJson) {
        try {
          followupReminder = JSON.parse(v.followupJson);
        } catch {}
      }

      let books = matchingLead?.books?.map((b: any) => ({
        id: b.id,
        title: b.title,
        genre: b.genre,
        currentStage: b.currentStage,
        estimatedWordCount: b.estimatedWordCount,
        targetWordCount: b.targetWordCount,
      })) || undefined;

      if (!books && v.booksJson) {
        try {
          books = JSON.parse(v.booksJson);
        } catch {}
      }

      let pagePathHistory = undefined;
      if (v.pagePathJson) {
        try {
          pagePathHistory = JSON.parse(v.pagePathJson);
        } catch {}
      }

      return {
        id: v.id,
        brandId: v.brandId || "",
        brandName: v.brandName,
        brandColor: (v.brandId ? brandColorMap.get(v.brandId) : null) || (v.brandName ? brandColorMap.get(v.brandName.toLowerCase().trim()) : null) || "#4f46e5",
        authorName,
        leadRecord,
        email: v.email || undefined,
        phone: v.phone || undefined,
        locationCity: v.locationCity,
        locationStateOrCountry: v.locationStateOrCountry,
        flagEmoji: v.flagEmoji,
        localTimeZone: v.localTimeZone,
        currentUrl: v.currentUrl,
        currentSection: v.currentSection || undefined,
        lastActivityDescription: v.lastActivityDesc || undefined,
        ...(() => {
          const presence = typeof wsHub?.getVisitorPresence === "function" ? wsHub.getVisitorPresence(v.id) : undefined;
          const isOnline = presence ? presence.isOnline : (v.isOnline && (Date.now() - new Date(v.lastActive).getTime() < 300000) && v.status !== "closed");
          const isTabFocused = presence ? presence.isTabFocused : (isOnline ? true : false);
          const tabStatus: "active" | "away" | "offline" = !isOnline ? "offline" : (isTabFocused ? "active" : "away");
          return { isOnline, isTabFocused, tabStatus };
        })(),
        dwellTimeSeconds: v.dwellTimeSeconds,
        scrollDepthPercentage: v.scrollDepthPercentage,
        intentLevel: v.intentLevel,
        referralSource: v.referralSource,
        searchKeyword: v.searchKeyword || undefined,
        // Rep and Lead Ownership validation: Leads and assignments ONLY belong to actual human users!
        ...(() => {
          const genuineCloser =
            matchingLead?.closerId && matchingLead.pipelineStage !== "Cold Lead Pool"
              ? userMap.get(matchingLead.closerId)
              : null;
          const genuineLeadOwnerRepName = genuineCloser ? genuineCloser.name : undefined;
          const genuineLeadOwnerRepId = genuineCloser ? genuineCloser.id : undefined;

          const isCoveringForOfflineRep = Boolean(
            genuineCloser &&
            (!v.assignedRepId || v.assignedRepId !== genuineCloser.id)
          );

          const genuineAssignedRep = v.assignedRepId ? userMap.get(v.assignedRepId) : null;
          const cleanAssignedRepId = genuineAssignedRep ? genuineAssignedRep.id : undefined;
          const cleanAssignedRepName = genuineAssignedRep ? genuineAssignedRep.name : undefined;

          return {
            assignedRepId: cleanAssignedRepId,
            assignedRepName: cleanAssignedRepName,
            leadOwnerRepId: genuineLeadOwnerRepId,
            leadOwnerRepName: genuineLeadOwnerRepName,
            isCoveringForOfflineRep,
          };
        })(),
        status: v.status,
        manuscript,
        books,
        followupReminder,
        closerNotes: v.closerNotes || matchingLead?.keyHurdleNote || undefined,
        unreadCount: v._count.chatMessages,
        messages: formattedChatMessages,
        lastMessage,
        createdAt: v.createdAt.toISOString(),
        lastInteractionAt,
        lastActive: v.lastActive.toISOString(),
        typingText: v.typingText || undefined,
        ispOrOrg: v.ispOrOrg || undefined,
        csatRating: v.csatRating ?? undefined,
        csatComment: v.csatComment || undefined,
        transcriptEmailed: v.transcriptEmailed,
        referenceNumber: v.referenceNumber || matchingLead?.referenceNumber || undefined,
        leadId: v.leadId || matchingLead?.id || undefined,
        preChatDataJson: v.preChatDataJson || undefined,
        pagePathHistory,
        firstResponseTimeSeconds: v.firstResponseTimeSeconds ?? undefined,
        joinedReps: (() => {
          const isClaimedChat = Boolean((v.leadId || matchingLead?.id) && v.assignedRepId);
          if (!isClaimedChat || !v.joinedRepsJson) return undefined;
          try {
            const parsed = JSON.parse(v.joinedRepsJson);
            if (!Array.isArray(parsed)) return undefined;
            const cleaned = parsed.filter((r: any) => r?.userId && r.userId !== v.assignedRepId);
            return cleaned.length > 0 ? cleaned : undefined;
          } catch {
            return undefined;
          }
        })(),
        repTyping: (v.repTypingAt && Date.now() - new Date(v.repTypingAt).getTime() < 4000) ? {
          isTyping: true,
          repName: v.repTypingName || v.assignedRepName || "Representative",
        } : undefined,
        entertainedAt: v.entertainedAt ? v.entertainedAt.toISOString() : undefined,
        entertainedBy: v.entertainedBy || undefined,
        entertainedById: v.entertainedById || undefined,
      };
    });

    // Sales Reps only receive: unclaimed visitors, their own claimed leads, leads they joined as Co-Agent, or returning away-rep leads needing floor coverage.
    // Owner sees all chats across all brands; Team Lead sees all chats strictly within their assigned brands.
    const visibleVisitors =
      sessionUser.role === "owner" || sessionUser.role === "sales_lead"
        ? formattedVisitors
        : formattedVisitors.filter((v: any) => {
            const isClaimedAny = Boolean((v.leadId || v.leadRecord) && v.assignedRepId);
            if (!isClaimedAny) return true;
            if (v.assignedRepId === sessionUser.id) return true;
            if (Array.isArray(v.joinedReps) && v.joinedReps.some((r: any) => r.userId === sessionUser.id)) {
              return true;
            }
            if (v.isCoveringForOfflineRep) return true;
            return false;
          });

    return NextResponse.json({
      success: true,
      visitors: visibleVisitors,
    });
  } catch (error) {
    console.error("[GET /api/radar/visitors] Error:", error);
    return apiErrorResponse(error, "API radar/visitors/route.ts", "Failed to load visitors");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      brandId,
      authorName,
      email,
      phone,
      locationCity = "",
      locationStateOrCountry = "",
      flagEmoji = "🌐",
      localTimeZone = "EDT",
      currentUrl = "/pricing",
      currentSection,
      lastActivityDescription,
      intentLevel = "hot",
      referralSource = "Inbound Web Chat",
      searchKeyword,
      manuscript,
      initialMessage,
    } = body;

    if (!authorName?.trim()) {
      return NextResponse.json(
        { success: false, error: "Author name is required" },
        { status: 400 }
      );
    }

    // Determine brand details
    let brand = null;
    if (brandId) {
      brand = await prisma.brand.findUnique({ where: { id: brandId } });
    }
    if (!brand) {
      brand = await prisma.brand.findFirst();
    }
    if (!(await canAccessBrand(sessionUser, brand?.id, true))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    // Check if returning visitor is recognized from an existing Lead record within same brand
    const matchingLead = (email?.trim() || phone?.trim())
      ? await prisma.lead.findFirst({
          where: {
            ...(brand?.id ? { brandId: brand.id } : {}),
            OR: [
              ...(email?.trim() ? [{ emailAddress: email.trim() }] : []),
              ...(phone?.trim() ? [{ phoneNumber: phone.trim() }] : []),
            ],
          },
        })
      : null;

    const finalAuthorName = matchingLead?.authorName || authorName.trim();

    const newVisitor = await prisma.liveVisitor.create({
      data: {
        brandId: brand?.id,
        brandName: brand?.name || "Publishing Desk",
        authorName: finalAuthorName,
        email: email?.trim() || matchingLead?.emailAddress || null,
        phone: phone?.trim() || matchingLead?.phoneNumber || null,
        locationCity,
        locationStateOrCountry,
        flagEmoji,
        localTimeZone,
        currentUrl,
        currentSection,
        lastActivityDesc: lastActivityDescription,
        isOnline: true,
        intentLevel,
        referralSource,
        searchKeyword,
        status: initialMessage ? "chat_initiated" : "browsing",
        manuscriptJson: manuscript ? JSON.stringify(manuscript) : null,
        ...(initialMessage
          ? {
              chatMessages: {
                create: [
                  {
                    senderType: "author",
                    senderName: finalAuthorName,
                    content: initialMessage.trim(),
                  },
                ],
              },
            }
          : {}),
      },
      include: {
        chatMessages: true,
      },
    });

    if (matchingLead) {
      await prisma.lead.update({
        where: { id: matchingLead.id },
        data: { visitorId: newVisitor.id },
      });
    }

    return NextResponse.json({
      success: true,
      visitor: newVisitor,
      message: "Inbound visitor created successfully",
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/route.ts", "Failed to create visitor");
  }
}
