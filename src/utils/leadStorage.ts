import { NegotiationLead, FollowupStep, LeadRecord, LeadInteractionItem } from "@/types/radar";
import { inferCountryFromLocation } from "@/lib/locations";

export function parseLeadJsonArray(val: any): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(String).filter(Boolean);
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
    } catch {
      return val.split(",").map((s: string) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

function formatScheduledStepTime(d: any): string {
  if (!d) return "Scheduled";
  const dateObj = new Date(d);
  if (isNaN(dateObj.getTime())) return String(d);
  const isToday = new Date().toDateString() === dateObj.toDateString();
  const timeStr = dateObj.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (isToday) return `Today at ${timeStr}`;
  return `${dateObj.toLocaleDateString([], { month: "short", day: "numeric" })} at ${timeStr}`;
}

export function parseLeadJsonRecord(val: any): Record<string, string> {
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
}

export function mapDbLeadToNegotiationLead(l: any): NegotiationLead {
  const scheduledStep = (l.stepsHistory || []).find((s: any) => s.status === "scheduled");
  const parsedFormats = parseLeadJsonArray(l.publishingFormats);
  const parsedPlatforms = parseLeadJsonArray(l.publishingPlatforms);
  const parsedBookStages = parseLeadJsonRecord(l.bookStagesJson);
  const parsedServices = parseLeadJsonArray(l.servicesSelected);
  const parsedAltPhones = parseLeadJsonArray(l.alternatePhones);
  const parsedAltEmails = parseLeadJsonArray(l.alternateEmails);
  const formattedExpectedDate = l.expectedPurchaseDate
    ? new Date(l.expectedPurchaseDate).toISOString().split("T")[0]
    : null;

  const mappedBooks = Array.isArray(l.books)
    ? l.books.map((b: any) => ({
        id: b.id,
        title: b.title,
        genre: b.genre,
        currentStage: b.currentStage,
        estimatedWordCount: b.estimatedWordCount || 0,
        targetWordCount: b.targetWordCount || b.estimatedWordCount || 0,
        publishingGoal: b.publishingGoal || undefined,
        publishingFormats: parseLeadJsonArray(b.publishingFormats),
        publishingPlatforms: parseLeadJsonArray(b.publishingPlatforms),
        bookCoverStatus: b.bookCoverStatus || undefined,
        bookStages: parseLeadJsonRecord(b.bookStagesJson),
      }))
    : [];

  const fullLeadRecord: LeadRecord = {
    id: l.id,
    visitorId: l.visitorId || undefined,
    fullName: l.authorName,
    isAuthor: l.isAuthor !== undefined ? Boolean(l.isAuthor) : true,
    clientRole: l.clientRole || undefined,
    authorNameActual: l.authorNameActual || undefined,
    contactRelationDetail: l.contactRelationDetail || undefined,
    secondaryContactName: l.secondaryContactName || undefined,
    secondaryContactRelation: l.secondaryContactRelation || undefined,
    businessName: l.businessName || undefined,
    contactDesignation: l.contactDesignation || undefined,
    decisionMakerRole: l.decisionMakerRole || undefined,
    phoneNumber: l.phoneNumber || "",
    alternatePhones: parsedAltPhones,
    emailAddress: l.emailAddress || "",
    alternateEmails: parsedAltEmails,
    locationCity: l.locationCity || "",
    locationState: l.locationState || "",
    locationCountry: l.locationCountry || undefined,
    timeZone: l.timeZone || "EDT",
    genre: l.genre || "General Publishing",
    currentWordCount: l.currentWordCount || l.wordCount || 0,
    targetWordCount: l.wordCount || 0,
    wordCountStatus: l.wordCountStatus || "known",
    publishingFormats: parsedFormats,
    publishingPlatforms: parsedPlatforms,
    bookCoverStatus: l.bookCoverStatus || mappedBooks[0]?.bookCoverStatus || "",
    bookStages: Object.keys(parsedBookStages).length > 0 ? parsedBookStages : (mappedBooks[0]?.bookStages || {}),
    servicesSelected: parsedServices,
    books: mappedBooks,
    dealValue: Number(l.dealValue) || 0,
    dealValueStatus: l.dealValueStatus || "fixed",
    depositRequirement: Number(l.depositRequirement) || 0,
    paymentType: l.paymentType || "full",
    paymentPlanTbd: Boolean(l.paymentPlanTbd),
    paymentPlanTenure: l.paymentPlanTenure || null,
    paymentPlanMilestones: l.paymentPlanMilestones || null,
    purchaseIntent: l.purchaseIntent || null,
    expectedPurchaseDate: formattedExpectedDate,
    expectedPurchaseNote: l.expectedPurchaseNote || null,
    targetBrand: l.brandName,
    assignedCloserId: l.closerId || undefined,
    assignedPersona: l.closerPersona,
    leadSource: l.leadSource || (l.visitorId ? "Inbound Live Chat" : "Manual Intake"),
    referralSource: l.referralSource || null,
    searchKeyword: l.searchKeyword || null,
    landingUrl: l.landingUrl || null,
    firstVisitAt: l.firstVisitAt ? new Date(l.firstVisitAt).toISOString() : null,
    visitMetadataJson: l.visitMetadataJson || null,
    routingDestination: l.routingDestination || "myself",
    pipelineStage: l.pipelineStage || "Hot Assigned",
    keyHurdleNote: l.keyHurdleNote || "",
    followupSlaDeadline: l.followupSlaDeadline ? new Date(l.followupSlaDeadline).toISOString() : "",
    chatHistory: l.chatHistory || undefined,
    createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : "",
    updatedAt: l.updatedAt ? new Date(l.updatedAt).toISOString() : "",
  };

  return {
    id: l.id,
    visitorId: l.visitorId || undefined,
    leadRecord: fullLeadRecord,
    referenceNumber: l.referenceNumber || undefined,
    authorName: l.authorName,
    phoneNumber: l.phoneNumber || "",
    emailAddress: l.emailAddress || "",
    locationCity: l.locationCity || "",
    locationState: l.locationState || "",
    locationCountry: l.locationCountry || undefined,
    locationStateOrCountry: (() => {
      const st = (l.locationState || "").trim();
      const country = (l.locationCountry || (st ? inferCountryFromLocation(null, st, l.timeZone, l.phoneNumber) : "")).trim();
      if (st && country && country !== "Other / International") {
        const shortCountry = country === "United States" ? "USA" : country === "United Kingdom" ? "UK" : country;
        return `${st}, ${shortCountry}`;
      }
      return st || country;
    })(),
    timeZone: l.timeZone || "EDT",
    brandId: l.brandId || undefined,
    brandName: l.brandName,
    closerPersona: l.closerPersona,
    closerId: l.closerId || undefined,
    genre: l.genre,
    currentWordCount: l.currentWordCount || 0,
    wordCount: l.wordCount || 0,
    wordCountStatus: l.wordCountStatus || "known",
    publishingFormats: parsedFormats,
    publishingPlatforms: parsedPlatforms,
    bookCoverStatus: l.bookCoverStatus || mappedBooks[0]?.bookCoverStatus || undefined,
    bookStages: Object.keys(parsedBookStages).length > 0 ? parsedBookStages : (mappedBooks[0]?.bookStages || {}),
    servicesSelected: parsedServices,
    routingDestination: l.routingDestination || "myself",
    dealValue: Number(l.dealValue) || 0,
    dealValueStatus: l.dealValueStatus || "fixed",
    depositRequirement: Number(l.depositRequirement) || 0,
    paymentType: l.paymentType || "full",
    paymentPlanTbd: Boolean(l.paymentPlanTbd),
    paymentPlanTenure: l.paymentPlanTenure || null,
    paymentPlanMilestones: l.paymentPlanMilestones || null,
    purchaseIntent: l.purchaseIntent || null,
    isAuthor: l.isAuthor !== undefined ? Boolean(l.isAuthor) : true,
    clientRole: l.clientRole || null,
    authorNameActual: l.authorNameActual || null,
    contactRelationDetail: l.contactRelationDetail || null,
    secondaryContactName: l.secondaryContactName || null,
    secondaryContactRelation: l.secondaryContactRelation || null,
    businessName: l.businessName || null,
    contactDesignation: l.contactDesignation || null,
    decisionMakerRole: l.decisionMakerRole || null,
    alternatePhones: parsedAltPhones,
    alternateEmails: parsedAltEmails,
    expectedPurchaseDate: formattedExpectedDate,
    expectedPurchaseNote: l.expectedPurchaseNote || null,
    pipelineStage: l.pipelineStage,
    campaignCategoryId: l.campaignCategoryId ?? null,
    campaignCategoryName: l.campaignCategory?.name || null,
    doNotCall: Boolean(l.doNotCall),
    smsOptOut: Boolean(l.smsOptOut),
    emailOptOut: Boolean(l.emailOptOut),
    chatHistory: l.chatHistory || undefined,
    books: mappedBooks,
    leadSource: l.leadSource,
    referralSource: l.referralSource || null,
    searchKeyword: l.searchKeyword || null,
    landingUrl: l.landingUrl || null,
    firstVisitAt: l.firstVisitAt ? new Date(l.firstVisitAt).toISOString() : null,
    visitMetadataJson: l.visitMetadataJson || null,
    keyHurdleNote: l.keyHurdleNote,
    followupSlaDeadline: l.followupSlaDeadline
      ? new Date(l.followupSlaDeadline).toLocaleDateString([], {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : undefined,
    createdAt: l.createdAt
      ? new Date(l.createdAt).toLocaleDateString([], {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : undefined,
    releasedToPoolAt: l.releasedToPoolAt
      ? new Date(l.releasedToPoolAt).toLocaleDateString([], {
          month: "short",
          day: "numeric",
        })
      : undefined,
    releasedByPersona: l.releasedByPersona || undefined,
    releaseReason: l.releaseReason || undefined,
    handOffNotes: l.handOffNotes || undefined,
    nextStep: scheduledStep
      ? {
          id: scheduledStep.id,
          authorName: l.authorName,
          brandName: l.brandName,
          closerPersona: scheduledStep.closerPersona || l.closerPersona,
          channel: scheduledStep.channel,
          purpose: scheduledStep.purpose || null,
          priority: scheduledStep.priority || null,
          campaignTag: scheduledStep.campaignTag || null,
          scheduledAt: formatScheduledStepTime(scheduledStep.scheduledAt),
          plannedAction: scheduledStep.plannedAction,
          notes: scheduledStep.notes || "",
          status: "scheduled",
          createdAt: scheduledStep.createdAt,
        }
      : undefined,
    stepsHistory: (l.stepsHistory || []).map((s: any) => ({
      id: s.id,
      authorName: s.authorName,
      brandName: s.brandName,
      closerPersona: s.closerPersona,
      channel: s.channel,
      purpose: s.purpose || null,
      priority: s.priority || null,
      campaignTag: s.campaignTag || null,
      scheduledAt: formatScheduledStepTime(s.scheduledAt),
      plannedAction: s.plannedAction,
      status: s.status,
      outcomeType: s.outcomeType || (s.status === "completed" ? "Completed" : undefined),
      notes: s.notes || "",
      loggedAt: s.loggedAt
        ? formatScheduledStepTime(s.loggedAt)
        : s.createdAt
        ? formatScheduledStepTime(s.createdAt)
        : undefined,
      createdAt: s.createdAt,
    })),
    interactions: Array.isArray(l.interactions)
      ? l.interactions
          .filter((item: any) => item.type !== "lifecycle")
          .map((item: any): LeadInteractionItem => ({
            id: item.id,
            leadId: item.leadId || l.id,
            type: item.type,
            direction: item.direction || "outbound",
            channel: item.channel,
            summary: item.summary,
            details: item.details || null,
            outcome: item.outcome || null,
            sentiment: item.sentiment || null,
            objectionCategory: item.objectionCategory || null,
            campaignSegment: item.campaignSegment || null,
            campaignName: item.campaignName || null,
            brandId: item.brandId || l.brandId || null,
            brandName: item.brandName || l.brandName || null,
            repRealName: item.repRealName || null,
            pseudonym: item.pseudonym || null,
            actorName: item.actorName || l.closerPersona,
            rawTranscript: item.rawTranscript || null,
            aiSummaryPointsJson: item.aiSummaryPointsJson || null,
            occurredAt: formatScheduledStepTime(item.occurredAt || item.createdAt),
            occurredAtRaw: item.occurredAt ? new Date(item.occurredAt).toISOString() : undefined,
            createdAt: item.createdAt ? new Date(item.createdAt).toISOString() : undefined,
          }))
      : [],
    updatedAt: new Date(l.updatedAt).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
}

const BASE_STORAGE_KEY = "publishflow_negotiation_leads_v1";
const LEGACY_STORAGE_KEY = "omnipublish_negotiation_leads_v1";
const EVENT_NAME = "publishflow_leads_updated";
let activeTenantKey = "omni-tenant-01";

function getStorageKey(): string {
  return `${BASE_STORAGE_KEY}_${activeTenantKey}`;
}

export function setLeadStorageTenant(tenantId?: string | null): void {
  const next = (tenantId || "omni-tenant-01").trim() || "omni-tenant-01";
  activeTenantKey = next;
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {}
  }
}

export function clearStoredNegotiationLeads(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(getStorageKey());
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: [] }));
  } catch {}
}

/**
 * Retrieve current negotiation leads from tenant-scoped localStorage cache.
 */
export function getStoredNegotiationLeads(): NegotiationLead[] {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const raw = localStorage.getItem(getStorageKey());
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      let modified = false;
      const sanitized: NegotiationLead[] = parsed
        .filter((lead: any) => !lead.id?.startsWith("neg-10")) // filter out legacy hardcoded mock leads
        .map((lead: any) => {
          if (lead.nextStep && (lead.nextStep.channel === "Zoom / Video Call" || lead.nextStep.channel === "Zoom")) {
            lead.nextStep.channel = "Phone Call";
            delete lead.nextStep.meetingUrl;
            modified = true;
          }
          if (Array.isArray(lead.stepsHistory)) {
            lead.stepsHistory = lead.stepsHistory.map((step: any) => {
              if (step.channel === "Zoom / Video Call" || step.channel === "Zoom") {
                modified = true;
                const { meetingUrl, ...rest } = step;
                return { ...rest, channel: "Phone Call" };
              }
              return step;
            });
          }
          return lead as NegotiationLead;
        });
      if (modified || sanitized.length !== parsed.length) {
        localStorage.setItem(getStorageKey(), JSON.stringify(sanitized));
      }
      return sanitized;
    }
    return [];
  } catch (err) {
    console.error("Failed to load leads from localStorage:", err);
    return [];
  }
}

