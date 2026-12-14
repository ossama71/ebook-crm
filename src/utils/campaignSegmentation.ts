import { NegotiationLead, OutreachCampaignItem, CampaignExecutionLogItem } from "@/types/radar";
import { evaluateLeadTimeWindow, WindowCheckResult } from "./timezoneWindow";

export interface LeadCampaignAttemptSummary {
  totalCalls: number;
  lastCallOutcome: string | null;
  lastCallAt: string | null;
  totalTexts: number;
  lastTextAt: string | null;
  totalEmails: number;
  lastEmailAt: string | null;
  campaignAttempts: number;
  lastCampaignOutcome: string | null;
  lastCampaignStatus: string | null;
}

export function getLeadAttemptSummary(
  lead: NegotiationLead,
  campaign?: OutreachCampaignItem | null
): LeadCampaignAttemptSummary {
  const interactions = lead.interactions || [];
  const callInts = interactions.filter(
    (i) => i.type === "call_outbound" || i.type === "call_inbound"
  );
  const textInts = interactions.filter(
    (i) => i.type === "sms_outbound" || i.type === "sms_inbound"
  );
  const emailInts = interactions.filter((i) => i.type === "email_sent");

  const campLogs: CampaignExecutionLogItem[] = (campaign?.executions || []).filter(
    (e) => e.leadId === lead.id && e.status !== "skipped"
  );

  return {
    totalCalls: callInts.length,
    lastCallOutcome: callInts[0]?.outcome || callInts[0]?.summary || null,
    lastCallAt: callInts[0]?.occurredAt || null,
    totalTexts: textInts.length,
    lastTextAt: textInts[0]?.occurredAt || null,
    totalEmails: emailInts.length,
    lastEmailAt: emailInts[0]?.occurredAt || null,
    campaignAttempts: campLogs.length,
    lastCampaignOutcome: campLogs[0]?.outcome || null,
    lastCampaignStatus: campLogs[0]?.status || null,
  };
}

export interface LeadEligibilityResult {
  lead: NegotiationLead;
  eligible: boolean;
  skipReason: string | null;
  attempts: LeadCampaignAttemptSummary;
  tzCheck: WindowCheckResult;
}

export function evaluateCampaignLeadEligibility(
  lead: NegotiationLead,
  campaign: OutreachCampaignItem,
  options?: { ignoreTimeWindow?: boolean; stepNumber?: number }
): LeadEligibilityResult {
  const cfg = campaign.config || {};
  const attempts = getLeadAttemptSummary(lead, campaign);

  if (campaign.channel === "call") {
    const tzCheck = evaluateLeadTimeWindow(lead, {
      enabled: Boolean(cfg.enableTzWindow),
      windowStart: cfg.tzWindowStart || "09:00",
      windowEnd: cfg.tzWindowEnd || "18:00",
      skipWeekends: Boolean(cfg.skipWeekends),
    });

    if (lead.doNotCall) {
      return { lead, eligible: false, skipReason: "DNC Flagged", attempts, tzCheck };
    }
    if (!lead.phoneNumber?.trim()) {
      return { lead, eligible: false, skipReason: "Missing Phone", attempts, tzCheck };
    }
    const maxAttempts = Number(cfg.maxCallAttempts || 0);
    if (maxAttempts > 0 && attempts.campaignAttempts >= maxAttempts) {
      return {
        lead,
        eligible: false,
        skipReason: `Max Attempts (${attempts.campaignAttempts}/${maxAttempts})`,
        attempts,
        tzCheck,
      };
    }
    if (
      !options?.ignoreTimeWindow &&
      cfg.enableTzWindow &&
      cfg.tzOutsideBehavior === "skip_auto" &&
      !tzCheck.inWindow
    ) {
      return {
        lead,
        eligible: false,
        skipReason: tzCheck.reason,
        attempts,
        tzCheck,
      };
    }
    return { lead, eligible: true, skipReason: null, attempts, tzCheck };
  }

  if (campaign.channel === "text") {
    const tzCheck = evaluateLeadTimeWindow(lead, {
      enabled: cfg.smsWindow === "business_hours",
      windowStart: cfg.tzWindowStart || "09:00",
      windowEnd: cfg.tzWindowEnd || "19:00",
      skipWeekends: Boolean(cfg.skipWeekends),
    });

    if (lead.smsOptOut || lead.doNotCall) {
      return { lead, eligible: false, skipReason: "Opted Out / DNC", attempts, tzCheck };
    }
    if (!lead.phoneNumber?.trim()) {
      return { lead, eligible: false, skipReason: "Missing Phone", attempts, tzCheck };
    }
    const maxSms = Number(cfg.maxSmsAttempts || 0);
    if (maxSms > 0 && attempts.campaignAttempts >= maxSms) {
      return {
        lead,
        eligible: false,
        skipReason: `Max Texts (${attempts.campaignAttempts}/${maxSms})`,
        attempts,
        tzCheck,
      };
    }
    if (
      !options?.ignoreTimeWindow &&
      cfg.smsWindow === "business_hours" &&
      cfg.enforceQuietHoursSkip !== false &&
      !tzCheck.inWindow
    ) {
      return {
        lead,
        eligible: false,
        skipReason: `Quiet Hours (${tzCheck.localTimeLabel})`,
        attempts,
        tzCheck,
      };
    }
    return { lead, eligible: true, skipReason: null, attempts, tzCheck };
  }

  // Email channel
  const tzCheck = evaluateLeadTimeWindow(lead, { enabled: false });

  if (lead.emailOptOut) {
    return { lead, eligible: false, skipReason: "Unsubscribed", attempts, tzCheck };
  }
  if (!lead.emailAddress?.trim() || !lead.emailAddress.includes("@")) {
    return { lead, eligible: false, skipReason: "Invalid/Missing Email", attempts, tzCheck };
  }
  if (cfg.emailFilters && typeof evaluateEmailAudienceFilters === "function") {
    const filterReason = evaluateEmailAudienceFilters(lead, cfg.emailFilters);
    if (filterReason) {
      return { lead, eligible: false, skipReason: filterReason, attempts, tzCheck };
    }
  }

  return { lead, eligible: true, skipReason: null, attempts, tzCheck };
}

