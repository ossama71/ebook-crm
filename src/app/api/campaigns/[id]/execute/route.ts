import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, canAccessLead, getAllowedBrandIds } from "@/lib/accessControl";
import { sendEmail, getActiveEmailSettings } from "@/lib/email";
import { readUploadedObject } from "@/lib/objectStorage";
import { wsHub } from "@/lib/realtime/wsHub";
import { resolveSessionActorLabel } from "@/lib/repIdentity";
import { apiErrorResponse } from "@/lib/apiError";
import {
  resolveStructuredAttribution,
  recordLeadInteraction,
  recordLeadLifecycleEvent,
} from "@/lib/interactionLogger";
import {
  summarizeManualTranscript,
  syncInteractionToChatSummary,
} from "@/lib/chatSummarizer";
import {
  personalizeCampaignEmailForLead,
  generateAiPersonalizedEmailForLead,
} from "@/lib/emailAi";
import { summarizeEmailForInteraction } from "@/lib/emailSummarizer";
import { evaluateLeadTimeWindow } from "@/utils/timezoneWindow";
import { renderCampaignTextTokens } from "@/utils/campaignSegmentation";
import { signTrackingParams } from "@/lib/trackingSignature";

/** Resolve simple spintax blocks like {Hi|Hello|Hey} deterministically per index */
function resolveSpintax(text: string, seed = 0): string {
  return text.replace(/\{([^{}|]+\|[^{}]+)\}/g, (_match, group) => {
    const parts = String(group).split("|");
    return parts[seed % parts.length] || parts[0];
  });
}