/**
 * Persist negotiation leads to tenant-scoped localStorage and broadcast event across components.
 */
export function saveStoredNegotiationLeads(leads: NegotiationLead[]): void {
  if (typeof window === "undefined") return;

  try {
    localStorage.setItem(getStorageKey(), JSON.stringify(leads));
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: leads }));
  } catch (err) {
    console.error("Failed to save leads to localStorage:", err);
  }
}

/**
 * Subscribe to changes in negotiation leads.
 */
export function subscribeToLeadUpdates(callback: (leads: NegotiationLead[]) => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<NegotiationLead[]>;
    if (customEvent.detail) {
      callback(customEvent.detail);
    } else {
      callback(getStoredNegotiationLeads());
    }
  };

  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener("storage", handler);

  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener("storage", handler);
  };
}

/**
 * Move / Release a lead to the Cold Lead Pool.
 */
export function releaseLeadToColdPool(
  leadId: string,
  releaseReason: string,
  handOffNotes: string,
  releasedByPersona: string
): NegotiationLead[] {
  const currentLeads = getStoredNegotiationLeads();

  const releaseStep: FollowupStep = {
    id: `flw-rel-${Date.now()}`,
    leadId: leadId,
    authorName: "",
    brandName: "",
    closerPersona: releasedByPersona,
    channel: "Phone Call",
    scheduledAt: "Completed Today",
    plannedAction: `Released to Cold Lead Pool — ${releaseReason}`,
    status: "completed",
    outcomeType: "Released to Cold Lead Pool",
    notes: `Lead released to Cold Lead Pool by ${releasedByPersona}. Reason: ${releaseReason}. Hand-off advice: "${handOffNotes}"`,
    loggedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    createdAt: new Date().toISOString(),
  };

  const updated = currentLeads.map(lead => {
    if (lead.id !== leadId) return lead;

    releaseStep.authorName = lead.authorName;
    releaseStep.brandName = lead.brandName;

    return {
      ...lead,
      pipelineStage: "Cold Lead Pool" as const,
      nextStep: undefined,
      stepsHistory: [releaseStep, ...lead.stepsHistory],
      releasedToPoolAt: new Date().toLocaleDateString([], { month: "short", day: "numeric" }),
      releasedByPersona,
      releaseReason,
      handOffNotes,
      updatedAt: "Just now",
    };
  });

  saveStoredNegotiationLeads(updated);
  return updated;
}

