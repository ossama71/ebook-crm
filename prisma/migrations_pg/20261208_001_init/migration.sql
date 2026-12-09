-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'omni-tenant-01',
    "realFullName" TEXT NOT NULL,
    "loginEmail" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'sales_rep',
    "approvalStatus" TEXT NOT NULL DEFAULT 'pending',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "assignedBrandId" TEXT,
    "assignedBrandName" TEXT,
    "assignedBrandIds" TEXT,
    "leadAssignedBrandIds" TEXT,
    "westernPersonaName" TEXT,
    "westernPersonaTitle" TEXT,
    "virtualPhoneDid" TEXT,
    "brandEmail" TEXT,
    "canReassignLeads" BOOLEAN NOT NULL DEFAULT true,
    "canDeleteLeads" BOOLEAN NOT NULL DEFAULT true,
    "canChat" BOOLEAN NOT NULL DEFAULT true,
    "maxConcurrentChats" INTEGER NOT NULL DEFAULT 3,
    "monthlyDepositTarget" DOUBLE PRECISION DEFAULT 15000.0,
    "monthlyLeadTarget" INTEGER DEFAULT 25,
    "floorAvailability" TEXT NOT NULL DEFAULT 'online',
    "floorStatusNote" TEXT,
    "floorStatusUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Brand" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "primaryColor" TEXT NOT NULL DEFAULT '#4f46e5',
    "defaultDomain" TEXT NOT NULL,
    "legalEntityName" TEXT NOT NULL,
    "registeredAddress" TEXT NOT NULL,
    "registeredCity" TEXT NOT NULL,
    "registeredState" TEXT NOT NULL,
    "registeredZip" TEXT NOT NULL,
    "registeredCountry" TEXT NOT NULL DEFAULT 'United States',
    "officialPhoneDid" TEXT NOT NULL,
    "officialSupportEmail" TEXT NOT NULL,
    "officialContractsEmail" TEXT NOT NULL,
    "governingState" TEXT NOT NULL DEFAULT 'State of Delaware',
    "strictAutomatedMode" BOOLEAN NOT NULL DEFAULT true,
    "requireCryptographicAuditSeal" BOOLEAN NOT NULL DEFAULT true,
    "defaultSignerTitle" TEXT NOT NULL DEFAULT 'Managing Director & Authorized Legal Signatory',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Brand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BrandPersona" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "pseudonymName" TEXT NOT NULL,
    "pseudonymTitle" TEXT NOT NULL,
    "virtualPhoneDid" TEXT,
    "brandEmail" TEXT,
    "useCustomSmtp" BOOLEAN NOT NULL DEFAULT false,
    "smtpHost" TEXT,
    "smtpPort" INTEGER,
    "smtpEncryption" TEXT DEFAULT 'starttls',
    "smtpUsername" TEXT,
    "smtpPassword" TEXT,
    "avatarUrl" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandPersona_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BrandDocTemplate" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "version" TEXT NOT NULL DEFAULT 'v3.2',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "fileFormat" TEXT NOT NULL DEFAULT 'pdf',
    "governingState" TEXT NOT NULL DEFAULT 'Delaware',
    "standardTurnaroundDays" INTEGER NOT NULL DEFAULT 3,
    "fileName" TEXT NOT NULL,
    "fileSize" TEXT NOT NULL,
    "customTerms" TEXT,
    "arbitrationCity" TEXT DEFAULT 'Wilmington, DE',
    "paymentMilestones" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandDocTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Lead" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT,
    "referenceNumber" TEXT,
    "authorName" TEXT NOT NULL,
    "isAuthor" BOOLEAN NOT NULL DEFAULT true,
    "clientRole" TEXT,
    "authorNameActual" TEXT,
    "contactRelationDetail" TEXT,
    "secondaryContactName" TEXT,
    "secondaryContactRelation" TEXT,
    "businessName" TEXT,
    "contactDesignation" TEXT,
    "decisionMakerRole" TEXT,
    "phoneNumber" TEXT NOT NULL,
    "alternatePhones" TEXT,
    "emailAddress" TEXT NOT NULL,
    "alternateEmails" TEXT,
    "locationCity" TEXT,
    "locationState" TEXT,
    "locationCountry" TEXT,
    "timeZone" TEXT NOT NULL DEFAULT 'EDT',
    "brandId" TEXT,
    "brandName" TEXT NOT NULL,
    "closerId" TEXT,
    "closerPersona" TEXT NOT NULL,
    "genre" TEXT NOT NULL,
    "currentWordCount" INTEGER NOT NULL DEFAULT 0,
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "wordCountStatus" TEXT DEFAULT 'known',
    "publishingFormats" TEXT,
    "publishingPlatforms" TEXT,
    "bookCoverStatus" TEXT,
    "bookStagesJson" TEXT,
    "servicesSelected" TEXT,
    "dealValue" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "dealValueStatus" TEXT DEFAULT 'fixed',
    "depositRequirement" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "paymentType" TEXT DEFAULT 'full',
    "paymentPlanTbd" BOOLEAN NOT NULL DEFAULT false,
    "paymentPlanTenure" TEXT,
    "paymentPlanMilestones" TEXT,
    "purchaseIntent" TEXT,
    "expectedPurchaseDate" TIMESTAMP(3),
    "expectedPurchaseNote" TEXT,
    "leadSource" TEXT NOT NULL DEFAULT 'Inbound Live Chat',
    "referralSource" TEXT,
    "searchKeyword" TEXT,
    "landingUrl" TEXT,
    "firstVisitAt" TIMESTAMP(3),
    "visitMetadataJson" TEXT,
    "routingDestination" TEXT NOT NULL DEFAULT 'myself',
    "pipelineStage" TEXT NOT NULL DEFAULT 'Hot Assigned',
    "campaignCategoryId" TEXT,
    "doNotCall" BOOLEAN NOT NULL DEFAULT false,
    "smsOptOut" BOOLEAN NOT NULL DEFAULT false,
    "emailOptOut" BOOLEAN NOT NULL DEFAULT false,
    "keyHurdleNote" TEXT,
    "followupSlaDeadline" TIMESTAMP(3),
    "chatHistory" TEXT,
    "releasedToPoolAt" TIMESTAMP(3),
    "releasedByPersona" TEXT,
    "releaseReason" TEXT,
    "handOffNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CampaignCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT 'indigo',
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OutreachCampaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "categoryId" TEXT,
    "brandId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "configJson" TEXT,
    "totalTargeted" INTEGER NOT NULL DEFAULT 0,
    "executedCount" INTEGER NOT NULL DEFAULT 0,
    "connectedOrDeliveredCount" INTEGER NOT NULL DEFAULT 0,
    "repliedOrPositiveCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdByName" TEXT,
    "lastRunAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutreachCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CampaignExecutionLog" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "outcome" TEXT,
    "variant" TEXT,
    "stepNumber" INTEGER NOT NULL DEFAULT 1,
    "durationSec" INTEGER,
    "openedAt" TIMESTAMP(3),
    "clickedAt" TIMESTAMP(3),
    "recipientContact" TEXT,
    "messagePreview" TEXT,
    "actorName" TEXT NOT NULL,
    "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignExecutionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BookProject" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "genre" TEXT NOT NULL,
    "currentStage" TEXT NOT NULL DEFAULT 'Drafting',
    "estimatedWordCount" INTEGER NOT NULL DEFAULT 0,
    "targetWordCount" INTEGER,
    "publishingGoal" TEXT,
    "publishingFormats" TEXT,
    "publishingPlatforms" TEXT,
    "bookCoverStatus" TEXT,
    "bookStagesJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookProject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FollowupStep" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "brandName" TEXT NOT NULL,
    "closerPersona" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "purpose" TEXT,
    "priority" TEXT,
    "campaignTag" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "plannedAction" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "outcomeType" TEXT,
    "cancellationReason" TEXT,
    "notes" TEXT,
    "loggedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowupStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LeadInteraction" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'outbound',
    "channel" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "details" TEXT,
    "outcome" TEXT,
    "sentiment" TEXT,
    "objectionCategory" TEXT,
    "campaignSegment" TEXT,
    "campaignName" TEXT,
    "brandId" TEXT,
    "brandName" TEXT,
    "repRealName" TEXT,
    "pseudonym" TEXT,
    "actorName" TEXT NOT NULL,
    "rawTranscript" TEXT,
    "aiSummaryPointsJson" TEXT,
    "sourceChatSummaryId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadInteraction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LeadLifecycleEvent" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "channel" TEXT,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "outcome" TEXT,
    "brandName" TEXT,
    "repRealName" TEXT,
    "pseudonym" TEXT,
    "actorName" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadLifecycleEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LiveVisitor" (
    "id" TEXT NOT NULL,
    "brandId" TEXT,
    "brandName" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "locationCity" TEXT NOT NULL DEFAULT 'Austin',
    "locationStateOrCountry" TEXT NOT NULL DEFAULT 'TX, USA',
    "flagEmoji" TEXT NOT NULL DEFAULT '🇺🇸',
    "localTimeZone" TEXT NOT NULL DEFAULT 'CDT',
    "currentUrl" TEXT NOT NULL,
    "currentSection" TEXT,
    "lastActivityDesc" TEXT,
    "isOnline" BOOLEAN NOT NULL DEFAULT true,
    "dwellTimeSeconds" INTEGER NOT NULL DEFAULT 0,
    "scrollDepthPercentage" INTEGER NOT NULL DEFAULT 0,
    "intentLevel" TEXT NOT NULL DEFAULT 'warm',
    "referralSource" TEXT NOT NULL DEFAULT 'Google Search Ads',
    "searchKeyword" TEXT,
    "assignedRepId" TEXT,
    "assignedRepName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'browsing',
    "manuscriptJson" TEXT,
    "followupJson" TEXT,
    "closerNotes" TEXT,
    "booksJson" TEXT,
    "typingText" TEXT,
    "ispOrOrg" TEXT,
    "csatRating" INTEGER,
    "csatComment" TEXT,
    "transcriptEmailed" BOOLEAN NOT NULL DEFAULT false,
    "referenceNumber" TEXT,
    "pagePathJson" TEXT,
    "firstResponseTimeSeconds" INTEGER,
    "resolutionDisposition" TEXT,
    "resolutionNotes" TEXT,
    "preChatDataJson" TEXT,
    "leadId" TEXT,
    "joinedRepsJson" TEXT,
    "repTypingName" TEXT,
    "repTypingAt" TIMESTAMP(3),
    "entertainedAt" TIMESTAMP(3),
    "entertainedBy" TEXT,
    "entertainedById" TEXT,
    "lastActive" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiveVisitor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ChatMessage" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "userId" TEXT,
    "senderType" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "isWhisper" BOOLEAN NOT NULL DEFAULT false,
    "fileAttachmentJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EmailSettings" (
    "id" TEXT NOT NULL DEFAULT 'global-email-settings',
    "providerType" TEXT NOT NULL DEFAULT 'custom_smtp',
    "smtpHost" TEXT NOT NULL DEFAULT 'smtp.gmail.com',
    "smtpPort" INTEGER NOT NULL DEFAULT 587,
    "smtpEncryption" TEXT NOT NULL DEFAULT 'starttls',
    "smtpUsername" TEXT NOT NULL DEFAULT '',
    "smtpPassword" TEXT NOT NULL DEFAULT '',
    "defaultFromName" TEXT NOT NULL DEFAULT 'Apex Ghostwriting Acquisitions',
    "defaultFromEmail" TEXT NOT NULL DEFAULT 'consulting@apexpublishers.com',
    "defaultReplyToEmail" TEXT NOT NULL DEFAULT 'ops@apexpublishers.com',
    "enableOpenTracking" BOOLEAN NOT NULL DEFAULT true,
    "enableClickTracking" BOOLEAN NOT NULL DEFAULT true,
    "enableUnsubscribeFooter" BOOLEAN NOT NULL DEFAULT true,
    "maxEmailsPerHour" INTEGER NOT NULL DEFAULT 50,
    "signatureHtml" TEXT,
    "inboundWebhookSecret" TEXT NOT NULL DEFAULT 'sec_inbound_omnicrm_2026',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BrandEmailAccount" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "brandName" TEXT NOT NULL,
    "fromEmail" TEXT NOT NULL,
    "fromName" TEXT NOT NULL,
    "replyToEmail" TEXT,
    "useCustomSmtp" BOOLEAN NOT NULL DEFAULT false,
    "smtpHost" TEXT,
    "smtpPort" INTEGER,
    "smtpEncryption" TEXT DEFAULT 'starttls',
    "smtpUsername" TEXT,
    "smtpPassword" TEXT,
    "spfRecord" TEXT NOT NULL DEFAULT 'v=spf1 include:_spf.google.com ~all',
    "dkimRecord" TEXT NOT NULL DEFAULT 'k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQ...',
    "isSpfVerified" BOOLEAN NOT NULL DEFAULT true,
    "isDkimVerified" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandEmailAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DbEmailTemplate" (
    "id" TEXT NOT NULL,
    "brandId" TEXT,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "subject" TEXT NOT NULL,
    "bodyHtml" TEXT NOT NULL,
    "defaultAttachmentsJson" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DbEmailTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DbEmailCampaign" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "targetBrand" TEXT NOT NULL DEFAULT 'All Brands',
    "triggerEvent" TEXT NOT NULL DEFAULT 'Inbound Lead Claimed',
    "status" TEXT NOT NULL DEFAULT 'active',
    "enrolledCount" INTEGER NOT NULL DEFAULT 0,
    "deliveryRate" TEXT NOT NULL DEFAULT '98.5%',
    "openRate" TEXT NOT NULL DEFAULT '68.0%',
    "replyRate" TEXT NOT NULL DEFAULT '38.5%',
    "enrolledLeadIds" TEXT,
    "stepsJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DbEmailCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EmailThread" (
    "id" TEXT NOT NULL,
    "folder" TEXT NOT NULL DEFAULT 'inbox',
    "leadId" TEXT,
    "brandId" TEXT,
    "brandName" TEXT NOT NULL,
    "closerPersona" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorEmail" TEXT NOT NULL,
    "authorPhone" TEXT,
    "genre" TEXT,
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "subject" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "unread" BOOLEAN NOT NULL DEFAULT false,
    "isFlagged" BOOLEAN NOT NULL DEFAULT false,
    "dealValue" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "depositAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EmailMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "senderType" TEXT NOT NULL DEFAULT 'closer',
    "senderEmail" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "bodyHtml" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'delivered',
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "lastOpenedAt" TIMESTAMP(3),
    "attachmentsJson" TEXT,
    "messageId" TEXT,
    "inReplyTo" TEXT,
    "scheduledFor" TIMESTAMP(3),
    "scheduledMetaJson" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CannedScript" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "shortcut" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Personal',
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CannedScript_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WorkSampleCategory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkSampleCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WorkSample" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sampleType" TEXT NOT NULL DEFAULT 'file',
    "fileName" TEXT NOT NULL,
    "fileSize" TEXT NOT NULL,
    "fileType" TEXT NOT NULL DEFAULT 'file',
    "fileUrl" TEXT NOT NULL,
    "textContent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkSample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ChatSettings" (
    "id" TEXT NOT NULL DEFAULT 'global-chat-settings',
    "enableSneakPeek" BOOLEAN NOT NULL DEFAULT true,
    "sneakPeekDebounceMs" INTEGER NOT NULL DEFAULT 300,
    "enableGeoIpLookup" BOOLEAN NOT NULL DEFAULT true,
    "fallbackCity" TEXT NOT NULL DEFAULT 'Austin',
    "fallbackStateOrCountry" TEXT NOT NULL DEFAULT 'TX, USA',
    "fallbackFlag" TEXT NOT NULL DEFAULT '🇺🇸',
    "fallbackTimeZone" TEXT NOT NULL DEFAULT 'CDT',
    "routingMode" TEXT NOT NULL DEFAULT 'manual',
    "unassignedLeadRouting" TEXT NOT NULL DEFAULT 'pool',
    "maxConcurrentChatsPerRep" INTEGER NOT NULL DEFAULT 3,
    "strictBrandRouting" BOOLEAN NOT NULL DEFAULT true,
    "rerouteTimeoutSeconds" INTEGER NOT NULL DEFAULT 60,
    "enableProactiveBotTrigger" BOOLEAN NOT NULL DEFAULT true,
    "proactiveTriggerSeconds" INTEGER NOT NULL DEFAULT 30,
    "proactiveGreetingMessage" TEXT NOT NULL DEFAULT 'Hello! I noticed you are reviewing our publishing options. How can I assist with your manuscript today?',
    "inactivityTimeoutMinutes" INTEGER NOT NULL DEFAULT 15,
    "enableInactivityWarning" BOOLEAN NOT NULL DEFAULT true,
    "enable24x7AlwaysOnline" BOOLEAN NOT NULL DEFAULT true,
    "operatingHoursStart" TEXT NOT NULL DEFAULT '09:00',
    "operatingHoursEnd" TEXT NOT NULL DEFAULT '02:00',
    "operatingTimeZone" TEXT NOT NULL DEFAULT 'America/New_York',
    "offlineFormHeadline" TEXT NOT NULL DEFAULT 'Our Senior Publishing Specialists Are Currently Offline',
    "offlineFormSubheadline" TEXT NOT NULL DEFAULT 'Leave your book details below and a senior editor will review your project first thing in the morning.',
    "enableCsatSurvey" BOOLEAN NOT NULL DEFAULT true,
    "csatRatingStyle" TEXT NOT NULL DEFAULT '5_star',
    "csatPromptQuestion" TEXT NOT NULL DEFAULT 'How was your publishing consultation experience today?',
    "allowVisitorEmailTranscript" BOOLEAN NOT NULL DEFAULT true,
    "autoEmailTranscriptOnResolve" BOOLEAN NOT NULL DEFAULT false,
    "transcriptReplyToEmail" TEXT NOT NULL DEFAULT 'publishing@apexpublishers.com',
    "enablePagePathTracking" BOOLEAN NOT NULL DEFAULT true,
    "maxPagePathHistory" INTEGER NOT NULL DEFAULT 10,
    "enableFrtTracking" BOOLEAN NOT NULL DEFAULT true,
    "targetFrtSeconds" INTEGER NOT NULL DEFAULT 30,
    "criticalFrtAlertSeconds" INTEGER NOT NULL DEFAULT 60,
    "showFloorLeaderboardToReps" BOOLEAN NOT NULL DEFAULT true,
    "enableBlacklistFilter" BOOLEAN NOT NULL DEFAULT true,
    "blockedVisitorMessage" TEXT NOT NULL DEFAULT 'Live chat is currently unavailable from your network connection.',
    "enableReferenceNumbers" BOOLEAN NOT NULL DEFAULT true,
    "referenceNumberPrefix" TEXT NOT NULL DEFAULT '{BRAND}-',
    "referenceNumberDigits" INTEGER NOT NULL DEFAULT 5,
    "enablePreChatForm" BOOLEAN NOT NULL DEFAULT false,
    "requirePreChatName" BOOLEAN NOT NULL DEFAULT true,
    "requirePreChatEmail" BOOLEAN NOT NULL DEFAULT true,
    "requirePreChatPhone" BOOLEAN NOT NULL DEFAULT false,
    "requirePreChatGenre" BOOLEAN NOT NULL DEFAULT false,
    "allowSkipPreChat" BOOLEAN NOT NULL DEFAULT true,
    "preChatFormTitle" TEXT NOT NULL DEFAULT 'Connect With Editorial Desk',
    "preChatFormSubtitle" TEXT NOT NULL DEFAULT 'Tell us a little about yourself before starting chat.',
    "enableChatDispositions" BOOLEAN NOT NULL DEFAULT true,
    "requireDispositionOnResolve" BOOLEAN NOT NULL DEFAULT false,
    "customDispositionTags" TEXT NOT NULL DEFAULT 'Agreement Reached / Deal Won,Follow-up Scheduled,Price Objection,Unqualified / No Budget,Ghostwriting Scope,Publishing Only,Competitor / Spam,General Inquiry',
    "enableRepeatVisitorHistory" BOOLEAN NOT NULL DEFAULT true,
    "maxPastSessionsDisplay" INTEGER NOT NULL DEFAULT 5,
    "enableGranularRepStatus" BOOLEAN NOT NULL DEFAULT true,
    "wrapUpTimerMinutes" INTEGER NOT NULL DEFAULT 3,
    "enableNegativeCsatAlert" BOOLEAN NOT NULL DEFAULT true,
    "negativeCsatThreshold" INTEGER NOT NULL DEFAULT 2,
    "notifySupervisorsOnly" BOOLEAN NOT NULL DEFAULT true,
    "negativeCsatAlertSound" BOOLEAN NOT NULL DEFAULT true,
    "enablePlaybookTriggers" BOOLEAN NOT NULL DEFAULT true,
    "playbookTriggersJson" TEXT,
    "enableWidgetCustomizer" BOOLEAN NOT NULL DEFAULT true,
    "widgetPosition" TEXT NOT NULL DEFAULT 'bottom-right',
    "widgetPrimaryColor" TEXT NOT NULL DEFAULT '#4f46e5',
    "widgetSecondaryColor" TEXT NOT NULL DEFAULT '#3b82f6',
    "widgetHeaderBackground" TEXT NOT NULL DEFAULT '#0f172a',
    "widgetBorderRadius" INTEGER NOT NULL DEFAULT 24,
    "widgetLauncherIcon" TEXT NOT NULL DEFAULT 'chat',
    "widgetLauncherText" TEXT NOT NULL DEFAULT '',
    "widgetCustomCss" TEXT,
    "customGenres" TEXT,
    "customPublishingFormats" TEXT,
    "customPublishingPlatforms" TEXT,
    "customBookStageCategories" TEXT,
    "customPublishingServices" TEXT,
    "customBookCoverStatuses" TEXT,
    "customPurchaseIntentOptions" TEXT,
    "customPipelineStages" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BlacklistEntry" (
    "id" TEXT NOT NULL,
    "ipAddress" TEXT,
    "email" TEXT,
    "visitorId" TEXT,
    "reason" TEXT NOT NULL,
    "notes" TEXT,
    "blockedBy" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlacklistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BrandChatConfig" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "referencePrefix" TEXT NOT NULL DEFAULT 'APX-',
    "referenceDigits" INTEGER NOT NULL DEFAULT 5,
    "widgetPrimaryColor" TEXT NOT NULL DEFAULT '#4f46e5',
    "widgetSecondaryColor" TEXT NOT NULL DEFAULT '#3b82f6',
    "widgetHeaderBackground" TEXT NOT NULL DEFAULT '#0f172a',
    "widgetBorderRadius" INTEGER NOT NULL DEFAULT 24,
    "widgetLauncherIcon" TEXT NOT NULL DEFAULT 'chat',
    "widgetLauncherText" TEXT NOT NULL DEFAULT '',
    "widgetPosition" TEXT NOT NULL DEFAULT 'bottom-right',
    "widgetCustomCss" TEXT,
    "enablePreChatForm" BOOLEAN NOT NULL DEFAULT false,
    "requirePreChatName" BOOLEAN NOT NULL DEFAULT true,
    "requirePreChatEmail" BOOLEAN NOT NULL DEFAULT true,
    "requirePreChatPhone" BOOLEAN NOT NULL DEFAULT false,
    "requirePreChatGenre" BOOLEAN NOT NULL DEFAULT false,
    "allowSkipPreChat" BOOLEAN NOT NULL DEFAULT true,
    "preChatTitle" TEXT NOT NULL DEFAULT 'Connect With Editorial Desk',
    "preChatSubtitle" TEXT NOT NULL DEFAULT 'Tell us a little about yourself before starting chat.',
    "enableBotGreeting" BOOLEAN NOT NULL DEFAULT true,
    "botTriggerSeconds" INTEGER NOT NULL DEFAULT 30,
    "botGreetingMessage" TEXT NOT NULL DEFAULT 'Hello! How can we assist with your manuscript today?',
    "autoEmailTranscript" BOOLEAN NOT NULL DEFAULT false,
    "supportReplyToEmail" TEXT,
    "visitorAlertSound" TEXT NOT NULL DEFAULT 'doorbell',
    "messageAlertSound" TEXT NOT NULL DEFAULT 'chime_pulse',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandChatConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ContractTemplate" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "contractType" TEXT NOT NULL DEFAULT 'Agreement',
    "description" TEXT,
    "brandId" TEXT,
    "fileUrl" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" TEXT NOT NULL,
    "pageCount" INTEGER NOT NULL DEFAULT 1,
    "placeholdersJson" TEXT NOT NULL DEFAULT '[]',
    "defaultTerms" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContractTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ContractBrandSetup" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "userId" TEXT,
    "repPseudonym" TEXT NOT NULL DEFAULT '',
    "repTitle" TEXT,
    "repEmail" TEXT,
    "repPhone" TEXT,
    "signatureText" TEXT,
    "signatureDataUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContractBrandSetup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ContractDispatchLog" (
    "id" TEXT NOT NULL,
    "contractTemplateId" TEXT NOT NULL,
    "contractTitle" TEXT NOT NULL,
    "brandId" TEXT,
    "brandName" TEXT NOT NULL,
    "leadId" TEXT,
    "visitorId" TEXT,
    "recipientName" TEXT NOT NULL,
    "recipientEmail" TEXT,
    "repUserId" TEXT,
    "repRealName" TEXT,
    "repPseudonym" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "customTermsApplied" TEXT,
    "filledValuesJson" TEXT NOT NULL DEFAULT '{}',
    "generatedPdfUrl" TEXT NOT NULL,
    "generatedFileName" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractDispatchLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PaymentLinkRecord" (
    "id" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "brandId" TEXT,
    "brandName" TEXT NOT NULL,
    "leadId" TEXT,
    "visitorId" TEXT,
    "clientName" TEXT NOT NULL,
    "clientEmail" TEXT,
    "clientPhone" TEXT,
    "title" TEXT NOT NULL,
    "paymentType" TEXT NOT NULL DEFAULT 'deposit',
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "lineItemsJson" TEXT NOT NULL DEFAULT '[]',
    "packageId" TEXT,
    "packageName" TEXT,
    "notes" TEXT,
    "merchantProvider" TEXT NOT NULL DEFAULT 'Pending Merchant Setup',
    "paymentUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "channel" TEXT NOT NULL DEFAULT 'manual',
    "repUserId" TEXT,
    "repRealName" TEXT,
    "repPseudonym" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentLinkRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SalesPackage" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Bundle',
    "brandId" TEXT,
    "description" TEXT,
    "itemsJson" TEXT NOT NULL DEFAULT '[]',
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "notes" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiSettings" (
    "id" TEXT NOT NULL DEFAULT 'global-ai-settings',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "provider" TEXT NOT NULL DEFAULT 'gemini',
    "model" TEXT NOT NULL DEFAULT 'gemini-3.5-flash-lite',
    "apiKey" TEXT,
    "temperature" DOUBLE PRECISION NOT NULL DEFAULT 0.4,
    "maxTokens" INTEGER NOT NULL DEFAULT 1024,
    "systemPrompt" TEXT NOT NULL DEFAULT 'You are a sharp, ethical sales & editorial assistant inside an agency publishing CRM. Write naturally, concisely, and always maintain the active brand identity and rep pseudonym.',
    "totalRequests" INTEGER NOT NULL DEFAULT 0,
    "totalInputTokens" INTEGER NOT NULL DEFAULT 0,
    "totalOutputTokens" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "lastTestedAt" TIMESTAMP(3),
    "lastTestStatus" TEXT,
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ChatSummary" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "leadId" TEXT,
    "interactionId" TEXT,
    "brandId" TEXT,
    "brandName" TEXT NOT NULL DEFAULT 'Publishing Agency',
    "authorName" TEXT NOT NULL DEFAULT 'Visitor',
    "repPseudonym" TEXT,
    "repRealName" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'Website Chat',
    "direction" TEXT,
    "conversationNumber" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "summaryPointsJson" TEXT NOT NULL DEFAULT '[]',
    "rawTranscript" TEXT,
    "outcome" TEXT,
    "triggerReason" TEXT NOT NULL DEFAULT 'resolved',
    "messageCount" INTEGER NOT NULL DEFAULT 0,
    "lastMessageId" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "aiModel" TEXT,
    "endedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AppNotification" (
    "id" TEXT NOT NULL,
    "dedupKey" TEXT NOT NULL,
    "recipientId" TEXT,
    "roleScope" TEXT NOT NULL DEFAULT 'user',
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "brandName" TEXT,
    "leadId" TEXT,
    "visitorId" TEXT,
    "followupId" TEXT,
    "actionPhone" TEXT,
    "metadataJson" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "isDismissed" BOOLEAN NOT NULL DEFAULT false,
    "actionStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_loginEmail_key" ON "User"("loginEmail");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_loginEmail_idx" ON "User"("loginEmail");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Brand_name_key" ON "Brand"("name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BrandPersona_userId_idx" ON "BrandPersona"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BrandPersona_brandId_idx" ON "BrandPersona"("brandId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BrandPersona_userId_brandId_key" ON "BrandPersona"("userId", "brandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BrandDocTemplate_brandId_docType_idx" ON "BrandDocTemplate"("brandId", "docType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_pipelineStage_idx" ON "Lead"("pipelineStage");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_campaignCategoryId_idx" ON "Lead"("campaignCategoryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_closerPersona_idx" ON "Lead"("closerPersona");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_brandName_idx" ON "Lead"("brandName");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_phoneNumber_idx" ON "Lead"("phoneNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_emailAddress_idx" ON "Lead"("emailAddress");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OutreachCampaign_channel_idx" ON "OutreachCampaign"("channel");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OutreachCampaign_categoryId_idx" ON "OutreachCampaign"("categoryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OutreachCampaign_status_idx" ON "OutreachCampaign"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CampaignExecutionLog_campaignId_idx" ON "CampaignExecutionLog"("campaignId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CampaignExecutionLog_leadId_idx" ON "CampaignExecutionLog"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BookProject_leadId_idx" ON "BookProject"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FollowupStep_leadId_idx" ON "FollowupStep"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FollowupStep_scheduledAt_idx" ON "FollowupStep"("scheduledAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FollowupStep_status_idx" ON "FollowupStep"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeadInteraction_leadId_idx" ON "LeadInteraction"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeadInteraction_occurredAt_idx" ON "LeadInteraction"("occurredAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeadInteraction_sourceChatSummaryId_idx" ON "LeadInteraction"("sourceChatSummaryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeadLifecycleEvent_leadId_idx" ON "LeadLifecycleEvent"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeadLifecycleEvent_occurredAt_idx" ON "LeadLifecycleEvent"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LiveVisitor_referenceNumber_key" ON "LiveVisitor"("referenceNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveVisitor_status_idx" ON "LiveVisitor"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveVisitor_isOnline_idx" ON "LiveVisitor"("isOnline");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveVisitor_brandName_idx" ON "LiveVisitor"("brandName");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveVisitor_referenceNumber_idx" ON "LiveVisitor"("referenceNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveVisitor_leadId_idx" ON "LiveVisitor"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChatMessage_visitorId_idx" ON "ChatMessage"("visitorId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChatMessage_createdAt_idx" ON "ChatMessage"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BrandEmailAccount_brandId_key" ON "BrandEmailAccount"("brandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BrandEmailAccount_brandId_idx" ON "BrandEmailAccount"("brandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DbEmailTemplate_category_idx" ON "DbEmailTemplate"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DbEmailCampaign_status_idx" ON "DbEmailCampaign"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailThread_folder_idx" ON "EmailThread"("folder");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailThread_authorEmail_idx" ON "EmailThread"("authorEmail");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailThread_brandName_idx" ON "EmailThread"("brandName");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailThread_leadId_idx" ON "EmailThread"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailMessage_threadId_idx" ON "EmailMessage"("threadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailMessage_sentAt_idx" ON "EmailMessage"("sentAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailMessage_status_scheduledFor_idx" ON "EmailMessage"("status", "scheduledFor");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CannedScript_userId_idx" ON "CannedScript"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CannedScript_shortcut_idx" ON "CannedScript"("shortcut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkSampleCategory_userId_idx" ON "WorkSampleCategory"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkSample_userId_idx" ON "WorkSample"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkSample_categoryId_idx" ON "WorkSample"("categoryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BlacklistEntry_ipAddress_idx" ON "BlacklistEntry"("ipAddress");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BlacklistEntry_email_idx" ON "BlacklistEntry"("email");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BlacklistEntry_isActive_idx" ON "BlacklistEntry"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BrandChatConfig_brandId_key" ON "BrandChatConfig"("brandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ContractTemplate_contractType_idx" ON "ContractTemplate"("contractType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ContractTemplate_brandId_idx" ON "ContractTemplate"("brandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ContractBrandSetup_brandId_idx" ON "ContractBrandSetup"("brandId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ContractBrandSetup_brandId_userId_key" ON "ContractBrandSetup"("brandId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ContractDispatchLog_contractTemplateId_idx" ON "ContractDispatchLog"("contractTemplateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ContractDispatchLog_leadId_idx" ON "ContractDispatchLog"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ContractDispatchLog_sentAt_idx" ON "ContractDispatchLog"("sentAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentLinkRecord_referenceCode_key" ON "PaymentLinkRecord"("referenceCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PaymentLinkRecord_leadId_idx" ON "PaymentLinkRecord"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PaymentLinkRecord_status_idx" ON "PaymentLinkRecord"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PaymentLinkRecord_sentAt_idx" ON "PaymentLinkRecord"("sentAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SalesPackage_category_idx" ON "SalesPackage"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SalesPackage_brandId_idx" ON "SalesPackage"("brandId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChatSummary_visitorId_endedAt_idx" ON "ChatSummary"("visitorId", "endedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChatSummary_leadId_endedAt_idx" ON "ChatSummary"("leadId", "endedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChatSummary_interactionId_idx" ON "ChatSummary"("interactionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChatSummary_endedAt_idx" ON "ChatSummary"("endedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AppNotification_dedupKey_key" ON "AppNotification"("dedupKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AppNotification_recipientId_isDismissed_createdAt_idx" ON "AppNotification"("recipientId", "isDismissed", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AppNotification_roleScope_isDismissed_createdAt_idx" ON "AppNotification"("roleScope", "isDismissed", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AppNotification_category_createdAt_idx" ON "AppNotification"("category", "createdAt");

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "User" ADD CONSTRAINT "User_assignedBrandId_fkey" FOREIGN KEY ("assignedBrandId") REFERENCES "Brand"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "BrandPersona" ADD CONSTRAINT "BrandPersona_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "BrandPersona" ADD CONSTRAINT "BrandPersona_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "BrandDocTemplate" ADD CONSTRAINT "BrandDocTemplate_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "Lead" ADD CONSTRAINT "Lead_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "Lead" ADD CONSTRAINT "Lead_closerId_fkey" FOREIGN KEY ("closerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "Lead" ADD CONSTRAINT "Lead_campaignCategoryId_fkey" FOREIGN KEY ("campaignCategoryId") REFERENCES "CampaignCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "OutreachCampaign" ADD CONSTRAINT "OutreachCampaign_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "CampaignCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "CampaignExecutionLog" ADD CONSTRAINT "CampaignExecutionLog_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "OutreachCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "BookProject" ADD CONSTRAINT "BookProject_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "FollowupStep" ADD CONSTRAINT "FollowupStep_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LeadInteraction" ADD CONSTRAINT "LeadInteraction_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LeadLifecycleEvent" ADD CONSTRAINT "LeadLifecycleEvent_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LiveVisitor" ADD CONSTRAINT "LiveVisitor_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "LiveVisitor"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "BrandEmailAccount" ADD CONSTRAINT "BrandEmailAccount_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "EmailThread"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "WorkSample" ADD CONSTRAINT "WorkSample_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "WorkSampleCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "BrandChatConfig" ADD CONSTRAINT "BrandChatConfig_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "ContractDispatchLog" ADD CONSTRAINT "ContractDispatchLog_contractTemplateId_fkey" FOREIGN KEY ("contractTemplateId") REFERENCES "ContractTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