function renderMergeTags(
  template: string,
  lead: any,
  closerPersona: string,
  closerDid?: string | null,
  ctaLink?: string | null,
  seed = 0,
  brandName?: string | null
): string {
  if (!template) return "";
  const replaced = renderCampaignTextTokens(template, lead, closerPersona, {
    brandName,
    closerDid,
    ctaLink,
  });
  return resolveSpintax(replaced, seed);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function resolveCampaignAttachments(
  rawAttachments: any,
  tenantId?: string | null
): Promise<{
  smtpAttachments: Array<{ filename: string; content?: string | Buffer; contentType?: string }>;
  dbAttachmentsMeta: Array<{ name: string; size: string; type?: string; fileUrl?: string; isOfficial: boolean }>;
}> {
  const list = Array.isArray(rawAttachments) ? rawAttachments : [];
  const smtpAttachments: Array<{ filename: string; content?: string | Buffer; contentType?: string }> = [];
  for (const a of list) {
    if (!a) continue;
    const filename = a.name || a.filename || "attachment";
    if (typeof a.dataUrl === "string" && a.dataUrl.includes("base64,")) {
      const [meta, b64] = a.dataUrl.split("base64,");
      const mime = meta.match(/data:([^;]+)/)?.[1] || a.type || undefined;
      smtpAttachments.push({ filename, content: Buffer.from(b64, "base64"), contentType: mime });
    } else if (typeof a.fileUrl === "string" && a.fileUrl.includes("/uploads/")) {
      try {
        const cleanPath = a.fileUrl.split("?")[0];
        const safeFile = cleanPath.split("/").pop() || "";
        if (safeFile) {
          const diskBuf = await readUploadedObject({ tenantId, fileName: safeFile });
          smtpAttachments.push({ filename, content: diskBuf, contentType: a.type || undefined });
        }
      } catch {}
    } else if (a.content) {
      smtpAttachments.push({ filename, content: a.content, contentType: a.type || undefined });
    }
  }
  const dbAttachmentsMeta = list.map((a) => ({
    name: a.name || a.filename || "attachment",
    size: a.size || "File",
    type: a.type,
    fileUrl: a.fileUrl || undefined,
    isOfficial: Boolean(a.isOfficial),
  }));
  return { smtpAttachments, dbAttachmentsMeta };
}

function buildEmailHtml(params: {
  bodyText: string;
  brandName: string;
  closerPersona: string;
  openPixelUrl?: string;
  unsubscribeUrl?: string;
}): string {
  const isRichHtml = /<[a-z][\s\S]*>/i.test(params.bodyText);
  const formattedBody = isRichHtml
    ? params.bodyText
    : escapeHtml(params.bodyText).replace(/\n/g, "<br/>");

  const footer = params.unsubscribeUrl
    ? `<div style="margin-top:24px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">Sent on behalf of ${escapeHtml(params.brandName)}. <a href="${escapeHtml(params.unsubscribeUrl)}" style="color:#475569;text-decoration:underline;">Unsubscribe from campaign updates</a></div>`
    : "";

  const pixel = params.openPixelUrl
    ? `<img src="${escapeHtml(params.openPixelUrl)}" width="1" height="1" alt="" style="display:none;" />`
    : "";

  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.65;color:#0f172a;">
    ${formattedBody}
    ${footer}
    ${pixel}
  </div>`;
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
    const campaign = await prisma.outreachCampaign.findUnique({
      where: { id },
      include: { category: true },
    });

    if (!campaign) {
      return NextResponse.json({ success: false, error: "Campaign not found" }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const {
      action,
      leadIds: requestedLeadIds,
      callOutcome,
      callNotes,
      callDurationSec,
      sentiment,
      objectionCategory,
      campaignSegment,
      promoteToFollowups,
      callbackAt,
      callbackTimeOptional,
      stepNumber = 1,
      sendTestTo,
      manualLogId,
      manualOutcome,
      manualNotes,
      manualSentiment,
      manualObjection,
      manualPromoteToFollowups,
      rawTranscript,
      ignoreTimeWindow,
      approachingBrandId,
      approachingBrandName,
      useAiPerLeadPersonalization,
      aiCampaignPurpose,
      approvedDrafts,
      testSubject,
      testBodyHtml,
    } = body;

    if (campaign.channel === "email" && sessionUser.role === "marketer") {
      return NextResponse.json(
        { success: false, error: "Marketing accounts cannot execute or send Email campaigns." },
        { status: 403 }
      );
    }

    const config = campaign.configJson ? JSON.parse(campaign.configJson) : {};
    const requestedBrandId: string | null =
      approachingBrandId !== undefined ? approachingBrandId || null : campaign.brandId || null;

    if (!(await canAccessBrand(sessionUser, campaign.brandId, campaign.createdById === sessionUser.id))) {
      return NextResponse.json({ success: false, error: "Forbidden: Campaign brand access denied" }, { status: 403 });
    }
    if (requestedBrandId && !(await canAccessBrand(sessionUser, requestedBrandId))) {
      return NextResponse.json({ success: false, error: "Forbidden: Approaching brand access denied" }, { status: 403 });
    }

    const requestedBrandRecord = requestedBrandId
      ? await prisma.brand
          .findUnique({ where: { id: requestedBrandId }, select: { id: true, name: true } })
          .catch(() => null)
      : null;
    const resolvedCampaignBrandName: string | null =
      approachingBrandName?.trim() || requestedBrandRecord?.name || null;

    // Manual outcome recording (used when PC dialer / external SMS receives a reply later)
    if (action === "log_manual_outcome" && manualLogId && manualOutcome) {
      const existingLog = await prisma.campaignExecutionLog.findUnique({
        where: { id: manualLogId },
      });
      if (!existingLog || existingLog.campaignId !== campaign.id) {
        return NextResponse.json({ success: false, error: "Execution log not found" }, { status: 404 });
      }
      const targetLead = await prisma.lead.findUnique({ where: { id: existingLog.leadId } });
      if (!targetLead || !(await canAccessLead(sessionUser, targetLead))) {
        return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
      }
      const isOptOut = /stop|opt.?out|unsubscribe|dnc/i.test(manualOutcome);
      const isPositive = /reply|positive|booked|interested|call me|accepted|proposal|ready to buy|deposit/i.test(manualOutcome);
      const wasAlreadyPositive = existingLog.status === "replied";

      await prisma.campaignExecutionLog.update({
        where: { id: existingLog.id },
        data: {
          outcome: manualOutcome,
          status: isOptOut ? "unsubscribed" : isPositive ? "replied" : existingLog.status,
        },
      });

      const lead = targetLead;
      if (lead) {
        const attr = await resolveStructuredAttribution({
          sessionUser,
          brandId: requestedBrandId || lead.brandId || null,
          brandName: resolvedCampaignBrandName || lead.brandName || null,
          explicitPersona: lead.closerPersona,
        });

        if (isOptOut) {
          await prisma.lead.update({
            where: { id: lead.id },
            data: campaign.channel === "email" ? { emailOptOut: true } : { smsOptOut: true },
          });
        }
        if (manualPromoteToFollowups && sessionUser.role !== "marketer") {
          await prisma.lead.update({
            where: { id: lead.id },
            data: {
              pipelineStage: "Hot Assigned",
              campaignCategoryId: null,
              routingDestination: "myself",
              ...(!lead.closerId
                ? { closerId: sessionUser.id, closerPersona: attr.pseudonym || sessionUser.realFullName }
                : {}),
            },
          });
          await recordLeadLifecycleEvent({
            leadId: lead.id,
            eventType: "stage_changed",
            channel: "Campaigns",
            title: `Moved to Follow-ups from ${campaign.name}`,
            details: `Promoted after outcome: ${manualOutcome}`,
            outcome: "Hot Assigned",
            brandName: lead.brandName || attr.brandName,
            repRealName: attr.repRealName,
            pseudonym: attr.pseudonym,
            actorName: attr.actorName,
            occurredAt: new Date(),
            skipBroadcast: true,
          });
        }
        const cleanRawTranscript = typeof rawTranscript === "string" ? rawTranscript.trim() : "";
        const cleanManualNotes = typeof manualNotes === "string" ? manualNotes.trim() : "";
        const smsContentToSummarize =
          cleanRawTranscript || (cleanManualNotes.length >= 25 ? cleanManualNotes : "");
        let aiSmsSummary: Awaited<ReturnType<typeof summarizeManualTranscript>> | null = null;
        if (smsContentToSummarize) {
          aiSmsSummary = await summarizeManualTranscript({
            channel: campaign.channel === "email" ? "Email" : "Text / SMS",
            brandName: attr.brandName || lead.brandName,
            authorName: lead.authorName,
            repName: attr.actorName,
            direction: "inbound",
            outcome: manualOutcome,
            notes: cleanRawTranscript && cleanManualNotes ? cleanManualNotes : null,
            rawTranscript: smsContentToSummarize,
          });
        }
        const aiSmsDetails = [
          aiSmsSummary?.points?.length ? aiSmsSummary.points.map((p) => `• ${p}`).join("\n") : null,
          cleanManualNotes && (!aiSmsSummary?.points?.length || cleanManualNotes !== smsContentToSummarize)
            ? cleanManualNotes
            : null,
        ]
          .filter(Boolean)
          .join("\n\n");

        const smsSummaryHeadline = aiSmsSummary?.title
          ? `[Campaign: ${campaign.name}] ${aiSmsSummary.title}`
          : `[Campaign: ${campaign.name}] Outcome Logged: ${manualOutcome}`;

        const smsInteraction = await recordLeadInteraction({
          leadId: lead.id,
          type: campaign.channel === "email" ? "email_received" : "sms_inbound",
          direction: "inbound",
          channel: campaign.channel === "email" ? "Email" : "Text / SMS",
          summary: smsSummaryHeadline,
          details: aiSmsDetails || null,
          outcome: manualOutcome,
          sentiment:
            manualSentiment?.trim() ||
            (isPositive
              ? "Warm — Interested & Engaged"
              : isOptOut
              ? "Cold / Uninterested / Price Blocked"
              : "Neutral — Exploring / Undecided"),
          objectionCategory: manualObjection?.trim() || null,
          campaignSegment: campaign.category?.name || "Unassigned",
          campaignName: campaign.name,
          brandId: attr.brandId,
          brandName: attr.brandName || lead.brandName,
          repRealName: attr.repRealName,
          pseudonym: attr.pseudonym,
          actorName: attr.actorName,
          rawTranscript: smsContentToSummarize || null,
          aiSummaryPointsJson: aiSmsSummary?.points?.length
            ? JSON.stringify(aiSmsSummary.points)
            : null,
          occurredAt: new Date(),
        });

        if (aiSmsSummary?.points?.length) {
          await syncInteractionToChatSummary({
            lead,
            interaction: {
              id: smsInteraction.id,
              channel: campaign.channel === "email" ? "Email" : "Text / SMS",
              direction: "inbound",
              summary: smsSummaryHeadline,
              outcome: manualOutcome,
              brandId: attr.brandId,
              brandName: attr.brandName || lead.brandName,
              repRealName: attr.repRealName,
              pseudonym: attr.pseudonym,
              occurredAt: smsInteraction.occurredAt,
              rawTranscript: smsContentToSummarize,
            },
            title: aiSmsSummary.title,
            points: aiSmsSummary.points,
            aiModel: aiSmsSummary.aiModel,
          }).catch(() => {});
        }
      }

      if (isPositive && !wasAlreadyPositive) {
        await prisma.outreachCampaign.update({
          where: { id: campaign.id },
          data: { repliedOrPositiveCount: { increment: 1 } },
        });
      }

      return NextResponse.json({ success: true, updatedLogId: existingLog.id });
    }

    // Send a single preview/test email without logging against real leads
    if (action === "send_test_email" && sendTestTo) {
      if (campaign.channel !== "email") {
        return NextResponse.json(
          { success: false, error: "Test emails can only be sent from Email channel campaigns." },
          { status: 400 }
        );
      }
      const allowedTestBrands = await getAllowedBrandIds(sessionUser);
      const sampleLeadWhere: any = {
        pipelineStage: { in: ["Campaigns", "Newly Claimed"] },
        campaignCategoryId: campaign.categoryId ?? null,
      };
      if (allowedTestBrands !== null) {
        if (sessionUser.role === "sales_lead") {
          sampleLeadWhere.OR = [{ brandId: { in: allowedTestBrands } }, { brandId: null }];
        } else if (sessionUser.role === "marketer") {
          sampleLeadWhere.AND = [
            { OR: [{ brandId: { in: allowedTestBrands } }, { brandId: null }] },
            { OR: [{ closerId: sessionUser.id }, { closerId: null }] },
          ];
        } else {
          sampleLeadWhere.closerId = sessionUser.id;
          sampleLeadWhere.brandId = { in: allowedTestBrands };
        }
      }
      const sampleLead =
        (await prisma.lead.findFirst({
          where: sampleLeadWhere,
          include: { books: true },
        })) || {
          authorName: "Sample Author",
          phoneNumber: "+1 (555) 123-4567",
          emailAddress: "sample.author@example.com",
          referenceNumber: "REF-1001",
          isAuthor: true,
          clientRole: "Direct Client",
          locationCity: "Austin",
          locationState: "TX",
          locationCountry: "United States",
          timeZone: "CST",
          genre: "Fiction",
          brandName: resolvedCampaignBrandName || "Sales Desk",
          dealValue: 3500,
          depositRequirement: 750,
          paymentType: "plan",
          paymentPlanTenure: "3 Months",
          paymentPlanMilestones: "50% Upfront / 50% Draft",
          purchaseIntent: "Ready to Buy",
          expectedPurchaseDate: new Date().toISOString(),
          publishingPlatforms: JSON.stringify(["Amazon KDP", "IngramSpark"]),
          servicesSelected: JSON.stringify(["Developmental Editing", "Cover Design"]),
          books: [
            {
              title: "Sample Project Title",
              genre: "Fiction",
              publishingPlatforms: JSON.stringify(["Amazon KDP"]),
            },
          ],
        };

      const testBrandId = requestedBrandId || (sampleLead as any).brandId || undefined;
      const testBrandName =
        resolvedCampaignBrandName || (sampleLead as any).brandName || "Sales Desk";

      const { settings, brandAccount, personaAccount } = await getActiveEmailSettings(
        testBrandId,
        sessionUser.id
      );
      const persona =
        personaAccount?.pseudonymName ||
        (sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment"
          ? sessionUser.westernPersonaName
          : null) ||
        sessionUser.realFullName;
      const did = personaAccount?.virtualPhoneDid || sessionUser.virtualPhoneDid || "";

      let resolvedTestSubject = testSubject
        ? String(testSubject)
        : renderMergeTags(
            config.subject || (config.emailMode === "ai_personalized" ? `Following up with ${sampleLead.authorName}` : "Campaign Test"),
            sampleLead,
            persona,
            did,
            null,
            0,
            testBrandName
          );
      let resolvedTestBody = testBodyHtml
        ? String(testBodyHtml)
        : config.emailMode === "ai_personalized" && !config.body
        ? ""
        : renderMergeTags(
            config.body || "Test preview body",
            sampleLead,
            persona,
            did,
            null,
            0,
            testBrandName
          );

      if (!testBodyHtml && config.emailMode === "ai_personalized" && "id" in sampleLead && sampleLead.id) {
        try {
          const aiSample = await generateAiPersonalizedEmailForLead({
            leadId: String(sampleLead.id),
            purpose: String(aiCampaignPurpose || config.aiPurpose || ""),
            tone: config.aiTone || "consultative",
            length: config.aiLength || "standard",
            brandName: testBrandName,
            repName: persona,
            campaignName: campaign.name,
          });
          resolvedTestSubject = aiSample.subject;
          resolvedTestBody = aiSample.bodyHtml;
        } catch {}
      }

      const subject = `[TEST] ${resolvedTestSubject}`;
      const html = buildEmailHtml({
        bodyText: resolvedTestBody || "<p>AI personalized email test preview.</p>",
        brandName: testBrandName,
        closerPersona: persona,
      });

      const { smtpAttachments: testAttachments } = await resolveCampaignAttachments(
        config.attachments,
        sessionUser.tenantId
      );
      const isOwnerActor = sessionUser.role === "owner";
      const fromEmail =
        personaAccount?.brandEmail ||
        (isOwnerActor
          ? brandAccount?.fromEmail || settings.defaultFromEmail || ""
          : "");
      if (!fromEmail || !fromEmail.includes("@")) {
        return NextResponse.json(
          {
            success: false,
            error: `No sender email is configured for ${testBrandName}. Assign an email to your account or configure a Brand Relay in Settings → Email Infrastructure.`,
          },
          { status: 400 }
        );
      }
      const dispatch = await sendEmail({
        to: String(sendTestTo).trim(),
        recipientName: "CRM Test Preview",
        subject,
        html,
        fromName: persona,
        fromEmail,
        replyTo: personaAccount?.replyToEmail || personaAccount?.brandEmail || brandAccount?.replyToEmail || fromEmail,
        brandId: testBrandId,
        brandName: testBrandName,
        senderUserId: sessionUser.id,
        appBaseUrl: (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin || "").replace(/\/+$/, ""),
        attachments: testAttachments.length > 0 ? testAttachments : undefined,
      });

      if (!dispatch.success) {
        return NextResponse.json(
          { success: false, error: dispatch.error || "SMTP send failed" },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        testSentTo: sendTestTo,
        mode: dispatch.mode,
        fromEmail: dispatch.resolvedFromEmail,
      });
    }

    if (campaign.status === "paused") {
      return NextResponse.json(
        { success: false, error: "Campaign is currently paused. Resume the campaign before executing." },
        { status: 400 }
      );
    }

    // Fetch target leads in this campaign's category (Brand selects which brand we approach FROM, not filter)
    const allowedExecBrands = await getAllowedBrandIds(sessionUser);
    const whereClause: any = {
      pipelineStage: { in: ["Campaigns", "Newly Claimed"] },
      campaignCategoryId: campaign.categoryId ?? null,
    };
    if (Array.isArray(requestedLeadIds) && requestedLeadIds.length > 0) {
      whereClause.id = { in: requestedLeadIds };
    }
    if (allowedExecBrands !== null) {
      if (sessionUser.role === "sales_lead") {
        whereClause.OR = [{ brandId: { in: allowedExecBrands } }, { brandId: null }];
      } else if (sessionUser.role === "marketer") {
        whereClause.AND = [
          { OR: [{ brandId: { in: allowedExecBrands } }, { brandId: null }] },
          { OR: [{ closerId: sessionUser.id }, { closerId: null }] },
        ];
      } else {
        whereClause.closerId = sessionUser.id;
        whereClause.brandId = { in: allowedExecBrands };
      }
    }

    const leads = await prisma.lead.findMany({
      where: whereClause,
      include: { books: true },
    });

    if (leads.length === 0) {
      return NextResponse.json(
        { success: false, error: "No eligible leads found in this category to execute campaign on." },
        { status: 400 }
      );
    }

    const userPersonas = await prisma.brandPersona.findMany({
      where: { userId: sessionUser.id },
    });
    const personaByBrand = new Map(userPersonas.map((p) => [p.brandId, p]));

    const preResolvedAttachments =
      campaign.channel === "email"
        ? await resolveCampaignAttachments(config.attachments, sessionUser.tenantId)
        : { smtpAttachments: [], dbAttachmentsMeta: [] };

    const approvedDraftMap = new Map<string, { subject: string; bodyHtml: string }>();
    if (Array.isArray(approvedDrafts)) {
      for (const d of approvedDrafts) {
        if (d && typeof d.leadId === "string" && d.subject && d.bodyHtml) {
          approvedDraftMap.set(d.leadId, {
            subject: String(d.subject),
            bodyHtml: String(d.bodyHtml),
          });
        }
      }
    }

    const existingSentLeadIds = new Set<string>();
    if (campaign.channel === "email") {
      const priorLogs = await prisma.campaignExecutionLog
        .findMany({
          where: {
            campaignId: campaign.id,
            channel: "email",
            stepNumber: Number(stepNumber) || 1,
            status: { in: ["sent", "delivered", "replied", "unsubscribed"] },
          },
          select: { leadId: true },
        })
        .catch(() => []);
      for (const pl of priorLogs) existingSentLeadIds.add(pl.leadId);
    }

    const optedOutEmailSet = new Set<string>();
    if (campaign.channel === "email") {
      const optOuts = await prisma.lead
        .findMany({
          where: { emailOptOut: true },
          select: { emailAddress: true },
        })
        .catch(() => []);
      for (const o of optOuts) {
        if (o.emailAddress) optedOutEmailSet.add(o.emailAddress.trim().toLowerCase());
      }
    }

    const results: any[] = [];
    let executedNow = 0;
    let positiveOrDelivered = 0;
    let repliedOrPositive = 0;
    let rateLimitHit = false;

    for (let idx = 0; idx < leads.length; idx++) {
      const lead = leads[idx];
      const effectiveBrandId = requestedBrandId || lead.brandId || null;
      const effectiveBrandName =
        resolvedCampaignBrandName || lead.brandName || "Publishing Desk";

      const bp = effectiveBrandId ? personaByBrand.get(effectiveBrandId) : undefined;
      const customerPersona =
        bp?.pseudonymName ||
        (sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment"
          ? sessionUser.westernPersonaName
          : null) ||
        lead.closerPersona ||
        sessionUser.realFullName;
      const closerDid = bp?.virtualPhoneDid || sessionUser.virtualPhoneDid || "+1 (302) 555-0100";
      const actorDisplayLabel = await resolveSessionActorLabel(
        sessionUser,
        effectiveBrandId,
        customerPersona
      );

      // ---------------- EMAIL CAMPAIGN (MINIMALIST) ----------------
      if (campaign.channel === "email") {
        if (rateLimitHit) {
          results.push({ leadId: lead.id, status: "skipped", reason: "Hourly rate limit reached" });
          continue;
        }
        const toEmailRaw = lead.emailAddress?.trim() || "";
        const toEmail = toEmailRaw.toLowerCase();
        if (lead.emailOptOut || (toEmail && optedOutEmailSet.has(toEmail))) {
          results.push({ leadId: lead.id, status: "skipped", reason: "Unsubscribed" });
          continue;
        }

        if (existingSentLeadIds.has(lead.id) && !approvedDraftMap.has(lead.id)) {
          results.push({ leadId: lead.id, status: "skipped", reason: "Already sent in this campaign step" });
          continue;
        }

        if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
          await prisma.campaignExecutionLog.create({
            data: {
              campaignId: campaign.id,
              leadId: lead.id,
              channel: "email",
              status: "skipped",
              stepNumber: 1,
              outcome: "Missing valid email address",
              recipientContact: lead.emailAddress || null,
              actorName: actorDisplayLabel,
            },
          });
          results.push({ leadId: lead.id, status: "skipped", reason: "Missing email" });
          continue;
        }

        let subject = "";
        let bodyRaw = "";

        const reviewedDraft = approvedDraftMap.get(lead.id);
        if (reviewedDraft) {
          subject = reviewedDraft.subject;
          bodyRaw = reviewedDraft.bodyHtml;
        } else if (config.emailMode === "ai_personalized") {
          const personalized = await generateAiPersonalizedEmailForLead({
            leadId: lead.id,
            purpose:
              (typeof aiCampaignPurpose === "string" && aiCampaignPurpose.trim()) ||
              config.aiPurpose ||
              "Warmly follow up with this author and invite them to reply.",
            tone: config.aiTone || "consultative",
            length: config.aiLength || "standard",
            brandName: effectiveBrandName,
            repName: customerPersona,
            campaignName: campaign.name,
          });
          subject = personalized.subject;
          bodyRaw = personalized.bodyHtml;
        } else {
          const rawSubj =
            config.subject || `Following up regarding {{book_title}} — {{brand_name}}`;
          const rawBody =
            config.body ||
            `Hello {{author_first_name}},\n\nChecking in on your manuscript.\n\nBest,\n{{closer_persona}}`;

          subject = renderMergeTags(
            rawSubj,
            lead,
            customerPersona,
            closerDid,
            null,
            idx,
            effectiveBrandName
          );
          bodyRaw = renderMergeTags(
            rawBody,
            lead,
            customerPersona,
            closerDid,
            null,
            idx,
            effectiveBrandName
          );

          if (useAiPerLeadPersonalization) {
            try {
              const personalized = await personalizeCampaignEmailForLead({
                leadId: lead.id,
                campaignPurpose:
                  (typeof aiCampaignPurpose === "string" && aiCampaignPurpose.trim()) ||
                  config.aiPurpose ||
                  null,
                renderedSubject: subject,
                renderedBody: bodyRaw,
                brandName: effectiveBrandName,
                repName: customerPersona,
              });
              if (personalized.subject) subject = personalized.subject;
              if (personalized.bodyHtml) bodyRaw = personalized.bodyHtml;
            } catch (aiErr) {
              console.warn(
                `[Campaign Execute] AI per-lead personalization fallback for lead ${lead.id}:`,
                aiErr
              );
            }
          }
        }

        const execLog = await prisma.campaignExecutionLog.create({
          data: {
            campaignId: campaign.id,
            leadId: lead.id,
            channel: "email",
            status: "sent",
            variant: "A",
            stepNumber: Number(stepNumber) || 1,
            outcome: "Dispatching...",
            recipientContact: toEmail,
            messagePreview: subject,
            actorName: actorDisplayLabel,
          },
        });

        const { settings, brandAccount, personaAccount } = await getActiveEmailSettings(
          effectiveBrandId || undefined,
          sessionUser.id
        );
        const isOwnerActor = sessionUser.role === "owner";
        const fromEmail =
          personaAccount?.brandEmail ||
          (isOwnerActor
            ? brandAccount?.fromEmail || settings.defaultFromEmail || ""
            : "");
        if (!fromEmail || !fromEmail.includes("@")) {
          const noSenderMsg = isOwnerActor
            ? `No sender email configured for ${effectiveBrandName}. Configure a Brand Email or Relay in Settings.`
            : `No brand email is assigned to your account for ${effectiveBrandName}. Ask your Company Owner to assign one.`;
          await prisma.campaignExecutionLog.update({
            where: { id: execLog.id },
            data: { status: "failed", outcome: noSenderMsg },
          });
          results.push({ leadId: lead.id, status: "failed", reason: noSenderMsg });
          continue;
        }

        const appBase = (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin || "").replace(/\/+$/, "");
        const activeTenantId = sessionUser.tenantId || "omni-tenant-01";
        const tenantParam = `tenant=${encodeURIComponent(activeTenantId)}`;
        const messageKey = `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        const openSig = signTrackingParams(["open", campaign.id, lead.id, execLog.id, messageKey, activeTenantId]);
        const unsubSig = signTrackingParams(["unsub", campaign.id, lead.id, activeTenantId]);
        const openPixelUrl =
          settings.enableOpenTracking !== false && appBase
            ? `${appBase}/api/campaigns/track/open?cid=${encodeURIComponent(campaign.id)}&lid=${encodeURIComponent(lead.id)}&log=${encodeURIComponent(execLog.id)}&mid=${encodeURIComponent(messageKey)}&${tenantParam}&sig=${encodeURIComponent(openSig)}`
            : undefined;
        const unsubscribeUrl =
          settings.enableUnsubscribeFooter !== false && appBase
            ? `${appBase}/api/campaigns/track/unsubscribe?cid=${encodeURIComponent(campaign.id)}&lid=${encodeURIComponent(lead.id)}&${tenantParam}&sig=${encodeURIComponent(unsubSig)}`
            : undefined;

        const bodyWithClickTracking =
          settings.enableClickTracking !== false && appBase
            ? bodyRaw.replace(
                /href=(["'])(https?:\/\/[^"']+)\1/gi,
                (_m, q, rawHref) => {
                  const decodedUrl = String(rawHref).replace(/&amp;/g, "&");
                  const clickSig = signTrackingParams(["click", campaign.id, lead.id, execLog.id, decodedUrl, activeTenantId]);
                  return `href=${q}${appBase}/api/campaigns/track/click?cid=${encodeURIComponent(campaign.id)}&lid=${encodeURIComponent(lead.id)}&log=${encodeURIComponent(execLog.id)}&${tenantParam}&url=${encodeURIComponent(decodedUrl)}&sig=${encodeURIComponent(clickSig)}${q}`;
                }
              )
            : bodyRaw;

        const htmlBody = buildEmailHtml({
          bodyText: bodyWithClickTracking,
          brandName: effectiveBrandName,
          closerPersona: customerPersona,
          openPixelUrl,
          unsubscribeUrl,
        });

        const fromName = customerPersona;

        const { smtpAttachments, dbAttachmentsMeta } = preResolvedAttachments;

        const dispatchRes = await sendEmail({
          to: toEmail,
          recipientName: lead.authorName,
          subject,
          html: htmlBody,
          fromName,
          fromEmail,
          replyTo: personaAccount?.replyToEmail || personaAccount?.brandEmail || brandAccount?.replyToEmail || fromEmail,
          brandId: effectiveBrandId || undefined,
          brandName: effectiveBrandName,
          senderUserId: sessionUser.id,
          appBaseUrl: appBase,
          attachments: smtpAttachments.length > 0 ? smtpAttachments : undefined,
        });

        if (!dispatchRes.success) {
          if (/Hourly sending limit reached/i.test(dispatchRes.error || "")) {
            rateLimitHit = true;
          }
          await prisma.campaignExecutionLog.update({
            where: { id: execLog.id },
            data: {
              status: "failed",
              outcome: dispatchRes.error || "SMTP delivery failed",
            },
          });
          results.push({ leadId: lead.id, status: "failed", reason: dispatchRes.error || "SMTP delivery failed" });
          continue;
        }

        const stripSnippet = bodyRaw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
        const existingThread = await prisma.emailThread.findFirst({
          where: {
            OR: [
              { leadId: lead.id, ...(effectiveBrandId ? { brandId: effectiveBrandId } : {}) },
              { authorEmail: toEmail, ...(effectiveBrandId ? { brandId: effectiveBrandId } : {}) },
            ],
            folder: { notIn: ["trash", "junk"] },
          },
          orderBy: { lastMessageAt: "desc" },
        });
        const thread = existingThread
          ? await prisma.emailThread.update({
              where: { id: existingThread.id },
              data: {
                lastMessageAt: new Date(),
                snippet: stripSnippet,
                ...(existingThread.folder === "inbox" ? {} : { folder: "sent" }),
                ...(!existingThread.leadId ? { leadId: lead.id } : {}),
              },
            })
          : await prisma.emailThread.create({
              data: {
                authorName: lead.authorName,
                authorEmail: toEmail,
                authorPhone: lead.phoneNumber || null,
                brandName: effectiveBrandName,
                brandId: effectiveBrandId,
                closerPersona: customerPersona,
                subject,
                snippet: stripSnippet,
                folder: "sent",
                dealValue: Number(lead.dealValue) || 0,
                depositAmount: Number(lead.depositRequirement) || 0,
                genre: lead.genre || "General",
                wordCount: Number(lead.wordCount) || 0,
                leadId: lead.id,
                unread: false,
              },
            });

        await prisma.emailMessage.create({
          data: {
            id: messageKey,
            threadId: thread.id,
            senderType: "closer",
            senderName: fromName,
            senderEmail: dispatchRes.resolvedFromEmail || fromEmail,
            recipientName: lead.authorName,
            recipientEmail: toEmail,
            subject,
            bodyHtml: htmlBody,
            status: "delivered",
            attachmentsJson:
              dbAttachmentsMeta.length > 0 ? JSON.stringify(dbAttachmentsMeta) : null,
            messageId: dispatchRes.messageId,
          },
        });

        const finalOutcome = `${
          dispatchRes.mode === "smtp" ? "Delivered via SMTP" : "Email Dispatched"
        } (${effectiveBrandName})`;
        await prisma.campaignExecutionLog.update({
          where: { id: execLog.id },
          data: { outcome: finalOutcome, messagePreview: subject },
        });

        const emailDigest = await summarizeEmailForInteraction({
          direction: "outbound",
          subject,
          bodyHtml: htmlBody,
          bodyText: stripSnippet,
          senderName: customerPersona || fromName,
          senderEmail: dispatchRes.resolvedFromEmail || fromEmail,
          recipientName: lead.authorName,
          recipientEmail: toEmail,
          brandName: effectiveBrandName,
        });

        await recordLeadInteraction({
          leadId: lead.id,
          type: "email_sent",
          direction: "outbound",
          channel: "Email",
          summary: `[Campaign: ${campaign.name}] Email Sent: ${subject}`,
          details: emailDigest.detailsText || stripSnippet,
          outcome: emailDigest.outcome || finalOutcome,
          sentiment: "Neutral — Exploring / Undecided",
          campaignSegment: campaign.category?.name || "Unassigned",
          campaignName: campaign.name,
          brandId: effectiveBrandId,
          brandName: effectiveBrandName,
          repRealName: sessionUser.realFullName || null,
          pseudonym: customerPersona,
          actorName: actorDisplayLabel,
          rawTranscript: emailDigest.rawText || null,
          aiSummaryPointsJson: emailDigest.summaryPointsJson,
          occurredAt: new Date(),
          skipBroadcast: true,
        });

        executedNow++;
        positiveOrDelivered++;
        results.push({ leadId: lead.id, status: "sent", mode: dispatchRes.mode, to: toEmail });

      // ---------------- TEXT / SMS CAMPAIGN ----------------
      } else if (campaign.channel === "text") {
        if (lead.smsOptOut || lead.doNotCall) {
          results.push({ leadId: lead.id, status: "skipped", reason: "SMS Opt-Out / DNC" });
          continue;
        }
        const phone = lead.phoneNumber?.trim();
        if (!phone) {
          await prisma.campaignExecutionLog.create({
            data: {
              campaignId: campaign.id,
              leadId: lead.id,
              channel: "text",
              status: "skipped",
              stepNumber,
              outcome: "Missing phone number",
              actorName: actorDisplayLabel,
            },
          });
          results.push({ leadId: lead.id, status: "skipped", reason: "Missing phone" });
          continue;
        }

        if (!ignoreTimeWindow && config.smsWindow === "business_hours" && config.enforceQuietHoursSkip !== false) {
          const tz = evaluateLeadTimeWindow(lead, {
            enabled: true,
            windowStart: config.tzWindowStart || "09:00",
            windowEnd: config.tzWindowEnd || "19:00",
            skipWeekends: Boolean(config.skipWeekends),
          });
          if (!tz.inWindow) {
            results.push({ leadId: lead.id, status: "skipped", reason: `Quiet Hours (${tz.localTimeLabel})` });
            continue;
          }
        }

        const rawMessages: string[] =
          Array.isArray(config.smsMessages) && config.smsMessages.length > 0
            ? config.smsMessages.map((m: unknown) => String(m || "").trim()).filter(Boolean)
            : [
                String(
                  config.messageTemplate ||
                    `Hi {{author_first_name}}, this is {{closer_persona}} with {{brand_name}}. Still looking to publish {{book_title}}?`
                ).trim(),
              ].filter(Boolean);

        const renderedMessages = rawMessages.map((tpl) =>
          renderMergeTags(tpl, lead, customerPersona, closerDid, undefined, idx, effectiveBrandName)
        );
        const finalSmsText = renderedMessages.join("\n\n");

        const modeLabel =
          config.smsExecutionMode === "manual_copy"
            ? "Manual Copy & Send"
            : "Dispatched via PC SMS App";

        const rawSmsJoined = renderedMessages.map((m, i) => (renderedMessages.length > 1 ? `[${i + 1}] ${m}` : m)).join("\n");
        let aiSmsDispatchSummary: Awaited<ReturnType<typeof summarizeManualTranscript>> | null = null;
        if (rawSmsJoined.length >= 25) {
          aiSmsDispatchSummary = await summarizeManualTranscript({
            channel: "Text / SMS",
            brandName: effectiveBrandName,
            authorName: lead.authorName,
            repName: actorDisplayLabel,
            direction: "outbound",
            outcome: `${modeLabel} (${closerDid})`,
            rawTranscript: rawSmsJoined,
          });
        }

        await recordLeadInteraction({
          leadId: lead.id,
          type: "sms_outbound",
          direction: "outbound",
          channel: "Text / SMS",
          summary: aiSmsDispatchSummary?.title
            ? `[Campaign: ${campaign.name}] Text: ${aiSmsDispatchSummary.title}`
            : `[Campaign: ${campaign.name}] Text Dispatched (${renderedMessages.length} msg${renderedMessages.length > 1 ? "s" : ""})`,
          details: aiSmsDispatchSummary?.points?.length
            ? aiSmsDispatchSummary.points.map((p) => `• ${p}`).join("\n")
            : rawSmsJoined,
          outcome: `${modeLabel} (${closerDid})`,
          campaignSegment: campaign.category?.name || "Unassigned",
          campaignName: campaign.name,
          brandId: effectiveBrandId,
          brandName: effectiveBrandName,
          repRealName: sessionUser.realFullName || null,
          pseudonym: customerPersona,
          actorName: actorDisplayLabel,
          rawTranscript: rawSmsJoined || null,
          aiSummaryPointsJson: aiSmsDispatchSummary?.points?.length
            ? JSON.stringify(aiSmsDispatchSummary.points)
            : null,
          occurredAt: new Date(),
          skipBroadcast: true,
        });

        await prisma.campaignExecutionLog.create({
          data: {
            campaignId: campaign.id,
            leadId: lead.id,
            channel: "text",
            status: "delivered",
            variant: "A",
            stepNumber,
            outcome: modeLabel,
            recipientContact: phone,
            messagePreview: (renderedMessages[0] || finalSmsText).slice(0, 140),
            actorName: actorDisplayLabel,
          },
        });

        executedNow++;
        positiveOrDelivered++;
        results.push({
          leadId: lead.id,
          status: "delivered",
          to: phone,
          renderedText: finalSmsText,
          renderedMessages,
        });

      // ---------------- CALL CAMPAIGN ----------------
      } else if (campaign.channel === "call") {
        const phone = lead.phoneNumber?.trim();
        const outcomeStr = callOutcome || "Call Attempted — Logged";
        const isDnc = /do not call|\bdnc\b/i.test(outcomeStr);
        const isNegativeOutcome = /declined|rejected|not interested|opted out|uninterested|\bdnc\b|do not call/i.test(
          outcomeStr
        );
        const isPositiveOutcome =
          !isNegativeOutcome &&
          /accepted|interested|proposal|quote|moving forward|callback|call back|call me later|promote/i.test(
            outcomeStr
          );
        const isConnected = /accepted|declined|rejected|proposal|quote|call me later|callback|call back|gatekeeper|wrong person|needs time/i.test(
          outcomeStr
        );

        const cleanCallTranscript = typeof rawTranscript === "string" ? rawTranscript.trim() : "";
        const cleanCallNotes = typeof callNotes === "string" ? callNotes.trim() : "";
        const callContentToSummarize =
          cleanCallTranscript || (cleanCallNotes.length >= 25 ? cleanCallNotes : "");
        let aiCallSummary: Awaited<ReturnType<typeof summarizeManualTranscript>> | null = null;
        if (callContentToSummarize) {
          aiCallSummary = await summarizeManualTranscript({
            channel: "Phone Call",
            brandName: effectiveBrandName,
            authorName: lead.authorName,
            repName: actorDisplayLabel,
            direction: "outbound",
            outcome: outcomeStr,
            notes: cleanCallTranscript && cleanCallNotes ? cleanCallNotes : null,
            rawTranscript: callContentToSummarize,
          });
        }

        const callSummaryHeadline = aiCallSummary?.title
          ? `[Campaign: ${campaign.name}] Call: ${aiCallSummary.title}`
          : `[Campaign: ${campaign.name}] Call: ${outcomeStr}`;

        const callInteraction = await recordLeadInteraction({
          leadId: lead.id,
          type: "call_outbound",
          direction: "outbound",
          channel: "Phone Call",
          summary: callSummaryHeadline,
          details: [
            aiCallSummary?.points?.length
              ? aiCallSummary.points.map((p) => `• ${p}`).join("\n")
              : null,
            cleanCallNotes && (!aiCallSummary?.points?.length || cleanCallNotes !== callContentToSummarize)
              ? cleanCallNotes
              : !aiCallSummary?.points?.length
              ? renderMergeTags(config.callScript || "", lead, customerPersona, closerDid, undefined, idx, effectiveBrandName).slice(0, 160)
              : null,
            callDurationSec ? `Duration: ${callDurationSec}s` : null,
            callbackAt
              ? `Callback Requested: ${new Date(callbackAt).toLocaleString()}`
              : callbackTimeOptional
              ? "Callback Requested (Time Optional / Flexible)"
              : null,
          ]
            .filter(Boolean)
            .join("\n"),
          outcome: outcomeStr,
          sentiment:
            sentiment?.trim() ||
            (isPositiveOutcome
              ? "Warm — Interested & Engaged"
              : /declined|rejected|dnc/i.test(outcomeStr)
              ? "Cold / Uninterested / Price Blocked"
              : "Neutral — Exploring / Undecided"),
          objectionCategory: objectionCategory?.trim() || null,
          campaignSegment: campaignSegment?.trim() || campaign.category?.name || "Unassigned",
          campaignName: campaign.name,
          brandId: effectiveBrandId,
          brandName: effectiveBrandName,
          repRealName: sessionUser.realFullName || null,
          pseudonym: customerPersona,
          actorName: actorDisplayLabel,
          rawTranscript: callContentToSummarize || null,
          aiSummaryPointsJson: aiCallSummary?.points?.length
            ? JSON.stringify(aiCallSummary.points)
            : null,
          occurredAt: new Date(),
          skipBroadcast: true,
        });

        if (aiCallSummary?.points?.length) {
          await syncInteractionToChatSummary({
            lead,
            interaction: {
              id: callInteraction.id,
              channel: "Phone Call",
              direction: "outbound",
              summary: callSummaryHeadline,
              outcome: outcomeStr,
              brandId: effectiveBrandId,
              brandName: effectiveBrandName,
              repRealName: sessionUser.realFullName || null,
              pseudonym: customerPersona,
              occurredAt: callInteraction.occurredAt,
              rawTranscript: cleanCallTranscript,
            },
            title: aiCallSummary.title,
            points: aiCallSummary.points,
            aiModel: aiCallSummary.aiModel,
          }).catch(() => {});
        }

        await prisma.campaignExecutionLog.create({
          data: {
            campaignId: campaign.id,
            leadId: lead.id,
            channel: "call",
            status: isDnc ? "unsubscribed" : "dialed",
            outcome: outcomeStr,
            durationSec: typeof callDurationSec === "number" ? callDurationSec : null,
            recipientContact: phone || "No phone",
            messagePreview: callNotes?.trim() || outcomeStr,
            actorName: actorDisplayLabel,
          },
        });

        if (/call me later|callback|call back/i.test(outcomeStr) || callbackAt || callbackTimeOptional) {
          const parsedCb = callbackAt ? new Date(callbackAt) : null;
          const fallbackTomorrow = new Date();
          fallbackTomorrow.setDate(fallbackTomorrow.getDate() + 1);
          fallbackTomorrow.setHours(10, 0, 0, 0);

          const scheduledDate =
            parsedCb && !Number.isNaN(parsedCb.getTime()) ? parsedCb : fallbackTomorrow;

          await prisma.followupStep.create({
            data: {
              leadId: lead.id,
              authorName: lead.authorName,
              brandName: effectiveBrandName,
              closerPersona: customerPersona,
              channel: "Phone Call",
              purpose: callbackTimeOptional
                ? "Callback Requested (Time Optional / Flexible)"
                : "Scheduled Callback from Call Campaign",
              priority: "High",
              campaignTag: campaign.name,
              scheduledAt: scheduledDate,
              plannedAction: callbackTimeOptional
                ? `Call back contact (Flexible / Time Optional) — ${campaign.name}`
                : `Call back at ${scheduledDate.toLocaleString()} — ${campaign.name}`,
              status: "scheduled",
              notes: callNotes?.trim() || undefined,
            },
          });
        }

        const leadUpdates: any = {};
        if (isDnc) leadUpdates.doNotCall = true;
        const canPromote = promoteToFollowups && !isDnc && sessionUser.role !== "marketer";
        if (canPromote) {
          leadUpdates.pipelineStage = "Hot Assigned";
          leadUpdates.campaignCategoryId = null;
          leadUpdates.routingDestination = "myself";
          if (!lead.closerId) {
            leadUpdates.closerId = sessionUser.id;
            leadUpdates.closerPersona = customerPersona;
          }
        }
        if (Object.keys(leadUpdates).length > 0) {
          await prisma.lead.update({ where: { id: lead.id }, data: leadUpdates });
          if (canPromote) {
            await recordLeadLifecycleEvent({
              leadId: lead.id,
              eventType: "stage_changed",
              channel: "Campaigns",
              title: `Moved to Follow-ups from ${campaign.name}`,
              details: `Promoted after call outcome: ${outcomeStr}`,
              outcome: "Hot Assigned",
              brandName: effectiveBrandName,
              repRealName: sessionUser.realFullName || null,
              pseudonym: customerPersona,
              actorName: actorDisplayLabel,
              occurredAt: new Date(),
              skipBroadcast: true,
            });
          }
        }

        executedNow++;
        if (isConnected) positiveOrDelivered++;
        if (isPositiveOutcome) repliedOrPositive++;
        results.push({ leadId: lead.id, status: "dialed", outcome: outcomeStr });
      }
    }

    const updatedCampaign = await prisma.outreachCampaign.update({
      where: { id: campaign.id },
      data: {
        status: executedNow > 0 ? "running" : campaign.status,
        totalTargeted: Math.max(campaign.totalTargeted, leads.length),
        executedCount: { increment: executedNow },
        connectedOrDeliveredCount: { increment: positiveOrDelivered },
        repliedOrPositiveCount: { increment: repliedOrPositive },
        lastRunAt: executedNow > 0 ? new Date() : campaign.lastRunAt,
      },
      include: {
        category: true,
        executions: { orderBy: { executedAt: "desc" }, take: 250 },
      },
    });

    try {
      wsHub.broadcastToRoom("reps_floor", "lead:updated", {
        leadIds: leads.map((l) => l.id),
        campaignId: campaign.id,
      });
    } catch {}

    return NextResponse.json({
      success: true,
      executedNow,
      results,
      campaign: {
        ...updatedCampaign,
        categoryName: updatedCampaign.category?.name || "Unassigned",
        config,
        lastRunAt: updatedCampaign.lastRunAt?.toISOString() || null,
        createdAt: updatedCampaign.createdAt.toISOString(),
        executions: updatedCampaign.executions.map((e) => ({
          ...e,
          openedAt: e.openedAt ? e.openedAt.toISOString() : null,
          clickedAt: e.clickedAt ? e.clickedAt.toISOString() : null,
          executedAt: e.executedAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    console.error("Execute campaign error:", error);
    return apiErrorResponse(error, "API campaigns/[id]/execute/route.ts", "Campaign execution failed");
  }
}
