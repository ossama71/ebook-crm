"use client";

import React, { useState, useEffect } from "react";
import { ChatSettings, BlacklistEntry, BrandChatConfig } from "@/types/radar";
import { ToggleSwitch } from "@/components/common/ToggleSwitch";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  Eye,
  Globe,
  Users,
  Clock,
  Mail,
  CheckCircle2,
  AlertCircle,
  Save,
  RotateCcw,
  Zap,
  Sliders,
  Timer,
  Hash,
  Trash2,
  Plus,
  Ban,
  Tag,
  Palette,
  Sparkles,
  MessageSquare,
  Shield,
  Building2,
  ChevronRight,
  HelpCircle,
  Layers,
  Star,
  Check,
  X,
  Lock,
} from "lucide-react";

interface BrandItem {
  id: string;
  name: string;
  primaryColor: string;
  defaultDomain: string;
  officialSupportEmail?: string;
}

const COLOR_PRESETS = [
  { name: "Executive Indigo", primary: "#4f46e5", secondary: "#3b82f6", header: "#0f172a" },
  { name: "Corporate Blue", primary: "#0284c7", secondary: "#38bdf8", header: "#0c4a6e" },
  { name: "Royal Violet", primary: "#7c3aed", secondary: "#a855f7", header: "#2e1065" },
  { name: "Emerald Growth", primary: "#059669", secondary: "#10b981", header: "#064e3b" },
  { name: "Modern Crimson", primary: "#e11d48", secondary: "#f43f5e", header: "#1c1917" },
  { name: "Slate Neutral", primary: "#334155", secondary: "#475569", header: "#020617" },
];

const DEFAULT_UNIVERSAL_SETTINGS: ChatSettings = {
  id: "global-chat-settings",
  enableSneakPeek: true,
  sneakPeekDebounceMs: 150,
  enableGeoIpLookup: true,
  fallbackCity: "Austin",
  fallbackStateOrCountry: "TX, USA",
  fallbackFlag: "🇺🇸",
  fallbackTimeZone: "CDT",
  routingMode: "manual",
  maxConcurrentChatsPerRep: 3,
  strictBrandRouting: true,
  rerouteTimeoutSeconds: 60,
  enableProactiveBotTrigger: true,
  proactiveTriggerSeconds: 30,
  proactiveGreetingMessage: "Hello! How can we assist with your manuscript today?",
  inactivityTimeoutMinutes: 15,
  enableInactivityWarning: true,
  enable24x7AlwaysOnline: true,
  operatingHoursStart: "09:00",
  operatingHoursEnd: "02:00",
  operatingTimeZone: "America/New_York",
  offlineFormHeadline: "Our Senior Publishing Specialists Are Currently Offline",
  offlineFormSubheadline: "Leave your manuscript details below and a senior editor will review your project first thing in the morning.",
  enableCsatSurvey: true,
  csatRatingStyle: "5_star",
  csatPromptQuestion: "How was your publishing consultation experience today?",
  allowVisitorEmailTranscript: true,
  autoEmailTranscriptOnResolve: false,
  transcriptReplyToEmail: "publishing@apexpublishers.com",
  unassignedLeadRouting: "pool",
  enablePagePathTracking: true,
  maxPagePathHistory: 10,
  enableFrtTracking: true,
  targetFrtSeconds: 30,
  criticalFrtAlertSeconds: 60,
  showFloorLeaderboardToReps: true,
  enableBlacklistFilter: true,
  blockedVisitorMessage: "Live chat is currently unavailable from your network connection.",
  enableReferenceNumbers: true,
  referenceNumberPrefix: "APX-",
  referenceNumberDigits: 5,
  enablePreChatForm: false,
  requirePreChatName: true,
  requirePreChatEmail: true,
  requirePreChatPhone: false,
  requirePreChatGenre: false,
  allowSkipPreChat: true,
  preChatFormTitle: "Connect With Editorial Desk",
  preChatFormSubtitle: "Tell us a little about yourself before starting chat.",
  enableChatDispositions: true,
  requireDispositionOnResolve: false,
  customDispositionTags: "Deposit Collected,Follow-up Scheduled,Price Objection,Unqualified / No Budget,Ghostwriting Scope,Publishing Only,Competitor / Spam,General Inquiry",
  enableRepeatVisitorHistory: true,
  maxPastSessionsDisplay: 5,
  enableGranularRepStatus: true,
  wrapUpTimerMinutes: 3,
  enableNegativeCsatAlert: true,
  negativeCsatThreshold: 2,
  notifySupervisorsOnly: true,
  negativeCsatAlertSound: true,
};

