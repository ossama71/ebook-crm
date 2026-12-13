import { NextRequest, NextResponse } from "next/server";
import { resolveServerError } from "@/lib/apiError";
import { prisma } from "@/lib/prisma";
import { PlaybookTriggerRule, WidgetCustomizerConfig } from "@/types/radar";
import { wsHub } from "@/lib/realtime/wsHub";
import { parseGenres } from "@/lib/taxonomies";
import { resolveLeadIanaTimeZone } from "@/utils/timezoneWindow";
import { withResolvedTenant } from "@/lib/tenantRequest";
import { getCurrentTenantId } from "@/lib/tenantContext";
import { sendEmail } from "@/lib/email";
import {
  cancelPendingVisitorLeaveSummary,
  scheduleVisitorLeaveSummary,
  summarizeAndSaveVisitorChat,
} from "@/lib/chatSummarizer";

// Coalesce simultaneous first-visit requests from the same browser session token + brand
// so rapid double-mounts or parallel first-chat calls never create duplicate LiveVisitor cards.
const landingVisitorLocks = new Map<string, Promise<string | null>>();
const recentTokenVisitorMap = new Map<string, { visitorId: string; createdAt: number }>();

const DEFAULT_SETTINGS: any = {
  id: "global-chat-settings",
  enableSneakPeek: true,
  sneakPeekDebounceMs: 250,
  enableCsatSurvey: true,
  csatRatingStyle: "5_star",
  csatPromptQuestion: "How would you rate your publishing consultation today?",
  allowVisitorEmailTranscript: true,
  transcriptReplyToEmail: "editorial@publishing-desk.com",
  enable24x7AlwaysOnline: true,
  operatingHoursStart: "00:00",
  operatingHoursEnd: "23:59",
  operatingTimeZone: "America/New_York",
  offlineFormHeadline: "Editorial Desk Currently Offline",
  offlineFormSubheadline: "Leave your manuscript details and our acquisitions team will reply within 24 hours.",
  enableProactiveBotTrigger: true,
  proactiveTriggerSeconds: 30,
  proactiveGreetingMessage: "Welcome! Our senior acquisitions desk is available to review your manuscript synopsis or provide a publishing quote.",
  enableReferenceNumbers: true,
  referenceNumberPrefix: "{BRAND}-",
  referenceNumberDigits: 5,
  enablePagePathTracking: true,
  enableBlacklistFilter: false,
  enableGeoIpLookup: false,
  routingMode: "manual",
  strictBrandRouting: false,
  maxConcurrentChatsPerRep: 10,
  unassignedLeadRouting: "pool",
  enablePlaybookTriggers: true,
  widgetPrimaryColor: "#4f46e5",
  widgetSecondaryColor: "#3b82f6",
  widgetHeaderBackground: "#0f172a",
  widgetBorderRadius: 24,
  widgetPosition: "bottom-right",
};

const DEFAULT_PLAYBOOK_TRIGGERS: PlaybookTriggerRule[] = [
  {
    id: "pb-pricing-high-intent",
    name: "Pricing & Packages High-Intent Pitch",
    isActive: true,
    conditionUrlMatch: "contains",
    conditionUrlValue: "/pricing",
    conditionMinDwellSeconds: 25,
    conditionMinScrollDepth: 30,
    actionMessage: "Hello! Looking for a custom publishing roadmap or hardcover distribution package? I can prepare an itemized quote for your manuscript right now.",
    actionPersonaTitle: "Acquisitions Director",
    actionAutoOpenChat: true,
    actionPlaySound: true,
  },
  {
    id: "pb-checkout-support",
    name: "Checkout & Consultation Assistance",
    isActive: true,
    conditionUrlMatch: "contains",
    conditionUrlValue: "/checkout",
    conditionMinDwellSeconds: 15,
    conditionMinScrollDepth: 0,
    actionMessage: "Hi there! If you need any assistance finalizing your publishing agreement or manuscript review, our editorial desk is standing by.",
    actionPersonaTitle: "Senior Editorial Specialist",
    actionAutoOpenChat: true,
    actionPlaySound: true,
  },
  {
    id: "pb-portfolio-inspiration",
    name: "Bestseller Hall of Fame Inspiration",
    isActive: true,
    conditionUrlMatch: "contains",
    conditionUrlValue: "/portfolio",
    conditionMinDwellSeconds: 20,
    conditionMinScrollDepth: 40,
    actionMessage: "Browsing our published titles? We have published over 250 bestsellers in similar genres. Would you like a tailored publishing proposal?",
    actionPersonaTitle: "Publishing Consultant",
    actionAutoOpenChat: false,
    actionPlaySound: false,
  },
];

// In-Memory Fallback Store (keeps live widget & demo chat 100% operational when database is disconnected or cold)
interface FallbackVisitor {
  id: string;
  brandId: string | null;
  brandName: string;
  authorName: string;
  email: string | null;
  phone: string | null;
  locationCity: string;
  locationStateOrCountry: string;
  flagEmoji: string;
  localTimeZone: string;
  ispOrOrg: string;
  referenceNumber: string;
  currentUrl: string;
  currentSection?: string | null;
  intentLevel: string;
  referralSource: string;
  searchKeyword?: string | null;
  assignedRepId?: string | null;
  assignedRepName?: string | null;
  status: string;
  isOnline: boolean;
  leadId?: string | null;
  csatRating?: number | null;
  csatComment?: string | null;
  transcriptEmailed?: boolean;
  pagePathJson?: string;
  lastActive: Date;
  typingText?: string | null;
  chatMessages: FallbackMessage[];
  firstResponseTimeSeconds?: number | null;
}

interface FallbackMessage {
  id: string;
  visitorId: string;
  senderType: "author" | "rep" | "system";
  senderName: string;
  content: string;
  createdAt: Date;
  isWhisper?: boolean;
  fileAttachmentJson?: string;
}

const fallbackVisitorsByTenant = new Map<string, Map<string, FallbackVisitor>>();
function getTenantFallbackVisitors(): Map<string, FallbackVisitor> {
  const key = getCurrentTenantId() || "omni-tenant-01";
  let map = fallbackVisitorsByTenant.get(key);
  if (!map) {
    map = new Map<string, FallbackVisitor>();
    fallbackVisitorsByTenant.set(key, map);
  }
  return map;
}
const fallbackVisitors = {
  get(id: string) {
    return getTenantFallbackVisitors().get(id);
  },
  has(id: string) {
    return getTenantFallbackVisitors().has(id);
  },
  set(id: string, val: FallbackVisitor) {
    return getTenantFallbackVisitors().set(id, val);
  },
};