/**
 * Claim and revive a cold lead from the pool.
 */
export function claimLeadFromColdPool(
  leadId: string,
  claimingPersona: string,
  claimingUserId?: string
): NegotiationLead[] {
  const currentLeads = getStoredNegotiationLeads();

  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  tomorrow.setHours(10, 0, 0, 0);
  const scheduledTimeStr = `Tomorrow at 10:00 AM`;

  const claimStep: FollowupStep = {
    id: `flw-claim-${Date.now()}`,
    leadId: leadId,
    authorName: "",
    brandName: "",
    closerPersona: claimingPersona,
    channel: "Phone Call",
    scheduledAt: scheduledTimeStr,
    plannedAction: `Revival Touchpoint (Phone Call) — Re-engage author with fresh angle under ${claimingPersona}`,
    status: "scheduled",
    createdAt: new Date().toISOString(),
  };

  const claimHistoryStep: FollowupStep = {
    id: `flw-claim-hist-${Date.now()}`,
    leadId: leadId,
    authorName: "",
    brandName: "",
    closerPersona: claimingPersona,
    channel: "Phone Call",
    scheduledAt: "Completed Today",
    plannedAction: `Claimed from Cold Lead Pool by ${claimingPersona}`,
    status: "completed",
    outcomeType: "Claimed from Cold Lead Pool",
    notes: `Lead claimed from Cold Lead Pool by ${claimingPersona}. Stalled negotiation reactivated; initial discovery call scheduled for tomorrow morning.`,
    loggedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    createdAt: new Date().toISOString(),
  };

  const updated = currentLeads.map(lead => {
    if (lead.id !== leadId) return lead;

    claimStep.authorName = lead.authorName;
    claimStep.brandName = lead.brandName;
    claimHistoryStep.authorName = lead.authorName;
    claimHistoryStep.brandName = lead.brandName;

    return {
      ...lead,
      closerPersona: claimingPersona,
      closerId: claimingUserId || lead.closerId,
      pipelineStage: "Hot Assigned" as const,
      nextStep: claimStep,
      stepsHistory: [claimHistoryStep, ...lead.stepsHistory],
      updatedAt: "Just now",
    };
  });

  saveStoredNegotiationLeads(updated);
  return updated;
}