export interface LeadMergeFieldOption {
  token: string;
  label: string;
  sample: string;
}

export interface LeadMergeFieldGroup {
  group: string;
  fields: LeadMergeFieldOption[];
}

export const LEAD_MERGE_FIELD_GROUPS: LeadMergeFieldGroup[] = [
  {
    group: "Contact & Identity",
    fields: [
      { token: "{{author_first_name}}", label: "First Name", sample: "Jane" },
      { token: "{{author_name}}", label: "Primary Contact Full Name", sample: "Jane Austen" },
      { token: "{{phone_number}}", label: "Phone Number", sample: "+1 (555) 123-4567" },
      { token: "{{email_address}}", label: "Email Address", sample: "jane@example.com" },
      { token: "{{reference_number}}", label: "Reference #", sample: "APX-48201" },
      { token: "{{client_role}}", label: "Contact Role / Relation", sample: "Direct Author" },
      { token: "{{actual_author_name}}", label: "Actual Author Name (if Rep)", sample: "Jane Austen" },
      { token: "{{contact_relation_detail}}", label: "Relation Details", sample: "Executive Assistant" },
      { token: "{{secondary_contact_name}}", label: "Additional Person Name", sample: "Cassandra Austen" },
      { token: "{{secondary_contact_relation}}", label: "Additional Person Relation", sample: "Sister" },
      { token: "{{business_name}}", label: "Business / Organization Name", sample: "Austen Literary LLC" },
      { token: "{{contact_designation}}", label: "Contact Designation / Title", sample: "Managing Director" },
      { token: "{{decision_maker_role}}", label: "Decision-Maker Authority", sample: "Primary Decision Maker" },
    ],
  },
  {
    group: "Location & Timezone",
    fields: [
      { token: "{{city}}", label: "City", sample: "Austin" },
      { token: "{{state_province}}", label: "State / Province", sample: "TX" },
      { token: "{{country}}", label: "Country", sample: "United States" },
      { token: "{{full_location}}", label: "Full Location (City, State, Country)", sample: "Austin, TX, United States" },
      { token: "{{time_zone}}", label: "Time Zone", sample: "CST" },
    ],
  },
  {
    group: "Manuscript & Book Projects",
    fields: [
      { token: "{{book_title}}", label: "Primary Book Title", sample: "Echoes of Tomorrow" },
      { token: "{{all_book_titles}}", label: "All Book Titles", sample: "Echoes of Tomorrow, Book 2" },
      { token: "{{books_count}}", label: "Number of Book Projects", sample: "2" },
      { token: "{{genre}}", label: "Genre", sample: "Epic Fantasy" },
      { token: "{{word_count}}", label: "Target Word Count", sample: "65,000" },
      { token: "{{current_word_count}}", label: "Current Word Count", sample: "32,000" },
      { token: "{{word_count_status}}", label: "Word Count Status", sample: "Known" },
      { token: "{{publishing_goal}}", label: "Publishing Goal", sample: "Amazon KDP + Hardcover" },
      { token: "{{publishing_platforms}}", label: "Publishing Platforms", sample: "Amazon KDP, IngramSpark" },
      { token: "{{publishing_formats}}", label: "Publishing Formats", sample: "eBook, Paperback, Hardcover" },
      { token: "{{book_stages}}", label: "Book Stage(s)", sample: "Manuscript Completed; Cover Pending" },
      { token: "{{services}}", label: "Selected Services", sample: "Developmental Editing, Cover Design" },
    ],
  },
  {
    group: "Deal Economics & Purchase Intent",
    fields: [
      { token: "{{deal_value}}", label: "Deal Value", sample: "$3,500" },
      { token: "{{deposit_amount}}", label: "Upfront / Deposit Amount", sample: "$1,000" },
      { token: "{{payment_type}}", label: "Payment Type (Full / Plan)", sample: "Payment Plan" },
      { token: "{{payment_plan_tenure}}", label: "Payment Plan Tenure", sample: "3 Months" },
      { token: "{{payment_plan_milestones}}", label: "Payment Milestones", sample: "50% Upfront / 50% Draft" },
      { token: "{{purchase_intent}}", label: "Purchase Intent", sample: "Buy Later — Needs Review" },
      { token: "{{expected_purchase_date}}", label: "Expected Purchase Date", sample: "May 15, 2026" },
      { token: "{{expected_purchase_note}}", label: "Purchase Intent Reason / Note", sample: "Waiting on Q2 budget" },
    ],
  },
  {
    group: "Pipeline, Follow-up & Pool",
    fields: [
      { token: "{{pipeline_stage}}", label: "Pipeline Stage", sample: "Campaigns" },
      { token: "{{lead_source}}", label: "Lead Source", sample: "Manual Entry" },
      { token: "{{key_hurdle_note}}", label: "Key Hurdle / Notes", sample: "Prefers afternoon calls" },
      { token: "{{followup_sla_deadline}}", label: "Follow-up SLA Deadline", sample: "May 20, 2026" },
      { token: "{{released_by}}", label: "Released to Pool By", sample: "Taylor Vance" },
      { token: "{{release_reason}}", label: "Pool Release Reason", sample: "Seasonal Hold" },
      { token: "{{handoff_notes}}", label: "Hand-Off Notes", sample: "Warm prospect from Q1" },
    ],
  },
  {
    group: "Brand & Representative",
    fields: [
      { token: "{{brand_name}}", label: "Brand Name", sample: "Apex Publishers" },
      { token: "{{closer_persona}}", label: "Rep / Persona Name", sample: "Taylor Vance" },
      { token: "{{closer_did}}", label: "Rep Virtual DID / Phone", sample: "+1 (302) 555-0100" },
    ],
  },
];

