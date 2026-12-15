import { prisma } from "@/lib/prisma";
import { generateAiText } from "@/lib/ai";
import {
  INDIVIDUAL_EMAIL_SYSTEM_PROMPT,
  buildIndividualEmailPrompt,
  CAMPAIGN_EMAIL_SYSTEM_PROMPT,
  buildCampaignEmailPrompt,
  CAMPAIGN_PER_LEAD_PERSONALIZE_SYSTEM_PROMPT,
  buildCampaignPerLeadPersonalizePrompt,
  CAMPAIGN_AI_FRESH_PER_LEAD_SYSTEM_PROMPT,
  buildCampaignAiFreshPerLeadPrompt,
  type EmailAiTone,
  type EmailAiLength,
} from "@/lib/aiPrompts";

export interface EmailAiResult {
  subject: string;
  bodyHtml: string;
  personalizationPointsUsed: string[];
  matchedLeadName?: string | null;
  contextSignalsCount?: number;
  model: string;
  costUsd: number;
}

function normalizeBodyToHtml(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "<p></p>";
  if (/<(p|div|ul|ol|li|br|h[1-6]|table)\b/i.test(trimmed)) {
    return trimmed;
  }
  return trimmed
    .split(/\n{2,}/)
    .map((para) => `<p>${para.replace(/\n/g, "<br/>")}</p>`)
    .join("");
}

function parseEmailAiJson(
  rawText: string,
  fallbackSubject: string
): { subject: string; bodyHtml: string; personalizationPointsUsed: string[] } {
  const cleaned = String(rawText || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const parseCandidate = (jsonCandidate: string) => {
    const parsed = JSON.parse(jsonCandidate);
    const subject = String(parsed?.subject || fallbackSubject).trim() || fallbackSubject;
    const rawBody = String(parsed?.bodyHtml || parsed?.body || "").trim();
    const bodyHtml = normalizeBodyToHtml(rawBody);
    const personalizationPointsUsed = Array.isArray(parsed?.personalizationPointsUsed)
      ? parsed.personalizationPointsUsed.map((x: unknown) => String(x || "").trim()).filter(Boolean)
      : [];
    return { subject, bodyHtml, personalizationPointsUsed };
  };

  try {
    return parseCandidate(cleaned);
  } catch {
    // Attempt extracting the first JSON object if wrapped by model commentary
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return parseCandidate(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {}
    }

    // Never dump raw JSON syntax into the email editor if JSON parsing still fails
    const looksLikeBrokenJson = cleaned.trim().startsWith("{") && /"subject"|"bodyHtml"|"body"/i.test(cleaned);
    if (looksLikeBrokenJson) {
      const subjMatch = cleaned.match(/"subject"\s*:\s*"([^"]+)"/i);
      const bodyMatch = cleaned.match(/"(?:bodyHtml|body)"\s*:\s*"([\s\S]+?)"(?=\s*[,}])/i);
      const recoveredBody = bodyMatch?.[1]
        ? bodyMatch[1].replace(/\\n/g, "\n").replace(/\\"/g, '"')
        : "";
      return {
        subject: subjMatch?.[1] || fallbackSubject,
        bodyHtml: normalizeBodyToHtml(recoveredBody || "Wanted to follow up on your manuscript project."),
        personalizationPointsUsed: [],
      };
    }

    return {
      subject: fallbackSubject,
      bodyHtml: normalizeBodyToHtml(cleaned),
      personalizationPointsUsed: [],
    };
  }
}

/**
 * Inspects all CRM data for a lead: profile fields, books, pasted call
 * transcripts, SMS threads, auto chat summaries, live visitor notes, follow-ups,
 * and recent emails. Returns a concise structured dossier block for AI personalization.
 */
