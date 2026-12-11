export type IntentLevel = "hot" | "warm" | "browsing";

export type VisitorStatus = "browsing" | "chat_initiated" | "active_chat" | "closed";

export type SenderType = "author" | "rep" | "system" | "file_attachment";

export interface ManuscriptInfo {
  genre: string;
  estimatedWordCount: number;
  publishingGoal: string; // e.g., "Amazon KDP + Hardcover"
  estimatedBudget: string; // e.g., "$2,500 – $4,000"
  currentStage: "Drafting" | "Completed Draft" | "Needs Ghostwriting" | "Needs Editing";
  hasOutline: boolean;
}

export interface FollowupReminder {
  id: string;
  scheduledAt: string; // e.g. "Tomorrow, 10:00 AM" or datetime string
  actionType: string; // "Call Author (DID)", "Send Revised Quote", "Check Milestone Deposit", "Review Manuscript", "General Check-in"
  priority: "high" | "medium" | "low";
  notes: string;
  setByPersona: string;
  createdAt: string;
}

export interface BookProject {
  id: string;
  title: string;
  genre: string;
  currentStage: "Drafting" | "Completed Draft" | "Needs Ghostwriting" | "Needs Editing" | string;
  estimatedWordCount: number;
  targetWordCount?: number;
  publishingGoal?: string; // e.g. "Amazon KDP + Hardcover"
  publishingFormats?: string[];
  publishingPlatforms?: string[];
  bookCoverStatus?: BookCoverStatus;
  bookStages?: Record<string, string>;
}

export interface LiveVisitor {
  id: string;
  brandId: string;
  brandName: string;
  brandColor?: string; // Configured brand primary color e.g. "#4f46e5"
  authorName: string;
  email?: string;
  phone?: string;
  locationCity: string;
  locationStateOrCountry: string;
  flagEmoji: string;
  localTimeZone: string;
  currentUrl: string;
  currentSection?: string; // Live section: e.g. "Pricing #tier-3 (Hardcover Distribution)"
  lastActivityDescription?: string; // e.g. "Scrolled 88% down, viewing 50/50 milestone payment terms"
  isOnline: boolean; // true = website is open, false = user closed site
  isTabFocused?: boolean; // true = actively on page tab, false = switched to another tab / in background
  tabStatus?: "active" | "away" | "offline"; // "active" = on tab, "away" = website open but switched tabs, "offline" = closed
  dwellTimeSeconds: number;
  scrollDepthPercentage: number;
  intentLevel: IntentLevel;
  referralSource: string; // e.g., "Google Search Ads", "Meta / Instagram", "Organic SEO"
  searchKeyword?: string; // e.g., "hire ghostwriter for fantasy novel"
  assignedRepId?: string; // Rep ID who claimed the chat
  assignedRepName?: string; // Western persona name
  status: VisitorStatus;
  manuscript: ManuscriptInfo;
  books?: BookProject[]; // Multiple books supported per author
  unreadCount?: number;
  lastActive: string;
  messages?: ChatMessage[];
  lastMessage?: {
    id: string;
    content: string;
    senderType: SenderType;
    senderName: string;
    timestamp: string;
    createdAt?: string;
  };
  followupReminder?: FollowupReminder;
  leadRecord?: LeadRecord;
  closerNotes?: string;
  typingText?: string;
  ispOrOrg?: string;
  csatRating?: number;
  csatComment?: string;
  transcriptEmailed?: boolean;
  referenceNumber?: string;
  pagePathHistory?: PagePathItem[];
  firstResponseTimeSeconds?: number;
  resolutionDisposition?: string;
  resolutionNotes?: string;
  preChatDataJson?: string;
  leadId?: string;
  joinedReps?: Array<{
    userId: string;
    repName: string;
    role: string;
    joinedAt: string;
  }>;
  repTyping?: {
    isTyping: boolean;
    repName?: string;
  };
  entertainedAt?: string;
  entertainedBy?: string;
  entertainedById?: string;
  leadOwnerRepId?: string;
  leadOwnerRepName?: string;
  isCoveringForOfflineRep?: boolean;
  createdAt?: string;
  lastInteractionAt?: string;
  pastSessions?: PastVisitorSession[];
}

