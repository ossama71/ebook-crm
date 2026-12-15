import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessVisitor } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";
import {
  summarizeAndSaveVisitorChat,
  syncChatSummariesToLeadInteractionsForLead,
} from "@/lib/chatSummarizer";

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
    if (sessionUser.role === "marketer" && !sessionUser.canChat) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    if (!(await canAccessVisitor(sessionUser, visitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }
    if (visitor.leadId) {
      const existingLead = await prisma.lead.findUnique({
        where: { id: visitor.leadId },
        include: { books: true },
      });
      if (existingLead) {
        return NextResponse.json({ success: true, lead: existingLead, deduplicated: true });
      }
    }

    const body = await request.json();
    const {
      fullName,
      phoneNumber,
      emailAddress,
      locationCity,
      locationState,
      locationCountry,
      timeZone,
      genre,
      currentWordCount,
      targetWordCount,
      wordCountStatus,
      publishingFormats,
      publishingPlatforms,
      bookCoverStatus,
      bookStages,
      servicesSelected,
      dealValue,
      dealValueStatus,
      depositRequirement,
      paymentType,
      paymentPlanTbd,
      paymentPlanTenure,
      paymentPlanMilestones,
      purchaseIntent,
      expectedPurchaseDate,
      expectedPurchaseNote,
      isAuthor,
      clientRole,
      authorNameActual,
      contactRelationDetail,
      secondaryContactName,
      secondaryContactRelation,
      businessName,
      contactDesignation,
      decisionMakerRole,
      pipelineStage = "Hot Assigned",
      keyHurdleNote,
      followupSlaDeadline,
      routingDestination = "myself",
      books = [],
    } = body;

    // Resolve closer persona for visitor's brand
    const cleanSelfPersona =
      sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment"
        ? sessionUser.westernPersonaName
        : sessionUser.realFullName;
    let closerPersona = cleanSelfPersona;
    if (visitor.brandId) {
      const brandPersona = await prisma.brandPersona.findUnique({
        where: {
          userId_brandId: {
            userId: sessionUser.id,
            brandId: visitor.brandId,
          },
        },
      });
      if (brandPersona?.pseudonymName && brandPersona.pseudonymName !== "Pending Assignment") {
        closerPersona = brandPersona.pseudonymName;
      }
    }

    // Determine book projects to create
    let booksData: any[] = [];
    if (Array.isArray(books) && books.length > 0) {
      booksData = books
        .filter(b => b && (b.title?.trim() || b.genre?.trim() || b.targetWordCount > 0 || b.estimatedWordCount > 0))
        .map(b => ({
          title: b.title?.trim() || `Project: ${b.genre || genre || "Untitled"}`,
          genre: b.genre || genre || "General Fiction",
          currentStage: b.currentStage || "Drafting",
          estimatedWordCount: Number(b.estimatedWordCount || b.targetWordCount || targetWordCount || 0),
          targetWordCount: Number(b.targetWordCount || targetWordCount || 0),
          publishingGoal: b.publishingGoal?.trim() || "",
          publishingFormats: b.publishingFormats ? JSON.stringify(b.publishingFormats) : (publishingFormats ? JSON.stringify(publishingFormats) : null),
          bookCoverStatus: b.bookCoverStatus || bookCoverStatus || null,
        }));
    } else if (visitor.manuscriptJson) {
      let manuscriptObj: any = {};
      try {
        manuscriptObj = JSON.parse(visitor.manuscriptJson);
      } catch {}
      if (manuscriptObj && (manuscriptObj.genre || manuscriptObj.estimatedWordCount || manuscriptObj.title)) {
        booksData = [
          {
            title: manuscriptObj.title || `Project: ${genre || manuscriptObj.genre || "Untitled Work"}`,
            genre: genre || manuscriptObj.genre || "General Fiction",
            currentStage: manuscriptObj.currentStage || "Drafting",
            estimatedWordCount: Number(currentWordCount || manuscriptObj.estimatedWordCount || 0),
            targetWordCount: Number(targetWordCount || manuscriptObj.estimatedWordCount || 0),
            publishingGoal: manuscriptObj.publishingGoal || "",
            publishingFormats: JSON.stringify(publishingFormats || []),
            bookCoverStatus: bookCoverStatus || null,
          },
        ];
      }
    }

    // Compile existing chat messages into full transcript
    const existingMessages = await prisma.chatMessage.findMany({
      where: { visitorId: visitor.id, isWhisper: false },
      orderBy: { createdAt: "asc" },
    }).catch(() => []);

    const initialTranscript = existingMessages.map(m => {
      const t = (m.createdAt instanceof Date ? m.createdAt : new Date(m.createdAt)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return `[${t}] ${m.senderName}: ${m.content}`;
    }).join("\n");

    // Create official Lead record
    const newLead = await prisma.lead.create({
      data: {
        visitorId: visitor.id,
        authorName: fullName?.trim() || visitor.authorName,
        isAuthor: isAuthor !== undefined ? Boolean(isAuthor) : true,
        clientRole: clientRole?.trim() || null,
        authorNameActual: authorNameActual?.trim() || null,
        contactRelationDetail: contactRelationDetail?.trim() || null,
        secondaryContactName: secondaryContactName?.trim() || null,
        secondaryContactRelation: secondaryContactRelation?.trim() || null,
        businessName: businessName?.trim() || null,
        contactDesignation: contactDesignation?.trim() || null,
        decisionMakerRole: decisionMakerRole?.trim() || null,
        phoneNumber: phoneNumber?.trim() || visitor.phone || "",
        emailAddress: emailAddress?.trim() || visitor.email || "",
        locationCity: locationCity?.trim() || visitor.locationCity,
        locationState: locationState?.trim() || visitor.locationStateOrCountry,
        locationCountry: locationCountry?.trim() || null,
        timeZone: timeZone?.trim() || visitor.localTimeZone,
        brandId: visitor.brandId,
        brandName: visitor.brandName,
        closerId: routingDestination === "myself" ? sessionUser.id : null,
        closerPersona: routingDestination === "myself" ? closerPersona : "Unassigned Cold Pool",
        genre: genre?.trim() || "General Publishing",
        currentWordCount: Number(currentWordCount || 0),
        wordCount: Number(targetWordCount || currentWordCount || 0),
        wordCountStatus: wordCountStatus || "known",
        publishingFormats: Array.isArray(publishingFormats) ? JSON.stringify(publishingFormats) : (publishingFormats || null),
        publishingPlatforms: Array.isArray(publishingPlatforms) ? JSON.stringify(publishingPlatforms) : (publishingPlatforms || null),
        bookStagesJson: bookStages ? (typeof bookStages === "string" ? bookStages : JSON.stringify(bookStages)) : null,
        servicesSelected: Array.isArray(servicesSelected) ? JSON.stringify(servicesSelected) : (servicesSelected || null),
        dealValue: Number(dealValue || 0),
        dealValueStatus: dealValueStatus || "fixed",
        depositRequirement: Number(depositRequirement || 0),
        paymentType: paymentType || "full",
        paymentPlanTbd: Boolean(paymentPlanTbd),
        paymentPlanTenure: paymentPlanTenure?.trim() || null,
        paymentPlanMilestones: paymentPlanMilestones?.trim() || null,
        purchaseIntent: purchaseIntent?.trim() || null,
        expectedPurchaseDate: expectedPurchaseDate ? new Date(expectedPurchaseDate) : null,
        expectedPurchaseNote: expectedPurchaseNote?.trim() || null,
        leadSource: visitor.referralSource || "Inbound Live Chat",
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
          pagePathHistory: visitor.pagePathJson ? (() => { try { return JSON.parse(visitor.pagePathJson); } catch { return []; } })() : [],
        }),
        routingDestination,
        pipelineStage,
        keyHurdleNote: keyHurdleNote?.trim() || null,
        followupSlaDeadline: followupSlaDeadline ? new Date(followupSlaDeadline) : new Date(Date.now() + 48 * 3600 * 1000),
        chatHistory: initialTranscript || undefined,
        books: {
          create: booksData,
        },
      },
      include: {
        books: true,
      },
    });

    // Keep chat active, link official lead ID, and assign to closer if routingDestination is myself
    await prisma.liveVisitor.update({
      where: { id: visitor.id },
      data: {
        leadId: newLead.id,
        assignedRepId: routingDestination === "myself" ? sessionUser.id : (visitor.assignedRepId || null),
        assignedRepName: routingDestination === "myself" ? closerPersona : (visitor.assignedRepName || null),
        status: visitor.status === "closed" ? "active_chat" : visitor.status,
        lastActive: new Date(),
      },
    });

    // Add system message to chat thread
    const conversionNotice = `[Lead Created]: Converted to CRM Pipeline Deal (${newLead.pipelineStage}) for ${newLead.brandName}. Assigned closer: ${newLead.closerPersona}.`;
    const sysMsg = await prisma.chatMessage.create({
      data: {
        visitorId: visitor.id,
        userId: sessionUser.id,
        senderType: "system",
        senderName: "Floor System",
        content: conversionNotice,
      },
    });

    // Append conversion line to lead transcript
    const convTime = sysMsg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const convLine = `[${convTime}] Floor System: ${conversionNotice}`;
    await prisma.lead.update({
      where: { id: newLead.id },
      data: {
        chatHistory: initialTranscript ? `${initialTranscript}\n${convLine}` : convLine,
        updatedAt: new Date(),
      },
    }).catch(() => {});

    // Sync any prior chat summaries and summarize unsummarized website chat dialogue immediately into LeadInteraction
    await syncChatSummariesToLeadInteractionsForLead(newLead).catch(() => {});
    const summaryRes = await summarizeAndSaveVisitorChat({
      visitorId: visitor.id,
      reason: "converted",
      disposition: "Converted to Lead",
      repName: closerPersona,
    }).catch(() => null);

    // Fallback initial chat interaction only when no AI chat summary was created yet (e.g. 0-1 messages)
    if (!summaryRes?.created) {
      const existingChatInter = await prisma.leadInteraction
        .findFirst({
          where: { leadId: newLead.id, type: "website_chat" },
          select: { id: true },
        })
        .catch(() => null);
      if (!existingChatInter) {
        await prisma.leadInteraction
          .create({
            data: {
              leadId: newLead.id,
              type: "website_chat",
              direction: "inbound",
              channel: "Website Chat",
              summary: "Lead came on website chat",
              details: `Started live chat on ${newLead.brandName}${visitor.currentUrl ? ` (${visitor.currentUrl})` : ""}`,
              outcome: "Converted to Lead",
              brandId: newLead.brandId,
              brandName: newLead.brandName,
              repRealName: routingDestination === "myself" ? sessionUser.realFullName : null,
              pseudonym: routingDestination === "myself" ? closerPersona : null,
              actorName: newLead.authorName,
              occurredAt: visitor.createdAt || new Date(),
            },
          })
          .catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      message: "Visitor converted to official pipeline lead successfully",
      lead: newLead,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/convert-to-lead/route.ts", "Failed to convert lead");
  }
}
