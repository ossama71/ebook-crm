import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { wsHub } from "@/lib/realtime/wsHub";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET(request: NextRequest) {
  try {
    let settings = await prisma.chatSettings.findUnique({
      where: { id: "global-chat-settings" },
    });

    if (!settings) {
      settings = await prisma.chatSettings.create({
        data: {
          id: "global-chat-settings",
        },
      });
    }

    const brands = await prisma.brand.findMany({
      select: {
        id: true,
        name: true,
        primaryColor: true,
        defaultDomain: true,
        officialSupportEmail: true,
      },
      orderBy: { name: "asc" },
    });

    // Ensure all brands have a BrandChatConfig
    const existingConfigs = await prisma.brandChatConfig.findMany();
    const configMap: Record<string, any> = {};

    for (const cfg of existingConfigs) {
      configMap[cfg.brandId] = cfg;
    }

    for (const b of brands) {
      if (!configMap[b.id]) {
        let prefix = "APX-";
        let primary = b.primaryColor || "#4f46e5";
        let secondary = "#3b82f6";
        let header = "#0f172a";
        let botGreeting = `Hello from ${b.name}! How can we assist with your manuscript today?`;

        const lower = b.name.toLowerCase();
        if (lower.includes("royal")) {
          prefix = "ROY-";
          primary = "#0284c7";
          secondary = "#38bdf8";
          header = "#0c4a6e";
          botGreeting = "Welcome to Royal Ghostwriters! Looking for custom book writing or editing assistance?";
        } else if (lower.includes("starlight")) {
          prefix = "STL-";
          primary = "#7c3aed";
          secondary = "#a855f7";
          header = "#2e1065";
          botGreeting = "Greetings from Starlight Literary Agency! Ready to bring your book to life?";
        } else if (lower.includes("apex")) {
          prefix = "APX-";
          primary = "#4f46e5";
          secondary = "#3b82f6";
          header = "#0f172a";
        } else {
          prefix = (b.name.slice(0, 3).toUpperCase()) + "-";
        }

        const newCfg = await prisma.brandChatConfig.create({
          data: {
            brandId: b.id,
            referencePrefix: prefix,
            referenceDigits: 5,
            widgetPrimaryColor: primary,
            widgetSecondaryColor: secondary,
            widgetHeaderBackground: header,
            widgetBorderRadius: 24,
            widgetLauncherIcon: "chat",
            widgetLauncherText: `Chat with ${b.name}`,
            widgetPosition: "bottom-right",
            enablePreChatForm: false,
            requirePreChatName: true,
            requirePreChatEmail: true,
            requirePreChatPhone: false,
            requirePreChatGenre: false,
            allowSkipPreChat: true,
            preChatTitle: `Connect With ${b.name} Editorial Desk`,
            preChatSubtitle: "Tell us a little about yourself before starting chat.",
            enableBotGreeting: true,
            botTriggerSeconds: 30,
            botGreetingMessage: botGreeting,
            autoEmailTranscript: false,
            supportReplyToEmail: b.officialSupportEmail || `support@${b.defaultDomain || "brand.com"}`,
          },
        });
        configMap[b.id] = newCfg;
      }
    }

    return NextResponse.json({
      success: true,
      settings,
      brands,
      brandConfigs: configMap,
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/chat/route.ts", "Failed to load chat settings");
  }
}

export async function PUT(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const bodyKeys = Object.keys(body || {});
    const isGenreOnlyUpdate =
      bodyKeys.length > 0 &&
      bodyKeys.every((k) => k === "customGenres") &&
      typeof body.customGenres === "string";

    const isApprovedStaff = sessionUser.approvalStatus === "approved" && sessionUser.isActive !== false;
    if (sessionUser.role !== "owner" && !(isGenreOnlyUpdate && isApprovedStaff)) {
      return NextResponse.json(
        { success: false, error: "Only agency owners can modify floor settings." },
        { status: 403 }
      );
    }

    // 1. BRAND-SPECIFIC SETTINGS UPDATE
    if (body.scope === "brand" || body.brandId) {
      const brandId = body.brandId;
      if (!brandId) {
        return NextResponse.json(
          { success: false, error: "brandId is required for brand-scoped settings" },
          { status: 400 }
        );
      }

      const updatedBrandConfig = await prisma.brandChatConfig.upsert({
        where: { brandId },
        update: {
          referencePrefix: body.referencePrefix,
          referenceDigits: body.referenceDigits ? Number(body.referenceDigits) : undefined,
          widgetPrimaryColor: body.widgetPrimaryColor,
          widgetSecondaryColor: body.widgetSecondaryColor,
          widgetHeaderBackground: body.widgetHeaderBackground,
          widgetBorderRadius: body.widgetBorderRadius ? Number(body.widgetBorderRadius) : undefined,
          widgetLauncherIcon: body.widgetLauncherIcon,
          widgetLauncherText: body.widgetLauncherText,
          widgetPosition: body.widgetPosition,
          widgetCustomCss: body.widgetCustomCss,
          enablePreChatForm: body.enablePreChatForm,
          requirePreChatName: body.requirePreChatName,
          requirePreChatEmail: body.requirePreChatEmail,
          requirePreChatPhone: body.requirePreChatPhone,
          requirePreChatGenre: body.requirePreChatGenre,
          allowSkipPreChat: body.allowSkipPreChat,
          preChatTitle: body.preChatTitle,
          preChatSubtitle: body.preChatSubtitle,
          enableBotGreeting: body.enableBotGreeting,
          botTriggerSeconds: body.botTriggerSeconds ? Number(body.botTriggerSeconds) : undefined,
          botGreetingMessage: body.botGreetingMessage,
          autoEmailTranscript: body.autoEmailTranscript,
          supportReplyToEmail: body.supportReplyToEmail,
        },
        create: {
          brandId,
          referencePrefix: body.referencePrefix || "APX-",
          referenceDigits: body.referenceDigits ? Number(body.referenceDigits) : 5,
          widgetPrimaryColor: body.widgetPrimaryColor || "#4f46e5",
          widgetSecondaryColor: body.widgetSecondaryColor || "#3b82f6",
          widgetHeaderBackground: body.widgetHeaderBackground || "#0f172a",
          widgetBorderRadius: body.widgetBorderRadius ? Number(body.widgetBorderRadius) : 24,
          widgetLauncherIcon: body.widgetLauncherIcon || "chat",
          widgetLauncherText: body.widgetLauncherText || "",
          widgetPosition: body.widgetPosition || "bottom-right",
          widgetCustomCss: body.widgetCustomCss || null,
          enablePreChatForm: body.enablePreChatForm ?? false,
          requirePreChatName: body.requirePreChatName ?? true,
          requirePreChatEmail: body.requirePreChatEmail ?? true,
          requirePreChatPhone: body.requirePreChatPhone ?? false,
          requirePreChatGenre: body.requirePreChatGenre ?? false,
          allowSkipPreChat: body.allowSkipPreChat ?? true,
          preChatTitle: body.preChatTitle || "Connect With Editorial Desk",
          preChatSubtitle: body.preChatSubtitle || "Tell us a little about yourself before starting chat.",
          enableBotGreeting: body.enableBotGreeting ?? true,
          botTriggerSeconds: body.botTriggerSeconds ? Number(body.botTriggerSeconds) : 30,
          botGreetingMessage: body.botGreetingMessage || "Hello! How can we assist with your manuscript today?",
          autoEmailTranscript: body.autoEmailTranscript ?? false,
          supportReplyToEmail: body.supportReplyToEmail || null,
        },
      });

      if (body.widgetPrimaryColor) {
        await prisma.brand
          .update({
            where: { id: brandId },
            data: { primaryColor: body.widgetPrimaryColor },
          })
          .catch(() => {});
      }

      return NextResponse.json({
        success: true,
        scope: "brand",
        brandConfig: updatedBrandConfig,
        message: "Brand chat configuration saved successfully",
      });
    }

    // 2. UNIVERSAL SALES FLOOR SETTINGS UPDATE
    const updated = await prisma.chatSettings.upsert({
      where: { id: "global-chat-settings" },
      update: {
        enableSneakPeek: body.enableSneakPeek,
        sneakPeekDebounceMs: body.sneakPeekDebounceMs ? Number(body.sneakPeekDebounceMs) : undefined,
        enableGeoIpLookup: body.enableGeoIpLookup,
        fallbackCity: body.fallbackCity,
        fallbackStateOrCountry: body.fallbackStateOrCountry,
        fallbackFlag: body.fallbackFlag,
        fallbackTimeZone: body.fallbackTimeZone,
        routingMode: body.routingMode,
        unassignedLeadRouting: body.unassignedLeadRouting || "pool",
        maxConcurrentChatsPerRep: body.maxConcurrentChatsPerRep ? Number(body.maxConcurrentChatsPerRep) : undefined,
        strictBrandRouting: body.strictBrandRouting,
        rerouteTimeoutSeconds: body.rerouteTimeoutSeconds ? Number(body.rerouteTimeoutSeconds) : undefined,
        inactivityTimeoutMinutes: body.inactivityTimeoutMinutes ? Number(body.inactivityTimeoutMinutes) : undefined,
        enableInactivityWarning: body.enableInactivityWarning,
        enable24x7AlwaysOnline: body.enable24x7AlwaysOnline,
        operatingHoursStart: body.operatingHoursStart,
        operatingHoursEnd: body.operatingHoursEnd,
        operatingTimeZone: body.operatingTimeZone,
        offlineFormHeadline: body.offlineFormHeadline,
        offlineFormSubheadline: body.offlineFormSubheadline,
        enableCsatSurvey: body.enableCsatSurvey,
        csatRatingStyle: body.csatRatingStyle,
        csatPromptQuestion: body.csatPromptQuestion,
        allowVisitorEmailTranscript: body.allowVisitorEmailTranscript,

        // Floor Breadcrumbs & FRT
        enablePagePathTracking: body.enablePagePathTracking,
        maxPagePathHistory: body.maxPagePathHistory ? Number(body.maxPagePathHistory) : undefined,
        enableFrtTracking: body.enableFrtTracking,
        targetFrtSeconds: body.targetFrtSeconds ? Number(body.targetFrtSeconds) : undefined,
        criticalFrtAlertSeconds: body.criticalFrtAlertSeconds ? Number(body.criticalFrtAlertSeconds) : undefined,
        showFloorLeaderboardToReps: body.showFloorLeaderboardToReps,

        // Blacklist Firewall
        enableBlacklistFilter: body.enableBlacklistFilter,
        blockedVisitorMessage: body.blockedVisitorMessage,

        // Floor Dispositions & Granular Statuses
        enableChatDispositions: body.enableChatDispositions,
        requireDispositionOnResolve: body.requireDispositionOnResolve,
        customDispositionTags: body.customDispositionTags,
        enableRepeatVisitorHistory: body.enableRepeatVisitorHistory,
        maxPastSessionsDisplay: body.maxPastSessionsDisplay ? Number(body.maxPastSessionsDisplay) : undefined,
        enableGranularRepStatus: body.enableGranularRepStatus,
        wrapUpTimerMinutes: body.wrapUpTimerMinutes ? Number(body.wrapUpTimerMinutes) : undefined,
        enableNegativeCsatAlert: body.enableNegativeCsatAlert,
        negativeCsatThreshold: body.negativeCsatThreshold ? Number(body.negativeCsatThreshold) : undefined,
        notifySupervisorsOnly: body.notifySupervisorsOnly,
        negativeCsatAlertSound: body.negativeCsatAlertSound,

        // Custom Lead Intake Taxonomies & Form Options
        customGenres: body.customGenres !== undefined ? body.customGenres : undefined,
        customPublishingFormats: body.customPublishingFormats !== undefined ? body.customPublishingFormats : undefined,
        customPublishingPlatforms: body.customPublishingPlatforms !== undefined ? body.customPublishingPlatforms : undefined,
        customBookStageCategories: body.customBookStageCategories !== undefined ? body.customBookStageCategories : undefined,
        customPublishingServices: body.customPublishingServices !== undefined ? body.customPublishingServices : undefined,
        customBookCoverStatuses: body.customBookCoverStatuses !== undefined ? body.customBookCoverStatuses : undefined,
        customPurchaseIntentOptions: body.customPurchaseIntentOptions !== undefined ? body.customPurchaseIntentOptions : undefined,
        customPipelineStages: body.customPipelineStages !== undefined ? body.customPipelineStages : undefined,
      },
      create: {
        id: "global-chat-settings",
        ...body,
      },
    });

    try {
      wsHub.broadcastToRoom("reps_floor", "settings:taxonomies_updated", {
        customGenres: updated.customGenres,
        customPublishingFormats: updated.customPublishingFormats,
        customPublishingPlatforms: updated.customPublishingPlatforms,
        customBookStageCategories: updated.customBookStageCategories,
        customPublishingServices: updated.customPublishingServices,
        customBookCoverStatuses: updated.customBookCoverStatuses,
        customPurchaseIntentOptions: updated.customPurchaseIntentOptions,
        customPipelineStages: updated.customPipelineStages,
      });
    } catch {}

    return NextResponse.json({
      success: true,
      scope: "universal",
      settings: updated,
      message: "Universal chat floor settings updated successfully",
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/chat/route.ts", "Failed to update chat settings");
  }
}