export interface PastVisitorSession {
  id: string;
  createdAt: string;
  lastActive: string;
  status: string;
  brandName?: string | null;
  csatRating?: number | null;
  referenceNumber?: string | null;
  resolutionDisposition?: string | null;
  resolutionNotes?: string | null;
  assignedRepName?: string | null;
  messageCount: number;
  previewMessages: {
    id?: string;
    senderType: string;
    senderName?: string;
    content: string;
    timestamp: string;
  }[];
}

export type RepAvailabilityState = "online" | "on_call" | "break" | "wrap_up" | "offline";

export interface PagePathItem {
  url: string;
  title?: string;
  dwellSeconds: number;
  timestamp: string;
}

export interface BlacklistEntry {
  id: string;
  ipAddress?: string | null;
  email?: string | null;
  visitorId?: string | null;
  reason: string;
  notes?: string | null;
  blockedBy: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RepFloorStatus {
  userId: string;
  realFullName: string;
  westernPersonaName: string;
  role: string;
  isOnline: boolean;
  status: "online" | "busy" | "away" | "offline";
  floorAvailability?: RepAvailabilityState;
  floorStatusNote?: string | null;
  activeChatCount: number;
  maxCapacity: number;
  avgFrtSeconds: number | null;
  chatsHandledToday: number;
  csatAvg: number | null;
}

export interface ChatSettings {
  id: string;
  enableSneakPeek: boolean;
  sneakPeekDebounceMs: number;
  enableGeoIpLookup: boolean;
  fallbackCity: string;
  fallbackStateOrCountry: string;
  fallbackFlag: string;
  fallbackTimeZone: string;
  routingMode: "manual" | "round_robin";
  maxConcurrentChatsPerRep: number;
  strictBrandRouting: boolean;
  rerouteTimeoutSeconds: number;
  enableProactiveBotTrigger: boolean;
  proactiveTriggerSeconds: number;
  proactiveGreetingMessage: string;
  inactivityTimeoutMinutes: number;
  enableInactivityWarning: boolean;
  enable24x7AlwaysOnline: boolean;
  operatingHoursStart: string;
  operatingHoursEnd: string;
  operatingTimeZone: string;
  offlineFormHeadline: string;
  offlineFormSubheadline: string;
  enableCsatSurvey: boolean;
  csatRatingStyle: "5_star" | "thumbs";
  csatPromptQuestion: string;
  allowVisitorEmailTranscript: boolean;
  autoEmailTranscriptOnResolve: boolean;
  transcriptReplyToEmail: string;
  unassignedLeadRouting?: string;

  // 9. Visitor Page-Path History (Breadcrumb Trail)
  enablePagePathTracking: boolean;
  maxPagePathHistory: number;

  // 10. Live Rep Floor Concurrency & FRT Leaderboard
  enableFrtTracking: boolean;
  targetFrtSeconds: number;
  criticalFrtAlertSeconds: number;
  showFloorLeaderboardToReps: boolean;

  // 11. Spammer & Competitor IP Blacklist
  enableBlacklistFilter: boolean;
  blockedVisitorMessage: string;

  // 12. Human-Friendly Sequential Reference Numbers
  enableReferenceNumbers: boolean;
  referenceNumberPrefix: string;
  referenceNumberDigits: number;

  // 13. Pre-Chat Custom Field / Lead Gate Form
  enablePreChatForm: boolean;
  requirePreChatName: boolean;
  requirePreChatEmail: boolean;
  requirePreChatPhone: boolean;
  requirePreChatGenre: boolean;
  allowSkipPreChat: boolean;
  preChatFormTitle: string;
  preChatFormSubtitle: string;

  // 14. Chat Dispositions / Outcome Tagging
  enableChatDispositions: boolean;
  requireDispositionOnResolve: boolean;
  customDispositionTags: string;

