import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, canAccessLead, canAccessVisitor, getAllowedBrandIds } from "@/lib/accessControl";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveSessionActorLabel } from "@/lib/repIdentity";
import { apiErrorResponse } from "@/lib/apiError";
import {
  resolveStructuredAttribution,
  recordLeadInteraction,
  recordLeadLifecycleEvent,
  syncAllPendingEmailInteractions,
} from "@/lib/interactionLogger";
import { syncAllPendingChatSummaryInteractions } from "@/lib/chatSummarizer";

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    await syncAllPendingEmailInteractions();
    await syncAllPendingChatSummaryInteractions();

    const allowedBrandIds = await getAllowedBrandIds(sessionUser);

    const whereClause: any = {};
    if (allowedBrandIds !== null) {
      if (sessionUser.role === "sales_lead") {
        whereClause.OR = [
          { brandId: { in: allowedBrandIds } },
          { closerId: sessionUser.id },
          {
            AND: [
              { pipelineStage: "Cold Lead Pool" },
              { OR: [{ brandId: { in: allowedBrandIds } }, { brandId: null }] },
            ],
          },
        ];
      } else if (sessionUser.role === "marketer") {
        whereClause.OR = [
          { closerId: sessionUser.id },
          {
            AND: [
              { closerId: null },
              { pipelineStage: { in: ["Cold Lead Pool", "Campaigns"] } },
              { OR: [{ brandId: { in: allowedBrandIds } }, { brandId: null }] },
            ],
          },
        ];
      } else {
        whereClause.OR = [
          { closerId: sessionUser.id },
          {
            AND: [
              { closerId: null },
              { pipelineStage: "Cold Lead Pool" },
              { OR: [{ brandId: { in: allowedBrandIds } }, { brandId: null }] },
            ],
          },
        ];
      }
    }

    const leads = await prisma.lead.findMany({
      where: whereClause,
      include: {
        books: true,
        campaignCategory: true,
        stepsHistory: {
          orderBy: { scheduledAt: "desc" },
        },
        interactions: {
          where: { type: { not: "lifecycle" } },
          orderBy: { occurredAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ success: true, leads });
  } catch (error) {
    return apiErrorResponse(error, "API leads/route.ts", "Failed to load leads");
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
      id: inputLeadId,
      fullName,
      phoneNumber,
      emailAddress,
      locationCity,
      locationState,
      locationCountry,
      timeZone,
      targetBrand,
      brandId: inputBrandId,
      genre,
      currentWordCount,
      targetWordCount,
      publishingFormats,
      publishingPlatforms,
      bookCoverStatus,
      bookStages,
      servicesSelected,
      dealValue,
      depositRequirement,
      paymentType,
      paymentPlanTbd,
      paymentPlanTenure,
      paymentPlanMilestones,
      purchaseIntent,
      pipelineStage = "Hot Assigned",
      keyHurdleNote,
      routingDestination = "myself",
      books = [],
      visitorId,
      chatHistory,
      assignedPersona: inputAssignedPersona,
      isAuthor,
      clientRole,
      authorNameActual,
      contactRelationDetail,
      secondaryContactName,
      secondaryContactRelation,
      businessName,
      contactDesignation,
      decisionMakerRole,
      alternatePhones,
      alternateEmails,
      dealValueStatus,
      wordCountStatus,
      expectedPurchaseDate,
      expectedPurchaseNote,
    } = body;

    if (!fullName?.trim()) {
      return NextResponse.json({ success: false, error: "Prospect / Lead full name is required" }, { status: 400 });
    }

    // Resolve Brand (case-insensitive across SQLite & Postgres)
    let brand = null;
    if (inputBrandId) {
      brand = await prisma.brand.findUnique({ where: { id: inputBrandId } });
    }
    if (!brand && targetBrand) {
      const targetLower = String(targetBrand).trim().toLowerCase();
      const allBrands = await prisma.brand.findMany();
      brand =
        allBrands.find(
          (b) =>
            b.id === targetBrand ||
            b.name.toLowerCase() === targetLower ||
            b.name.toLowerCase().includes(targetLower)
        ) || null;
    }
    if (!brand) {
      brand = await prisma.brand.findFirst();
    }

    const resolvedBrandId = brand?.id || null;
    if (!(await canAccessBrand(sessionUser, resolvedBrandId, true))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }
    const resolvedBrandName = brand?.name || targetBrand || "Publishing Brand";

    // Format alternate contacts
    const altPhonesStr = Array.isArray(alternatePhones)
      ? JSON.stringify(alternatePhones.filter(Boolean))
      : (typeof alternatePhones === "string" ? alternatePhones : null);

    const altEmailsStr = Array.isArray(alternateEmails)
      ? JSON.stringify(alternateEmails.filter(Boolean))
      : (typeof alternateEmails === "string" ? alternateEmails : null);

    const publishingFormatsStr = Array.isArray(publishingFormats)
      ? JSON.stringify(publishingFormats.filter(Boolean))
      : (typeof publishingFormats === "string" ? publishingFormats : null);

    const publishingPlatformsStr = Array.isArray(publishingPlatforms)
      ? JSON.stringify(publishingPlatforms.filter(Boolean))
      : (typeof publishingPlatforms === "string" ? publishingPlatforms : null);

    const bookStagesStr = bookStages
      ? (typeof bookStages === "string" ? bookStages : JSON.stringify(bookStages))
      : null;

    const servicesSelectedStr = Array.isArray(servicesSelected)
      ? JSON.stringify(servicesSelected.filter(Boolean))
      : (typeof servicesSelected === "string" ? servicesSelected : null);

    const parsedExpectedPurchaseDate = expectedPurchaseDate ? new Date(expectedPurchaseDate) : null;

    // Resolve Closer Persona & ID for this brand
    const sanitizePersonaName = (val?: string | null) => {
      const trimmed = val?.trim();
      if (!trimmed || trimmed === "Pending Assignment" || trimmed === "Senior Closer" || trimmed === "Unassigned") {
        return "";
      }
      return trimmed;
    };

    const isGeneralPool = routingDestination === "general_pool";
    let resolvedCloserId: string | null = isGeneralPool ? null : sessionUser.id;
    let closerPersona = isGeneralPool
      ? "Unassigned Cold Pool"
      : sanitizePersonaName(inputAssignedPersona) ||
        sanitizePersonaName(sessionUser.westernPersonaName) ||
        sessionUser.realFullName;

    if (!isGeneralPool) {
      let currentRepBrandPseudo = "";
      if (resolvedBrandId) {
        const bp = await prisma.brandPersona.findUnique({
          where: {
            userId_brandId: {
              userId: sessionUser.id,
              brandId: resolvedBrandId,
            },
          },
        }).catch(() => null);
        if (bp?.pseudonymName && sanitizePersonaName(bp.pseudonymName)) {
          currentRepBrandPseudo = bp.pseudonymName.trim();
        }
      }

      const defaultSelfPersona =
        currentRepBrandPseudo ||
        sanitizePersonaName(sessionUser.westernPersonaName) ||
        sessionUser.realFullName;

      const requestedPersona = sanitizePersonaName(inputAssignedPersona);
      const isSupervisor = sessionUser.role === "owner" || sessionUser.role === "sales_lead";
      const explicitCloserId =
        typeof body.assignedCloserId === "string" && body.assignedCloserId.trim()
          ? body.assignedCloserId.trim()
          : "";

      if (isSupervisor && explicitCloserId && explicitCloserId !== sessionUser.id) {
        const targetRep = await prisma.user.findUnique({
          where: { id: explicitCloserId },
          select: { id: true, westernPersonaName: true, realFullName: true },
        }).catch(() => null);
        if (targetRep) {
          resolvedCloserId = targetRep.id;
          closerPersona =
            requestedPersona ||
            sanitizePersonaName(targetRep.westernPersonaName) ||
            targetRep.realFullName;
        }
      } else if (
        isSupervisor &&
        requestedPersona &&
        requestedPersona.toLowerCase() !== defaultSelfPersona.toLowerCase() &&
        requestedPersona.toLowerCase() !== sessionUser.realFullName.toLowerCase()
      ) {
        const matchedRep = await prisma.user.findFirst({
          where: {
            OR: [
              { westernPersonaName: requestedPersona },
              { realFullName: requestedPersona },
            ],
            isActive: true,
          },
          select: { id: true },
        });
        if (matchedRep) {
          resolvedCloserId = matchedRep.id;
        } else {
          const personaRow = await prisma.brandPersona.findFirst({
            where: { pseudonymName: requestedPersona },
            select: { userId: true },
          });
          if (personaRow) {
            resolvedCloserId = personaRow.userId;
          }
        }
        closerPersona = requestedPersona;
      } else {
        resolvedCloserId = sessionUser.id;
        closerPersona = requestedPersona || defaultSelfPersona;
      }
    }

    const effectivePipelineStage =
      routingDestination === "general_pool" && (!pipelineStage || pipelineStage === "Hot Assigned")
        ? "Cold Lead Pool"
        : pipelineStage || "Hot Assigned";

    // Format books
    let booksData: any[] = [];
    if (Array.isArray(books) && books.length > 0) {
      booksData = books.map(b => ({
        title: b.title || `Manuscript: ${b.genre || genre || "Untitled"}`,
        genre: b.genre || genre || "General Fiction",
        currentStage: b.currentStage || "Drafting",
        estimatedWordCount: Number(b.estimatedWordCount || b.targetWordCount || targetWordCount || 0),
        targetWordCount: Number(b.targetWordCount || targetWordCount || 0),
        publishingGoal: b.publishingGoal?.trim() || null,
        publishingFormats: b.publishingFormats
          ? (typeof b.publishingFormats === "string" ? b.publishingFormats : JSON.stringify(b.publishingFormats))
          : (Array.isArray(publishingFormats) && publishingFormats.length > 0 ? JSON.stringify(publishingFormats) : null),
        publishingPlatforms: b.publishingPlatforms
          ? (typeof b.publishingPlatforms === "string" ? b.publishingPlatforms : JSON.stringify(b.publishingPlatforms))
          : (Array.isArray(publishingPlatforms) && publishingPlatforms.length > 0 ? JSON.stringify(publishingPlatforms) : null),
        bookCoverStatus: b.bookCoverStatus || bookCoverStatus || null,
        bookStagesJson: b.bookStages
          ? (typeof b.bookStages === "string" ? b.bookStages : JSON.stringify(b.bookStages))
          : bookStagesStr,
      }));
    } else {
      booksData = [
        {
          title: `Project: ${genre || "Untitled Work"}`,
          genre: genre || "General Publishing",
          currentStage: "Drafting",
          estimatedWordCount: Number(currentWordCount || 0),
          targetWordCount: Number(targetWordCount || currentWordCount || 0),
          publishingGoal: null,
          publishingFormats: Array.isArray(publishingFormats) && publishingFormats.length > 0 ? JSON.stringify(publishingFormats) : null,
          publishingPlatforms: Array.isArray(publishingPlatforms) && publishingPlatforms.length > 0 ? JSON.stringify(publishingPlatforms) : null,
          bookCoverStatus: bookCoverStatus || null,
          bookStagesJson: bookStagesStr,
        },
      ];
    }

    let finalChatHistory = chatHistory?.trim() || "";
    if (!finalChatHistory && visitorId) {
      const existingMessages = await prisma.chatMessage.findMany({
        where: { visitorId, isWhisper: false },
        orderBy: { createdAt: "asc" },
      });
      if (existingMessages.length > 0) {
        finalChatHistory = existingMessages
          .map(m => `[${m.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}] ${m.senderName}: ${m.content}`)
          .join("\n");
      }
    }

    // Check if updating an existing lead by ID
    if (inputLeadId && !inputLeadId.startsWith("lead-rec-")) {
      const existingLead = await prisma.lead.findUnique({
        where: { id: inputLeadId },
      });
      if (existingLead) {
        if (!(await canAccessLead(sessionUser, existingLead))) {
          return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
        }
        if (Array.isArray(books)) {
          await prisma.bookProject.deleteMany({
            where: { leadId: inputLeadId },
          });
          if (booksData.length > 0) {
            await prisma.bookProject.createMany({
              data: booksData.map(b => ({
                title: b.title,
                genre: b.genre,
                currentStage: b.currentStage,
                estimatedWordCount: b.estimatedWordCount,
                targetWordCount: b.targetWordCount,
                publishingGoal: b.publishingGoal,
                publishingFormats: b.publishingFormats,
                publishingPlatforms: b.publishingPlatforms,
                bookCoverStatus: b.bookCoverStatus,
                bookStagesJson: b.bookStagesJson,
                leadId: inputLeadId,
              })),
            });
          }
        }

        const updatedLead = await prisma.lead.update({
          where: { id: inputLeadId },
          data: {
            authorName: fullName.trim(),
            phoneNumber: phoneNumber?.trim() || "",
            emailAddress: emailAddress?.trim() || "",
            locationCity: locationCity?.trim() || null,
            locationState: locationState?.trim() || null,
            locationCountry: locationCountry !== undefined ? (locationCountry?.trim() || null) : existingLead.locationCountry,
            timeZone: timeZone?.trim() || "EDT",
            brandId: resolvedBrandId,
            brandName: resolvedBrandName,
            closerId: resolvedCloserId,
            closerPersona,
            genre: genre || "General Publishing",
            currentWordCount: Number(currentWordCount || 0),
            wordCount: Number(targetWordCount || currentWordCount || 0),
            publishingFormats: publishingFormatsStr,
            publishingPlatforms: publishingPlatformsStr,
            bookCoverStatus: bookCoverStatus?.trim() || null,
            bookStagesJson: bookStagesStr,
            servicesSelected: servicesSelectedStr,
            leadSource: body.leadSource || existingLead.leadSource || (existingLead.visitorId ? "Inbound Live Chat" : "Manual Intake"),
            routingDestination: routingDestination || existingLead.routingDestination || "myself",
            dealValue: Number(dealValue || 0),
            depositRequirement: Number(depositRequirement || 0),
            paymentType: paymentType || existingLead.paymentType || "full",
            paymentPlanTbd: paymentPlanTbd !== undefined ? Boolean(paymentPlanTbd) : existingLead.paymentPlanTbd,
            paymentPlanTenure: paymentPlanTenure !== undefined ? (paymentPlanTenure?.trim() || null) : existingLead.paymentPlanTenure,
            paymentPlanMilestones: paymentPlanMilestones !== undefined ? (paymentPlanMilestones?.trim() || null) : existingLead.paymentPlanMilestones,
            purchaseIntent: purchaseIntent !== undefined ? (purchaseIntent?.trim() || null) : existingLead.purchaseIntent,
            pipelineStage: effectivePipelineStage,
            keyHurdleNote: keyHurdleNote?.trim() || null,
            chatHistory: finalChatHistory || existingLead.chatHistory || null,
            isAuthor: isAuthor !== undefined ? Boolean(isAuthor) : existingLead.isAuthor,
            clientRole: clientRole !== undefined ? (clientRole?.trim() || null) : existingLead.clientRole,
            authorNameActual: authorNameActual !== undefined ? (authorNameActual?.trim() || null) : existingLead.authorNameActual,
            contactRelationDetail: contactRelationDetail !== undefined ? (contactRelationDetail?.trim() || null) : existingLead.contactRelationDetail,
            secondaryContactName: secondaryContactName !== undefined ? (secondaryContactName?.trim() || null) : existingLead.secondaryContactName,
            secondaryContactRelation: secondaryContactRelation !== undefined ? (secondaryContactRelation?.trim() || null) : existingLead.secondaryContactRelation,
            businessName: businessName !== undefined ? (businessName?.trim() || null) : existingLead.businessName,
            contactDesignation: contactDesignation !== undefined ? (contactDesignation?.trim() || null) : existingLead.contactDesignation,
            decisionMakerRole: decisionMakerRole !== undefined ? (decisionMakerRole?.trim() || null) : existingLead.decisionMakerRole,
            alternatePhones: altPhonesStr !== undefined ? altPhonesStr : existingLead.alternatePhones,
            alternateEmails: altEmailsStr !== undefined ? altEmailsStr : existingLead.alternateEmails,
            dealValueStatus: dealValueStatus || existingLead.dealValueStatus || "fixed",
            wordCountStatus: wordCountStatus || existingLead.wordCountStatus || "known",
            expectedPurchaseDate: expectedPurchaseDate !== undefined ? parsedExpectedPurchaseDate : existingLead.expectedPurchaseDate,
            expectedPurchaseNote: expectedPurchaseNote !== undefined ? (expectedPurchaseNote?.trim() || null) : existingLead.expectedPurchaseNote,
            ...(routingDestination === "general_pool" ? { releasedToPoolAt: new Date(), releasedByPersona: closerPersona || sessionUser.realFullName } : {}),
          },
          include: {
            books: true,
            stepsHistory: {
              orderBy: { scheduledAt: "desc" },
            },
            interactions: {
              orderBy: { occurredAt: "desc" },
            },
          },
        });

        const effectiveVisitorId = visitorId || existingLead.visitorId;
        if (emailAddress || phoneNumber || effectiveVisitorId) {
          const matchConditions: any[] = [];
          if (effectiveVisitorId) matchConditions.push({ id: effectiveVisitorId });
          if (emailAddress?.trim()) matchConditions.push({ email: emailAddress.trim() });
          if (phoneNumber?.trim()) matchConditions.push({ phone: phoneNumber.trim() });

          if (matchConditions.length > 0) {
            await prisma.liveVisitor.updateMany({
              where: {
                ...(resolvedBrandId ? { brandId: resolvedBrandId } : {}),
                OR: matchConditions,
              },
              data: {
                authorName: fullName.trim(),
                ...(emailAddress?.trim() ? { email: emailAddress.trim() } : {}),
                ...(phoneNumber?.trim() ? { phone: phoneNumber.trim() } : {}),
                leadId: updatedLead.id,
                assignedRepId: resolvedCloserId,
                assignedRepName: routingDestination === "general_pool" ? null : closerPersona,
                status: "active_chat",
                booksJson: booksData.length > 0 ? JSON.stringify(booksData) : null,
                lastActive: new Date(),
              },
            });
          }
        }

        try {
          wsHub.broadcastToRoom("reps_floor", "lead:updated", {
            leadId: updatedLead.id,
            visitorId: effectiveVisitorId || null,
          });
          if (effectiveVisitorId) {
            wsHub.broadcastToRoom("reps_floor", "visitor:update", {
              id: effectiveVisitorId,
              assignedRepId: resolvedCloserId,
              assignedRepName: routingDestination === "general_pool" ? null : closerPersona,
            });
          }
        } catch {}

        return NextResponse.json({
          success: true,
          lead: updatedLead,
        });
      }
    }

    const initialStepsToCreate = [];
    if (body.initialStep || body.newNextStep) {
      const stepData = body.initialStep || body.newNextStep;
      initialStepsToCreate.push({
        authorName: fullName.trim(),
        brandName: resolvedBrandName,
        closerPersona,
        channel: stepData.channel || "Phone Call",
        scheduledAt: stepData.scheduledAt ? new Date(stepData.scheduledAt) : new Date(Date.now() + 24 * 60 * 60 * 1000),
        plannedAction: stepData.plannedAction || "Follow-up Touchpoint",
        status: stepData.status || "scheduled",
        notes: stepData.notes || keyHurdleNote?.trim() || null,
      });
    }

    const normalizedVisitorId =
      visitorId && String(visitorId).trim().length > 0 ? String(visitorId).trim() : undefined;

    // Look up matching LiveVisitor so visit origin, search/ad keyword & first visit time carry onto the Lead
    const originVisitor = normalizedVisitorId
      ? await prisma.liveVisitor.findUnique({ where: { id: normalizedVisitorId } }).catch(() => null)
      : (emailAddress?.trim() || phoneNumber?.trim())
      ? await prisma.liveVisitor
          .findFirst({
            where: {
              ...(resolvedBrandId ? { brandId: resolvedBrandId } : {}),
              OR: [
                ...(emailAddress?.trim() ? [{ email: emailAddress.trim() }] : []),
                ...(phoneNumber?.trim() ? [{ phone: phoneNumber.trim() }] : []),
              ],
            },
            orderBy: { createdAt: "desc" },
          })
          .catch(() => null)
      : null;

    if (normalizedVisitorId && originVisitor && !(await canAccessVisitor(sessionUser, originVisitor))) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to this visitor chat." },
        { status: 403 }
      );
    }

    const visitMetaSnapshot = originVisitor
      ? JSON.stringify({
          ispOrOrg: originVisitor.ispOrOrg || null,
          currentSection: originVisitor.currentSection || null,
          dwellTimeSeconds: originVisitor.dwellTimeSeconds || 0,
          scrollDepthPercentage: originVisitor.scrollDepthPercentage || 0,
          intentLevel: originVisitor.intentLevel || null,
          pagePathHistory: originVisitor.pagePathJson
            ? (() => {
                try {
                  return JSON.parse(originVisitor.pagePathJson);
                } catch {
                  return [];
                }
              })()
            : [],
        })
      : body.visitMetadataJson || null;

    const createdLead = await prisma.lead.create({
      data: {
        visitorId: normalizedVisitorId,
        authorName: fullName.trim(),
        phoneNumber: phoneNumber?.trim() || "",
        emailAddress: emailAddress?.trim() || "",
        locationCity: locationCity?.trim() || null,
        locationState: locationState?.trim() || null,
        locationCountry: locationCountry?.trim() || null,
        timeZone: timeZone?.trim() || "EDT",
        brandId: resolvedBrandId,
        brandName: resolvedBrandName,
        closerId: resolvedCloserId,
        closerPersona,
        genre: genre || "General Publishing",
        currentWordCount: Number(currentWordCount || 0),
        wordCount: Number(targetWordCount || currentWordCount || 0),
        publishingFormats: publishingFormatsStr,
        publishingPlatforms: publishingPlatformsStr,
        bookCoverStatus: bookCoverStatus?.trim() || null,
        bookStagesJson: bookStagesStr,
        servicesSelected: servicesSelectedStr,
        dealValue: Number(dealValue || 0),
        depositRequirement: Number(depositRequirement || 0),
        paymentType: paymentType || "full",
        paymentPlanTbd: Boolean(paymentPlanTbd),
        paymentPlanTenure: paymentPlanTenure?.trim() || null,
        paymentPlanMilestones: paymentPlanMilestones?.trim() || null,
        purchaseIntent: purchaseIntent?.trim() || null,
        leadSource: body.leadSource || originVisitor?.referralSource || (visitorId ? "Inbound Live Chat" : "Manual Intake"),
        referralSource: body.referralSource || originVisitor?.referralSource || null,
        searchKeyword: body.searchKeyword || originVisitor?.searchKeyword || null,
        landingUrl: body.landingUrl || originVisitor?.currentUrl || null,
        firstVisitAt: body.firstVisitAt ? new Date(body.firstVisitAt) : originVisitor?.createdAt || null,
        visitMetadataJson: visitMetaSnapshot,
        routingDestination: routingDestination || "myself",
        pipelineStage: effectivePipelineStage,
        keyHurdleNote: keyHurdleNote?.trim() || null,
        followupSlaDeadline: routingDestination === "general_pool" ? null : new Date(Date.now() + 48 * 60 * 60 * 1000),
        chatHistory: finalChatHistory || null,
        isAuthor: isAuthor !== undefined ? Boolean(isAuthor) : true,
        clientRole: clientRole?.trim() || null,
        authorNameActual: authorNameActual?.trim() || null,
        contactRelationDetail: contactRelationDetail?.trim() || null,
        secondaryContactName: secondaryContactName?.trim() || null,
        secondaryContactRelation: secondaryContactRelation?.trim() || null,
        businessName: businessName?.trim() || null,
        contactDesignation: contactDesignation?.trim() || null,
        decisionMakerRole: decisionMakerRole?.trim() || null,
        alternatePhones: altPhonesStr,
        alternateEmails: altEmailsStr,
        dealValueStatus: dealValueStatus || "fixed",
        wordCountStatus: wordCountStatus || "known",
        expectedPurchaseDate: parsedExpectedPurchaseDate,
        expectedPurchaseNote: expectedPurchaseNote?.trim() || null,
        ...(routingDestination === "general_pool" ? { releasedToPoolAt: new Date(), releasedByPersona: closerPersona || sessionUser.realFullName } : {}),
        books: {
          create: booksData,
        },
        stepsHistory: {
          create: initialStepsToCreate,
        },
      },
      include: {
        books: true,
        stepsHistory: {
          orderBy: { scheduledAt: "desc" },
        },
        interactions: {
          where: { type: { not: "lifecycle" } },
          orderBy: { occurredAt: "desc" },
        },
      },
    });

    // Record initial baseline: Website Chat -> Interaction; Manual Intake -> Lifecycle Timeline only
    try {
      const isChatLead = Boolean(normalizedVisitorId);
      const attr = await resolveStructuredAttribution({
        sessionUser,
        brandId: resolvedBrandId,
        brandName: resolvedBrandName,
        explicitPersona: closerPersona,
      });
      if (isChatLead) {
        await recordLeadInteraction({
          leadId: createdLead.id,
          type: "website_chat",
          direction: "inbound",
          channel: "Website Chat",
          summary: "Lead came on website chat",
          details: keyHurdleNote?.trim() || `Inbound visitor chat converted for ${resolvedBrandName}`,
          outcome: "Inbound Chat",
          brandId: attr.brandId,
          brandName: attr.brandName || resolvedBrandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          actorName: fullName.trim(),
          occurredAt: new Date(),
          skipBroadcast: true,
        });
      } else {
        await recordLeadLifecycleEvent({
          leadId: createdLead.id,
          eventType: "lead_created",
          channel: createdLead.leadSource || "Manual Intake",
          title: `Lead Added to CRM (${resolvedBrandName})`,
          details: keyHurdleNote?.trim() || `Created manually for ${resolvedBrandName}`,
          outcome: createdLead.pipelineStage,
          brandName: attr.brandName || resolvedBrandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          actorName: attr.actorName,
          occurredAt: new Date(),
          skipBroadcast: true,
        });
      }
    } catch {}

    // Check if an existing LiveVisitor matches emailAddress, phoneNumber, or visitorId
    // If so, update LiveVisitor.authorName so that returning/active chats are labeled with the author's real name!
    if (emailAddress?.trim() || phoneNumber?.trim() || normalizedVisitorId) {
      const matchConditions: any[] = [];
      if (normalizedVisitorId) matchConditions.push({ id: normalizedVisitorId });
      if (emailAddress?.trim()) matchConditions.push({ email: emailAddress.trim() });
      if (phoneNumber?.trim()) matchConditions.push({ phone: phoneNumber.trim() });

      if (matchConditions.length > 0) {
        await prisma.liveVisitor.updateMany({
          where: {
            ...(resolvedBrandId ? { brandId: resolvedBrandId } : {}),
            OR: matchConditions,
          },
          data: {
            authorName: fullName.trim(),
            ...(emailAddress?.trim() ? { email: emailAddress.trim() } : {}),
            ...(phoneNumber?.trim() ? { phone: phoneNumber.trim() } : {}),
            leadId: createdLead.id,
            assignedRepId: resolvedCloserId,
            assignedRepName: routingDestination === "general_pool" ? null : closerPersona,
            joinedRepsJson: null,
            status: "active_chat",
            booksJson: booksData.length > 0 ? JSON.stringify(booksData) : null,
            lastActive: new Date(),
          },
        });
      }
    }

    try {
      wsHub.broadcastToRoom("reps_floor", "lead:updated", {
        leadId: createdLead.id,
        visitorId: visitorId || null,
      });
      if (visitorId) {
        wsHub.broadcastToRoom("reps_floor", "visitor:update", {
          id: visitorId,
          assignedRepId: resolvedCloserId,
          assignedRepName: routingDestination === "general_pool" ? null : closerPersona,
        });
      }
    } catch {}

    return NextResponse.json({
      success: true,
      lead: createdLead,
    });
  } catch (error) {
    return apiErrorResponse(error, "API leads/route.ts", "Failed to create lead");
  }
}