export async function buildLeadAiDossier(params: {
  leadId?: string | null;
  email?: string | null;
  brandId?: string | null;
}): Promise<{
  lead: any | null;
  contextText: string;
  signalsCount: number;
}> {
  let lead: any = null;
  const emailLower = (params.email || "").trim().toLowerCase();

  if (params.leadId) {
    lead = await prisma.lead
      .findUnique({
        where: { id: params.leadId },
        include: {
          books: true,
          interactions: {
            where: { type: { not: "lifecycle" } },
            orderBy: { occurredAt: "desc" },
            take: 12,
          },
          stepsHistory: {
            orderBy: { scheduledAt: "desc" },
            take: 8,
          },
        },
      })
      .catch(() => null);
  }

  if (!lead && emailLower) {
    lead = await prisma.lead
      .findFirst({
        where: {
          emailAddress: emailLower,
          ...(params.brandId ? { brandId: params.brandId } : {}),
        },
        include: {
          books: true,
          interactions: {
            where: { type: { not: "lifecycle" } },
            orderBy: { occurredAt: "desc" },
            take: 12,
          },
          stepsHistory: {
            orderBy: { scheduledAt: "desc" },
            take: 8,
          },
        },
      })
      .catch(() => null);

    if (!lead && params.brandId) {
      lead = await prisma.lead
        .findFirst({
          where: { emailAddress: emailLower },
          include: {
            books: true,
            interactions: {
              where: { type: { not: "lifecycle" } },
              orderBy: { occurredAt: "desc" },
              take: 12,
            },
            stepsHistory: {
              orderBy: { scheduledAt: "desc" },
              take: 8,
            },
          },
        })
        .catch(() => null);
    }
  }

  if (!lead) {
    return { lead: null, contextText: "", signalsCount: 0 };
  }

  let signalsCount = 0;
  const lines: string[] = [];

  // Core profile
  lines.push(`LEAD PROFILE:`);
  lines.push(`- Name: ${lead.authorName}${lead.isAuthor === false ? ` (Contact role: ${lead.clientRole || "Representative"}${lead.authorNameActual ? `, Actual Author: ${lead.authorNameActual}` : ""})` : ""}`);
  if (lead.businessName) lines.push(`- Business/Organization: ${lead.businessName}`);
  lines.push(`- Brand: ${lead.brandName} | Stage: ${lead.pipelineStage} | Lead Source: ${lead.leadSource}`);
  if (lead.genre) {
    lines.push(`- Genre: ${lead.genre}${lead.wordCount ? ` | Word Count: ${lead.wordCount}` : ""}`);
    signalsCount++;
  }
  if (lead.servicesSelected) {
    lines.push(`- Services Interested/Quoted: ${lead.servicesSelected}`);
    signalsCount++;
  }
  if (lead.publishingFormats || lead.publishingPlatforms) {
    lines.push(
      `- Formats/Platforms: ${[lead.publishingFormats, lead.publishingPlatforms].filter(Boolean).join(" | ")}`
    );
  }
  if (lead.dealValue > 0) {
    lines.push(
      `- Deal Value: $${Number(lead.dealValue).toLocaleString()} (Deposit: $${Number(lead.depositRequirement || 0).toLocaleString()}, Type: ${lead.paymentType || "full"}${lead.paymentPlanTenure ? `, Tenure: ${lead.paymentPlanTenure}` : ""})`
    );
    signalsCount++;
  }
  if (lead.purchaseIntent || lead.expectedPurchaseDate) {
    lines.push(
      `- Intent & Timeline: ${lead.purchaseIntent || "N/A"}${lead.expectedPurchaseDate ? ` | Expected Start: ${lead.expectedPurchaseDate}` : ""}`
    );
    signalsCount++;
  }
  if (lead.keyHurdleNote) {
    lines.push(`- Key Hurdle / Blocker Note: ${lead.keyHurdleNote}`);
    signalsCount++;
  }
  if (lead.locationCity || lead.locationState || lead.locationCountry) {
    lines.push(
      `- Location: ${[lead.locationCity, lead.locationState, lead.locationCountry].filter(Boolean).join(", ")} (${lead.timeZone || ""})`
    );
  }

  // Books
  if (Array.isArray(lead.books) && lead.books.length > 0) {
    lines.push(`\nBOOKS / MANUSCRIPTS:`);
    for (const b of lead.books) {
      lines.push(
        `- "${b.title}" (${b.genre}, Stage: ${b.currentStage || "N/A"}, Words: ${b.estimatedWordCount || 0}${b.publishingGoal ? `, Goal: ${b.publishingGoal}` : ""})`
      );
      signalsCount++;
    }
  }

  // ChatSummary records (Chats + Call/SMS summaries)
  const chatSummaries = await prisma.chatSummary
    .findMany({
      where: {
        OR: [
          { leadId: lead.id },
          ...(lead.visitorId ? [{ visitorId: lead.visitorId }] : []),
        ],
      },
      orderBy: { endedAt: "desc" },
      take: 6,
    })
    .catch(() => []);

  if (chatSummaries.length > 0) {
    lines.push(`\nSUMMARIZED CONVERSATIONS (CHATS / CALLS / SMS):`);
    for (const cs of chatSummaries) {
      let pts: string[] = [];
      try {
        const p = JSON.parse(cs.summaryPointsJson || "[]");
        if (Array.isArray(p)) pts = p.map(String).filter(Boolean);
      } catch {}
      lines.push(
        `- [${cs.channel} | ${new Date(cs.endedAt).toLocaleDateString()}] ${cs.title}${cs.outcome ? ` (${cs.outcome})` : ""}`
      );
      pts.forEach((pt) => lines.push(`  • ${pt}`));
      signalsCount++;
    }
  }

  // Lead interactions including pasted call transcripts & SMS threads
  if (Array.isArray(lead.interactions) && lead.interactions.length > 0) {
    lines.push(`\nINTERACTION HISTORY & CALL/SMS TRANSCRIPTS:`);
    let transcriptBudget = 5500;
    for (const inter of lead.interactions) {
      const dateStr = new Date(inter.occurredAt || inter.createdAt).toLocaleDateString();
      lines.push(
        `- [${inter.channel} (${inter.direction}) | ${dateStr}] ${inter.summary}${inter.outcome ? ` | Outcome: ${inter.outcome}` : ""}${inter.objectionCategory && inter.objectionCategory !== "None / No Objection" && inter.objectionCategory !== "N/A" ? ` | Objection: ${inter.objectionCategory}` : ""}`
      );
      if (inter.details) {
        lines.push(`  Notes/Summary: ${String(inter.details).slice(0, 400)}`);
      }
      if (inter.rawTranscript && transcriptBudget > 200) {
        const snippet = String(inter.rawTranscript).trim().slice(0, Math.min(2000, transcriptBudget));
        transcriptBudget -= snippet.length;
        lines.push(`  Pasted Transcript Excerpt:\n  """\n  ${snippet}\n  """`);
      }
      signalsCount++;
    }
  }

  // Upcoming/recent follow-ups
  if (Array.isArray(lead.stepsHistory) && lead.stepsHistory.length > 0) {
    lines.push(`\nFOLLOW-UPS:`);
    for (const st of lead.stepsHistory.slice(0, 5)) {
      lines.push(
        `- [${st.status.toUpperCase()} | ${st.channel}] ${st.plannedAction}${st.notes ? ` (${st.notes.slice(0, 140)})` : ""}`
      );
    }
  }

  // Recent email thread messages (avoid repeating recent emails)
  const emailThreads = await prisma.emailThread
    .findMany({
      where: {
        OR: [
          { leadId: lead.id },
          ...(lead.emailAddress ? [{ authorEmail: lead.emailAddress.toLowerCase() }] : []),
        ],
      },
      include: {
        messages: { orderBy: { sentAt: "desc" }, take: 4 },
      },
      orderBy: { lastMessageAt: "desc" },
      take: 2,
    })
    .catch(() => []);

  const recentMsgs = emailThreads.flatMap((t) => t.messages || []).slice(0, 5);
  if (recentMsgs.length > 0) {
    lines.push(`\nRECENT EMAIL MESSAGES WITH LEAD:`);
    for (const m of recentMsgs) {
      const cleanBody = String(m.bodyHtml || "")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 320);
      lines.push(
        `- [${m.senderType === "author" ? "From Author" : "From Rep"} | ${new Date(m.sentAt || m.createdAt).toLocaleDateString()}] Subj: "${m.subject}" — ${cleanBody}`
      );
      signalsCount++;
    }
  }

  return {
    lead,
    contextText: lines.join("\n"),
    signalsCount,
  };
}