  // 15. Repeat Visitor Past Chat History
  enableRepeatVisitorHistory: boolean;
  maxPastSessionsDisplay: number;

  // 16. Granular Rep Floor Statuses
  enableGranularRepStatus: boolean;
  wrapUpTimerMinutes: number;

  // 17. Negative CSAT Supervisor Escalation
  enableNegativeCsatAlert: boolean;
  negativeCsatThreshold: number;
  notifySupervisorsOnly: boolean;
  negativeCsatAlertSound: boolean;

  // 18. Targeted Proactive Playbooks & Conditional Triggers
  enablePlaybookTriggers?: boolean;
  playbookTriggersJson?: string | null;

  // 19. Widget Visual Customizer & Position Styling Engine
  enableWidgetCustomizer?: boolean;
  widgetPosition?: "bottom-right" | "bottom-left";
  widgetPrimaryColor?: string;
  widgetSecondaryColor?: string;
  widgetHeaderBackground?: string;
  widgetBorderRadius?: number;
  widgetLauncherIcon?: "chat" | "sparkles" | "message-circle" | "help";
  widgetLauncherText?: string;
  widgetCustomCss?: string | null;

  // 20. Lead Intake Taxonomies & Form Options
  customGenres?: string | null;
  customPublishingFormats?: string | null;
  customPublishingPlatforms?: string | null;
  customBookStageCategories?: string | null;
  customPublishingServices?: string | null;
  customBookCoverStatuses?: string | null;
  customPurchaseIntentOptions?: string | null;
  customPipelineStages?: string | null;
}

export interface PlaybookTriggerRule {
  id: string;
  name: string;
  isActive: boolean;
  conditionUrlMatch: "contains" | "exact" | "startsWith" | "any";
  conditionUrlValue: string;
  conditionMinDwellSeconds: number;
  conditionMinScrollDepth: number;
  conditionReferrerMatch?: string;
  actionMessage: string;
  actionPersonaTitle?: string;
  actionAutoOpenChat: boolean;
  actionPlaySound: boolean;
}

export interface WidgetCustomizerConfig {
  enabled: boolean;
  position: "bottom-right" | "bottom-left";
  primaryColor: string;
  secondaryColor: string;
  headerBackground: string;
  borderRadius: number;
  launcherIcon: "chat" | "sparkles" | "message-circle" | "help";
  launcherText: string;
  customCss?: string;
}

export interface BrandChatConfig {
  id: string;
  brandId: string;
  referencePrefix: string;
  referenceDigits: number;
  widgetPrimaryColor: string;
  widgetSecondaryColor: string;
  widgetHeaderBackground: string;
  widgetBorderRadius: number;
  widgetLauncherIcon: "chat" | "sparkles" | "message-circle" | "help";
  widgetLauncherText: string;
  widgetPosition: "bottom-right" | "bottom-left";
  widgetCustomCss?: string | null;
  enablePreChatForm: boolean;
  requirePreChatName: boolean;
  requirePreChatEmail: boolean;
  requirePreChatPhone: boolean;
  requirePreChatGenre: boolean;
  allowSkipPreChat: boolean;
  preChatTitle: string;
  preChatSubtitle: string;
  enableBotGreeting: boolean;
  botTriggerSeconds: number;
  botGreetingMessage: string;
  autoEmailTranscript: boolean;
  supportReplyToEmail?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ChatPackageCardData {
  packageName: string;
  brandName?: string;
  category?: string;
  items: Array<{
    id?: string;
    service: string;
    description?: string;
    price: number;
  }>;
  totalAmount: number;
  notes?: string;
}

export interface ChatSelectionMenuData {
  menuId: string;
  question: string;
  options: string[];
  allowMultiple: boolean;
}

export interface ChatSelectionResponseData {
  menuId?: string;
  question: string;
  selectedOptions: string[];
}

export interface ChatFileAttachment {
  fileName: string;
  fileSize: string;
  fileType: string;
  category?: string;
  previewUrl?: string;
  cardType?: "file" | "package_quote" | "selection_menu" | "selection_response";
  packageData?: ChatPackageCardData;
  selectionMenu?: ChatSelectionMenuData;
  selectionResponse?: ChatSelectionResponseData;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderType: SenderType;
  senderName: string;
  senderAvatar?: string;
  content: string;
  timestamp: string;
  fileAttachment?: ChatFileAttachment;
}

export interface CannedScript {
  id: string;
  userId?: string | null;
  category?: string;
  title: string;
  shortcut: string;
  content: string;
}

export interface WorkSampleItem {
  id: string;
  userId: string;
  categoryId: string;
  title: string;
  sampleType: "file" | "text" | string;
  fileName: string;
  fileSize: string;
  fileType: string;
  fileUrl: string;
  textContent?: string | null;
  createdAt?: string;
}

export interface WorkSampleCategoryItem {
  id: string;
  userId: string;
  name: string;
  samples: WorkSampleItem[];
  createdAt?: string;
}

export type BookCoverStatus =
  | "Ready / Author Provided (Requires formatting & spine sizing only)"
  | "Needs Custom Cover Design (Triggers upsell for 2D/3D illustration & typography)"
  | "Draft / Concept Only (Needs revision/resizing)"
  | (string & {});

export type PipelineStage =
  | "Hot Assigned"
  | "In Negotiation"
  | "Drafting / Cold Snooze"
  | "Closed-Won"
  | "Cold Lead Pool"
  | "Campaigns"
  | "Newly Claimed"
  | (string & {});

export interface CampaignCategoryItem {
  id: string;
  name: string;
  description?: string | null;
  color?: string;
  createdById?: string | null;
  createdByName?: string | null;
  leadCount?: number;
  createdAt?: string;
}

export interface CampaignExecutionLogItem {
  id: string;
  campaignId: string;
  leadId: string;
  channel: "call" | "text" | "email";
  status: string;
  outcome?: string | null;
  variant?: string | null;
  stepNumber?: number;
  durationSec?: number | null;
  openedAt?: string | null;
  clickedAt?: string | null;
  recipientContact?: string | null;
  messagePreview?: string | null;
  actorName: string;
  executedAt: string;
}

export interface OutreachCampaignItem {
  id: string;
  name: string;
  channel: "call" | "text" | "email";
  categoryId: string | null;
  categoryName?: string;
  brandId?: string | null;
  status: "draft" | "running" | "paused" | "completed" | string;
  config: Record<string, any>;
  totalTargeted: number;
  executedCount: number;
  connectedOrDeliveredCount: number;
  repliedOrPositiveCount: number;
  createdById?: string | null;
  createdByName?: string | null;
  lastRunAt?: string | null;
  createdAt?: string;
  executions?: CampaignExecutionLogItem[];
}

export interface LeadRecord {
  id: string;
  visitorId?: string;

