import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, canAccessLead, getAllowedBrandIds } from "@/lib/accessControl";
import { syncAllPendingEmailInteractions } from "@/lib/interactionLogger";
import { apiErrorResponse } from "@/lib/apiError";

const DEFAULT_SEEDED_THREADS = [
  {
    authorName: "Robert Gallagher",
    authorEmail: "robert.gallagher@innovatecorp.com",
    authorPhone: "+1 (512) 555-0182",
    brandName: "Apex Ghostwriting",
    genre: "Memoir / Tech Leadership",
    wordCount: 65000,
    dealValue: 3500,
    depositAmount: 1750,
    subject: "Re: Scope & Voice Matching Proposal for 'The Silicon Horizon'",
    snippet: "I shared the outline with my spouse and we really like the 12-chapter arc. Can you clarify how the 50% milestone invoice is processed?",
    folder: "inbox",
    unread: true,
    closerPersona: "Daniel Craig",
    messages: [
      {
        senderType: "closer",
        senderName: "Daniel Craig",
        senderEmail: "daniel@apexpublishers.com",
        recipientName: "Robert Gallagher",
        recipientEmail: "robert.gallagher@innovatecorp.com",
        subject: "Scope & Voice Matching Proposal for 'The Silicon Horizon'",
        bodyHtml: "<p>Hi Robert,</p><p>It was a pleasure speaking with you earlier regarding <strong>'The Silicon Horizon.'</strong> As discussed, our senior ghostwriters specialize in executive leadership memoirs and will conduct recorded 1-on-1 voice interviews to capture your authentic voice.</p><p>Attached is the customized scope breakdown outlining our <strong>65,000-word delivery timeline</strong>, developmental line editing, and Amazon KDP hardcover distribution.</p><p>Looking forward to your thoughts!</p>",
        status: "opened",
        openCount: 4,
        attachmentsJson: JSON.stringify([
          { name: "Executive-Ghostwriting-Sample-Chapters.pdf", size: "2.8 MB", isOfficial: true },
          { name: "Amazon-KDP-Hardcover-Distribution-Roadmap.pdf", size: "1.4 MB", isOfficial: true },
        ]),
        sentAt: new Date(Date.now() - 24 * 3600 * 1000),
      },
      {
        senderType: "author",
        senderName: "Robert Gallagher",
        senderEmail: "robert.gallagher@innovatecorp.com",
        recipientName: "Daniel Craig",
        recipientEmail: "daniel@apexpublishers.com",
        subject: "Re: Scope & Voice Matching Proposal for 'The Silicon Horizon'",
        bodyHtml: "<p>Hi Daniel,</p><p>Thank you for following up so promptly! I shared the outline with my spouse and we really like the 12-chapter arc. Can you clarify how the 50% milestone invoice is processed? If we pay via card today, when do we schedule the first interview session with the head writer?</p><p>Best,<br/>Robert Gallagher</p>",
        status: "delivered",
        sentAt: new Date(Date.now() - 2 * 3600 * 1000),
      },
    ],
  },
  {
    authorName: "Eleanor Jenkins",
    authorEmail: "e.jenkins.author@gmail.com",
    authorPhone: "+1 (302) 555-0149",
    brandName: "Royal Ghostwriters",
    genre: "Historical Fiction",
    wordCount: 80000,
    dealValue: 4200,
    depositAmount: 2100,
    subject: "Re: Royal Ghostwriters — Historical Fiction NDA & Scope Confirmation",
    snippet: "The mutual NDA is reviewed and countersigned. I look forward to our phone consultation this afternoon at 2:30 PM.",
    folder: "sent",
    unread: false,
    closerPersona: "David Miller",
    messages: [
      {
        senderType: "closer",
        senderName: "David Miller",
        senderEmail: "david@royalghostwriters.com",
        recipientName: "Eleanor Jenkins",
        recipientEmail: "e.jenkins.author@gmail.com",
        subject: "Royal Ghostwriters — Historical Fiction NDA & Scope Confirmation",
        bodyHtml: "<p>Dear Eleanor,</p><p>Attached is our countersigned Delaware Mutual Non-Disclosure Agreement for 'Whispers of the Crown.' We guarantee 100% copyright ownership and retail royalty retention.</p><p>Warmly,<br/>David Miller</p>",
        status: "delivered",
        openCount: 2,
        attachmentsJson: JSON.stringify([
          { name: "Mutual-NDA-Delaware-Governing.pdf", size: "640 KB", isOfficial: true },
        ]),
        sentAt: new Date(Date.now() - 5 * 3600 * 1000),
      },
    ],
  },
  {
    authorName: "Marcus Vance",
    authorEmail: "mvance@vancestrategies.com",
    authorPhone: "+1 (415) 555-0193",
    brandName: "Starlight Literary Agency",
    genre: "Business / Finance",
    wordCount: 55000,
    dealValue: 3800,
    depositAmount: 1900,
    subject: "Publishing Agreement & Initiation Invoice: 'Algorithmic Capital'",
    snippet: "Official invoice generated with 50% milestone terms for Chapter 1 commencement.",
    folder: "sent",
    unread: false,
    closerPersona: "Ali Khan",
    messages: [
      {
        senderType: "closer",
        senderName: "Ali Khan",
        senderEmail: "ali@starlightliterary.com",
        recipientName: "Marcus Vance",
        recipientEmail: "mvance@vancestrategies.com",
        subject: "Publishing Agreement & Initiation Invoice: 'Algorithmic Capital'",
        bodyHtml: "<p>Dear Marcus,</p><p>Thank you for partnering with Starlight Literary! Attached is your official 50% initiation invoice ($1,900) to secure your lead business editor.</p><p>Best regards,<br/>Ali Khan</p>",
        status: "delivered",
        attachmentsJson: JSON.stringify([
          { name: "Official-50-Percent-Deposit-Invoice.pdf", size: "420 KB", isOfficial: true },
        ]),
        sentAt: new Date(Date.now() - 18 * 3600 * 1000),
      },
    ],
  },
];

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const countsOnly = searchParams.get("countsOnly") === "1";
    const folder = searchParams.get("folder") || "inbox";
    const brand = searchParams.get("brand") || "all";
    const query = searchParams.get("q") || "";

    if (!countsOnly) {
      await syncAllPendingEmailInteractions();
    }

    // Role-based brand & lead visibility scope (Owner sees all; Sales Lead sees assigned brands; Reps see their own leads + unlinked brand threads)
    let accessScope: any = undefined;
    if (sessionUser.role !== "owner") {
      const allowedBrandIds = (await getAllowedBrandIds(sessionUser)) || [];
      const [personas, repLeads] = await Promise.all([
        prisma.brandPersona.findMany({
          where: { userId: sessionUser.id },
          include: { brand: { select: { id: true, name: true } } },
        }),
        prisma.lead.findMany({
          where:
            sessionUser.role === "sales_lead"
              ? { brandId: { in: allowedBrandIds } }
              : {
                  OR: [
                    { closerId: sessionUser.id },
                    { closerId: null, pipelineStage: "Cold Lead Pool", brandId: { in: allowedBrandIds } },
                  ],
                },
          select: { id: true },
        }),
      ]);

      const brandIds = Array.from(new Set([...allowedBrandIds, ...personas.map((p) => p.brandId)]));
      const brands = brandIds.length
        ? await prisma.brand.findMany({
            where: { id: { in: brandIds } },
            select: { name: true },
          })
        : [];
      const brandNames = Array.from(
        new Set([
          ...brands.map((b) => b.name),
          ...(sessionUser.assignedBrandName ? [sessionUser.assignedBrandName] : []),
        ])
      );
      const repLeadIds = repLeads.map((l) => l.id);

      const brandMatchConditions: any[] = [];
      if (brandIds.length > 0) brandMatchConditions.push({ brandId: { in: brandIds } });
      if (brandNames.length > 0) brandMatchConditions.push({ brandName: { in: brandNames } });
      if (repLeadIds.length > 0) brandMatchConditions.push({ leadId: { in: repLeadIds } });

      if (brandMatchConditions.length === 0) {
        accessScope = { id: "__none__" };
      } else if (sessionUser.role === "sales_lead") {
        accessScope = { OR: brandMatchConditions };
      } else {
        const repNames = Array.from(
          new Set(
            [
              sessionUser.realFullName,
              sessionUser.westernPersonaName !== "Pending Assignment"
                ? sessionUser.westernPersonaName
                : null,
              ...personas.map((p) => p.pseudonymName),
            ]
              .map((s) => (s || "").trim())
              .filter(Boolean)
          )
        );
        const repEmails = Array.from(
          new Set(
            [sessionUser.brandEmail, ...personas.map((p) => p.brandEmail)]
              .map((s) => (s || "").trim().toLowerCase())
              .filter(Boolean)
          )
        );
        const unlinkedOwnMatchers: any[] = [];
        if (repNames.length > 0) {
          unlinkedOwnMatchers.push({ closerPersona: { in: repNames } });
        }
        if (repEmails.length > 0) {
          unlinkedOwnMatchers.push({
            messages: { some: { senderType: "closer", senderEmail: { in: repEmails } } },
          });
        }

        accessScope = {
          AND: [
            { OR: brandMatchConditions },
            {
              OR: [
                ...(repLeadIds.length > 0 ? [{ leadId: { in: repLeadIds } }] : []),
                ...(unlinkedOwnMatchers.length > 0
                  ? [{ leadId: null, OR: unlinkedOwnMatchers }]
                  : []),
              ],
            },
          ],
        };
      }
    }

    // Build filter
    const andClauses: any[] = [];
    if (accessScope) andClauses.push(accessScope);
    if (folder) andClauses.push({ folder });
    if (brand && brand !== "all") andClauses.push({ brandName: brand });
    const filter = searchParams.get("filter");
    if (filter === "unread") andClauses.push({ unread: true });
    if (filter === "flagged") andClauses.push({ isFlagged: true });

    if (query) {
      andClauses.push({
        OR: [
          { authorName: { contains: query } },
          { authorEmail: { contains: query } },
          { subject: { contains: query } },
          { snippet: { contains: query } },
          { messages: { some: { bodyHtml: { contains: query } } } },
          { messages: { some: { subject: { contains: query } } } },
        ],
      });
    }

    const where = andClauses.length > 0 ? { AND: andClauses } : {};

    const threads = countsOnly
      ? []
      : await prisma.emailThread.findMany({
          where,
          include: {
            messages: {
              orderBy: { sentAt: "asc" },
            },
          },
          orderBy: { lastMessageAt: "desc" },
          take: 150,
        });

    const scopeWhere = accessScope ? accessScope : {};

    // Counts for folders within the user's scope
    const [inboxCount, sentCount, draftsCount, scheduledCount, archiveCount, junkCount, trashCount, unreadInboxCount] = await Promise.all([
      prisma.emailThread.count({ where: { AND: [scopeWhere, { folder: "inbox" }] } }),
      prisma.emailThread.count({ where: { AND: [scopeWhere, { folder: "sent" }] } }),
      prisma.emailThread.count({ where: { AND: [scopeWhere, { folder: "drafts" }] } }),
      prisma.emailThread.count({ where: { AND: [scopeWhere, { folder: "scheduled" }] } }),
      prisma.emailThread.count({ where: { AND: [scopeWhere, { folder: "archive" }] } }),
      prisma.emailThread.count({ where: { AND: [scopeWhere, { folder: "junk" }] } }),
      prisma.emailThread.count({ where: { AND: [scopeWhere, { folder: "trash" }] } }),
      prisma.emailThread.count({ where: { AND: [scopeWhere, { folder: "inbox", unread: true }] } }),
    ]);

    return NextResponse.json({
      success: true,
      threads,
      folderCounts: {
        inbox: inboxCount,
        sent: sentCount,
        drafts: draftsCount,
        scheduled: scheduledCount,
        archive: archiveCount,
        junk: junkCount,
        trash: trashCount,
        unreadInbox: unreadInboxCount,
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API emails/threads/route.ts", "Failed to load email threads");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const {
      authorName,
      authorEmail,
      authorPhone,
      brandName,
      brandId,
      closerPersona,
      subject,
      snippet,
      folder,
      dealValue,
      depositAmount,
      genre,
      wordCount,
      leadId,
    } = body;

    if (!authorEmail || !subject) {
      return NextResponse.json({ success: false, error: "authorEmail and subject are required" }, { status: 400 });
    }

    let resolvedBrandId = brandId || sessionUser.assignedBrandId || null;
    if (!resolvedBrandId && brandName) {
      const matched = await prisma.brand.findFirst({ where: { name: brandName }, select: { id: true } }).catch(() => null);
      if (matched) resolvedBrandId = matched.id;
    }

    if (!(await canAccessBrand(sessionUser, resolvedBrandId))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    if (leadId) {
      const targetLead = await prisma.lead.findUnique({
        where: { id: String(leadId) },
        select: { id: true, brandId: true, closerId: true, pipelineStage: true },
      });
      if (!targetLead) {
        return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
      }
      if (!(await canAccessLead(sessionUser, targetLead))) {
        return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
      }
    }

    const thread = await prisma.emailThread.create({
      data: {
        authorName: authorName || authorEmail.split("@")[0],
        authorEmail,
        authorPhone: authorPhone || null,
        brandName: brandName || sessionUser.assignedBrandName || "Publishing Desk",
        brandId: resolvedBrandId,
        closerPersona: closerPersona || sessionUser.westernPersonaName || sessionUser.realFullName || "Sales Specialist",
        subject,
        snippet: snippet || "",
        folder: folder || "drafts",
        dealValue: Number(dealValue) || 0,
        depositAmount: Number(depositAmount) || 0,
        genre: genre || "Non-Fiction",
        wordCount: Number(wordCount) || 0,
        leadId: leadId || null,
        unread: false,
      },
    });

    return NextResponse.json({ success: true, thread });
  } catch (error) {
    return apiErrorResponse(error, "API emails/threads/route.ts", "Failed to create email thread");
  }
}