export const ALL_LEAD_MERGE_FIELDS: LeadMergeFieldOption[] = LEAD_MERGE_FIELD_GROUPS.flatMap(
  (g) => g.fields
);

export function evaluateEmailAudienceFilters(
  lead: Record<string, any>,
  cfg: Record<string, any> = {}
): string | null {
  if (cfg.filterGenre && cfg.filterGenre !== "all") {
    if (!(lead.genre || "").toLowerCase().includes(String(cfg.filterGenre).toLowerCase())) {
      return `Genre != ${cfg.filterGenre}`;
    }
  }
  if (cfg.filterMinDealValue && Number(cfg.filterMinDealValue) > 0) {
    if ((Number(lead.dealValue) || 0) < Number(cfg.filterMinDealValue)) {
      return `Deal < $${Number(cfg.filterMinDealValue).toLocaleString()}`;
    }
  }
  if (cfg.filterWordCountStatus && cfg.filterWordCountStatus !== "all") {
    if ((lead.wordCountStatus || "known") !== cfg.filterWordCountStatus) {
      return `WC Status != ${cfg.filterWordCountStatus}`;
    }
  }
  if (cfg.filterCountry && cfg.filterCountry !== "all") {
    const c = String(lead.locationCountry || "").toLowerCase();
    if (!c.includes(String(cfg.filterCountry).toLowerCase())) {
      return `Country != ${cfg.filterCountry}`;
    }
  }
  if (cfg.filterIsAuthor && cfg.filterIsAuthor !== "all") {
    const isDirectAuthor = lead.isAuthor !== false;
    if (cfg.filterIsAuthor === "author_only" && !isDirectAuthor) {
      return "Rep/Business Lead (Author Only Filter)";
    }
    if (cfg.filterIsAuthor === "rep_business" && isDirectAuthor) {
      return "Direct Author (Rep/Business Only Filter)";
    }
  }
  if (cfg.filterPaymentType && cfg.filterPaymentType !== "all") {
    if ((lead.paymentType || "full") !== cfg.filterPaymentType) {
      return `Payment != ${cfg.filterPaymentType}`;
    }
  }
  if (cfg.filterPurchaseIntent && cfg.filterPurchaseIntent !== "all") {
    const intent = String(lead.purchaseIntent || "").toLowerCase();
    if (!intent.includes(String(cfg.filterPurchaseIntent).toLowerCase())) {
      return `Intent != ${cfg.filterPurchaseIntent}`;
    }
  }
  if (cfg.filterServiceOrPlatform && cfg.filterServiceOrPlatform !== "all") {
    const needle = String(cfg.filterServiceOrPlatform).toLowerCase();
    const pool = [
      ...parseStringArray(lead.servicesSelected),
      ...parseStringArray(lead.publishingPlatforms),
      ...(Array.isArray(lead.books)
        ? lead.books.flatMap((b: any) => parseStringArray(b?.publishingPlatforms))
        : []),
    ]
      .join(" ")
      .toLowerCase();
    if (!pool.includes(needle)) {
      return `Missing ${cfg.filterServiceOrPlatform}`;
    }
  }
  return null;
}

