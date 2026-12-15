import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canAccessBrand, canAccessLead, getAllowedBrandIds } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";
import {
  generateIndividualEmailWithAi,
  generateCampaignEmailTemplateWithAi,
  personalizeCampaignEmailForLead,
  generateAiPersonalizedEmailForLead,
} from "@/lib/emailAi";
import { renderCampaignTextTokens } from "@/utils/campaignSegmentation";
import { resolveStructuredAttribution } from "@/lib/interactionLogger";

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      mode = "individual", // "individual" | "campaign_template" | "campaign_lead_preview"
      purpose = "",
      personalizationEnabled = true,
      tone = "consultative",
      length = "standard",
      action = "generate", // "generate" | "improve"
      emailMode = "compose", // "compose" | "reply"
      brandId,
      brandName,
      repName,
      leadId,
      recipientName,
      recipientEmail,
      latestInboundEmail,
      existingSubject,
      existingDraftHtml,
      campaignName,
      categoryId,
      categoryName,
    } = body;

    if (brandId && !(await canAccessBrand(sessionUser, String(brandId)))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    if (mode === "campaign_ai_lead") {
      if (!leadId) {
        return NextResponse.json(
          { success: false, error: "leadId is required for AI campaign personalization" },
          { status: 400 }
        );
      }
      const lead = await prisma.lead.findUnique({
        where: { id: String(leadId) },
        select: { id: true, brandId: true, brandName: true, closerId: true, pipelineStage: true, closerPersona: true },
      });
      if (!lead) {
        return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
      }
      if (!(await canAccessLead(sessionUser, lead))) {
        return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
      }

      const attr = await resolveStructuredAttribution({
        sessionUser,
        brandId: brandId || lead.brandId,
        brandName: brandName || lead.brandName,
        explicitPersona: lead.closerPersona,
      });

      const effectiveBrandName = attr.brandName || lead.brandName || "Publishing Desk";
      const persona = attr.pseudonym || lead.closerPersona || sessionUser.realFullName;

      const res = await generateAiPersonalizedEmailForLead({
        leadId: lead.id,
        purpose: String(purpose || ""),
        tone,
        length,
        brandName: effectiveBrandName,
        repName: persona,
        campaignName: campaignName || null,
      });

      return NextResponse.json({ success: true, ...res });
    }

    if (mode === "campaign_lead_preview") {
      if (!leadId) {
        return NextResponse.json(
          { success: false, error: "leadId is required for lead preview" },
          { status: 400 }
        );
      }
      const lead = await prisma.lead.findUnique({
        where: { id: String(leadId) },
        include: { books: true },
      });
      if (!lead) {
        return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
      }
      if (!(await canAccessLead(sessionUser, lead))) {
        return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
      }

      const attr = await resolveStructuredAttribution({
        sessionUser,
        brandId: brandId || lead.brandId,
        brandName: brandName || lead.brandName,
        explicitPersona: lead.closerPersona,
      });

      const effectiveBrandName = attr.brandName || lead.brandName || "Publishing Desk";
      const persona = attr.pseudonym || lead.closerPersona || sessionUser.realFullName;

      const renderedSubject = renderCampaignTextTokens(
        String(existingSubject || ""),
        lead,
        persona,
        { brandName: effectiveBrandName }
      );
      const renderedBody = renderCampaignTextTokens(
        String(existingDraftHtml || ""),
        lead,
        persona,
        { brandName: effectiveBrandName }
      );

      const res = await personalizeCampaignEmailForLead({
        leadId: lead.id,
        campaignPurpose: String(purpose || ""),
        renderedSubject,
        renderedBody,
        brandName: effectiveBrandName,
        repName: persona,
      });

      return NextResponse.json({ success: true, ...res });
    }

    if (!String(purpose || "").trim() && action !== "improve") {
      return NextResponse.json(
        { success: false, error: "Please enter the email purpose for AI." },
        { status: 400 }
      );
    }

    const attr = await resolveStructuredAttribution({
      sessionUser,
      brandId: brandId || null,
      brandName: brandName || null,
      explicitPersona: repName || null,
    });

    if (mode === "campaign_template") {
      const allowedBrands = await getAllowedBrandIds(sessionUser);
      const result = await generateCampaignEmailTemplateWithAi({
        purpose: String(purpose || ""),
        personalizationEnabled: Boolean(personalizationEnabled),
        tone,
        length,
        action,
        campaignName: campaignName || null,
        categoryId: categoryId || null,
        categoryName: categoryName || null,
        brandId: attr.brandId,
        allowedBrandIds: allowedBrands,
        brandName: attr.brandName || brandName || "Publishing Agency",
        existingSubject,
        existingDraftHtml,
      });
      return NextResponse.json({ success: true, ...result });
    }

    // Default: 1-on-1 Individual Lead Email (Compose or Reply)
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
    } else if (recipientEmail && sessionUser.role !== "owner") {
      const cleanRecipEmail = String(recipientEmail).trim().toLowerCase();
      const emailMatchedLead =
        (await prisma.lead
          .findFirst({
            where: {
              emailAddress: cleanRecipEmail,
              ...(attr.brandId ? { brandId: attr.brandId } : {}),
            },
            select: { id: true, brandId: true, closerId: true, pipelineStage: true },
            orderBy: { updatedAt: "desc" },
          })
          .catch(() => null)) ||
        (await prisma.lead
          .findFirst({
            where: { emailAddress: cleanRecipEmail },
            select: { id: true, brandId: true, closerId: true, pipelineStage: true },
            orderBy: { updatedAt: "desc" },
          })
          .catch(() => null));
      if (emailMatchedLead && !(await canAccessLead(sessionUser, emailMatchedLead))) {
        return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
      }
    }

    const result = await generateIndividualEmailWithAi({
      purpose: String(purpose || ""),
      personalizationEnabled: Boolean(personalizationEnabled),
      tone,
      length,
      mode: emailMode === "reply" ? "reply" : "compose",
      action,
      brandId: attr.brandId,
      brandName: attr.brandName || brandName || "Publishing Agency",
      repName: attr.pseudonym || repName || sessionUser.realFullName || "Publishing Consultant",
      leadId: leadId || null,
      recipientName: recipientName || null,
      recipientEmail: recipientEmail || null,
      latestInboundEmail: latestInboundEmail || null,
      existingSubject: existingSubject || null,
      existingDraftHtml: existingDraftHtml || null,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return apiErrorResponse(error, "API ai/email/route.ts", "Failed to generate email with AI", 400);
  }
}