const DEFAULT_BRAND_CONFIG: BrandChatConfig = {
  id: "default-brand-config",
  brandId: "",
  referencePrefix: "CRM-",
  referenceDigits: 5,
  widgetPrimaryColor: "#4f46e5",
  widgetSecondaryColor: "#3b82f6",
  widgetHeaderBackground: "#0f172a",
  widgetBorderRadius: 24,
  widgetLauncherIcon: "chat",
  widgetLauncherText: "Chat with Publishing Specialist",
  widgetPosition: "bottom-right",
  widgetCustomCss: "",
  enablePreChatForm: false,
  requirePreChatName: true,
  requirePreChatEmail: true,
  requirePreChatPhone: false,
  requirePreChatGenre: false,
  allowSkipPreChat: true,
  preChatTitle: "Connect With Editorial Desk",
  preChatSubtitle: "Tell us a little about yourself before starting chat.",
  enableBotGreeting: true,
  botTriggerSeconds: 30,
  botGreetingMessage: "Hello! How can we assist with your manuscript today?",
  autoEmailTranscript: false,
  supportReplyToEmail: "publishing@apexpublishers.com",
};

export function ChatFloorSettingsTab() {
  const [loading, setLoading] = useState<boolean>(true);
  const [savingUniversal, setSavingUniversal] = useState<boolean>(false);
  const [savingBrand, setSavingBrand] = useState<boolean>(false);
  const [universalSuccess, setUniversalSuccess] = useState<string | null>(null);
  const [brandSuccess, setBrandSuccess] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Active view: "universal" | "brand"
  const [activeSubSection, setActiveSubSection] = useState<"universal" | "brand">("universal");

  // Universal Floor Settings State
  const [settings, setSettings] = useState<ChatSettings>(DEFAULT_UNIVERSAL_SETTINGS);

  // Multi-Brand State
  const [brands, setBrands] = useState<BrandItem[]>([]);
  const [selectedBrandId, setSelectedBrandId] = useState<string>("");
  const [brandConfigs, setBrandConfigs] = useState<Record<string, BrandChatConfig>>({});

  // Disposition Tags Chip Editor State
  const [dispositionTags, setDispositionTags] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState<string>("");

  // Blacklist Management State
  const [blacklist, setBlacklist] = useState<BlacklistEntry[]>([]);
  const [blacklistLoading, setBlacklistLoading] = useState<boolean>(false);
  const [showAddBlacklistModal, setShowAddBlacklistModal] = useState<boolean>(false);
  const [newIpAddress, setNewIpAddress] = useState<string>("");
  const [newEmailAddress, setNewEmailAddress] = useState<string>("");
  const [newBlacklistReason, setNewBlacklistReason] = useState<string>("Competitor Scout");
  const [newBlacklistNotes, setNewBlacklistNotes] = useState<string>("");
  const [addBlacklistError, setAddBlacklistError] = useState<string | null>(null);
  const [blacklistEntryToRemove, setBlacklistEntryToRemove] = useState<string | null>(null);

  useEffect(() => {
    fetchInitialData();
  }, []);

  const fetchInitialData = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/settings/chat");
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setErrorMessage(await extractApiErrorMessage(res, "Failed to load chat floor settings. Using defaults.", data));
        return;
      }
      if (data.settings) {
        setSettings(data.settings);
        const tags = (data.settings.customDispositionTags || "")
          .split(",")
          .map((t: string) => t.trim())
          .filter(Boolean);
        setDispositionTags(tags);
      }

      if (data.brands && data.brands.length > 0) {
        setBrands(data.brands);
        const firstBrandId = data.brands[0].id;
        setSelectedBrandId(firstBrandId);
      }

      if (data.brandConfigs) {
        setBrandConfigs(data.brandConfigs);
      }

      fetchBlacklist();
    } catch (err) {
      setErrorMessage(getFriendlyErrorMessage(err, "Failed to load chat floor settings. Using defaults."));
    } finally {
      setLoading(false);
    }
  };

  const fetchBlacklist = async () => {
    setBlacklistLoading(true);
    try {
      const res = await fetch("/api/radar/blacklist");
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data.blacklist) {
        setBlacklist(data.blacklist);
      }
    } catch {} finally {
      setBlacklistLoading(false);
    }
  };

  const activeBrand = brands.find((b) => b.id === selectedBrandId) || brands[0] || null;
  const currentBrandConfig: BrandChatConfig = (selectedBrandId && brandConfigs[selectedBrandId])
    ? brandConfigs[selectedBrandId]
    : DEFAULT_BRAND_CONFIG;

  const updateBrandField = (field: keyof BrandChatConfig, value: any) => {
    if (!selectedBrandId) return;
    setBrandConfigs((prev) => ({
      ...prev,
      [selectedBrandId]: {
        ...currentBrandConfig,
        [field]: value,
      },
    }));
  };

  const handleSaveUniversal = async () => {
    setSavingUniversal(true);
    setUniversalSuccess(null);
    setErrorMessage(null);
    try {
      const payload = {
        scope: "universal",
        ...settings,
        customDispositionTags: dispositionTags.join(","),
      };

      const res = await fetch("/api/settings/chat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(await extractApiErrorMessage(res, "Failed to save universal floor settings.", data));
      }

      setUniversalSuccess("Universal sales floor settings saved successfully.");
      setTimeout(() => setUniversalSuccess(null), 4000);
    } catch (err: any) {
      setErrorMessage(getFriendlyErrorMessage(err, "Failed to save universal floor settings."));
    } finally {
      setSavingUniversal(false);
    }
  };

  const handleSaveBrand = async () => {
    if (!selectedBrandId) return;
    setSavingBrand(true);
    setBrandSuccess(null);
    setErrorMessage(null);
    try {
      const payload = {
        scope: "brand",
        ...currentBrandConfig,
        brandId: selectedBrandId,
      };

      const res = await fetch("/api/settings/chat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(await extractApiErrorMessage(res, "Failed to save brand settings.", data));
      }

      setBrandSuccess(`${activeBrand?.name || "Brand"} chat settings saved successfully.`);
      setTimeout(() => setBrandSuccess(null), 4000);
    } catch (err: any) {
      setErrorMessage(getFriendlyErrorMessage(err, "Failed to save brand settings."));
    } finally {
      setSavingBrand(false);
    }
  };

  const handleAddTag = () => {
    const trimmed = newTagInput.trim();
    if (trimmed && !dispositionTags.includes(trimmed)) {
      setDispositionTags([...dispositionTags, trimmed]);
      setNewTagInput("");
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setDispositionTags(dispositionTags.filter((t) => t !== tagToRemove));
  };

  const handleAddBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddBlacklistError(null);
    if (!newIpAddress.trim() && !newEmailAddress.trim()) {
      setAddBlacklistError("Please provide at least an IP address or email to ban.");
      return;
    }
    try {
      const res = await fetch("/api/radar/blacklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ipAddress: newIpAddress.trim() || undefined,
          email: newEmailAddress.trim() || undefined,
          reason: newBlacklistReason,
          notes: newBlacklistNotes.trim() || undefined,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setShowAddBlacklistModal(false);
        setNewIpAddress("");
        setNewEmailAddress("");
        setNewBlacklistNotes("");
        setAddBlacklistError(null);
        fetchBlacklist();
      } else {
        setAddBlacklistError(await extractApiErrorMessage(res, "Failed to add blacklist entry.", data));
      }
    } catch (err) {
      setAddBlacklistError(getFriendlyErrorMessage(err, "Failed to communicate with blacklist service."));
    }
  };

  const handleRemoveBlacklist = (id: string) => {
    setBlacklistEntryToRemove(id);
  };

  const executeRemoveBlacklist = async () => {
    if (!blacklistEntryToRemove) return;
    try {
      const res = await fetch(`/api/radar/blacklist?id=${blacklistEntryToRemove}`, { method: "DELETE" });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        fetchBlacklist();
      } else {
        setErrorMessage(await extractApiErrorMessage(res, "Failed to remove blacklist entry.", data));
      }
    } catch (err) {
      setErrorMessage(getFriendlyErrorMessage(err, "Failed to remove blacklist entry."));
    } finally {
      setBlacklistEntryToRemove(null);
    }
  };

  const previewPrefix = (currentBrandConfig.referencePrefix || "APX-").replace(/^#/, "");

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 gap-3 text-slate-400 bg-white rounded-2xl border border-slate-200/90">
        <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-semibold text-slate-500">Loading chat floor configuration...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Header Banner & Sub-Nav */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                  Chat Floor &amp; Inbound Routing
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700">
                  {brands.length} Brands Connected
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchInitialData}
              disabled={savingUniversal || savingBrand}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 transition cursor-pointer"
              title="Reload settings"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span>Reload</span>
            </button>

            {activeSubSection === "universal" ? (
              <button
                type="button"
                onClick={handleSaveUniversal}
                disabled={savingUniversal}
                className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingUniversal ? "Saving Floor..." : "Save Floor Settings"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSaveBrand}
                disabled={savingBrand || !selectedBrandId}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingBrand ? "Saving Brand..." : `Save ${activeBrand?.name || "Brand"} Settings`}</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-Section Switcher Tabs */}
        <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setActiveSubSection("universal")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeSubSection === "universal"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200"
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>1. Central Sales Floor Rules</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubSection("brand")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeSubSection === "brand"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200"
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>2. Brand Experience &amp; Widget Identity</span>
          </button>
        </div>
      </div>

      {universalSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2 shadow-2xs animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{universalSuccess}</span>
        </div>
      )}

      {brandSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2 shadow-2xs animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{brandSuccess}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-semibold flex items-center gap-2 shadow-2xs animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 1: UNIVERSAL SALES FLOOR RULES                                    */}
      {/* ========================================================================= */}
      {activeSubSection === "universal" && (
        <div className="space-y-5">
          {/* Group A: Inbound Distribution & Concurrency */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <Users className="w-4 h-4 text-indigo-600" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Inbound Distribution &amp; Closer Concurrency
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Routing Engine */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Queue Distribution Engine</span>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                    {settings.routingMode === "round_robin" ? "Automated" : "Manual Claim"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, routingMode: "round_robin" })}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      settings.routingMode === "round_robin"
                        ? "bg-indigo-50 border-indigo-500 text-indigo-900 ring-2 ring-indigo-500/20"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300"
                    }`}
                  >
                    <div className="text-xs font-bold">Round-Robin</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, routingMode: "manual" })}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      settings.routingMode === "manual"
                        ? "bg-indigo-50 border-indigo-500 text-indigo-900 ring-2 ring-indigo-500/20"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300"
                    }`}
                  >
                    <div className="text-xs font-bold">Manual Claim</div>
                  </button>
                </div>

                {settings.routingMode === "manual" && (
                  <div className="pt-2 border-t border-slate-200 space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 uppercase">
                      Unassigned Lead Routing Mode
                    </label>
                    <select
                      value={settings.unassignedLeadRouting || "pool"}
                      onChange={(e) => setSettings({ ...settings, unassignedLeadRouting: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                    >
                      <option value="pool">Inbound Lead Pool — Claim on Chat</option>
                      <option value="first_available">Auto-Assign to First Online Closer</option>
                      <option value="crm_general">Central Pool (Supervisor Manual Allocation)</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Max Concurrency Capacity */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">Max Concurrent Chats Per Closer</span>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700">
                      {settings.maxConcurrentChatsPerRep} Parallel
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[1, 2, 3, 4, 5, 8].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setSettings({ ...settings, maxConcurrentChatsPerRep: num })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                          settings.maxConcurrentChatsPerRep === num
                            ? "bg-slate-900 text-white shadow-2xs"
                            : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {num} {num === 1 ? "chat" : "chats"}
                      </button>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                    <span className="text-[11px] text-slate-600 font-semibold">Strict Brand Assignment:</span>
                    <ToggleSwitch
                      size="sm"
                      checked={settings.strictBrandRouting}
                      onChange={(checked) => setSettings({ ...settings, strictBrandRouting: checked })}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Group B: Response SLAs & Floor Monitoring */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <Clock className="w-4 h-4 text-indigo-600" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Response SLAs &amp; Quality Oversight
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Target FRT */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                <label className="text-xs font-bold text-slate-800 block">
                  Target First Response Time (FRT)
                </label>
                <select
                  value={settings.targetFrtSeconds}
                  onChange={(e) => setSettings({ ...settings, targetFrtSeconds: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value={15}>15 Seconds (Ultra-Fast)</option>
                  <option value={30}>30 Seconds (Industry Standard)</option>
                  <option value={45}>45 Seconds</option>
                  <option value={60}>60 Seconds (1 Minute)</option>
                </select>
              </div>

              {/* Critical FRT Alert */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                <label className="text-xs font-bold text-slate-800 block">
                  Critical Response Breach Warning
                </label>
                <select
                  value={settings.criticalFrtAlertSeconds}
                  onChange={(e) => setSettings({ ...settings, criticalFrtAlertSeconds: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value={45}>45 Seconds</option>
                  <option value={60}>60 Seconds (Default Warning)</option>
                  <option value={90}>90 Seconds</option>
                  <option value={120}>120 Seconds (2 Minutes)</option>
                </select>
              </div>

              {/* Inactivity Timeout */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                <label className="text-xs font-bold text-slate-800 block">
                  Author Idle Session Timeout
                </label>
                <select
                  value={settings.inactivityTimeoutMinutes}
                  onChange={(e) => setSettings({ ...settings, inactivityTimeoutMinutes: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value={10}>10 Minutes</option>
                  <option value={15}>15 Minutes (Recommended)</option>
                  <option value={20}>20 Minutes</option>
                  <option value={30}>30 Minutes</option>
                </select>
              </div>
            </div>

            {/* CSAT Survey Settings */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">Post-Chat CSAT Satisfaction Survey</span>
                </div>
                <ToggleSwitch
                  checked={settings.enableCsatSurvey}
                  onChange={(checked) => setSettings({ ...settings, enableCsatSurvey: checked })}
                />
              </div>

              {settings.enableCsatSurvey && (
                <div className="pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Survey Rating Prompt Question
                    </label>
                    <input
                      type="text"
                      value={settings.csatPromptQuestion}
                      onChange={(e) => setSettings({ ...settings, csatPromptQuestion: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                    />
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-slate-200">
                    <div>
                      <span className="text-xs font-bold text-slate-800 block">Supervisor Negative CSAT Alert</span>
                    </div>
                    <ToggleSwitch
                      size="sm"
                      checked={settings.enableNegativeCsatAlert}
                      onChange={(checked) => setSettings({ ...settings, enableNegativeCsatAlert: checked })}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Group C: Telemetry & Keystroke Sneak Peek */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <Eye className="w-4 h-4 text-indigo-600" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Live Visitor Telemetry &amp; Sneak Peek
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Real-Time Keystroke Preview</span>
                </div>
                <ToggleSwitch
                  checked={settings.enableSneakPeek}
                  onChange={(checked) => setSettings({ ...settings, enableSneakPeek: checked })}
                />
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Geo-IP Location Resolution</span>
                </div>
                <ToggleSwitch
                  checked={settings.enableGeoIpLookup}
                  onChange={(checked) => setSettings({ ...settings, enableGeoIpLookup: checked })}
                />
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Page Path Trail Tracking</span>
                </div>
                <ToggleSwitch
                  checked={settings.enablePagePathTracking}
                  onChange={(checked) => setSettings({ ...settings, enablePagePathTracking: checked })}
                />
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Repeat Visitor Historical Sessions</span>
                </div>
                <ToggleSwitch
                  checked={settings.enableRepeatVisitorHistory}
                  onChange={(checked) => setSettings({ ...settings, enableRepeatVisitorHistory: checked })}
                />
              </div>
            </div>
          </div>

          {/* Group D: Outcome Dispositions & Blacklist */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <Tag className="w-4 h-4 text-indigo-600" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Outcome Dispositions &amp; Access Controls
              </h3>
            </div>

            {/* Disposition Tags Chip Editor */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div>
                <span className="text-xs font-bold text-slate-800 block">Chat Outcome / Disposition Tags</span>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {dispositionTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-white border border-slate-200 text-slate-800 shadow-2xs"
                  >
                    <span>{tag}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      className="text-slate-400 hover:text-rose-600 transition cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="e.g. Contract Out for Signature"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 max-w-sm"
                />
                <button
                  type="button"
                  onClick={handleAddTag}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition cursor-pointer"
                >
                  + Add Tag
                </button>
              </div>
            </div>

            {/* Blacklist IP / Email Table */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">IP &amp; Email Blacklist Filter</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAddBlacklistError(null);
                    setShowAddBlacklistModal(true);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>+ Add Blacklist Ban</span>
                </button>
              </div>

              {blacklist.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400 bg-white rounded-xl border border-slate-200/80">
                  No active blacklist entries. All network traffic allowed.
                </div>
              ) : (
                <div className="overflow-x-auto bg-white rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] font-mono uppercase text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">Target (IP / Email)</th>
                        <th className="py-2.5 px-3">Reason</th>
                        <th className="py-2.5 px-3">Notes</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {blacklist.map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                            {entry.ipAddress || entry.email || "Unknown Target"}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              {entry.reason}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-500 max-w-xs truncate">{entry.notes || "—"}</td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveBlacklist(entry.id)}
                              className="text-slate-400 hover:text-rose-600 transition p-1"
                              title="Lift Ban"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 2: BRAND-SPECIFIC VISITOR EXPERIENCE                             */}
      {/* ========================================================================= */}
      {activeSubSection === "brand" && (
        <div className="space-y-5">
          {/* Brand Selector Cards */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              Select Brand to Configure:
            </span>

            <div className="flex flex-wrap gap-2">
              {brands.map((b) => {
                const isSelected = b.id === selectedBrandId;
                const cfg = brandConfigs[b.id] || DEFAULT_BRAND_CONFIG;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBrandId(b.id)}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      isSelected
                        ? "bg-slate-900 border-slate-900 text-white shadow-xs"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: cfg.widgetPrimaryColor || b.primaryColor || "#4f46e5" }}
                    />
                    <span>{b.name}</span>
                    <span className={`font-mono text-[10px] px-1.5 py-0.2 rounded ${
                      isSelected ? "bg-slate-800 text-slate-200" : "bg-slate-100 text-slate-600"
                    }`}>
                      {cfg.referencePrefix || "APX-"}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeBrand && (
              <div className="pt-2 text-xs text-indigo-700 font-medium flex items-center gap-1.5">
                <ChevronRight className="w-3.5 h-3.5" />
                <span>
                  Editing chat identity for: <strong>{activeBrand.name}</strong> ({activeBrand.defaultDomain})
                </span>
              </div>
            )}
          </div>

          {/* Brand Configuration Form */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-5">
            {/* Reference Numbering Prefix */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">Visitor Reference Number Format</span>
                </div>
                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
                  Preview: #{previewPrefix}48201
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Brand Prefix (e.g. APX-, ROY-, STL-):
                  </label>
                  <input
                    type="text"
                    value={currentBrandConfig.referencePrefix || ""}
                    onChange={(e) => updateBrandField("referencePrefix", e.target.value.toUpperCase())}
                    placeholder="APX-"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono uppercase text-slate-900"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Sequential Digit Length:
                  </label>
                  <select
                    value={currentBrandConfig.referenceDigits || 5}
                    onChange={(e) => updateBrandField("referenceDigits", Number(e.target.value))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                  >
                    <option value={4}>4 Digits (#{previewPrefix}1049)</option>
                    <option value={5}>5 Digits (#{previewPrefix}48201 - Standard)</option>
                    <option value={6}>6 Digits (#{previewPrefix}482019)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Widget Colors & Styling */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">Widget Theme &amp; Color Scheme</span>
                </div>
              </div>

              {/* Color Presets */}
              <div className="flex flex-wrap gap-2 pt-1">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      updateBrandField("widgetPrimaryColor", preset.primary);
                      updateBrandField("widgetSecondaryColor", preset.secondary);
                      updateBrandField("widgetHeaderBackground", preset.header);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: preset.primary }} />
                    <span>{preset.name}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Primary Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={currentBrandConfig.widgetPrimaryColor || "#4f46e5"}
                      onChange={(e) => updateBrandField("widgetPrimaryColor", e.target.value)}
                      className="w-8 h-8 rounded-lg border border-slate-200 cursor-pointer p-0.5 bg-white"
                    />
                    <input
                      type="text"
                      value={currentBrandConfig.widgetPrimaryColor || "#4f46e5"}
                      onChange={(e) => updateBrandField("widgetPrimaryColor", e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono uppercase text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Header Background</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={currentBrandConfig.widgetHeaderBackground || "#0f172a"}
                      onChange={(e) => updateBrandField("widgetHeaderBackground", e.target.value)}
                      className="w-8 h-8 rounded-lg border border-slate-200 cursor-pointer p-0.5 bg-white"
                    />
                    <input
                      type="text"
                      value={currentBrandConfig.widgetHeaderBackground || "#0f172a"}
                      onChange={(e) => updateBrandField("widgetHeaderBackground", e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono uppercase text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Launcher Bubble Text</label>
                  <input
                    type="text"
                    value={currentBrandConfig.widgetLauncherText || "Chat with Publishing Specialist"}
                    onChange={(e) => updateBrandField("widgetLauncherText", e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                  />
                </div>
              </div>
            </div>

            {/* Proactive Bot Greeting */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">Proactive Welcome Greeting</span>
                </div>
                <ToggleSwitch
                  checked={currentBrandConfig.enableBotGreeting}
                  onChange={(checked) => updateBrandField("enableBotGreeting", checked)}
                />
              </div>

              {currentBrandConfig.enableBotGreeting && (
                <div className="pt-2 border-t border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Trigger Delay</label>
                    <select
                      value={currentBrandConfig.botTriggerSeconds || 30}
                      onChange={(e) => updateBrandField("botTriggerSeconds", Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                    >
                      <option value={15}>15 Seconds</option>
                      <option value={30}>30 Seconds (Standard)</option>
                      <option value={45}>45 Seconds</option>
                      <option value={60}>60 Seconds</option>
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Greeting Text</label>
                    <input
                      type="text"
                      value={currentBrandConfig.botGreetingMessage || ""}
                      onChange={(e) => updateBrandField("botGreetingMessage", e.target.value)}
                      placeholder="Hello! How can we assist with your manuscript today?"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Transcript Auto-Emailing */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">Email Transcript Upon Session Resolution</span>
                </div>
                <ToggleSwitch
                  checked={currentBrandConfig.autoEmailTranscript}
                  onChange={(checked) => updateBrandField("autoEmailTranscript", checked)}
                />
              </div>

              {currentBrandConfig.autoEmailTranscript && (
                <div className="pt-2 border-t border-slate-200">
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Support Reply-To Email Address
                  </label>
                  <input
                    type="email"
                    value={currentBrandConfig.supportReplyToEmail || ""}
                    onChange={(e) => updateBrandField("supportReplyToEmail", e.target.value)}
                    placeholder="publishing@branddomain.com"
                    className="w-full max-w-md px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Blacklist Ban Modal */}
      {showAddBlacklistModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xl w-full max-w-md space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900">Add Blacklist Ban</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddBlacklistModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {addBlacklistError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{addBlacklistError}</span>
              </div>
            )}

            <form onSubmit={handleAddBlacklist} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">IP Address to Block:</label>
                <input
                  type="text"
                  value={newIpAddress}
                  onChange={(e) => setNewIpAddress(e.target.value)}
                  placeholder="e.g. 198.51.100.24"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Or Email to Block:</label>
                <input
                  type="email"
                  value={newEmailAddress}
                  onChange={(e) => setNewEmailAddress(e.target.value)}
                  placeholder="competitor@rivalagency.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Reason:</label>
                <select
                  value={newBlacklistReason}
                  onChange={(e) => setNewBlacklistReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:bg-white"
                >
                  <option value="Competitor Scout">Competitor Scout</option>
                  <option value="Troll / Abusive">Troll / Abusive</option>
                  <option value="Spam Bot">Spam Bot</option>
                  <option value="Prankster">Prankster</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Internal Notes:</label>
                <textarea
                  rows={2}
                  value={newBlacklistNotes}
                  onChange={(e) => setNewBlacklistNotes(e.target.value)}
                  placeholder="Why is this IP or email being blocked?"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:bg-white resize-none"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddBlacklistModal(false)}
                  className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  Confirm Blacklist Ban
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lift Blacklist Ban Confirmation Modal */}
      <ConfirmModal
        isOpen={!!blacklistEntryToRemove}
        onClose={() => setBlacklistEntryToRemove(null)}
        onConfirm={executeRemoveBlacklist}
        title="Lift Blacklist Ban"
        message="Are you sure you want to lift this blacklist ban? The IP or email will regain access to live chat."
        confirmText="Lift Ban"
        loadingText="Lifting Ban..."
        cancelText="Cancel"
        variant="warning"
        icon="warning"
      />
    </div>
  );
}