/**
 * Gathers aggregate audience insights from a Campaign Category so Campaign AI
 * can craft sharper messaging when Personalization is ON.
 */
export async function buildAudienceSegmentInsights(params: {
  categoryId?: string | null;
  brandId?: string | null;
  allowedBrandIds?: string[] | null;
}): Promise<string> {
  try {
    const leads = await prisma.lead.findMany({
      where: {
        ...(params.categoryId ? { campaignCategoryId: params.categoryId } : {}),
        ...(params.brandId
          ? { brandId: params.brandId }
          : params.allowedBrandIds && params.allowedBrandIds.length > 0
          ? { brandId: { in: params.allowedBrandIds } }
          : {}),
      },
      select: {
        genre: true,
        servicesSelected: true,
        purchaseIntent: true,
        keyHurdleNote: true,
        interactions: {
          orderBy: { occurredAt: "desc" },
          take: 2,
          select: { objectionCategory: true, sentiment: true },
        },
      },
      take: 15,
    });

    if (leads.length === 0) return "";

    const genres = Array.from(new Set(leads.map((l) => l.genre).filter(Boolean))).slice(0, 6);
    const objections = Array.from(
      new Set(
        leads
          .flatMap((l) => l.interactions.map((i) => i.objectionCategory))
          .filter((o) => o && o !== "N/A" && o !== "None / No Objection")
      )
    ).slice(0, 5);
    const hurdles = leads
      .map((l) => l.keyHurdleNote)
      .filter(Boolean)
      .slice(0, 4);

    const out: string[] = [`Target segment sample size inspected: ${leads.length} leads`];
    if (genres.length) out.push(`- Common Genres: ${genres.join(", ")}`);
    if (objections.length) out.push(`- Common Objections Seen: ${objections.join(", ")}`);
    if (hurdles.length) out.push(`- Sample Hurdle Notes: ${hurdles.join(" | ")}`);
    return out.join("\n");
  } catch {
    return "";
  }
}