const cachedPublicChatSettingsByTenant = new Map<string, { data: any; expiry: number }>();
async function getChatSettingsSafely(): Promise<any> {
  const tenantKey = getCurrentTenantId() || "omni-tenant-01";
  const now = Date.now();
  const cached = cachedPublicChatSettingsByTenant.get(tenantKey);
  if (cached && cached.expiry > now) {
    return cached.data;
  }
  try {
    let settings = await prisma.chatSettings.findUnique({
      where: { id: "global-chat-settings" },
    });
    if (!settings) {
      try {
        settings = await prisma.chatSettings.create({
          data: { id: "global-chat-settings" },
        });
      } catch {}
    }
    const finalSettings = settings || DEFAULT_SETTINGS;
    cachedPublicChatSettingsByTenant.set(tenantKey, { data: finalSettings, expiry: now + 15000 });
    return finalSettings;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const cachedBrandsMap = new Map<string, { data: any; expiry: number }>();
async function getBrandSafely(brandId?: string | null): Promise<any> {
  const tenantKey = getCurrentTenantId() || "omni-tenant-01";
  const cacheKey = `${tenantKey}:${brandId || "__default__"}`;
  const now = Date.now();
  const cached = cachedBrandsMap.get(cacheKey);
  if (cached && cached.expiry > now) {
    return cached.data;
  }

  let brand: any = null;
  if (brandId) {
    try {
      const b = await prisma.brand.findFirst({
        where: { OR: [{ id: brandId }, { name: brandId }] },
        include: { chatConfig: true },
      });
      if (b) brand = b;
    } catch {}
  }
  if (!brand) {
    try {
      const defaultBrand = await prisma.brand.findFirst({ include: { chatConfig: true } });
      if (defaultBrand) brand = defaultBrand;
    } catch {}
  }

  if (brand) {
    cachedBrandsMap.set(cacheKey, { data: brand, expiry: now + 30000 });
  }
  return brand;
}

function parsePlaybookTriggers(settings: any): PlaybookTriggerRule[] {
  if (settings?.playbookTriggersJson) {
    try {
      const parsed = JSON.parse(settings.playbookTriggersJson);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {}
  }
  return DEFAULT_PLAYBOOK_TRIGGERS;
}

function resolveWidgetCustomizer(settings: any, brandConfig?: any, brand?: any): WidgetCustomizerConfig {
  const primary = brandConfig?.widgetPrimaryColor || brand?.primaryColor || settings?.widgetPrimaryColor || "#4f46e5";
  const secondary = brandConfig?.widgetSecondaryColor || settings?.widgetSecondaryColor || "#3b82f6";
  const header = brandConfig?.widgetHeaderBackground || settings?.widgetHeaderBackground || "#0f172a";
  const radius = typeof brandConfig?.widgetBorderRadius === "number" ? brandConfig.widgetBorderRadius : (settings?.widgetBorderRadius || 24);
  const icon = (brandConfig?.widgetLauncherIcon || settings?.widgetLauncherIcon || "chat") as any;
  const launcherText = brandConfig?.widgetLauncherText !== undefined ? brandConfig.widgetLauncherText : (brand ? `Chat with ${brand.name}` : "");
  const position = (brandConfig?.widgetPosition || settings?.widgetPosition || "bottom-right") as "bottom-right" | "bottom-left";
  const customCss = brandConfig?.widgetCustomCss || settings?.widgetCustomCss || "";

  return {
    enabled: true,
    position,
    primaryColor: primary,
    secondaryColor: secondary,
    headerBackground: header,
    borderRadius: radius,
    launcherIcon: icon,
    launcherText,
    customCss,
  };
}

function resolvePreChatConfig(settings: any, brandConfig?: any, brand?: any) {
  return {
    enabled: brandConfig ? brandConfig.enablePreChatForm : (settings?.enablePreChatForm ?? false),
    requireName: brandConfig ? brandConfig.requirePreChatName : (settings?.requirePreChatName ?? true),
    requireEmail: brandConfig ? brandConfig.requirePreChatEmail : (settings?.requirePreChatEmail ?? true),
    requirePhone: brandConfig ? brandConfig.requirePreChatPhone : (settings?.requirePreChatPhone ?? false),
    requireGenre: brandConfig ? brandConfig.requirePreChatGenre : (settings?.requirePreChatGenre ?? false),
    allowSkip: brandConfig ? brandConfig.allowSkipPreChat : (settings?.allowSkipPreChat ?? true),
    title: brandConfig?.preChatTitle || `Connect With ${brand?.name || "Editorial"} Desk`,
    subtitle: brandConfig?.preChatSubtitle || settings?.preChatFormSubtitle || "Tell us a little about yourself before starting chat.",
    genres: parseGenres(settings?.customGenres),
  };
}

function generateBrandReferenceNumber(brand: any, brandConfig: any, fallbackDigits: number = 5): string {
  let prefix = brandConfig?.referencePrefix;
  if (!prefix) {
    if (brand?.name) {
      const cleanCode = brand.name.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
      prefix = `${cleanCode.slice(0, 3) || "PUB"}-`;
    } else {
      prefix = "PUB-";
    }
  }
  const digits = brandConfig?.referenceDigits || fallbackDigits || 5;
  const cleanPrefix = prefix.replace(/^#/, "");
  const minNum = Math.pow(10, Math.max(3, digits - 1));
  const maxNum = Math.pow(10, digits) - 1;
  const num = Math.floor(minNum + Math.random() * (maxNum - minNum));
  return `#${cleanPrefix}${num}`;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

function getFlagEmoji(countryCode: string): string {
  if (!countryCode || countryCode.length !== 2) return "🇺🇸";
  const codePoints = countryCode
    .toUpperCase()
    .split("")
    .map(char => 127397 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}

function checkOperatingHours(
  enable24x7: boolean,
  startStr: string,
  endStr: string,
  timeZone: string
): boolean {
  if (enable24x7) return true;
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const hour = parseInt(parts.find(p => p.type === "hour")?.value || "0", 10);
    const minute = parseInt(parts.find(p => p.type === "minute")?.value || "0", 10);
    const currentMins = hour * 60 + minute;

    const [sH, sM] = (startStr || "09:00").split(":").map(Number);
    const [eH, eM] = (endStr || "02:00").split(":").map(Number);
    const startMins = sH * 60 + sM;
    const endMins = eH * 60 + eM;

    if (startMins <= endMins) {
      return currentMins >= startMins && currentMins < endMins;
    } else {
      return currentMins >= startMins || currentMins < endMins;
    }
  } catch {
    return true;
  }
}

function resolveClientGeoAndIsp(request: NextRequest, settings: any) {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const cfConnectingIp = request.headers.get("cf-connecting-ip");
  const rawIp = (forwarded?.split(",")[0] || realIp || cfConnectingIp || "127.0.0.1").trim();

  const cfCountry = request.headers.get("cf-ipcountry") || request.headers.get("x-vercel-ip-country");
  const cfCity = request.headers.get("cf-ipcity") || request.headers.get("x-vercel-ip-city");
  const cfRegion = request.headers.get("cf-region") || request.headers.get("x-vercel-ip-country-region");

  const isLocal = rawIp === "127.0.0.1" || rawIp === "::1" || rawIp.startsWith("192.168.") || rawIp.startsWith("10.") || rawIp === "localhost";

  if (!settings.enableGeoIpLookup) {
    return {
      ip: rawIp,
      city: settings.fallbackCity || "",
      stateOrCountry: settings.fallbackStateOrCountry || "",
      flagEmoji: settings.fallbackFlag || "🌐",
      timeZone: settings.fallbackTimeZone || "EDT",
      isp: "Private / Hidden Network",
    };
  }

  if (cfCountry && cfCity) {
    const decodedRegion = cfRegion ? decodeURIComponent(cfRegion) : "";
    const resolvedIana = resolveLeadIanaTimeZone({
      locationState: decodedRegion,
      locationCountry: cfCountry,
    });
    let resolvedShortTz = "EDT";
    try {
      const tzPart = new Intl.DateTimeFormat("en-US", {
        timeZone: resolvedIana,
        timeZoneName: "short",
      })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value;
      if (tzPart) resolvedShortTz = tzPart;
    } catch {}
    return {
      ip: rawIp,
      city: decodeURIComponent(cfCity),
      stateOrCountry: decodedRegion ? `${decodedRegion}, ${cfCountry}` : cfCountry,
      flagEmoji: getFlagEmoji(cfCountry),
      timeZone: resolvedShortTz,
      isp: "Cloudflare Edge Network",
    };
  }

  if (isLocal) {
    return {
      ip: rawIp,
      city: "",
      stateOrCountry: "",
      flagEmoji: "🌐",
      timeZone: settings.fallbackTimeZone || "EDT",
      isp: "Local / Development Network",
    };
  }

  return {
    ip: rawIp,
    city: settings.fallbackCity || "",
    stateOrCountry: settings.fallbackStateOrCountry || "",
    flagEmoji: settings.fallbackFlag || "🌐",
    timeZone: settings.fallbackTimeZone || "EDT",
    isp: "Broadband Network",
  };
}

function generateReferenceNumber(brandName: string, prefixTemplate: string, digits: number): string {
  const cleanCode = (brandName || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const brandCode = cleanCode.slice(0, 3) || "PUB";

  const prefix = (prefixTemplate || "{BRAND}-").replace("{BRAND}", brandCode);
  const minNum = Math.pow(10, Math.max(3, digits - 1));
  const maxNum = Math.pow(10, digits) - 1;
  const num = Math.floor(minNum + Math.random() * (maxNum - minNum));

  return `${prefix}${num}`;
}

async function ensureOfficialLead({
  visitor,
  authorName,
  email,
  phone,
  genre,
  manuscriptDetails,
  brand,
  settings,
}: {
  visitor: any;
  authorName?: string | null;
  email?: string | null;
  phone?: string | null;
  genre?: string | null;
  manuscriptDetails?: string | null;
  brand?: any;
  settings?: any;
}) {
  try {
    const finalName = authorName?.trim() || (visitor.authorName && !visitor.authorName.startsWith("Visitor #") ? visitor.authorName : null);
    const finalEmail = email?.trim().toLowerCase() || (visitor.email ? visitor.email.trim().toLowerCase() : null);
    const finalPhone = phone?.trim() || (visitor.phone ? visitor.phone.trim() : null);

    if (!finalName || (!finalEmail && !finalPhone)) {
      return null;
    }

    let existingLead = visitor.leadId
      ? await prisma.lead.findUnique({ where: { id: visitor.leadId } })
      : null;

    if (
      existingLead &&
      ((visitor.brandId && existingLead.brandId && existingLead.brandId !== visitor.brandId) ||
        (!visitor.brandId && visitor.brandName && existingLead.brandName !== visitor.brandName))
    ) {
      existingLead = null;
    }

    if (!existingLead) {
      const targetBrandScope = brand?.id || visitor.brandId;
      existingLead = await prisma.lead.findFirst({
        where: {
          ...(targetBrandScope
            ? { brandId: targetBrandScope }
            : brand?.name || visitor.brandName
            ? { brandName: brand?.name || visitor.brandName }
            : {}),
          OR: [
            { visitorId: visitor.id },
            ...(finalEmail ? [{ emailAddress: finalEmail }] : []),
            ...(finalPhone ? [{ phoneNumber: finalPhone }] : []),
          ],
        },
      });
    }

    if (existingLead) {
      const updateData: any = {
        visitorId: visitor.id,
        authorName: finalName || existingLead.authorName,
        emailAddress: finalEmail || existingLead.emailAddress,
        phoneNumber: finalPhone || existingLead.phoneNumber,
      };
      if (genre && (!existingLead.genre || existingLead.genre === "General Non-Fiction")) {
        updateData.genre = genre;
      }
      if (visitor.assignedRepId && (!existingLead.closerId || existingLead.routingDestination === "general_pool")) {
        updateData.closerId = visitor.assignedRepId;
        updateData.closerPersona = visitor.assignedRepName || "Senior Acquisitions Specialist";
        updateData.routingDestination = "assigned";
        updateData.pipelineStage = existingLead.pipelineStage === "Cold Lead Pool" ? "Hot Assigned" : existingLead.pipelineStage;
      }
      const updatedLead = await prisma.lead.update({
        where: { id: existingLead.id },
        data: updateData,
      });

      if (visitor.leadId !== updatedLead.id) {
        await prisma.liveVisitor.update({
          where: { id: visitor.id },
          data: { leadId: updatedLead.id },
        }).catch(() => {});
        visitor.leadId = updatedLead.id;
      }
      return updatedLead;
    }

    let assignedCloserId: string | null = null;
    let assignedCloserPersona = "Senior Acquisitions Specialist";
    let assignedStage = "Hot Assigned";
    let assignedDestination = "myself";

    if (visitor.assignedRepId) {
      assignedCloserId = visitor.assignedRepId;
      assignedCloserPersona =
        visitor.assignedRepName && visitor.assignedRepName !== "Pending Assignment"
          ? visitor.assignedRepName
          : "Senior Acquisitions Specialist";
      assignedStage = "Hot Assigned";
      assignedDestination = "myself";
    } else {
      const routingPolicy = settings?.unassignedLeadRouting || "pool";
      if (routingPolicy === "first_available") {
        const fallbackRep = await prisma.user.findFirst({
          where: {
            isActive: true,
            approvalStatus: "approved",
            role: { in: ["sales_rep", "sales_lead", "owner"] },
          },
          orderBy: { createdAt: "asc" },
        });
        if (fallbackRep) {
          assignedCloserId = fallbackRep.id;
          assignedCloserPersona =
            fallbackRep.westernPersonaName && fallbackRep.westernPersonaName !== "Pending Assignment"
              ? fallbackRep.westernPersonaName
              : fallbackRep.realFullName;
        }
        assignedStage = "Hot Assigned";
        assignedDestination = "myself";
      } else {
        assignedCloserId = null;
        assignedCloserPersona = "Unassigned Cold Pool";
        assignedStage = "Cold Lead Pool";
        assignedDestination = "general_pool";
      }
    }

    const existingChatMsgs = await prisma.chatMessage.findMany({
      where: { visitorId: visitor.id, isWhisper: false },
      orderBy: { createdAt: "asc" },
    }).catch(() => []);

    let initialTranscript = existingChatMsgs.map(m => {
      const t = (m.createdAt instanceof Date ? m.createdAt : new Date(m.createdAt)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return `[${t}] ${m.senderName}: ${m.content}`;
    }).join("\n");

    const newLead = await prisma.lead.create({
      data: {
        visitorId: visitor.id,
        authorName: finalName,
        emailAddress: finalEmail || "",
        phoneNumber: finalPhone || "",
        brandId: brand?.id || visitor.brandId || null,
        brandName: brand?.name || visitor.brandName || "Publishing Desk",
        genre: genre || "General Non-Fiction",
        wordCount: 0,
        dealValue: 0.0,
        depositRequirement: 0.0,
        pipelineStage: assignedStage,
        routingDestination: assignedDestination,
        closerId: assignedCloserId,
        closerPersona: assignedCloserPersona,
        leadSource: "Live Chat Inbound",
        referralSource: visitor.referralSource || null,
        searchKeyword: visitor.searchKeyword || null,
        landingUrl: visitor.currentUrl || null,
        firstVisitAt: visitor.createdAt || new Date(),
        visitMetadataJson: JSON.stringify({
          ipAddress: visitor.ipAddress || null,
          ispOrOrg: visitor.ispOrOrg || null,
          currentSection: visitor.currentSection || null,
          dwellTimeSeconds: visitor.dwellTimeSeconds || 0,
          scrollDepthPercentage: visitor.scrollDepthPercentage || 0,
          intentLevel: visitor.intentLevel || null,
        }),
        referenceNumber: visitor.referenceNumber || undefined,
        keyHurdleNote: manuscriptDetails ? `Manuscript note: ${manuscriptDetails}` : "Inbound chat lead generated from live website visitor",
        followupSlaDeadline: new Date(Date.now() + 48 * 3600 * 1000),
        chatHistory: initialTranscript || undefined,
      },
    });

    await prisma.liveVisitor.update({
      where: { id: visitor.id },
      data: { leadId: newLead.id },
    }).catch(() => {});
    visitor.leadId = newLead.id;

    await prisma.chatMessage.create({
      data: {
        visitorId: visitor.id,
        senderType: "system",
        senderName: "CRM Intake Engine",
        content: `🎯 [Official CRM Lead Created]: Lead registered (#${newLead.id.slice(-6).toUpperCase()}) for ${newLead.brandName} and assigned to ${assignedCloserPersona}.`,
      },
    }).catch(() => {});

    await prisma.leadInteraction.create({
      data: {
        leadId: newLead.id,
        type: "website_chat",
        direction: "inbound",
        channel: "Website Chat",
        summary: "Lead came on website chat",
        details: manuscriptDetails || `Inbound live chat started on ${newLead.brandName}`,
        outcome: "Inbound Chat",
        actorName: finalName,
        occurredAt: new Date(),
      },
    }).catch(() => {});

    return newLead;
  } catch (leadError) {
    console.warn("ensureOfficialLead fallback bypassed:", leadError);
    return null;
  }
}

async function syncMessageToLeadHistory(
  visitorId: string,
  senderName: string,
  content: string,
  createdAt: Date = new Date(),
  visitor?: any
) {
  try {
    const timeStr = (createdAt instanceof Date ? createdAt : new Date(createdAt)).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const lineToAppend = `[${timeStr}] ${senderName}: ${content}`;

    const leadConditions: any[] = [{ visitorId }];
    if (visitor?.leadId) leadConditions.push({ id: visitor.leadId });
    if (visitor?.email?.trim()) leadConditions.push({ emailAddress: visitor.email.trim().toLowerCase() });
    if (visitor?.phone?.trim()) leadConditions.push({ phoneNumber: visitor.phone.trim() });

    const linkedLeads = await prisma.lead.findMany({
      where: {
        ...(visitor?.brandId
          ? { brandId: visitor.brandId }
          : visitor?.brandName
          ? { brandName: visitor.brandName }
          : {}),
        OR: leadConditions,
      },
    });

    for (const lead of linkedLeads) {
      const updatedChatHistory = lead.chatHistory
        ? `${lead.chatHistory}\n${lineToAppend}`
        : lineToAppend;

      await prisma.lead.update({
        where: { id: lead.id },
        data: {
          chatHistory: updatedChatHistory,
          updatedAt: new Date(),
        },
      });
    }
  } catch (err) {
    console.warn("Failed to sync message to lead history:", err);
  }
}

async function recordVisitorPresenceLabel(
  visitorId: string,
  content:
    | "Visitor switched tab"
    | "Visitor returned to tab"
    | "Visitor left the website"
    | "Visitor visited again"
) {
  try {
    const recent = await prisma.chatMessage.findFirst({
      where: {
        visitorId,
        senderType: "system",
        content,
        createdAt: { gte: new Date(Date.now() - 15000) },
      },
    });
    if (recent) return;

    const msg = await prisma.chatMessage.create({
      data: {
        visitorId,
        senderType: "system",
        senderName: "Visitor Presence",
        content,
        isWhisper: true,
      },
    });

    try {
      wsHub.broadcastToRoom("reps_floor", "chat:message", {
        id: msg.id,
        chatId: visitorId,
        senderType: msg.senderType,
        senderName: msg.senderName,
        content: msg.content,
        timestamp: msg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      });
    } catch {}
  } catch {}
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const tenantHint = body?.tenantId || body?.tenant || body?.workspace || request;
    return await withResolvedTenant(tenantHint, async () => {
    const {
      action,
      visitorId,
      brandId,
      authorName,
      email,
      phone,
      message,
      typingText,
      csatRating,
      csatComment,
      currentUrl = "/pricing",
      currentSection,
      pageTitle,
      dwellSeconds = 0,
      searchKeyword,
      referralSource,
      fileAttachment,
    } = body;

    const serializedVisitorAttachment =
      fileAttachment && typeof fileAttachment === "object" && fileAttachment.cardType === "selection_response"
        ? JSON.stringify(fileAttachment)
        : null;

    const settings = await getChatSettingsSafely();
    const geo = resolveClientGeoAndIsp(request, settings);

    // 0. Blacklist Check
    if (settings.enableBlacklistFilter) {
      try {
        const isBlacklisted = await prisma.blacklistEntry.findFirst({
          where: {
            isActive: true,
            OR: [
              ...(geo.ip ? [{ ipAddress: geo.ip }] : []),
              ...(email ? [{ email: email.toLowerCase().trim() }] : []),
              ...(visitorId ? [{ visitorId }] : []),
            ],
          },
        });

        if (isBlacklisted) {
          return NextResponse.json({
            success: false,
            isBlocked: true,
            message: settings.blockedVisitorMessage || "Live chat is unavailable at this time.",
          }, { headers: corsHeaders });
        }
      } catch {}
    }

    const isOnlineHours = checkOperatingHours(
      settings.enable24x7AlwaysOnline,
      settings.operatingHoursStart,
      settings.operatingHoursEnd,
      settings.operatingTimeZone
    );

    if (visitorId && action !== "leave_page") {
      cancelPendingVisitorLeaveSummary(visitorId);
    }

    // ACTION: Visitor tab visibility state changed (switched tab vs returned to tab)
    if (action === "tab_state") {
      if (!visitorId) {
        return NextResponse.json({ success: false, error: "visitorId required for tab_state" }, { status: 400, headers: corsHeaders });
      }
      const isTabFocused = Boolean(body.isTabFocused);
      const prevPresence = wsHub.getVisitorPresence(visitorId);
      const prevFocused = prevPresence ? prevPresence.isTabFocused : true;

      try {
        wsHub.setVisitorPresence(visitorId, { isOnline: true, isTabFocused });
        await prisma.liveVisitor.update({
          where: { id: visitorId },
          data: {
            isOnline: true,
            ...(isTabFocused ? { lastActive: new Date() } : {}),
          },
        });
        if (prevFocused !== isTabFocused) {
          await recordVisitorPresenceLabel(
            visitorId,
            isTabFocused ? "Visitor returned to tab" : "Visitor switched tab"
          );
        }
      } catch {
        const fb = fallbackVisitors.get(visitorId);
        if (fb) {
          fb.isOnline = true;
          if (isTabFocused) fb.lastActive = new Date();
        }
      }
      return NextResponse.json({
        success: true,
        isTabFocused,
        tabStatus: isTabFocused ? "active" : "away",
      }, { headers: corsHeaders });
    }

    // ACTION: Visitor left the page / closed tab
    if (action === "leave_page") {
      if (!visitorId) {
        return NextResponse.json({ success: false, error: "visitorId required for leave_page" }, { status: 400, headers: corsHeaders });
      }
      try {
        const prevPresence = wsHub.getVisitorPresence(visitorId);
        const existingVis = await prisma.liveVisitor.findUnique({
          where: { id: visitorId },
          select: { id: true, isOnline: true },
        }).catch(() => null);

        wsHub.setVisitorPresence(visitorId, { isOnline: false, isTabFocused: false });
        await prisma.liveVisitor.update({
          where: { id: visitorId },
          data: {
            isOnline: false,
            typingText: null,
            lastActive: new Date(Date.now() - 30000),
          },
        });

        // Log timeline label "Visitor left the website" (deduplicated within 15s, CRM-only whisper)
        const wasOnline = existingVis?.isOnline || prevPresence?.isOnline;
        if (existingVis && wasOnline) {
          await recordVisitorPresenceLabel(visitorId, "Visitor left the website");
        }
        scheduleVisitorLeaveSummary(visitorId);
      } catch {
        const fb = fallbackVisitors.get(visitorId);
        if (fb) {
          fb.isOnline = false;
          fb.typingText = null;
          fb.lastActive = new Date(Date.now() - 30000);
        }
      }
      return NextResponse.json({ success: true, left: true, tabStatus: "offline" }, { headers: corsHeaders });
    }

    // 1. ACTION: Typing sneak peek preview
    if (action === "typing") {
      if (!visitorId) {
        return NextResponse.json({ success: false, error: "visitorId required for typing" }, { status: 400, headers: corsHeaders });
      }
      if (!settings.enableSneakPeek) {
        return NextResponse.json({ success: true, sneakPeekDisabled: true }, { headers: corsHeaders });
      }

      try {
        await prisma.liveVisitor.update({
          where: { id: visitorId },
          data: {
            typingText: typingText ? typingText.trim() : null,
            lastActive: new Date(),
          },
        });
      } catch {
        const fb = fallbackVisitors.get(visitorId);
        if (fb) {
          fb.typingText = typingText ? typingText.trim() : null;
          fb.lastActive = new Date();
        }
      }

      // Broadcast typing sneak peek to reps in real time
      try {
        wsHub.broadcastToRoom(`visitor_${visitorId}`, "chat:typing", {
          visitorId,
          senderType: "author",
          senderName: "Visitor",
          typingText: typingText ? typingText.trim() : "",
          isTyping: !!typingText?.trim(),
        });
      } catch (wsErr) {
        console.error("[WebSocket] Typing broadcast error:", wsErr);
      }

      return NextResponse.json({ success: true, typingSaved: true }, { headers: corsHeaders });
    }

    // 2. ACTION: Page Navigation Breadcrumb Trail
    if (action === "page_navigation") {
      if (!visitorId) {
        return NextResponse.json({ success: false, error: "visitorId required for page navigation" }, { status: 400, headers: corsHeaders });
      }

      if (settings.enablePagePathTracking) {
        try {
          const existingVisitor = await prisma.liveVisitor.findUnique({
            where: { id: visitorId },
            select: { pagePathJson: true },
          });

          let history: any[] = [];
          if (existingVisitor?.pagePathJson) {
            try {
              history = JSON.parse(existingVisitor.pagePathJson);
            } catch {}
          }

          const newPathItem = {
            url: currentUrl,
            title: pageTitle || currentSection || currentUrl,
            dwellSeconds: Number(dwellSeconds) || 0,
            timestamp: new Date().toISOString(),
          };

          history.push(newPathItem);
          const maxHistory = settings.maxPagePathHistory || 10;
          if (history.length > maxHistory) {
            history = history.slice(-maxHistory);
          }

          await prisma.liveVisitor.update({
            where: { id: visitorId },
            data: {
              currentUrl,
              currentSection: currentSection || undefined,
              pagePathJson: JSON.stringify(history),
              lastActive: new Date(),
            },
          });
        } catch {
          const fb = fallbackVisitors.get(visitorId);
          if (fb) {
            fb.currentUrl = currentUrl;
            fb.currentSection = currentSection || fb.currentSection;
            fb.lastActive = new Date();
          }
        }
      }

      return NextResponse.json({ success: true, navigationRecorded: true }, { headers: corsHeaders });
    }

    // 3. ACTION: Pre-Chat Form Submission
    if (action === "pre_chat_submit") {
      const pName = body.authorName || body.name || body.preChatData?.name || body.preChatData?.authorName;
      const pEmail = body.email || body.preChatData?.email;
      const pPhone = body.phone || body.preChatData?.phone;
      const pGenre = body.genre || body.preChatData?.genre;
      const manuscriptDetails = body.manuscriptDetails || body.details || body.preChatData?.manuscriptDetails || body.preChatData?.details;
      if (!visitorId) {
        return NextResponse.json({ success: false, error: "visitorId required" }, { status: 400, headers: corsHeaders });
      }

      const preChatPayload = {
        name: pName || undefined,
        email: pEmail || undefined,
        phone: pPhone || undefined,
        genre: pGenre || undefined,
        details: manuscriptDetails || undefined,
        submittedAt: new Date().toISOString(),
      };

      let updatedVisitor: any = null;
      try {
        updatedVisitor = await prisma.liveVisitor.update({
          where: { id: visitorId },
          data: {
            authorName: pName ? pName.trim() : undefined,
            email: pEmail ? pEmail.trim().toLowerCase() : undefined,
            phone: pPhone ? pPhone.trim() : undefined,
            preChatDataJson: JSON.stringify(preChatPayload),
            status: "chat_initiated",
            lastActive: new Date(),
          },
        });

        const intakeContent = `[Pre-Chat Intake]: ${pName || "Author"} registered (${pGenre ? `Genre: ${pGenre}` : "General Publishing"}${pPhone ? `, Phone: ${pPhone}` : ""}${pEmail ? `, Email: ${pEmail}` : ""}).`;
        await prisma.chatMessage.create({
          data: {
            visitorId,
            senderType: "system",
            senderName: "Sales Floor Bot",
            content: intakeContent,
          },
        });
        await syncMessageToLeadHistory(visitorId, "Sales Floor Bot", intakeContent, new Date(), updatedVisitor);
      } catch {
        const fb = fallbackVisitors.get(visitorId);
        if (fb) {
          if (pName) fb.authorName = pName.trim();
          if (pEmail) fb.email = pEmail.trim().toLowerCase();
          if (pPhone) fb.phone = pPhone.trim();
          fb.status = "chat_initiated";
          fb.lastActive = new Date();
          fb.chatMessages.push({
            id: `msg-${Date.now()}`,
            visitorId,
            senderType: "system",
            senderName: "Sales Floor Bot",
            content: `[Pre-Chat Intake]: ${pName || "Author"} registered (${pGenre ? `Genre: ${pGenre}` : "General Publishing"}${pPhone ? `, Phone: ${pPhone}` : ""}${pEmail ? `, Email: ${pEmail}` : ""}).`,
            createdAt: new Date(),
          });
          updatedVisitor = fb;
        }
      }

      let createdOrUpdatedLead: any = null;
      if (updatedVisitor) {
        const visitorBrand = await getBrandSafely(updatedVisitor.brandId);
        createdOrUpdatedLead = await ensureOfficialLead({
          visitor: updatedVisitor,
          authorName: pName,
          email: pEmail,
          phone: pPhone,
          genre: pGenre,
          manuscriptDetails,
          brand: visitorBrand,
          settings,
        });
      }

      return NextResponse.json({
        success: true,
        visitor: {
          id: updatedVisitor?.id || visitorId,
          leadId: updatedVisitor?.leadId || createdOrUpdatedLead?.id || undefined,
          authorName: updatedVisitor?.authorName || pName,
          email: updatedVisitor?.email || pEmail,
          phone: updatedVisitor?.phone || pPhone,
        },
        leadCreated: !!createdOrUpdatedLead,
        leadId: createdOrUpdatedLead?.id || updatedVisitor?.leadId || null,
        preChatSaved: true,
      }, { headers: corsHeaders });
    }

    // 4. ACTION: CSAT Survey Rating
    if (action === "csat") {
      if (!visitorId) {
        return NextResponse.json({ success: false, error: "visitorId required for CSAT" }, { status: 400, headers: corsHeaders });
      }
      if (!settings.enableCsatSurvey) {
        return NextResponse.json({ success: false, error: "CSAT is disabled by owner" }, { status: 400, headers: corsHeaders });
      }

      const ratingVal = typeof csatRating === "number" ? Math.max(1, Math.min(5, csatRating)) : 5;
      const isNegative = settings.enableNegativeCsatAlert && ratingVal <= (settings.negativeCsatThreshold || 2);

      try {
        await prisma.liveVisitor.update({
          where: { id: visitorId },
          data: {
            csatRating: ratingVal,
            csatComment: csatComment ? csatComment.trim() : null,
            lastActive: new Date(),
          },
        });

        await prisma.chatMessage.create({
          data: {
            visitorId,
            senderType: "system",
            senderName: isNegative ? "CSAT Alert Bot" : "CSAT Audit Bot",
            content: isNegative
              ? `⚠️ [URGENT CSAT ESCALATION]: Customer submitted a critical ${ratingVal}-star rating!${csatComment ? ` Note: "${csatComment.trim()}"` : ""} Immediate supervisor attention required.`
              : `Customer submitted a ${ratingVal}-star satisfaction rating.${csatComment ? ` Note: "${csatComment.trim()}"` : ""}`,
          },
        });
      } catch {
        const fb = fallbackVisitors.get(visitorId);
        if (fb) {
          fb.csatRating = ratingVal;
          fb.csatComment = csatComment ? csatComment.trim() : null;
          fb.lastActive = new Date();
          fb.chatMessages.push({
            id: `msg-${Date.now()}`,
            visitorId,
            senderType: "system",
            senderName: isNegative ? "CSAT Alert Bot" : "CSAT Audit Bot",
            content: `Customer submitted a ${ratingVal}-star satisfaction rating.`,
            createdAt: new Date(),
          });
        }
      }

      // Auto-summarize ended conversation on CSAT submission (runs safely in background)
      void summarizeAndSaveVisitorChat({
        visitorId,
        reason: "csat",
      });

      if (isNegative) {
        try {
          const visForAlert = await prisma.liveVisitor
            .findUnique({
              where: { id: visitorId },
              select: { id: true, authorName: true, brandName: true, phone: true, leadId: true, assignedRepName: true },
            })
            .catch(() => null);
          if (visForAlert) {
            const { createOrUpdateNotification } = await import("@/lib/notifications");
            await createOrUpdateNotification({
              dedupKey: `csat-${visForAlert.id}-${ratingVal}`,
              roleScope: "supervisor",
              category: "csat_alert",
              severity: "urgent",
              title: `CSAT Floor Alert: ${ratingVal}★ — ${visForAlert.authorName}`,
              message: `${visForAlert.authorName} (${visForAlert.brandName}) submitted a critical ${ratingVal}-star rating${
                visForAlert.assignedRepName ? ` with ${visForAlert.assignedRepName}` : ""
              }.${csatComment?.trim() ? ` Comment: "${csatComment.trim()}"` : ""}`,
              brandName: visForAlert.brandName,
              leadId: visForAlert.leadId,
              visitorId: visForAlert.id,
              actionPhone: visForAlert.phone || null,
              actionStatus: "pending",
              metadata: {
                csatRating: ratingVal,
                csatComment: csatComment?.trim() || null,
                assignedRepName: visForAlert.assignedRepName || null,
              },
            });
          }
        } catch {}
      }

      return NextResponse.json({
        success: true,
        csatRating: ratingVal,
        isNegativeAlert: isNegative,
      }, { headers: corsHeaders });
    }

    // 5. ACTION: Email Transcript (real SMTP dispatch)
    if (action === "email_transcript") {
      if (!visitorId) {
        return NextResponse.json({ success: false, error: "visitorId required for email transcript" }, { status: 400, headers: corsHeaders });
      }
      const targetEmail = typeof email === "string" ? email.trim() : "";
      if (!targetEmail || !targetEmail.includes("@")) {
        return NextResponse.json({ success: false, error: "Valid email address is required" }, { status: 400, headers: corsHeaders });
      }

      const vRec = await prisma.liveVisitor.findUnique({
        where: { id: visitorId },
        include: {
          chatMessages: {
            where: { isWhisper: false },
            orderBy: { createdAt: "asc" },
          },
        },
      });
      if (!vRec) {
        return NextResponse.json({ success: false, error: "Conversation not found" }, { status: 404, headers: corsHeaders });
      }

      const transcriptRows = vRec.chatMessages
        .map((m) => {
          const time = new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const safeSender = String(m.senderName || "Participant").replace(/[<>&]/g, "");
          const safeBody = String(m.content || "").replace(/[<>&]/g, "").replace(/\n/g, "<br/>");
          return `<div style="margin-bottom:8px;"><strong>[${time}] ${safeSender}:</strong> ${safeBody}</div>`;
        })
        .join("");

      const dispatch = await sendEmail({
        to: targetEmail,
        recipientName: vRec.authorName || undefined,
        subject: `Your Chat Transcript — ${vRec.brandName || "Support Desk"}`,
        html: `<div style="font-family:Arial,sans-serif;font-size:13px;color:#0f172a;line-height:1.5;"><p>Hello ${String(vRec.authorName || "there").replace(/[<>&]/g, "")},</p><p>Here is a copy of your conversation transcript with <strong>${String(vRec.brandName || "Support Desk").replace(/[<>&]/g, "")}</strong>:</p><div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;">${transcriptRows || "<p>No messages recorded.</p>"}</div></div>`,
        brandId: vRec.brandId || undefined,
        brandName: vRec.brandName || undefined,
      });

      if (!dispatch.success) {
        return NextResponse.json(
          { success: false, error: dispatch.error || "Email transcript could not be sent right now." },
          { status: 502, headers: corsHeaders }
        );
      }

      await prisma.liveVisitor.update({
        where: { id: visitorId },
        data: { transcriptEmailed: true, email: vRec.email || targetEmail },
      });
      await prisma.chatMessage.create({
        data: {
          visitorId,
          senderType: "system",
          senderName: "Transcript Dispatcher",
          content: `Chat transcript sent to ${targetEmail}.`,
        },
      });

      return NextResponse.json({ success: true, emailedTo: targetEmail }, { headers: corsHeaders });
    }

    // 6. ACTION: Targeted Proactive Playbook Trigger Execution (server-validated rule only)
    if (action === "playbook_trigger") {
      const { ruleId } = body;
      if (!visitorId || !ruleId) {
        return NextResponse.json({ success: false, error: "visitorId and ruleId required for playbook trigger" }, { status: 400, headers: corsHeaders });
      }

      const matchedRule = parsePlaybookTriggers(settings).find((r) => r.id === ruleId);
      if (!matchedRule || !settings.enablePlaybookTriggers) {
        return NextResponse.json({ success: false, error: "Invalid or disabled playbook rule" }, { status: 400, headers: corsHeaders });
      }

      const repName = matchedRule.actionPersonaTitle || "Acquisitions Specialist";
      const content = matchedRule.actionMessage || "Hi! How can we help with your project today?";

      let repMsg: any = null;
      try {
        repMsg = await prisma.chatMessage.create({
          data: {
            visitorId,
            senderType: "rep",
            senderName: repName,
            content,
          },
        });

        await prisma.liveVisitor.update({
          where: { id: visitorId },
          data: {
            status: "chat_initiated",
            lastActive: new Date(),
          },
        });
      } catch {
        const fallbackMsg: FallbackMessage = {
          id: `msg-${Date.now()}`,
          visitorId,
          senderType: "rep",
          senderName: repName,
          content,
          createdAt: new Date(),
        };
        const fb = fallbackVisitors.get(visitorId);
        if (fb) {
          fb.chatMessages.push(fallbackMsg);
          fb.status = "chat_initiated";
          fb.lastActive = new Date();
        }
        repMsg = fallbackMsg;
      }

      return NextResponse.json({
        success: true,
        playbookTriggered: true,
        ruleId: matchedRule.id,
        ruleName: matchedRule.name,
        message: repMsg,
      }, { headers: corsHeaders });
    }

    // 6b. OFFLINE INQUIRY SUBMISSION (When operating hours are closed)
    if (action === "offline_inquiry") {
      const cleanName = typeof authorName === "string" && authorName.trim() ? authorName.trim() : "Visitor";
      const cleanEmail = typeof email === "string" ? email.trim() : "";
      const cleanMsg = typeof message === "string" ? message.trim() : "";

      if (!cleanMsg) {
        return NextResponse.json(
          { success: false, error: "Please enter a message before submitting your inquiry." },
          { status: 400, headers: corsHeaders }
        );
      }

      const offBrand = brandId ? await getBrandSafely(brandId) : await getBrandSafely(null);
      const offBrandId = offBrand?.id || null;
      const offBrandName = offBrand?.name || "Publishing Desk";
      const refNum = generateBrandReferenceNumber(
        offBrandName,
        settings.referenceNumberPrefix,
        settings.referenceNumberDigits
      );

      const createdOffVisitor = await prisma.liveVisitor.create({
        data: {
          brandId: offBrandId,
          brandName: offBrandName,
          authorName: cleanName,
          email: cleanEmail || null,
          referenceNumber: refNum,
          currentUrl: currentUrl || "/chat",
          intentLevel: "High",
          referralSource: "Offline Inquiry Form",
          status: "chat_initiated",
          isOnline: false,
          lastActive: new Date(),
        },
      });

      const createdOffMsg = await prisma.chatMessage.create({
        data: {
          visitorId: createdOffVisitor.id,
          senderType: "author",
          senderName: cleanName,
          content: cleanMsg,
        },
      });

      try {
        wsHub.broadcastToRoom("reps_floor", "visitor:arrived", {
          visitorId: createdOffVisitor.id,
          brandId: offBrandId,
          brandName: offBrandName,
          authorName: cleanName,
          status: "chat_initiated",
        });
        wsHub.broadcastToRoom("reps_floor", "chat:message", {
          visitorId: createdOffVisitor.id,
          brandId: offBrandId,
          message: {
            id: createdOffMsg.id,
            chatId: createdOffVisitor.id,
            senderType: "author",
            senderName: cleanName,
            content: cleanMsg,
          },
        });
      } catch {}

      return NextResponse.json({
        success: true,
        isOffline: true,
        visitorId: createdOffVisitor.id,
        referenceNumber: refNum,
      }, { headers: corsHeaders });
    }

    // 7. STANDARD INBOUND CHAT OR LANDING (Strictly isolated per Brand)
    const clientVisitorToken =
      typeof body.clientVisitorToken === "string" ? body.clientVisitorToken.trim() : "";
    const requestedBrand = brandId ? await getBrandSafely(brandId) : null;
    const requestedBrandId = requestedBrand?.id || brandId || null;

    const brandCookieId =
      (requestedBrand?.id ? request.cookies.get(`crm_visitor_${requestedBrand.id}`)?.value : undefined) ||
      (brandId ? request.cookies.get(`crm_visitor_${brandId}`)?.value : undefined);
    const cookieVisitorId =
      brandCookieId || (!requestedBrandId ? request.cookies.get("crm_visitor_id")?.value : undefined);
    const effectiveVisitorId = visitorId || cookieVisitorId;

    const landingTokenKey = clientVisitorToken
      ? `${getCurrentTenantId()}:${requestedBrandId || "default"}:${clientVisitorToken}`
      : "";

    let visitor: any = null;
    if (effectiveVisitorId) {
      try {
        visitor = await prisma.liveVisitor.findUnique({
          where: { id: effectiveVisitorId },
        });
      } catch {
        visitor = fallbackVisitors.get(effectiveVisitorId) || null;
      }
    }

    if (!visitor && landingTokenKey) {
      const pendingLock = landingVisitorLocks.get(landingTokenKey);
      if (pendingLock) {
        const resolvedId = await pendingLock.catch(() => null);
        if (resolvedId) {
          visitor =
            (await prisma.liveVisitor.findUnique({ where: { id: resolvedId } }).catch(() => null)) ||
            fallbackVisitors.get(resolvedId) ||
            null;
        }
      } else {
        const recent = recentTokenVisitorMap.get(landingTokenKey);
        if (recent && Date.now() - recent.createdAt < 120000) {
          visitor =
            (await prisma.liveVisitor.findUnique({ where: { id: recent.visitorId } }).catch(() => null)) ||
            fallbackVisitors.get(recent.visitorId) ||
            null;
        }
      }
    }

    // Reject visitor session if it belongs to a different brand
    if (visitor && requestedBrand) {
      const sameBrandById = Boolean(visitor.brandId && requestedBrand.id && visitor.brandId === requestedBrand.id);
      const sameBrandByName = Boolean(!visitor.brandId && visitor.brandName && requestedBrand.name && visitor.brandName.toLowerCase() === requestedBrand.name.toLowerCase());
      if (!sameBrandById && !sameBrandByName) {
        visitor = null;
      }
    }

    const brand = requestedBrand || (await getBrandSafely(visitor?.brandId));
    const brandConfig = (brand as any)?.chatConfig;
    const scopedBrandFilter: any = brand?.id
      ? { brandId: brand.id }
      : brand?.name
      ? { brandName: brand.name }
      : {};

    let matchedLead: any = null;
    // If still no visitor by ID, check if returning by email, phone, or name ONLY within the same brand
    if (!visitor && (email?.trim() || phone?.trim() || (authorName?.trim() && !authorName.trim().startsWith("Visitor #")))) {
      try {
        const leadConditions: any[] = [];
        if (email?.trim()) leadConditions.push({ emailAddress: email.trim().toLowerCase() });
        if (phone?.trim()) leadConditions.push({ phoneNumber: phone.trim() });
        if (authorName?.trim() && !authorName.trim().startsWith("Visitor #")) {
          leadConditions.push({ authorName: authorName.trim() });
        }

        const matchingLead = await prisma.lead.findFirst({
          where: { ...scopedBrandFilter, OR: leadConditions },
          orderBy: { updatedAt: "desc" },
        });

        if (matchingLead) {
          matchedLead = matchingLead;
        }

        if (matchingLead?.visitorId) {
          const candidateVisitor = await prisma.liveVisitor.findUnique({
            where: { id: matchingLead.visitorId },
          });
          if (candidateVisitor && (!brand?.id || !candidateVisitor.brandId || candidateVisitor.brandId === brand.id)) {
            visitor = candidateVisitor;
          }
        }

        if (!visitor) {
          const visConditions: any[] = [];
          if (email?.trim()) visConditions.push({ email: email.trim().toLowerCase() });
          if (phone?.trim()) visConditions.push({ phone: phone.trim() });
          if (authorName?.trim() && !authorName.trim().startsWith("Visitor #")) {
            visConditions.push({ authorName: authorName.trim() });
          }

          visitor = await prisma.liveVisitor.findFirst({
            where: { ...scopedBrandFilter, OR: visConditions },
            orderBy: { lastActive: "desc" },
          });
        }
      } catch (err) {
        console.warn("Returning visitor lookup failed:", err);
      }
    }

    let isCandidateRepOnline = true;
    let candidateRepName: string | null = null;
    let genuineCloserUser: any = null;

    if (!visitor) {
      if (!isOnlineHours) {
        return NextResponse.json({
          success: true,
          isOffline: true,
          offlineFormHeadline: settings.offlineFormHeadline,
          offlineFormSubheadline: settings.offlineFormSubheadline,
        }, { headers: corsHeaders });
      }

      // Re-check coalescing lock synchronously inside !visitor in case a sibling request won the race during earlier awaits
      if (landingTokenKey && landingVisitorLocks.has(landingTokenKey)) {
        const coalescedId = await landingVisitorLocks.get(landingTokenKey)!.catch(() => null);
        if (coalescedId) {
          visitor =
            (await prisma.liveVisitor.findUnique({ where: { id: coalescedId } }).catch(() => null)) ||
            fallbackVisitors.get(coalescedId) ||
            null;
        }
      }
    }

    if (!visitor) {
      const resolveLandingHolder: { fn?: (id: string | null) => void } = {};
      if (landingTokenKey) {
        const lockPromise = new Promise<string | null>((resolve) => {
          resolveLandingHolder.fn = resolve;
        });
        landingVisitorLocks.set(landingTokenKey, lockPromise);
      }

      try {
      const refNum = settings.enableReferenceNumbers
        ? generateBrandReferenceNumber(brand, brandConfig, settings.referenceNumberDigits)
        : null;
      const refDigits = (refNum || "").match(/\d{3,6}/)?.[0];
      const finalAuthorName = authorName?.trim() || (refDigits ? `Visitor #${refDigits}` : `Visitor #${Math.floor(10000 + Math.random() * 89999)}`);

      let assignedRepId: string | null = null;
      let assignedRepName: string | null = null;
      let initialStatus = message?.trim() ? "chat_initiated" : "browsing";

      try {
        if (matchedLead) {
          const candidateRepId = matchedLead.closerId || null;
          let genuineCloserUser: any = null;

          if (candidateRepId) {
            genuineCloserUser = await prisma.user.findUnique({
              where: { id: candidateRepId },
              select: { id: true, floorAvailability: true, isActive: true, westernPersonaName: true, realFullName: true },
            }).catch(() => null);

            if (genuineCloserUser) {
              const bp = brand?.id
                ? await prisma.brandPersona
                    .findUnique({
                      where: { userId_brandId: { userId: genuineCloserUser.id, brandId: brand.id } },
                      select: { pseudonymName: true },
                    })
                    .catch(() => null)
                : null;
              const cleanBp =
                bp?.pseudonymName && bp.pseudonymName !== "Pending Assignment"
                  ? bp.pseudonymName.trim()
                  : "";
              const cleanDefault =
                genuineCloserUser.westernPersonaName &&
                genuineCloserUser.westernPersonaName !== "Pending Assignment"
                  ? genuineCloserUser.westernPersonaName.trim()
                  : "";
              candidateRepName = cleanBp || cleanDefault || genuineCloserUser.realFullName || null;
              isCandidateRepOnline = Boolean(
                genuineCloserUser.isActive && genuineCloserUser.floorAvailability !== "offline"
              );
            }
          }

          if (isCandidateRepOnline && genuineCloserUser) {
            assignedRepId = genuineCloserUser.id;
            assignedRepName = candidateRepName;
            initialStatus = "active_chat";
          } else {
            assignedRepId = null;
            assignedRepName = null;
            initialStatus = "chat_initiated";
          }
        } else if (settings.routingMode === "round_robin") {
          const activeUsers = await prisma.user.findMany({
            where: {
              isActive: true,
              approvalStatus: "approved",
              floorAvailability: "online",
            },
            select: {
              id: true,
              role: true,
              westernPersonaName: true,
              realFullName: true,
              assignedBrandId: true,
              assignedBrandIds: true,
            },
            take: 25,
          });

          const brandMatchingReps = activeUsers.filter((u) => {
            if (u.role === "owner") return false;
            if (!brand?.id) return true;
            if (u.assignedBrandId === brand.id) return true;
            if (u.assignedBrandIds) {
              try {
                const parsed = JSON.parse(u.assignedBrandIds);
                if (Array.isArray(parsed) && parsed.includes(brand.id)) return true;
              } catch {}
            }
            return false;
          });

          const firstRep = brandMatchingReps[0];
          if (firstRep) {
            assignedRepId = firstRep.id;
            assignedRepName =
              firstRep.westernPersonaName && firstRep.westernPersonaName !== "Pending Assignment"
                ? firstRep.westernPersonaName
                : firstRep.realFullName;
            initialStatus = message?.trim() ? "active_chat" : "browsing";
          }
        }
      } catch {}

      const initialPathItem = {
        url: currentUrl,
        title: currentSection || currentUrl,
        dwellSeconds: 0,
        timestamp: new Date().toISOString(),
      };

      try {
        visitor = await prisma.liveVisitor.create({
          data: {
            brandId: brand?.id || null,
            brandName: brand?.name || "Publishing Desk",
            authorName: finalAuthorName,
            leadId: matchedLead?.id || null,
            email: email?.trim() || null,
            phone: phone?.trim() || null,
            locationCity: geo.city,
            locationStateOrCountry: geo.stateOrCountry,
            flagEmoji: geo.flagEmoji,
            localTimeZone: geo.timeZone,
            ispOrOrg: geo.isp,
            referenceNumber: refNum,
            currentUrl,
            currentSection,
            intentLevel: "hot",
            referralSource: referralSource?.trim() || "Google Search Ads",
            searchKeyword: searchKeyword?.trim() || null,
            assignedRepId,
            assignedRepName,
            status: initialStatus,
            isOnline: true,
            pagePathJson: JSON.stringify([initialPathItem]),
          },
        });

        if (matchedLead?.id && visitor?.id) {
          await prisma.lead.update({
            where: { id: matchedLead.id },
            data: { visitorId: visitor.id },
          }).catch(() => {});
        }
      } catch {
        // Fallback visitor in-memory
        const generatedId = `vis-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
        visitor = {
          id: generatedId,
          brandId: brand?.id || null,
          brandName: brand?.name || "Publishing Desk",
          authorName: finalAuthorName,
          email: email?.trim() || null,
          phone: phone?.trim() || null,
          locationCity: geo.city,
          locationStateOrCountry: geo.stateOrCountry,
          flagEmoji: geo.flagEmoji,
          localTimeZone: geo.timeZone,
          ispOrOrg: geo.isp,
          referenceNumber: refNum || `#PUB-${Math.floor(10000 + Math.random() * 89999)}`,
          currentUrl,
          currentSection,
          intentLevel: "hot",
          referralSource: referralSource?.trim() || "Direct Test Widget",
          searchKeyword: searchKeyword?.trim() || null,
          assignedRepId,
          assignedRepName,
          status: initialStatus,
          isOnline: true,
          pagePathJson: JSON.stringify([initialPathItem]),
          lastActive: new Date(),
          chatMessages: [],
        };
        fallbackVisitors.set(visitor.id, visitor);
      }

      // Automated Bot Greeting trigger
      const botGreetingEnabled = brandConfig ? brandConfig.enableBotGreeting : settings.enableProactiveBotTrigger;
      const botGreetingContent = brandConfig?.botGreetingMessage || settings.proactiveGreetingMessage;

      if (botGreetingEnabled && !message?.trim()) {
        try {
          await prisma.chatMessage.create({
            data: {
              visitorId: visitor.id,
              senderType: "rep",
              senderName: assignedRepName || `${brand?.name || "Editorial"} Admissions Desk`,
              content: botGreetingContent,
            },
          });
          await syncMessageToLeadHistory(visitor.id, assignedRepName || "Editorial Admissions Desk", botGreetingContent, new Date(), visitor);
        } catch {
          if (fallbackVisitors.has(visitor.id)) {
            fallbackVisitors.get(visitor.id)!.chatMessages.push({
              id: `msg-${Date.now()}`,
              visitorId: visitor.id,
              senderType: "rep",
              senderName: assignedRepName || `${brand?.name || "Editorial"} Admissions Desk`,
              content: botGreetingContent,
              createdAt: new Date(),
            });
          }
        }
      }
      } finally {
        if (landingTokenKey) {
          landingVisitorLocks.delete(landingTokenKey);
          if (visitor?.id) {
            const nowTs = Date.now();
            recentTokenVisitorMap.set(landingTokenKey, { visitorId: visitor.id, createdAt: nowTs });
            if (recentTokenVisitorMap.size > 500) {
              for (const [k, v] of recentTokenVisitorMap.entries()) {
                if (nowTs - v.createdAt > 120000) recentTokenVisitorMap.delete(k);
              }
            }
          }
          if (resolveLandingHolder.fn) {
            resolveLandingHolder.fn(visitor?.id || null);
          }
        }
      }
    } else {
      // Returning visitor recognized!
      // Check if linked to an existing Lead (strictly within the same brand)
      let linkedLead = visitor.leadId
        ? await prisma.lead.findUnique({ where: { id: visitor.leadId } }).catch(() => null)
        : null;

      if (
        linkedLead &&
        ((visitor.brandId && linkedLead.brandId && linkedLead.brandId !== visitor.brandId) ||
          (!visitor.brandId && visitor.brandName && linkedLead.brandName !== visitor.brandName))
      ) {
        linkedLead = null;
      }

      if (!linkedLead && (visitor.email || visitor.phone || (visitor.authorName && !visitor.authorName.startsWith("Visitor #")))) {
        linkedLead = await prisma.lead.findFirst({
          where: {
            ...scopedBrandFilter,
            OR: [
              { visitorId: visitor.id },
              ...(visitor.email ? [{ emailAddress: visitor.email }] : []),
              ...(visitor.phone ? [{ phoneNumber: visitor.phone }] : []),
              ...(visitor.authorName && !visitor.authorName.startsWith("Visitor #") ? [{ authorName: visitor.authorName }] : []),
            ],
          },
          orderBy: { updatedAt: "desc" },
        }).catch(() => null);
      }

      // Check if the assigned closer/rep is an actual human user in the database
      const candidateRepId = (visitor.assignedRepId && visitor.assignedRepId !== "unassigned") ? visitor.assignedRepId : (linkedLead?.closerId || null);
      genuineCloserUser = null;

      isCandidateRepOnline = false;
      candidateRepName = null;

      if (candidateRepId) {
        genuineCloserUser = await prisma.user.findUnique({
          where: { id: candidateRepId },
          select: { id: true, floorAvailability: true, isActive: true, westernPersonaName: true, realFullName: true },
        }).catch(() => null);

        if (genuineCloserUser) {
          const bp = brand?.id
            ? await prisma.brandPersona
                .findUnique({
                  where: { userId_brandId: { userId: genuineCloserUser.id, brandId: brand.id } },
                  select: { pseudonymName: true },
                })
                .catch(() => null)
            : null;
          const cleanBp =
            bp?.pseudonymName && bp.pseudonymName !== "Pending Assignment"
              ? bp.pseudonymName.trim()
              : "";
          const cleanDefault =
            genuineCloserUser.westernPersonaName &&
            genuineCloserUser.westernPersonaName !== "Pending Assignment"
              ? genuineCloserUser.westernPersonaName.trim()
              : "";
          candidateRepName = cleanBp || cleanDefault || genuineCloserUser.realFullName || null;
          if (genuineCloserUser.isActive && genuineCloserUser.floorAvailability !== "offline") {
            isCandidateRepOnline = true;
          }
        }
      }

      // If genuine assigned closer is ONLINE: preserve their assignment so it lands in their "My Chats"
      // If genuine assigned closer is OFFLINE: route to public floor "Visitors" queue so available floor reps can cover!
      // If no genuine closer exists (unassigned lead/visitor): keep unassigned (null)!
      const preservedRepId = (isCandidateRepOnline && genuineCloserUser) ? genuineCloserUser.id : null;
      const preservedRepName = (isCandidateRepOnline && genuineCloserUser) ? candidateRepName : null;

      const wasOfflineBeforeLanding =
        !visitor.isOnline ||
        visitor.status === "closed" ||
        wsHub.getVisitorPresence(visitor.id)?.isOnline === false;

      try {
        const updateData: any = {
          isOnline: true,
          lastActive: new Date(),
          entertainedAt: null,
          entertainedBy: null,
          entertainedById: null,
          status:
            visitor.status === "closed"
              ? preservedRepId
                ? "active_chat"
                : message?.trim()
                ? "chat_initiated"
                : "browsing"
              : visitor.status === "browsing" && message?.trim()
              ? "chat_initiated"
              : preservedRepId
              ? "active_chat"
              : message?.trim()
              ? "chat_initiated"
              : visitor.status,
          currentUrl: currentUrl || visitor.currentUrl,
          currentSection: currentSection || visitor.currentSection,
          searchKeyword: searchKeyword?.trim() || visitor.searchKeyword,
          referralSource: referralSource?.trim() || visitor.referralSource,
          typingText: null,
          assignedRepId: preservedRepId,
          assignedRepName: preservedRepName,
          ...(linkedLead?.id ? { leadId: linkedLead.id } : {}),
          ...(email?.trim() ? { email: email.trim().toLowerCase() } : {}),
          ...(phone?.trim() ? { phone: phone.trim() } : {}),
          ...(authorName?.trim() && !authorName.trim().startsWith("Visitor #") ? { authorName: authorName.trim() } : {}),
        };

        visitor = await prisma.liveVisitor.update({
          where: { id: visitor.id },
          data: updateData,
        });

        // Log timeline label "Visitor visited again" if returning from offline/closed (deduplicated within 15s, CRM-only whisper)
        if (wasOfflineBeforeLanding) {
          await recordVisitorPresenceLabel(visitor.id, "Visitor visited again");
          if (linkedLead?.closerId) {
            const { createOrUpdateNotification } = await import("@/lib/notifications");
            await createOrUpdateNotification({
              dedupKey: `lead-online-${visitor.id}-${Math.floor(Date.now() / (15 * 60000))}`,
              recipientId: linkedLead.closerId,
              roleScope: "user",
              category: "lead_online",
              severity: "info",
              title: `Your Lead Is Back Online: ${linkedLead.authorName || visitor.authorName}`,
              message: `${linkedLead.authorName || visitor.authorName} returned to ${visitor.brandName}${currentUrl ? ` (${currentUrl})` : ""}.`,
              brandName: visitor.brandName,
              leadId: linkedLead.id,
              visitorId: visitor.id,
              actionPhone: linkedLead.phoneNumber || visitor.phone || null,
            });
          }
        }
      } catch {
        const fb = fallbackVisitors.get(visitor.id);
        if (fb) {
          fb.isOnline = true;
          fb.lastActive = new Date();
          if (fb.status === "closed") {
            fb.status = preservedRepId ? "active_chat" : (message?.trim() ? "chat_initiated" : "browsing");
          } else if (fb.status === "browsing" && message?.trim()) {
            fb.status = "chat_initiated";
          }
          if (preservedRepId) {
            fb.assignedRepId = preservedRepId;
            fb.assignedRepName = preservedRepName;
            fb.status = "active_chat";
          }
          if (currentUrl) fb.currentUrl = currentUrl;
          if (email?.trim()) fb.email = email.trim().toLowerCase();
          if (phone?.trim()) fb.phone = phone.trim();
        }
      }
    }

    // Append message if present
    let createdMsg: any = null;
    if (message?.trim()) {
      try {
        createdMsg = await prisma.chatMessage.create({
          data: {
            visitorId: visitor.id,
            senderType: "author",
            senderName: visitor.authorName,
            content: message.trim(),
            fileAttachmentJson: serializedVisitorAttachment,
          },
        });
        await syncMessageToLeadHistory(visitor.id, visitor.authorName || "Visitor", message.trim(), createdMsg.createdAt, visitor);

        // Only announce floor coverage if the lead genuinely belongs to an actual human user who is offline
        if (genuineCloserUser && !isCandidateRepOnline && candidateRepName) {
          const recentCoverageMsg = await prisma.chatMessage.findFirst({
            where: {
              visitorId: visitor.id,
              senderType: "system",
              content: { contains: "Floor Coverage Required" },
              createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) },
            },
          }).catch(() => null);

          if (!recentCoverageMsg) {
            const sysMsg = await prisma.chatMessage.create({
              data: {
                visitorId: visitor.id,
                senderType: "system",
                senderName: "Floor Auto-Dispatch",
                content: `[Floor Coverage Required]: Lead belonging to ${candidateRepName} returned while rep is away. Available closers please assist.`,
              },
            }).catch(() => null);

            if (sysMsg) {
              try {
                wsHub.broadcastToRoom("reps_floor", "chat:message", {
                  id: sysMsg.id,
                  chatId: visitor.id,
                  senderType: sysMsg.senderType,
                  senderName: sysMsg.senderName,
                  content: sysMsg.content,
                  timestamp: sysMsg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                });
              } catch {}
            }
          }
        }
      } catch {
        createdMsg = {
          id: `msg-${Date.now()}`,
          visitorId: visitor.id,
          senderType: "author",
          senderName: visitor.authorName,
          content: message.trim(),
          fileAttachmentJson: serializedVisitorAttachment || undefined,
          createdAt: new Date(),
        };
        const fb = fallbackVisitors.get(visitor.id);
        if (fb) {
          fb.chatMessages.push(createdMsg);
        }
      }

      if (createdMsg) {
        let parsedCreatedAtt = undefined;
        if (createdMsg.fileAttachmentJson) {
          try {
            parsedCreatedAtt = JSON.parse(createdMsg.fileAttachmentJson);
          } catch {}
        }
        const broadcastMsg = {
          id: createdMsg.id,
          chatId: visitor.id,
          senderType: createdMsg.senderType,
          senderName: createdMsg.senderName,
          content: createdMsg.content,
          timestamp: (createdMsg.createdAt instanceof Date ? createdMsg.createdAt : new Date()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          fileAttachment: parsedCreatedAtt,
        };
        try {
          wsHub.broadcastToRoom(`visitor_${visitor.id}`, "chat:message", broadcastMsg);
          wsHub.broadcastToRoom("reps_floor", "chat:message", broadcastMsg);
        } catch (wsErr) {
          console.error("[WebSocket] Message broadcast error:", wsErr);
        }
      }
    }

    // Broadcast visitor landing/arrival and updates to all sales reps on the floor immediately
    try {
      wsHub.setVisitorPresence(visitor.id, { isOnline: true, isTabFocused: true });
      wsHub.broadcastToRoom("reps_floor", "visitor:arrived", {
        visitorId: visitor.id,
        visitor,
        isLanding: !message?.trim(),
      });
      wsHub.broadcastToRoom("reps_floor", "visitor:update", visitor);
    } catch (wsErr) {
      console.error("[WebSocket] Visitor arrival broadcast error:", wsErr);
    }

    // Format all chronological messages so the returning visitor sees their full history
    const allDbMessages = await prisma.chatMessage.findMany({
      where: { visitorId: visitor.id, isWhisper: false },
      orderBy: { createdAt: "asc" },
    }).catch(() => []);

    const formattedMessages = (allDbMessages.length > 0 ? allDbMessages : (fallbackVisitors.get(visitor.id)?.chatMessages || []))
      .filter((m: any) => {
        if (m.isWhisper) return false;
        if (m.senderType === "system") {
          const c = (m.content || "").toLowerCase();
          if (c.includes("joined the chat") || c.includes("left the chat")) {
            return true;
          }
          if (
            c.includes("released") ||
            c.includes("reroute") ||
            c.includes("transfer") ||
            c.includes("resolved") ||
            c.includes("floor") ||
            c.includes("queue")
          ) {
            return false;
          }
        }
        return true;
      })
      .map((m: any) => {
        let parsedAtt = undefined;
        if (m.fileAttachmentJson) {
          try {
            parsedAtt = JSON.parse(m.fileAttachmentJson);
          } catch {}
        }
        return {
          id: m.id,
          senderType: m.senderType,
          senderName: m.senderType === "system" ? "System" : m.senderName,
          content: m.content,
          timestamp: (m.createdAt instanceof Date ? m.createdAt : new Date(m.createdAt)).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          fileAttachment: parsedAtt,
        };
      });

    const cookieName = visitor.brandId ? `crm_visitor_${visitor.brandId}` : "crm_visitor_id";
    const cookieHeader = `${cookieName}=${encodeURIComponent(visitor.id)}; Path=/; Max-Age=31536000; SameSite=Lax`;

    return NextResponse.json(
      {
        success: true,
        visitorId: visitor.id,
        referenceNumber: visitor.referenceNumber,
        isOffline: !isOnlineHours,
        visitor: {
          id: visitor.id,
          leadId: visitor.leadId || undefined,
          referenceNumber: visitor.referenceNumber,
          authorName: visitor.authorName,
          brandName: visitor.brandName,
          assignedRepName: visitor.assignedRepName,
          status: visitor.status,
          ispOrOrg: visitor.ispOrOrg,
          locationCity: visitor.locationCity,
          locationStateOrCountry: visitor.locationStateOrCountry,
          flagEmoji: visitor.flagEmoji,
        },
        preChatConfig: resolvePreChatConfig(settings, brandConfig, brand),
        playbookTriggers: settings.enablePlaybookTriggers ? parsePlaybookTriggers(settings) : [],
        widgetCustomizer: resolveWidgetCustomizer(settings, brandConfig, brand),
        messages: formattedMessages,
        message: createdMsg
          ? {
              id: createdMsg.id,
              senderType: createdMsg.senderType,
              senderName: createdMsg.senderName,
              content: createdMsg.content,
              timestamp: (createdMsg.createdAt instanceof Date ? createdMsg.createdAt : new Date(createdMsg.createdAt)).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              }),
              fileAttachment: createdMsg.fileAttachmentJson
                ? (() => {
                    try {
                      return JSON.parse(createdMsg.fileAttachmentJson);
                    } catch {
                      return undefined;
                    }
                  })()
                : undefined,
            }
          : null,
      },
      {
        headers: {
          ...corsHeaders,
          "Set-Cookie": cookieHeader,
        },
      }
    );
    });
  } catch (error) {
    console.error("[API Error - POST /api/public/chat]:", error);
    const resolved = resolveServerError(error, "Unable to process chat request. Please try again.");
    return NextResponse.json(
      { success: false, error: resolved.message, code: resolved.code },
      { status: resolved.status, headers: corsHeaders }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    return await withResolvedTenant(request, async () => {
    const { searchParams } = new URL(request.url);
    const visitorId = searchParams.get("visitorId");
    const brandIdParam = searchParams.get("brandId");
    const tabFocusedParam = searchParams.get("tabFocused");
    const isTabFocusedNow = tabFocusedParam === "0" ? false : true;

    const settings = await getChatSettingsSafely();
    const isOnlineHours = checkOperatingHours(
      settings.enable24x7AlwaysOnline,
      settings.operatingHoursStart,
      settings.operatingHoursEnd,
      settings.operatingTimeZone
    );

    const brand = await getBrandSafely(brandIdParam);
    const brandConfig = (brand as any)?.chatConfig;

    if (!visitorId) {
      return NextResponse.json(
        {
          success: true,
          isOffline: !isOnlineHours,
          chatSettings: {
            enableSneakPeek: settings.enableSneakPeek,
            sneakPeekDebounceMs: settings.sneakPeekDebounceMs,
            enableCsatSurvey: settings.enableCsatSurvey,
            csatRatingStyle: settings.csatRatingStyle,
            csatPromptQuestion: settings.csatPromptQuestion,
            allowVisitorEmailTranscript: settings.allowVisitorEmailTranscript,
            offlineFormHeadline: settings.offlineFormHeadline,
            offlineFormSubheadline: settings.offlineFormSubheadline,
            enableProactiveBotTrigger: settings.enableProactiveBotTrigger,
            proactiveTriggerSeconds: settings.proactiveTriggerSeconds,
            proactiveGreetingMessage: settings.proactiveGreetingMessage,
            enableReferenceNumbers: settings.enableReferenceNumbers,
            referenceNumberPrefix: brandConfig?.referencePrefix || settings.referenceNumberPrefix,
            enablePagePathTracking: settings.enablePagePathTracking,
            preChatConfig: resolvePreChatConfig(settings, brandConfig, brand),
          },
          preChatConfig: resolvePreChatConfig(settings, brandConfig, brand),
          widgetCustomizer: resolveWidgetCustomizer(settings, brandConfig, brand),
        },
        { headers: corsHeaders }
      );
    }

    let visitor: any = null;
    let messages: any[] = [];

    try {
      visitor = await prisma.liveVisitor.findUnique({
        where: { id: visitorId },
        include: {
          chatMessages: {
            where: { isWhisper: false },
            orderBy: { createdAt: "asc" },
          },
        },
      });

      if (visitor && brandIdParam && visitor.brandId && brand?.id && visitor.brandId !== brand.id) {
        visitor = null;
      }

      if (visitor) {
        cancelPendingVisitorLeaveSummary(visitorId);
        const wsPresence = wsHub.getVisitorPresence(visitor.id);
        const wasOfflineOrClosed =
          !visitor.isOnline ||
          visitor.status === "closed" ||
          wsPresence?.isOnline === false;
        const needsLastActiveTouch = Date.now() - new Date(visitor.lastActive).getTime() > 8000;

        if (wasOfflineOrClosed) {
          const newStatus =
            visitor.status === "closed"
              ? visitor.assignedRepId
                ? "active_chat"
                : "browsing"
              : visitor.status;

          await prisma.liveVisitor
            .update({
              where: { id: visitor.id },
              data: {
                lastActive: new Date(),
                isOnline: true,
                status: newStatus,
                entertainedAt: null,
                entertainedBy: null,
                entertainedById: null,
              },
            })
            .catch(() => {});

          visitor.isOnline = true;
          visitor.lastActive = new Date();
          visitor.status = newStatus;

          await recordVisitorPresenceLabel(visitor.id, "Visitor visited again");

          try {
            wsHub.setVisitorPresence(visitor.id, { isOnline: true, isTabFocused: isTabFocusedNow });
            if (isTabFocusedNow) {
              wsHub.broadcastToRoom("reps_floor", "visitor:arrived", {
                visitorId: visitor.id,
                visitor,
                isLanding: true,
              });
            }
            wsHub.broadcastToRoom("reps_floor", "visitor:update", visitor);
          } catch {}
        } else if (needsLastActiveTouch) {
          // Routine active heartbeat poll: preserve existing focus state cleanly without resetting entertainedAt
          await prisma.liveVisitor
            .update({
              where: { id: visitor.id },
              data: {
                lastActive: new Date(),
                isOnline: true,
              },
            })
            .catch(() => {});
          visitor.isOnline = true;
          visitor.lastActive = new Date();
          if (tabFocusedParam !== null) {
            wsHub.setVisitorPresence(visitor.id, { isOnline: true, isTabFocused: isTabFocusedNow });
          }
        }

        messages = visitor.chatMessages
          .filter((m: any) => {
            if (m.isWhisper) return false;
            if (m.senderType === "system") {
              const c = (m.content || "").toLowerCase();
              if (c.includes("joined the chat") || c.includes("left the chat")) {
                return true;
              }
              if (
                c.includes("released") ||
                c.includes("reroute") ||
                c.includes("transfer") ||
                c.includes("resolved") ||
                c.includes("floor") ||
                c.includes("queue")
              ) {
                return false;
              }
            }
            return true;
          })
          .map((m: any) => {
            let cleanContent = m.content;
            if (m.senderType === "system") {
              cleanContent = cleanContent
                .replace(/^\[Staff Joined\]:\s*/i, "")
                .replace(/\s*\([^)]*\)\s*/g, " ")
                .replace(/\s+has joined the conversation as co-agent\.?/i, " joined the chat")
                .replace(/\s+(?:has\s+)?left the chat session\.?/i, " left the chat")
                .trim();
              if (!cleanContent.includes("joined the chat") && cleanContent.includes("joined")) {
                cleanContent = cleanContent.replace(/has joined the conversation/i, "joined the chat");
              }
            }
            let fileAttachment = undefined;
            if (m.fileAttachmentJson) {
              try {
                fileAttachment = JSON.parse(m.fileAttachmentJson);
              } catch {}
            }
            return {
              id: m.id,
              senderType: m.senderType,
              senderName: m.senderType === "system" ? "System" : m.senderName,
              content: cleanContent,
              timestamp: new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              fileAttachment,
            };
          });
      }
    } catch {
      visitor = null;
    }

    // Fallback if not found in database or database offline
    if (!visitor && fallbackVisitors.has(visitorId)) {
      visitor = fallbackVisitors.get(visitorId);
      messages = (visitor.chatMessages || [])
        .filter((m: FallbackMessage) => {
          if (m.isWhisper) return false;
          if (m.senderType === "system") {
            const c = (m.content || "").toLowerCase();
            if (
              c.includes("released") ||
              c.includes("left") ||
              c.includes("reroute") ||
              c.includes("transfer") ||
              c.includes("resolved") ||
              c.includes("floor") ||
              c.includes("queue")
            ) {
              return false;
            }
          }
          return true;
        })
        .map((m: FallbackMessage) => {
          let cleanContent = m.content;
          if (m.senderType === "system") {
            cleanContent = cleanContent
              .replace(/^\[Staff Joined\]:\s*/i, "")
              .replace(/\s*\([^)]*\)\s*/g, " ")
              .replace(/\s+has joined the conversation as co-agent\.?/i, " joined the chat")
              .trim();
            if (!cleanContent.includes("joined the chat")) {
              cleanContent = cleanContent.replace(/has joined the conversation/i, "joined the chat");
            }
          }
          let parsedAtt = undefined;
          if (m.fileAttachmentJson) {
            try {
              parsedAtt = JSON.parse(m.fileAttachmentJson);
            } catch {}
          }
          return {
            id: m.id,
            senderType: m.senderType,
            senderName: m.senderType === "system" ? "System" : m.senderName,
            content: cleanContent,
            timestamp: new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            fileAttachment: parsedAtt,
          };
        });
    }

    if (!visitor) {
      return NextResponse.json(
        { success: false, error: "Visitor session not found" },
        { status: 404, headers: corsHeaders }
      );
    }

    // Ensure polled visitor belongs to the requested brand
    if (brandIdParam && brand) {
      const sameBrandById = Boolean(visitor.brandId && brand.id && visitor.brandId === brand.id);
      const sameBrandByName = Boolean(!visitor.brandId && visitor.brandName && brand.name && visitor.brandName.toLowerCase() === brand.name.toLowerCase());
      if (!sameBrandById && !sameBrandByName) {
        return NextResponse.json(
          { success: false, error: "Visitor session belongs to a different brand", brandMismatch: true },
          { status: 404, headers: corsHeaders }
        );
      }
    }

    let pagePathHistory: any[] = [];
    if (visitor.pagePathJson) {
      try {
        pagePathHistory = JSON.parse(visitor.pagePathJson);
      } catch {}
    }

    const isRepTyping = Boolean(
      visitor.repTypingAt &&
      Date.now() - new Date(visitor.repTypingAt).getTime() < 4000
    );
    const repTyping = isRepTyping ? {
      isTyping: true,
      repName: visitor.repTypingName || visitor.assignedRepName || "Representative",
    } : { isTyping: false };

    return NextResponse.json(
      {
        success: true,
        tenantId: getCurrentTenantId() || "omni-tenant-01",
        isOffline: !isOnlineHours,
        repTyping,
        visitor: {
          id: visitor.id,
          referenceNumber: visitor.referenceNumber,
          authorName: visitor.authorName,
          brandName: visitor.brandName,
          assignedRepName: visitor.assignedRepName,
          isOnline: visitor.isOnline && (Date.now() - new Date(visitor.lastActive).getTime() < 25000) && visitor.status !== "closed",
          status: visitor.status,
          csatRating: visitor.csatRating,
          transcriptEmailed: visitor.transcriptEmailed,
          pagePathHistory,
          firstResponseTimeSeconds: visitor.firstResponseTimeSeconds,
        },
        chatSettings: {
          enableSneakPeek: settings.enableSneakPeek,
          sneakPeekDebounceMs: settings.sneakPeekDebounceMs,
          enableCsatSurvey: settings.enableCsatSurvey,
          csatRatingStyle: settings.csatRatingStyle,
          csatPromptQuestion: settings.csatPromptQuestion,
          allowVisitorEmailTranscript: settings.allowVisitorEmailTranscript,
          offlineFormHeadline: settings.offlineFormHeadline,
          offlineFormSubheadline: settings.offlineFormSubheadline,
          enableProactiveBotTrigger: settings.enableProactiveBotTrigger,
          proactiveTriggerSeconds: settings.proactiveTriggerSeconds,
          proactiveGreetingMessage: settings.proactiveGreetingMessage,
          enableReferenceNumbers: settings.enableReferenceNumbers,
          referenceNumberPrefix: settings.referenceNumberPrefix,
          enablePagePathTracking: settings.enablePagePathTracking,
          preChatConfig: resolvePreChatConfig(settings, brandConfig, brand),
          playbookTriggers: settings.enablePlaybookTriggers ? parsePlaybookTriggers(settings) : [],
          widgetCustomizer: resolveWidgetCustomizer(settings, brandConfig, brand),
        },
        playbookTriggers: settings.enablePlaybookTriggers ? parsePlaybookTriggers(settings) : [],
        widgetCustomizer: resolveWidgetCustomizer(settings, brandConfig, brand),
        messages,
      },
      { headers: corsHeaders }
    );
    });
  } catch (error) {
    console.error("[API Error - GET /api/public/chat]:", error);
    const resolved = resolveServerError(error, "Unable to load chat messages right now.");
    return NextResponse.json(
      { success: false, error: resolved.message, code: resolved.code },
      { status: resolved.status, headers: corsHeaders }
    );
  }
}