function parseStringArray(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((v) => String(v || "").trim()).filter(Boolean);
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((v) => String(v || "").trim()).filter(Boolean);
        }
      } catch {}
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function formatBookStagesValue(lead: any): string {
  const fromJson = (raw: unknown): string[] => {
    if (!raw) return [];
    const obj =
      typeof raw === "string"
        ? (() => {
            try {
              return JSON.parse(raw);
            } catch {
              return null;
            }
          })()
        : raw;
    if (!obj || typeof obj !== "object") return [];
    return Object.entries(obj as Record<string, unknown>)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}: ${String(v)}`);
  };

  const parts: string[] = [];
  const leadStages = fromJson(lead?.bookStages || lead?.bookStagesJson);
  if (leadStages.length > 0) parts.push(...leadStages);
  if (Array.isArray(lead?.books)) {
    for (const b of lead.books) {
      if (b?.currentStage) parts.push(b.currentStage);
      const bs = fromJson(b?.bookStages || b?.bookStagesJson);
      for (const item of bs) {
        if (!parts.includes(item)) parts.push(item);
      }
    }
  }
  return parts.join("; ");
}

function formatDateValue(val: unknown): string {
  if (!val) return "";
  const d = val instanceof Date ? val : new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatWordCountStatus(status: unknown): string {
  switch (String(status || "")) {
    case "in_writing_unpredictable":
      return "In Writing (Cannot Predict)";
    case "early_concept":
      return "Early Concept / Outline";
    case "approximate":
      return "Approximate Estimate";
    case "tbd":
      return "To Be Decided";
    case "na":
      return "Not Applicable";
    case "known":
      return "Known";
    default:
      return status ? String(status) : "";
  }
}

export function renderCampaignTextTokens(
  template: string,
  lead: NegotiationLead | Record<string, any>,
  persona: string,
  extra?: {
    brandName?: string | null;
    closerDid?: string | null;
    ctaLink?: string | null;
    closerEmail?: string | null;
    index?: number;
  }
): string {
  if (!template) return "";
  const l = lead as any;
  const authorFullName = String(l.authorName || "Author").trim() || "Author";
  const firstName = authorFullName.split(/\s+/)[0] || "Author";
  const books: any[] = Array.isArray(l.books) ? l.books : [];
  const bookTitles = books.map((b) => String(b?.title || "").trim()).filter(Boolean);
  const bookTitle = bookTitles[0] || `${l.genre || "Publishing"} Manuscript`;
  const allBookTitles = bookTitles.join(", ") || bookTitle;

  const dealVal =
    l.dealValueStatus === "tbd"
      ? "To Be Decided"
      : l.dealValueStatus === "na"
      ? "N/A"
      : l.dealValue
      ? `$${Number(l.dealValue).toLocaleString()}`
      : "$0";
  const depositVal = l.paymentPlanTbd
    ? "To Be Decided"
    : l.depositRequirement
    ? `$${Number(l.depositRequirement).toLocaleString()}`
    : "$0";
  const paymentTypeLabel =
    l.paymentType === "plan"
      ? "Payment Plan"
      : l.paymentType === "tbd"
      ? "To Be Decided"
      : l.paymentType === "na"
      ? "N/A"
      : "Full Payment";

  const city = String(l.locationCity || "").trim();
  const state = String(l.locationState || "").trim();
  const country = String(l.locationCountry || "").trim();
  const fullLocation = [city, state, country].filter(Boolean).join(", ");

  const platforms = [
    ...parseStringArray(l.publishingPlatforms),
    ...books.flatMap((b) => parseStringArray(b?.publishingPlatforms)),
  ].filter((v, i, arr) => arr.indexOf(v) === i);

  const formats = [
    ...parseStringArray(l.publishingFormats),
    ...books.flatMap((b) => parseStringArray(b?.publishingFormats)),
  ].filter((v, i, arr) => arr.indexOf(v) === i);

  const services = parseStringArray(l.servicesSelected);
  const wordCountVal =
    l.wordCount && Number(l.wordCount) > 0
      ? Number(l.wordCount).toLocaleString()
      : l.books?.[0]?.estimatedWordCount
      ? Number(l.books[0].estimatedWordCount).toLocaleString()
      : formatWordCountStatus(l.wordCountStatus) || "N/A";
  const currentWordCountVal =
    l.currentWordCount && Number(l.currentWordCount) > 0
      ? Number(l.currentWordCount).toLocaleString()
      : "0";

  const personaName = persona || l.closerPersona || "Acquisitions Consultant";
  const brandName = extra?.brandName || l.brandName || "Publishing Desk";
  const ctaLink = extra?.ctaLink || "";

  const tokenMap: Record<string, string> = {
    author_name: authorFullName,
    author_first_name: firstName,
    phone_number: String(l.phoneNumber || ""),
    author_phone: String(l.phoneNumber || ""),
    email_address: String(l.emailAddress || ""),
    author_email: String(l.emailAddress || ""),
    reference_number: String(l.referenceNumber || ""),
    client_role: String(l.clientRole || (l.isAuthor === false ? "Representative" : "Direct Author")),
    actual_author_name: String(l.authorNameActual || authorFullName),
    contact_relation_detail: String(l.contactRelationDetail || ""),
    secondary_contact_name: String(l.secondaryContactName || ""),
    secondary_contact_relation: String(l.secondaryContactRelation || ""),
    business_name: String(l.businessName || ""),
    contact_designation: String(l.contactDesignation || ""),
    decision_maker_role: String(l.decisionMakerRole || ""),

    city,
    state_province: state,
    country,
    full_location: fullLocation,
    time_zone: String(l.timeZone || ""),

    book_title: bookTitle,
    all_book_titles: allBookTitles,
    books_count: String(books.length || 1),
    genre: String(l.genre || books[0]?.genre || "Publishing"),
    word_count: wordCountVal,
    target_word_count: wordCountVal,
    estimated_word_count: wordCountVal,
    current_word_count: currentWordCountVal,
    word_count_status: formatWordCountStatus(l.wordCountStatus),
    publishing_goal: String(books[0]?.publishingGoal || ""),
    publishing_platforms: platforms.join(", "),
    publishing_formats: formats.join(", "),
    book_stages: formatBookStagesValue(l),
    services: services.join(", "),

    deal_value: dealVal,
    deposit_amount: depositVal,
    upfront_amount: depositVal,
    payment_type: paymentTypeLabel,
    payment_plan_tenure: String(l.paymentPlanTenure || (l.paymentPlanTbd ? "To Be Decided" : "")),
    payment_plan_milestones: String(l.paymentPlanMilestones || (l.paymentPlanTbd ? "To Be Decided" : "")),
    purchase_intent: String(l.purchaseIntent || ""),
    expected_purchase_date: formatDateValue(l.expectedPurchaseDate),
    expected_purchase_note: String(l.expectedPurchaseNote || ""),

    pipeline_stage: String(l.pipelineStage || ""),
    lead_source: String(l.leadSource || ""),
    key_hurdle_note: String(l.keyHurdleNote || ""),
    followup_sla_deadline: formatDateValue(l.followupSlaDeadline),
    released_by: String(l.releasedByPersona || ""),
    release_reason: String(l.releaseReason || ""),
    handoff_notes: String(l.handOffNotes || ""),

    brand_name: brandName,
    publishing_brand: brandName,
    closer_persona: personaName,
    closer_persona_name: personaName,
    closer_did: extra?.closerDid || "",
    closer_did_phone: extra?.closerDid || "",
    closer_email: extra?.closerEmail || "",
    brand_signature: `${personaName} | ${brandName}`,
    cta_link: ctaLink,
  };

  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const k = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(tokenMap, k) ? tokenMap[k] : match;
  });
}