export async function generateIndividualEmailWithAi(params: {
  purpose: string;
  personalizationEnabled: boolean;
  tone?: EmailAiTone;
  length?: EmailAiLength;
  mode: "compose" | "reply";
  action?: "generate" | "improve";
  brandId?: string | null;
  brandName: string;
  repName: string;
  leadId?: string | null;
  recipientName?: string | null;
  recipientEmail?: string | null;
  latestInboundEmail?: string | null;
  existingSubject?: string | null;
  existingDraftHtml?: string | null;
}): Promise<EmailAiResult> {
  const dossier = params.personalizationEnabled
    ? await buildLeadAiDossier({
        leadId: params.leadId,
        email: params.recipientEmail,
        brandId: params.brandId,
      })
    : { lead: null, contextText: "", signalsCount: 0 };

  const existingDraftText = (params.existingDraftHtml || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const prompt = buildIndividualEmailPrompt({
    purpose: params.purpose,
    personalizationEnabled: params.personalizationEnabled,
    tone: params.tone || "consultative",
    length: params.length || "standard",
    mode: params.mode,
    action: params.action || "generate",
    brandName: params.brandName,
    repName: params.repName,
    recipientName: dossier.lead?.authorName || params.recipientName,
    recipientEmail: dossier.lead?.emailAddress || params.recipientEmail,
    leadDossierContext: dossier.contextText || null,
    latestInboundEmail: params.latestInboundEmail || null,
    existingSubject: params.existingSubject || null,
    existingDraftText: existingDraftText || null,
  });

  const aiRes = await generateAiText({
    systemPrompt: INDIVIDUAL_EMAIL_SYSTEM_PROMPT,
    prompt,
    temperature: params.personalizationEnabled ? 0.35 : 0.45,
    maxTokens: 1024,
    jsonMode: true,
  });

  const parsed = parseEmailAiJson(
    aiRes.text,
    params.existingSubject?.trim() || `${params.brandName} — Following Up`
  );

  return {
    subject: parsed.subject,
    bodyHtml: parsed.bodyHtml,
    personalizationPointsUsed: params.personalizationEnabled
      ? parsed.personalizationPointsUsed
      : [],
    matchedLeadName: dossier.lead?.authorName || null,
    contextSignalsCount: dossier.signalsCount,
    model: aiRes.model,
    costUsd: aiRes.costUsd,
  };
}

export async function generateCampaignEmailTemplateWithAi(params: {
  purpose: string;
  personalizationEnabled: boolean;
  tone?: EmailAiTone;
  length?: EmailAiLength;
  action?: "generate" | "improve";
  campaignName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  brandId?: string | null;
  allowedBrandIds?: string[] | null;
  brandName: string;
  existingSubject?: string | null;
  existingDraftHtml?: string | null;
}): Promise<EmailAiResult> {
  const audienceInsights = params.personalizationEnabled
    ? await buildAudienceSegmentInsights({
        categoryId: params.categoryId,
        brandId: params.brandId,
        allowedBrandIds: params.allowedBrandIds,
      })
    : "";

  const existingDraftText = (params.existingDraftHtml || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const prompt = buildCampaignEmailPrompt({
    purpose: params.purpose,
    personalizationEnabled: params.personalizationEnabled,
    tone: params.tone || "consultative",
    length: params.length || "standard",
    action: params.action || "generate",
    campaignName: params.campaignName,
    categoryName: params.categoryName,
    brandName: params.brandName,
    audienceInsightsContext: audienceInsights || null,
    existingSubject: params.existingSubject || null,
    existingDraftText: existingDraftText || null,
  });

  const aiRes = await generateAiText({
    systemPrompt: CAMPAIGN_EMAIL_SYSTEM_PROMPT,
    prompt,
    temperature: 0.4,
    maxTokens: 1024,
    jsonMode: true,
  });

  const parsed = parseEmailAiJson(
    aiRes.text,
    params.existingSubject?.trim() || `Following up regarding {{book_title}} — {{brand_name}}`
  );

  return {
    subject: parsed.subject,
    bodyHtml: parsed.bodyHtml,
    personalizationPointsUsed: parsed.personalizationPointsUsed,
    model: aiRes.model,
    costUsd: aiRes.costUsd,
  };
}

export async function personalizeCampaignEmailForLead(params: {
  leadId: string;
  campaignPurpose?: string | null;
  renderedSubject: string;
  renderedBody: string;
  brandName: string;
  repName: string;
}): Promise<{
  subject: string;
  bodyHtml: string;
  personalizationPointsUsed: string[];
}> {
  const dossier = await buildLeadAiDossier({ leadId: params.leadId });
  if (!dossier.lead || !dossier.contextText) {
    return {
      subject: params.renderedSubject,
      bodyHtml: normalizeBodyToHtml(params.renderedBody),
      personalizationPointsUsed: [],
    };
  }

  const prompt = buildCampaignPerLeadPersonalizePrompt({
    campaignPurpose: params.campaignPurpose,
    renderedSubject: params.renderedSubject,
    renderedBodyHtml: normalizeBodyToHtml(params.renderedBody),
    brandName: params.brandName,
    repName: params.repName,
    recipientName: dossier.lead.authorName,
    leadDossierContext: dossier.contextText,
  });

  const aiRes = await generateAiText({
    systemPrompt: CAMPAIGN_PER_LEAD_PERSONALIZE_SYSTEM_PROMPT,
    prompt,
    temperature: 0.3,
    maxTokens: 1024,
    jsonMode: true,
  });

  return parseEmailAiJson(aiRes.text, params.renderedSubject);
}

/**
 * Pure AI Personalized Campaign Writer (NO static template or placeholders):
 * Reads the recipient lead's full CRM dossier (call transcripts, SMS, chat summary,
 * book metadata, recent emails) and writes a tailored 1-on-1 email purely from what
 * the user wants to convey + brand/rep persona.
 */
export async function generateAiPersonalizedEmailForLead(params: {
  leadId: string;
  purpose: string;
  tone?: EmailAiTone;
  length?: EmailAiLength;
  brandName: string;
  repName: string;
  campaignName?: string | null;
}): Promise<{
  subject: string;
  bodyHtml: string;
  personalizationPointsUsed: string[];
  signalsCount: number;
  matchedLeadName?: string | null;
}> {
  const dossier = await buildLeadAiDossier({ leadId: params.leadId });
  if (!dossier.lead) {
    throw new Error("Lead record not found");
  }

  const prompt = buildCampaignAiFreshPerLeadPrompt({
    purpose: params.purpose,
    tone: params.tone || "consultative",
    length: params.length || "standard",
    brandName: params.brandName,
    repName: params.repName,
    recipientName: dossier.lead.authorName || "Author",
    leadDossierContext:
      dossier.contextText || `Author Name: ${dossier.lead.authorName || "Author"}`,
    campaignName: params.campaignName || null,
  });

  const aiRes = await generateAiText({
    systemPrompt: CAMPAIGN_AI_FRESH_PER_LEAD_SYSTEM_PROMPT,
    prompt,
    temperature: 0.35,
    maxTokens: 1024,
    jsonMode: true,
  });

  const primaryBookTitle = dossier.lead.books?.[0]?.title;
  const fallbackSubject = `${params.brandName} — Following up on ${
    primaryBookTitle || "your book"
  }`;
  const parsed = parseEmailAiJson(aiRes.text, fallbackSubject);

  return {
    subject: parsed.subject,
    bodyHtml: parsed.bodyHtml,
    personalizationPointsUsed: parsed.personalizationPointsUsed,
    signalsCount: dossier.signalsCount,
    matchedLeadName: dossier.lead.authorName || null,
  };
}