  // 1. Identity & Contact (Prospect / Lead)
  fullName: string;
  isAuthor?: boolean; // true = primary contact is author; false = representative/business client
  clientRole?: string; // Role / relationship from dropdown ("Author", "Secretary", "Wife", "Employee", etc.)
  authorNameActual?: string; // Actual author name if contact is representative
  contactRelationDetail?: string; // Custom relation note if Other / Any Other Family Member
  secondaryContactName?: string; // Optional secondary person name
  secondaryContactRelation?: string; // Optional relation of secondary person with author
  businessName?: string; // Business / Company / Organization name
  contactDesignation?: string; // Job title / designation of person talking
  decisionMakerRole?: string; // "Primary Decision Maker" | "Joint Decision" | "Requires Approval"
  phoneNumber: string; // Primary phone
  alternatePhones?: string[]; // Multiple alternate phones
  emailAddress: string; // Primary email
  alternateEmails?: string[]; // Multiple alternate emails
  locationCity: string;
  locationState: string;
  locationCountry?: string;
  timeZone: string; // Auto-calculates from city/region or manually overridden

  // 2. Manuscript & Scope Details
  genre: string; // e.g. Epic Fantasy, Business Memoir, Children's Art, Self-Help
  currentWordCount?: number;
  targetWordCount?: number;
  wordCountStatus?: "known" | "in_writing_unpredictable" | "early_concept" | "approximate" | "tbd" | "na" | (string & {});
  publishingFormats: string[];
  publishingPlatforms?: string[];
  bookCoverStatus?: BookCoverStatus;
  bookStages?: Record<string, string>;
  servicesSelected: string[];
  books?: BookProject[];