/**
 * Claim cold leads into either Follow-ups ("Hot Assigned") or Campaigns ("Campaigns").
 */
export function claimLeadsToCampaigns(
  leadIds: string[],
  claimingPersona: string,
  claimingUserId?: string,
  destination: "campaigns" | "followups" = "campaigns",
  categoryId?: string | null,
  categoryName?: string | null
): NegotiationLead[] {
  const currentLeads = getStoredNegotiationLeads();
  const idSet = new Set(leadIds);
  const nextStage = destination === "followups" ? "Hot Assigned" : "Campaigns";

  const updated = currentLeads.map(lead => {
    if (!idSet.has(lead.id)) return lead;

    const claimHistoryStep: FollowupStep = {
      id: `flw-claim-${Date.now()}-${lead.id}`,
      leadId: lead.id,
      authorName: lead.authorName,
      brandName: lead.brandName,
      closerPersona: claimingPersona,
      channel: destination === "followups" ? "Phone Call" : "Email",
      scheduledAt: "Completed Today",
      plannedAction:
        destination === "followups"
          ? "Claimed from Lead Pool into Follow-ups"
          : `Claimed from Lead Pool into Campaigns (${categoryName || "Unassigned"})`,
      status: "completed",
      outcomeType: "Claimed from Cold Lead Pool",
      notes: `Claimed by ${claimingPersona} into ${destination === "followups" ? "Follow-ups" : `Campaigns (${categoryName || "Unassigned"})`}.`,
      loggedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      createdAt: new Date().toISOString(),
    };

    return {
      ...lead,
      closerPersona: claimingPersona,
      closerId: claimingUserId || lead.closerId,
      pipelineStage: nextStage as any,
      campaignCategoryId: destination === "campaigns" ? (categoryId ?? null) : null,
      campaignCategoryName: destination === "campaigns" ? (categoryName || null) : null,
      stepsHistory: [claimHistoryStep, ...(lead.stepsHistory || [])],
      updatedAt: "Just now",
    };
  });

  saveStoredNegotiationLeads(updated);
  return updated;
}