  // 3. Deal Economics & Attribution
  dealValue?: number; // Numerical amount (0 if TBD/NA)
  dealValueStatus?: "fixed" | "tbd" | "na"; // Support TBD / NA for pricing/budget
  depositRequirement?: number;
  paymentType?: "full" | "plan" | "tbd" | "na" | (string & {});
  paymentPlanTbd?: boolean;
  paymentPlanTenure?: string | null;
  paymentPlanMilestones?: string | null;
  purchaseIntent?: string | null;
  expectedPurchaseDate?: string | null; // Future planned purchase / decision date (YYYY-MM-DD)
  expectedPurchaseNote?: string | null; // Contextual note / purchase intent reason
  targetBrand: string; // Active connected agency brand
  assignedCloserId?: string;
  assignedPersona: string;
  leadSource: "Google Ads" | "Meta Ads" | "Inbound Live Chat" | "Referral" | "Organic Search" | (string & {});
  referralSource?: string | null;
  searchKeyword?: string | null;
  landingUrl?: string | null;
  firstVisitAt?: string | null;
  visitMetadataJson?: string | null;
  routingDestination: "myself" | "general_pool";

  // 4. Qualification & Pipeline Status
  pipelineStage: PipelineStage;
  keyHurdleNote: string;
  followupSlaDeadline: string;
  chatHistory?: string;

  createdAt: string;
  updatedAt: string;
}

export type FollowupChannel =
  | "Phone Call"
  | "Email"
  | "Text / SMS"
  | "Payment Follow-up"
  | "Proposal / Contract Review"
  | "TBD / Flexible"
  | "Author Will Contact Us"
  | "Email Follow-up"
  | "Touchpoint Follow-up"
  | (string & {});

export type FollowupOutcomeType =
  | "Attended Call / Completed"
  | "No Show / Ghosted"
  | "Call Rescheduled"
  | "Call Cancelled by Author"
  | "Left Voicemail / Busy"
  | "Sent Payment Link / Deposit Invoice"
  | "Verbal Agreement / Ready to Buy"
  | "Objections Raised (Price/Timing/Spouse)"
  | "Sent Revised Quote / Scope"
  | "General Discussion / Check-in"
  | "Waiting on Author / Reviewing Materials"
  | "Other (Custom Note)"
  | "Marked Sold (Closed-Won)"
  | "Cold Snooze / Lost"
  | "Drafting / Cold Snooze"
  | "Released to Cold Lead Pool"
  | "Claimed from Cold Lead Pool"
  | "Inbound Reply Received"
  | "Promoted to Negotiations"
  | (string & {});

export interface FollowupStep {
  id: string;
  leadId?: string;
  visitorId?: string;
  authorName: string;
  brandName: string;
  closerPersona: string;
  channel: FollowupChannel;
  purpose?: string | null;
  priority?: string | null;
  campaignTag?: string | null;
  scheduledAt: string; // e.g. "2026-11-01T10:00" or formatted "Nov 1 at 10:00 AM"
  plannedAction: string; // e.g. "Follow-up Call (Virtual DID)", "Review revised scope", etc.
  status: "scheduled" | "completed" | "missed";
  outcomeType?: FollowupOutcomeType;
  cancellationReason?: string;
  notes?: string;
  loggedAt?: string;
  createdAt: string;
}

export type InteractionType =
  | "call_outbound"
  | "call_inbound"
  | "email_sent"
  | "email_received"
  | "website_chat"
  | "sms_outbound"
  | "sms_inbound"
  | "proposal_sent"
  | "payment_link"
  | "meeting"
  | "note"
  | "other"
  | "lifecycle";

export interface LeadInteractionItem {
  id: string;
  leadId: string;
  type: InteractionType | (string & {});
  direction: "inbound" | "outbound" | "internal" | (string & {});
  channel: string;
  summary: string;
  details?: string | null;
  outcome?: string | null;
  sentiment?: string | null;
  objectionCategory?: string | null;
  campaignSegment?: string | null;
  campaignName?: string | null;
  brandId?: string | null;
  brandName?: string | null;
  repRealName?: string | null;
  pseudonym?: string | null;
  actorName: string;
  rawTranscript?: string | null;
  aiSummaryPointsJson?: string | null;
  sourceChatSummaryId?: string | null;
  clientLocalTimeLabel?: string | null;
  occurredAt: string;
  occurredAtRaw?: string;
  createdAt?: string;
}

export interface TimelineEventItem {
  id: string;
  category: "interaction" | "followup" | "lifecycle";
  type: string;
  direction?: "inbound" | "outbound" | "internal" | string;
  channel: string;
  title: string;
  description?: string | null;
  summaryPoints?: string[];
  rawTranscript?: string | null;
  statusOrOutcome?: string | null;
  brandName?: string | null;
  repRealName?: string | null;
  pseudonym?: string | null;
  actorName: string;
  timestamp: string;
  clientLocalTimeLabel?: string | null;
  timestampRaw: string;
}

export interface NegotiationLead {
  id: string;
  visitorId?: string;
  leadRecord?: LeadRecord;
  authorName: string;
  isAuthor?: boolean;
  clientRole?: string | null;
  authorNameActual?: string | null;
  contactRelationDetail?: string | null;
  secondaryContactName?: string | null;
  secondaryContactRelation?: string | null;
  businessName?: string | null;
  contactDesignation?: string | null;
  decisionMakerRole?: string | null;
  phoneNumber: string;
  alternatePhones?: string[] | null;
  emailAddress: string;
  alternateEmails?: string[] | null;
  locationCity: string;
  locationState?: string;
  locationCountry?: string;
  locationStateOrCountry: string;
  timeZone: string;
  brandId?: string;
  brandName: string;
  closerPersona: string;
  closerId?: string;
  genre: string;
  currentWordCount?: number;
  wordCount: number;
  wordCountStatus?: "known" | "in_writing_unpredictable" | "early_concept" | "approximate" | "tbd" | "na" | (string & {}) | null;
  publishingFormats?: string[];
  publishingPlatforms?: string[];
  bookCoverStatus?: string;
  bookStages?: Record<string, string>;
  servicesSelected?: string[];
  routingDestination?: "myself" | "general_pool" | (string & {});
  books?: BookProject[];
  dealValue: number;
  dealValueStatus?: "fixed" | "tbd" | "na" | null;
  depositRequirement: number;
  paymentType?: "full" | "plan" | "tbd" | "na" | (string & {}) | null;
  paymentPlanTbd?: boolean;
  paymentPlanTenure?: string | null;
  paymentPlanMilestones?: string | null;
  purchaseIntent?: string | null;
  expectedPurchaseDate?: string | null;
  expectedPurchaseNote?: string | null;
  pipelineStage: PipelineStage;
  campaignCategoryId?: string | null;
  campaignCategoryName?: string | null;
  doNotCall?: boolean;
  smsOptOut?: boolean;
  emailOptOut?: boolean;
  chatHistory?: string;
  nextStep?: FollowupStep;
  stepsHistory: FollowupStep[];
  interactions?: LeadInteractionItem[];
  releasedToPoolAt?: string;
  releasedByPersona?: string;
  releaseReason?: string;
  handOffNotes?: string;
  leadSource?: string;
  referralSource?: string | null;
  searchKeyword?: string | null;
  landingUrl?: string | null;
  firstVisitAt?: string | null;
  visitMetadataJson?: string | null;
  keyHurdleNote?: string;
  followupSlaDeadline?: string;
  createdAt?: string;
  referenceNumber?: string;
  updatedAt: string;
}
