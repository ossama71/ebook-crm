"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { useRealtime } from "@/context/RealtimeContext";
import { useToast } from "@/context/ToastContext";
import {
  NegotiationLead,
  CampaignCategoryItem,
  OutreachCampaignItem,
} from "@/types/radar";
import {
  getStoredNegotiationLeads,
  saveStoredNegotiationLeads,
  subscribeToLeadUpdates,
  mapDbLeadToNegotiationLead,
} from "@/utils/leadStorage";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import { NegotiationTimelineModal } from "@/components/radar/NegotiationTimelineModal";
import { LeadTranscriptModal } from "@/components/radar/LeadTranscriptModal";
import { ExpandableLeadCardDetails } from "@/components/radar/ExpandableLeadCardDetails";
import { LogInteractionModal } from "@/components/radar/LogInteractionModal";
import { CreateCampaignModal } from "@/components/campaigns/CreateCampaignModal";
import { PowerDialerModal } from "@/components/campaigns/PowerDialerModal";
import { SmsRunnerModal } from "@/components/campaigns/SmsRunnerModal";
import { EmailRunnerModal } from "@/components/campaigns/EmailRunnerModal";
import { evaluateLeadTimeWindow } from "@/utils/timezoneWindow";
import { getLeadAttemptSummary } from "@/utils/campaignSegmentation";
import { Portal } from "@/components/common/Portal";
import { Skeleton, ErrorStateCard } from "@/components/common/Skeleton";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { stripHtmlToText } from "@/lib/emailHtml";
import {
  Megaphone,
  Folder,
  FolderPlus,
  Plus,
  Search,
  CheckSquare,
  Square,
  ChevronRight,
  Phone,
  PhoneCall,
  MessageSquare,
  Mail,
  Send,
  Play,
  Pause,
  Trash2,
  Edit3,
  ArrowRightLeft,
  Calendar,
  Snowflake,
  Loader2,
  Activity,
  X,
  Check,
  Users,
  Sparkles,
} from "lucide-react";

function isCampaignStage(stage?: string): boolean {
  const s = (stage || "").toLowerCase();
  return s === "campaigns" || s === "newly claimed";
}

function getChannelBadge(channel: string) {
  if (channel === "call") {
    return { label: "Calls", icon: Phone, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  }
  if (channel === "text") {
    return { label: "Texts / SMS", icon: MessageSquare, cls: "bg-sky-50 text-sky-700 border-sky-200" };
  }
  return { label: "Emails", icon: Mail, cls: "bg-indigo-50 text-indigo-700 border-indigo-200" };
}

function computeCampaignAnalytics(camp: OutreachCampaignItem) {
  const ex = camp.executions || [];
  const validSentLogs = ex.filter(
    (e) => e.status !== "skipped" && e.status !== "failed" && e.status !== "unsubscribed"
  );
  const totalLogs = Math.max(camp.executedCount || 0, validSentLogs.length);
  const accepted = ex.filter((e) => /accepted/i.test(e.outcome || "")).length;
  const callbacks = ex.filter((e) => /call me later|callback|call back/i.test(e.outcome || "")).length;
  const declined = ex.filter((e) => /declined|rejected|not interested|opted out|\bdnc\b/i.test(e.outcome || "")).length;
  const noAns = ex.filter((e) => /no answer|voicemail|busy/i.test(e.outcome || "")).length;
  const durations = ex.map((e) => e.durationSec).filter((d): d is number => typeof d === "number" && d > 0);
  const avgDurationSec = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;

  const openedCount = ex.filter((e) => Boolean(e.openedAt)).length;
  const clickedCount = ex.filter((e) => Boolean(e.clickedAt)).length;

  return {
    totalLogs,
    accepted,
    callbacks,
    declined,
    noAns,
    avgDurationSec,
    openedCount,
    clickedCount,
    openRatePct: totalLogs > 0 ? Math.round((openedCount / totalLogs) * 100) : 0,
    clickRatePct: totalLogs > 0 ? Math.round((clickedCount / totalLogs) * 100) : 0,
  };
}

export default function CampaignsPage() {
  const { currentUser, users, brands } = useAuth();
  const { on } = useRealtime();
  const toast = useToast();

  const currentPersona =
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : null) ||
    currentUser?.realFullName ||
    "Closer";

  const isSuperUser = currentUser?.role === "owner" || currentUser?.role === "sales_lead";

  // Core Data State
  const [allLeads, setAllLeads] = useState<NegotiationLead[]>([]);
  const [categories, setCategories] = useState<CampaignCategoryItem[]>([]);
  const [campaigns, setCampaigns] = useState<OutreachCampaignItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Navigation & Filter State
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("unassigned");
  const [workspaceTab, setWorkspaceTab] = useState<"leads" | "campaigns">("leads");
  const [channelFilter, setChannelFilter] = useState<"all" | "call" | "text" | "email">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState("all");

  // Selection & Expand State
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [expandedLeadIds, setExpandedLeadIds] = useState<Set<string>>(new Set());
  const [bulkTargetCategoryId, setBulkTargetCategoryId] = useState<string>("");
  const [isMutating, setIsMutating] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [deletingCampaignId, setDeletingCampaignId] = useState<string | null>(null);
  const [togglingCampaignId, setTogglingCampaignId] = useState<string | null>(null);

  // Category Create / Rename Modal State
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CampaignCategoryItem | null>(null);
  const [categoryNameInput, setCategoryNameInput] = useState("");
  const [categoryDescInput, setCategoryDescInput] = useState("");
  const [isSavingCategory, setIsSavingCategory] = useState(false);

  // Campaign Builder & Runners State
  const [isCreateCampaignOpen, setIsCreateCampaignOpen] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<OutreachCampaignItem | null>(null);
  const [executingCampaignId, setExecutingCampaignId] = useState<string | null>(null);
  const [dialerState, setDialerState] = useState<{
    isOpen: boolean;
    campaign: OutreachCampaignItem | null;
    initialLeadId: string | null;
  }>({ isOpen: false, campaign: null, initialLeadId: null });
  const [smsRunnerCampaign, setSmsRunnerCampaign] = useState<OutreachCampaignItem | null>(null);
  const [emailRunnerCampaign, setEmailRunnerCampaign] = useState<OutreachCampaignItem | null>(null);
  const [expandedCampaignIds, setExpandedCampaignIds] = useState<Set<string>>(new Set());

  // Lead Modals
  const [timelineModalLead, setTimelineModalLead] = useState<NegotiationLead | null>(null);
  const [transcriptModalLead, setTranscriptModalLead] = useState<NegotiationLead | null>(null);
  const [interactionModalContext, setInteractionModalContext] = useState<{
    lead: NegotiationLead;
    approachingBrandId?: string | null;
    approachingBrandName?: string | null;
    presetChannel?: "Phone Call" | "Text / SMS" | "Email";
    presetDirection?: "inbound" | "outbound" | "internal";
    presetType?: any;
    lockChannel?: boolean;
    campaignId?: string;
    campaignName?: string;
    executionLogId?: string;
    titleOverride?: string;
  } | null>(null);

  const loadAllData = useCallback(async () => {
    try {
      setFetchError(null);
      const [leadsRes, catsRes, campsRes] = await Promise.all([
        fetch("/api/leads"),
        fetch("/api/campaigns/categories"),
        fetch("/api/campaigns"),
      ]);

      const leadsData = await safeParseResponseJson(leadsRes);
      if (!leadsRes.ok) {
        throw new Error(await extractApiErrorMessage(leadsRes, "Failed loading campaign leads.", leadsData));
      }

      if (leadsData?.success && Array.isArray(leadsData.leads)) {
        const mapped = leadsData.leads.map(mapDbLeadToNegotiationLead);
        saveStoredNegotiationLeads(mapped);
        setAllLeads(mapped);
      }

      if (catsRes.ok) {
        const catsData = await safeParseResponseJson(catsRes);
        if (catsData?.success && Array.isArray(catsData.categories)) {
          setCategories(catsData.categories);
        }
      }

      if (campsRes.ok) {
        const campsData = await safeParseResponseJson(campsRes);
        if (campsData?.success && Array.isArray(campsData.campaigns)) {
          setCampaigns(campsData.campaigns);
        }
      }
    } catch (err: any) {
      setFetchError(getFriendlyErrorMessage(err, "Failed to load campaigns workspace."));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    setAllLeads(getStoredNegotiationLeads());
    loadAllData();

    const unsubStorage = subscribeToLeadUpdates((leads) => setAllLeads(leads));
    const unsubWs = on("lead:updated", () => loadAllData());
    return () => {
      unsubStorage();
      unsubWs();
    };
  }, [loadAllData, on]);

  // All campaign leads visible to this user
  const repCampaignLeads = useMemo(() => {
    return allLeads.filter((l) => {
      if (!isCampaignStage(l.pipelineStage)) return false;
      if (isSuperUser) return true;
      return l.closerId === currentUser?.id || l.closerPersona === currentPersona;
    });
  }, [allLeads, isSuperUser, currentUser?.id, currentPersona]);

  // Dynamic per-category lead counts for current user view
  const unassignedLeadsCount = useMemo(
    () => repCampaignLeads.filter((l) => !l.campaignCategoryId).length,
    [repCampaignLeads]
  );

  const countByCategoryId = useMemo(() => {
    const map = new Map<string, number>();
    repCampaignLeads.forEach((l) => {
      if (l.campaignCategoryId) {
        map.set(l.campaignCategoryId, (map.get(l.campaignCategoryId) || 0) + 1);
      }
    });
    return map;
  }, [repCampaignLeads]);

  const activeCategoryObj = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId]
  );
  const activeCategoryName =
    selectedCategoryId === "unassigned"
      ? "Unassigned"
      : activeCategoryObj?.name || "Unassigned";

  // Leads inside currently selected category
  const categoryLeads = useMemo(() => {
    return repCampaignLeads.filter((l) => {
      if (selectedCategoryId === "unassigned") return !l.campaignCategoryId;
      return l.campaignCategoryId === selectedCategoryId;
    });
  }, [repCampaignLeads, selectedCategoryId]);

  const filteredLeads = useMemo(() => {
    return categoryLeads.filter((lead) => {
      if (
        selectedBrand !== "all" &&
        !lead.brandName.toLowerCase().includes(selectedBrand.toLowerCase())
      ) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          lead.authorName.toLowerCase().includes(q) ||
          (lead.phoneNumber || "").toLowerCase().includes(q) ||
          (lead.emailAddress || "").toLowerCase().includes(q) ||
          (lead.genre || "").toLowerCase().includes(q) ||
          (lead.keyHurdleNote || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [categoryLeads, selectedBrand, searchQuery]);

  // Campaigns created for selected category
  const categoryCampaigns = useMemo(() => {
    return campaigns.filter((c) => {
      const catMatch =
        selectedCategoryId === "unassigned"
          ? !c.categoryId
          : c.categoryId === selectedCategoryId;
      if (!catMatch) return false;
      if (channelFilter !== "all" && c.channel !== channelFilter) return false;
      return true;
    });
  }, [campaigns, selectedCategoryId, channelFilter]);

  // Clear selection when changing category or lead filters
  useEffect(() => {
    setSelectedLeadIds(new Set());
    if (categories.length > 0 && selectedCategoryId === "unassigned") {
      setBulkTargetCategoryId(categories[0].id);
    } else {
      setBulkTargetCategoryId("unassigned");
    }
  }, [selectedCategoryId, categories]);

  useEffect(() => {
    setSelectedLeadIds(new Set());
  }, [selectedBrand, searchQuery]);

  const isAllFilteredSelected =
    filteredLeads.length > 0 && filteredLeads.every((l) => selectedLeadIds.has(l.id));

  const toggleSelectAll = () => {
    if (isAllFilteredSelected) {
      setSelectedLeadIds(new Set());
    } else {
      setSelectedLeadIds(new Set(filteredLeads.map((l) => l.id)));
    }
  };

  const toggleSelectLead = (id: string) => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpandLead = (id: string) => {
    setExpandedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Category CRUD handlers
  const openCreateCategory = () => {
    setEditingCategory(null);
    setCategoryNameInput("");
    setCategoryDescInput("");
    setIsCategoryModalOpen(true);
  };

  const openEditCategory = (cat: CampaignCategoryItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingCategory(cat);
    setCategoryNameInput(cat.name);
    setCategoryDescInput(cat.description || "");
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryNameInput.trim()) return;
    setIsSavingCategory(true);
    try {
      const url = editingCategory
        ? `/api/campaigns/categories/${editingCategory.id}`
        : "/api/campaigns/categories";
      const method = editingCategory ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: categoryNameInput.trim(),
          description: categoryDescInput.trim() || null,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        toast.error(await extractApiErrorMessage(res, "Failed to save category.", data));
        return;
      }
      toast.success(editingCategory ? "Category updated" : `Category "${data.category.name}" created`);
      setIsCategoryModalOpen(false);
      await loadAllData();
      if (!editingCategory && data.category?.id) {
        setSelectedCategoryId(data.category.id);
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to save category."));
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleDeleteCategory = async (cat: CampaignCategoryItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (deletingCategoryId) return;
    setDeletingCategoryId(cat.id);
    setIsMutating(true);
    try {
      const res = await fetch(`/api/campaigns/categories/${cat.id}`, { method: "DELETE" });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        toast.success(`Category "${cat.name}" deleted. Leads moved back to Unassigned.`);
        if (selectedCategoryId === cat.id) setSelectedCategoryId("unassigned");
        await loadAllData();
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to delete category.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to delete category."));
    } finally {
      setDeletingCategoryId(null);
      setIsMutating(false);
    }
  };

  // Lead assignment & movement handlers
  const handleLeadAction = async (
    leadIds: string[],
    targetAction: "assign_category" | "move_to_followups" | "release_to_pool",
    targetCategoryId?: string | null
  ) => {
    if (leadIds.length === 0) return;
    setIsMutating(true);
    try {
      const res = await fetch("/api/campaigns/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadIds,
          targetAction,
          targetCategoryId: targetCategoryId || null,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setSelectedLeadIds(new Set());
        if (targetAction === "move_to_followups") {
          toast.success(`Moved ${leadIds.length} lead(s) to Follow-ups pipeline`);
        } else if (targetAction === "release_to_pool") {
          toast.success(`Released ${leadIds.length} lead(s) to Lead Pool`);
        } else {
          const destName =
            !targetCategoryId || targetCategoryId === "unassigned"
              ? "Unassigned"
              : categories.find((c) => c.id === targetCategoryId)?.name || "Category";
          toast.success(`Assigned ${leadIds.length} lead(s) to "${destName}"`);
        }
        await loadAllData();
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to update lead assignment.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to update lead assignment."));
    } finally {
      setIsMutating(false);
    }
  };

  // Active call campaign for current category (used when clicking Call button on any lead row)
  const activeCategoryCallCampaign = useMemo(() => {
    return (
      categoryCampaigns.find((c) => c.channel === "call" && c.status !== "paused") ||
      categoryCampaigns.find((c) => c.channel === "call") ||
      null
    );
  }, [categoryCampaigns]);

  const handleQuickCallLead = (lead: NegotiationLead) => {
    setDialerState({
      isOpen: true,
      campaign: activeCategoryCallCampaign,
      initialLeadId: lead.id,
    });
  };

  const activeExecutionPool =
    selectedLeadIds.size > 0
      ? categoryLeads.filter((l) => selectedLeadIds.has(l.id))
      : categoryLeads;

  // Campaign Execution handlers
  const handleExecuteCampaign = async (campaign: OutreachCampaignItem) => {
    const targetPool = activeExecutionPool;

    if (targetPool.length === 0) {
      toast.error(`Add or assign leads to "${activeCategoryName}" first.`);
      return;
    }

    if (campaign.channel === "call") {
      setDialerState({ isOpen: true, campaign, initialLeadId: null });
      return;
    }
    if (campaign.channel === "text") {
      setSmsRunnerCampaign(campaign);
      return;
    }
    setEmailRunnerCampaign(campaign);
  };

  const handleToggleCampaignStatus = async (campaign: OutreachCampaignItem) => {
    if (togglingCampaignId) return;
    setTogglingCampaignId(campaign.id);
    try {
      const nextStatus = campaign.status === "paused" ? "running" : "paused";
      const res = await fetch(`/api/campaigns/${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        toast.success(`Campaign ${nextStatus === "paused" ? "paused" : "resumed"}`);
        await loadAllData();
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to update campaign status."));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to update campaign status."));
    } finally {
      setTogglingCampaignId(null);
    }
  };

  const handleDeleteCampaign = async (campaign: OutreachCampaignItem) => {
    if (deletingCampaignId) return;
    setDeletingCampaignId(campaign.id);
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(`Deleted campaign "${campaign.name}"`);
        await loadAllData();
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to delete campaign."));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to delete campaign."));
    } finally {
      setDeletingCampaignId(null);
    }
  };

  const toggleExpandCampaign = (id: string) => {
    setExpandedCampaignIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-3.5 max-w-7xl mx-auto pb-12">
      {/* 1. Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Megaphone className="w-4 h-4 text-slate-200" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              Campaigns Workspace
            </h1>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {repCampaignLeads.length} Leads in Campaigns
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingCampaign(null);
              setIsCreateCampaignOpen(true);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Campaign</span>
          </button>
        </div>
      </div>

      {/* 2. Main Layout: Left Category Sidebar + Right Active Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Categories Panel */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-2xs p-3 space-y-2">
          <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Categories
            </span>
            <button
              type="button"
              onClick={openCreateCategory}
              className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add</span>
            </button>
          </div>

          {/* Default Unassigned Category */}
          <button
            type="button"
            onClick={() => setSelectedCategoryId("unassigned")}
            className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs font-bold transition cursor-pointer ${
              selectedCategoryId === "unassigned"
                ? "bg-slate-900 text-white shadow-2xs"
                : "bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200/80"
            }`}
          >
            <span className="flex items-center gap-2 min-w-0 truncate">
              <Folder className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Unassigned</span>
            </span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                selectedCategoryId === "unassigned"
                  ? "bg-white/20 text-white"
                  : "bg-white text-slate-700 border border-slate-200"
              }`}
            >
              {unassignedLeadsCount}
            </span>
          </button>

          {/* Custom Created Categories */}
          <div className="space-y-1">
            {categories.map((cat) => {
              const active = selectedCategoryId === cat.id;
              const count = countByCategoryId.get(cat.id) ?? 0;
              return (
                <div
                  key={cat.id}
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`group w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs font-bold transition cursor-pointer ${
                    active
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "bg-white text-slate-700 hover:bg-slate-50 border border-slate-200/80"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Folder className={`w-3.5 h-3.5 shrink-0 ${active ? "text-indigo-300" : "text-indigo-600"}`} />
                    <span className="truncate">{cat.name}</span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => openEditCategory(cat, e)}
                      className={`p-1 rounded opacity-0 group-hover:opacity-100 transition cursor-pointer ${
                        active ? "hover:bg-white/15 text-slate-200" : "hover:bg-slate-200 text-slate-500"
                      }`}
                      title="Rename category"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    {currentUser?.role === "owner" && (
                      <button
                        type="button"
                        disabled={deletingCategoryId === cat.id}
                        onClick={(e) => handleDeleteCategory(cat, e)}
                        className={`p-1 rounded transition cursor-pointer disabled:opacity-100 disabled:cursor-wait ${
                          deletingCategoryId === cat.id
                            ? "opacity-100 text-rose-600"
                            : "opacity-0 group-hover:opacity-100 " +
                              (active ? "hover:bg-rose-500/30 text-rose-200" : "hover:bg-rose-50 text-rose-600")
                        }`}
                        title={deletingCategoryId === cat.id ? "Deleting category..." : "Delete category (leads return to Unassigned)"}
                      >
                        {deletingCategoryId === cat.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                      </button>
                    )}
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                        active
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-700 border border-slate-200"
                      }`}
                    >
                      {count}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Category Leads & Campaigns Runner */}
        <div className="lg:col-span-9 space-y-3">
          {/* Selected Category Header + Sub-tabs */}
          <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1">
                <button
                  type="button"
                  onClick={() => setWorkspaceTab("leads")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    workspaceTab === "leads"
                      ? "bg-white text-slate-900 shadow-2xs border border-slate-200/80"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-slate-600" />
                  <span>{activeCategoryName} Leads</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-700">
                    {categoryLeads.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setWorkspaceTab("campaigns")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    workspaceTab === "campaigns"
                      ? "bg-white text-slate-900 shadow-2xs border border-slate-200/80"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Megaphone className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Campaigns</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {campaigns.filter((c) => (selectedCategoryId === "unassigned" ? !c.categoryId : c.categoryId === selectedCategoryId)).length}
                  </span>
                </button>
              </div>
            </div>

            {workspaceTab === "leads" && categoryLeads.some((l) => Boolean(l.phoneNumber?.trim()) && !l.doNotCall) && (
              <button
                type="button"
                onClick={() =>
                  setDialerState({
                    isOpen: true,
                    campaign: activeCategoryCallCampaign,
                    initialLeadId: null,
                  })
                }
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs shrink-0"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Start Call Session ({categoryLeads.filter((l) => Boolean(l.phoneNumber?.trim()) && !l.doNotCall).length})</span>
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 flex items-center justify-between">
                  <Skeleton className="w-40 h-4 rounded" />
                  <Skeleton className="w-24 h-6 rounded-lg" />
                </div>
              ))}
            </div>
          ) : fetchError ? (
            <ErrorStateCard
              title="Failed to Load Campaigns"
              message={fetchError}
              onRetry={loadAllData}
            />
          ) : workspaceTab === "leads" ? (
            <>
              {/* Filter + Multi-select Toolbar */}
              <div className="p-2.5 rounded-xl bg-white border border-slate-200 shadow-2xs space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <div className="sm:col-span-6 relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search lead name, phone, email, genre..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <select
                      value={selectedBrand}
                      onChange={(e) => setSelectedBrand(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <option value="all">All Brands</option>
                      {Array.from(new Set(allLeads.map((l) => l.brandName).filter(Boolean))).map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3 flex justify-end">
                    {filteredLeads.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        className="text-xs font-semibold text-slate-700 hover:text-slate-900 flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded-lg hover:bg-slate-100"
                      >
                        {isAllFilteredSelected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-slate-900" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        <span>{isAllFilteredSelected ? "Deselect All" : "Select All"}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Bulk Assignment / Action Bar */}
                {selectedLeadIds.size > 0 && (
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
                    <span className="text-xs font-bold text-slate-800">
                      {selectedLeadIds.size} selected
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={bulkTargetCategoryId}
                        onChange={(e) => setBulkTargetCategoryId(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                      >
                        <option value="unassigned">Unassigned</option>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() =>
                          handleLeadAction(
                            Array.from(selectedLeadIds),
                            "assign_category",
                            bulkTargetCategoryId
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>Move to Category</span>
                      </button>

                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() =>
                          handleLeadAction(Array.from(selectedLeadIds), "move_to_followups")
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Move to Follow-ups</span>
                      </button>

                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() =>
                          handleLeadAction(Array.from(selectedLeadIds), "release_to_pool")
                        }
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                      >
                        <Snowflake className="w-3.5 h-3.5 text-sky-600" />
                        <span>Lead Pool</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Leads List */}
              {filteredLeads.length === 0 ? (
                <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-500 space-y-2">
                  <Folder className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="font-bold text-slate-800">
                    No leads in &ldquo;{activeCategoryName}&rdquo; yet
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredLeads.map((lead) => {
                    const isExpanded = expandedLeadIds.has(lead.id);
                    const isSelected = selectedLeadIds.has(lead.id);
                    const attempts = getLeadAttemptSummary(lead, activeCategoryCallCampaign);
                    const tzStatus = evaluateLeadTimeWindow(lead, {
                      enabled: true,
                      windowStart: activeCategoryCallCampaign?.config?.tzWindowStart || "09:00",
                      windowEnd: activeCategoryCallCampaign?.config?.tzWindowEnd || "18:00",
                      skipWeekends: Boolean(activeCategoryCallCampaign?.config?.skipWeekends),
                    });

                    return (
                      <div
                        key={lead.id}
                        className={`rounded-2xl border transition shadow-2xs overflow-hidden ${
                          isSelected
                            ? "bg-slate-50 border-slate-400"
                            : "bg-white border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => toggleSelectLead(lead.id)}
                              className="p-0.5 text-slate-400 hover:text-slate-800 cursor-pointer shrink-0"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-slate-900" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleExpandLead(lead.id)}
                              className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition cursor-pointer shrink-0"
                              title={isExpanded ? "Collapse details" : "View full lead details"}
                            >
                              <ChevronRight
                                className={`w-4 h-4 transition-transform duration-150 ${
                                  isExpanded ? "rotate-90 text-indigo-600" : ""
                                }`}
                              />
                            </button>

                            <span
                              onClick={() => toggleExpandLead(lead.id)}
                              className="font-bold text-xs text-slate-900 truncate cursor-pointer hover:text-indigo-600"
                            >
                              {lead.authorName}
                            </span>

                            <span className="hidden sm:inline-block text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 shrink-0">
                              {lead.brandName}
                            </span>

                            <span
                              className={`hidden md:inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                                tzStatus.inWindow
                                  ? "bg-emerald-50/70 text-emerald-700 border-emerald-200/80"
                                  : "bg-amber-50/70 text-amber-700 border-amber-200/80"
                              }`}
                              title={tzStatus.reason}
                            >
                              {tzStatus.localTimeLabel}
                            </span>

                            <span
                              className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0"
                              title={attempts.lastCallOutcome ? `Last call: ${attempts.lastCallOutcome}` : "Call attempts"}
                            >
                              {attempts.totalCalls} {attempts.totalCalls === 1 ? "call" : "calls"}
                            </span>

                            {lead.doNotCall && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                                DNC
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            {lead.phoneNumber && (
                              <span className="hidden sm:inline font-mono text-[11px] text-slate-600">
                                {lead.phoneNumber}
                              </span>
                            )}

                            <span className="hidden lg:inline font-bold text-xs text-emerald-700 tabular-nums">
                              {lead.dealValueStatus === "tbd"
                                ? "TBD"
                                : lead.dealValueStatus === "na"
                                ? "N/A"
                                : `$${lead.dealValue.toLocaleString()}`}
                            </span>

                            <button
                              type="button"
                              disabled={!lead.phoneNumber || lead.doNotCall}
                              onClick={() => handleQuickCallLead(lead)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer transition shadow-2xs"
                              title="Open full lead call workspace & record outcome"
                            >
                              <Phone className="w-3 h-3" />
                              <span>Call</span>
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <ExpandableLeadCardDetails
                            lead={lead}
                            mode="followups"
                            onRecordInteraction={(l) => setInteractionModalContext({ lead: l })}
                            onOpenTranscript={(l) => setTranscriptModalLead(l)}
                            onOpenTimeline={(l) => setTimelineModalLead(l)}
                            onOpenLeadPoolRelease={(l) =>
                              handleLeadAction([l.id], "release_to_pool")
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            /* Campaigns Sub-Tab (Calls, Texts, Emails on this Category) */
            <div className="space-y-3">
              {/* Channel Filter Pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { id: "all", label: "All Channels" },
                  { id: "email", label: "Emails" },
                  { id: "text", label: "Texts / SMS" },
                  { id: "call", label: "Calls" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setChannelFilter(f.id as any)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                      channelFilter === f.id
                        ? "bg-slate-900 text-white"
                        : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {categoryCampaigns.length === 0 ? (
                <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-500 space-y-2.5">
                  <Megaphone className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="font-bold text-slate-800">
                    No campaigns created for &ldquo;{activeCategoryName}&rdquo; yet
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsCreateCampaignOpen(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Call, Text or Email Campaign</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {categoryCampaigns.map((camp) => {
                    const ch = getChannelBadge(camp.channel);
                    const ChIcon = ch.icon;
                    const isExpanded = expandedCampaignIds.has(camp.id);
                    const isRunning = executingCampaignId === camp.id;
                    const stats = computeCampaignAnalytics(camp);
                    return (
                      <div
                        key={camp.id}
                        className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden"
                      >
                        <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 shrink-0 ${ch.cls}`}>
                              <ChIcon className="w-3.5 h-3.5" />
                              <span>{ch.label}</span>
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-xs font-extrabold text-slate-900 truncate">
                                  {camp.name}
                                </h3>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.2 rounded-full border ${
                                    camp.status === "running"
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                      : camp.status === "paused"
                                      ? "bg-amber-50 text-amber-700 border-amber-200"
                                      : "bg-slate-100 text-slate-600 border-slate-200"
                                  }`}
                                >
                                  {camp.status}
                                </span>
                                {camp.channel === "call" && camp.config?.enableTzWindow && (
                                  <span className="text-[10px] font-semibold px-2 py-0.2 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    TZ {camp.config.tzWindowStart || "09:00"}–{camp.config.tzWindowEnd || "18:00"}
                                  </span>
                                )}
                                {camp.channel === "text" && camp.config?.sendIntervalSeconds && (
                                  <span className="text-[10px] font-semibold px-2 py-0.2 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                                    Gap: {camp.config.sendIntervalSeconds}s
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                <span>Category: <strong className="text-slate-700">{camp.categoryName || "Unassigned"}</strong></span>
                                {camp.createdByName && (
                                  <span>By <strong className="text-slate-700">{camp.createdByName}</strong></span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Rich Channel-Specific Campaign Stats */}
                          <div className="flex items-center gap-3 text-[11px]">
                            <div className="text-center">
                              <span className="font-black text-slate-900 block">{camp.executedCount}</span>
                              <span className="text-[9px] text-slate-400 uppercase font-bold">
                                {camp.channel === "call" ? "Dials" : "Sent"}
                              </span>
                            </div>

                            {camp.channel === "call" && (
                              <>
                                <div className="text-center">
                                  <span className="font-black text-emerald-700 block">{stats.accepted}</span>
                                  <span className="text-[9px] text-slate-400 uppercase font-bold">Accepted</span>
                                </div>
                                <div className="text-center">
                                  <span className="font-black text-indigo-700 block">{stats.callbacks}</span>
                                  <span className="text-[9px] text-slate-400 uppercase font-bold">Call Later</span>
                                </div>
                                <div className="text-center">
                                  <span className="font-black text-rose-700 block">{stats.declined}</span>
                                  <span className="text-[9px] text-slate-400 uppercase font-bold">Declined</span>
                                </div>
                                {stats.avgDurationSec > 0 && (
                                  <div className="text-center">
                                    <span className="font-black text-slate-700 block">{stats.avgDurationSec}s</span>
                                    <span className="text-[9px] text-slate-400 uppercase font-bold">Avg Dur</span>
                                  </div>
                                )}
                              </>
                            )}

                            {camp.channel === "text" && (
                              <>
                                <div className="text-center">
                                  <span className="font-black text-sky-700 block">{camp.connectedOrDeliveredCount}</span>
                                  <span className="text-[9px] text-slate-400 uppercase font-bold">Delivered</span>
                                </div>
                                <div className="text-center">
                                  <span className="font-black text-indigo-700 block">{camp.repliedOrPositiveCount}</span>
                                  <span className="text-[9px] text-slate-400 uppercase font-bold">Replies/Pos</span>
                                </div>
                              </>
                            )}

                            {camp.channel === "email" && (
                              <>
                                <div className="text-center">
                                  <span className="font-black text-emerald-700 block">
                                    {stats.openedCount} ({stats.openRatePct}%)
                                  </span>
                                  <span className="text-[9px] text-slate-400 uppercase font-bold">Opened</span>
                                </div>
                                <div className="text-center">
                                  <span className="font-black text-indigo-700 block">
                                    {stats.clickedCount} ({stats.clickRatePct}%)
                                  </span>
                                  <span className="text-[9px] text-slate-400 uppercase font-bold">Clicked</span>
                                </div>
                                <div className="text-center">
                                  <span className="font-black text-violet-700 block">{camp.repliedOrPositiveCount}</span>
                                  <span className="text-[9px] text-slate-400 uppercase font-bold">Replies</span>
                                </div>
                              </>
                            )}
                          </div>

                          {/* Working Action Buttons */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isRunning || camp.status === "paused"}
                              onClick={() => handleExecuteCampaign(camp)}
                              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
                            >
                              {isRunning ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : camp.channel === "call" ? (
                                <PhoneCall className="w-3.5 h-3.5 text-emerald-200" />
                              ) : (
                                <Send className="w-3.5 h-3.5 text-indigo-100" />
                              )}
                              <span>
                                {camp.channel === "call"
                                  ? `Open Power Dialer (${activeExecutionPool.length})`
                                  : camp.channel === "text"
                                  ? `Run Text Queue (${activeExecutionPool.length})`
                                  : `Run / Preview Emails (${activeExecutionPool.length})`}
                              </span>
                            </button>

                            {(currentUser?.role === "owner" || currentUser?.role === "sales_lead") && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCampaign(camp);
                                    setIsCreateCampaignOpen(true);
                                  }}
                                  className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                                  title="Edit campaign settings"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  disabled={togglingCampaignId === camp.id}
                                  onClick={() => handleToggleCampaignStatus(camp)}
                                  className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                                  title={togglingCampaignId === camp.id ? "Updating..." : camp.status === "paused" ? "Resume campaign" : "Pause campaign"}
                                >
                                  {togglingCampaignId === camp.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                                  ) : camp.status === "paused" ? (
                                    <Play className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Pause className="w-3.5 h-3.5 text-amber-600" />
                                  )}
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => toggleExpandCampaign(camp.id)}
                              className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                              title="View script & execution history"
                            >
                              <ChevronRight
                                className={`w-3.5 h-3.5 transition-transform ${isExpanded ? "rotate-90" : ""}`}
                              />
                            </button>

                            {currentUser?.role === "owner" && (
                              <button
                                type="button"
                                disabled={deletingCampaignId === camp.id}
                                onClick={() => handleDeleteCampaign(camp)}
                                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-100 disabled:cursor-wait"
                                title={deletingCampaignId === camp.id ? "Deleting campaign..." : "Delete campaign"}
                              >
                                {deletingCampaignId === camp.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="p-4 border-t border-slate-100 bg-slate-50/70 space-y-3 text-xs">
                            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                Campaign Configuration &amp; Content
                              </span>
                              {camp.channel === "email" && (
                                camp.config?.emailMode === "ai_personalized" ? (
                                  <>
                                    <div className="flex items-center gap-1.5 font-bold text-indigo-800">
                                      <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                                      <span>AI Personalization Mode (1-to-1 per Lead)</span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 whitespace-pre-wrap">
                                      <strong>Brief:</strong> {camp.config?.aiPurpose || "Dynamic per-lead outreach"}
                                    </p>
                                  </>
                                ) : (
                                  <>
                                    <div className="font-bold text-slate-900">
                                      Subject: {camp.config?.subject}
                                    </div>
                                    <p className="text-[11px] text-slate-600 whitespace-pre-wrap">
                                      {stripHtmlToText(String(camp.config?.body || ""))}
                                    </p>
                                  </>
                                )
                              )}
                              {camp.channel === "text" && (
                                <p className="text-[11px] text-slate-700 whitespace-pre-wrap">
                                  {Array.isArray(camp.config?.smsMessages) && camp.config.smsMessages.length > 0
                                    ? camp.config.smsMessages.join(" • ")
                                    : camp.config?.messageTemplate}
                                </p>
                              )}
                              {camp.channel === "call" && (
                                <div className="space-y-1">
                                  <div className="text-[11px] font-semibold text-slate-800">
                                    Objective: {camp.config?.callObjective || "Closing Consultation"} &bull; Cap: {camp.config?.maxCallAttempts || "Unlimited"} attempts &bull; Stats: {stats.accepted} Accepted, {stats.callbacks} Callback, {stats.noAns} No Ans/VM, {stats.declined} Declined
                                  </div>
                                  <p className="text-[11px] text-slate-600 whitespace-pre-wrap">
                                    {camp.config?.callScript}
                                  </p>
                                </div>
                              )}
                            </div>

                            {camp.executions && camp.executions.length > 0 && (
                              <div className="space-y-1.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                  Recent Execution Log ({camp.executions.length})
                                </span>
                                {camp.executions.slice(0, 12).map((ex) => (
                                  <div
                                    key={ex.id}
                                    className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                  >
                                    <div className="min-w-0 truncate flex items-center gap-1.5">
                                      <span className="font-bold text-slate-900">{ex.recipientContact || ex.leadId}</span>
                                      <span className="text-slate-300">&bull;</span>
                                      <span className="text-slate-700">{ex.outcome || ex.status}</span>
                                      {ex.durationSec ? (
                                        <span className="text-[10px] font-mono text-slate-500">({ex.durationSec}s)</span>
                                      ) : null}
                                      {ex.openedAt && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700">
                                          Opened
                                        </span>
                                      )}
                                      {ex.clickedAt && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700">
                                          Clicked
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      {(camp.channel === "text" || camp.channel === "email") && ex.status !== "skipped" && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const matchedLead = allLeads.find((l) => l.id === ex.leadId);
                                            if (!matchedLead) return;
                                              setInteractionModalContext({
                                              lead: matchedLead,
                                              approachingBrandId: camp.brandId || matchedLead.brandId,
                                              approachingBrandName:
                                                brands.find((b) => b.id === camp.brandId)?.name ||
                                                matchedLead.brandName,
                                              presetChannel: camp.channel === "email" ? "Email" : "Text / SMS",
                                              presetDirection: "inbound",
                                              presetType: camp.channel === "email" ? "email_received" : "sms_inbound",
                                              lockChannel: true,
                                              campaignId: camp.id,
                                              campaignName: camp.name,
                                              executionLogId: ex.id,
                                              titleOverride: `Log ${camp.channel === "email" ? "Email" : "Text"} Outcome — ${matchedLead.authorName}`,
                                            });
                                          }}
                                          className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700 cursor-pointer"
                                        >
                                          Log Reply / Outcome
                                        </button>
                                      )}
                                      <span className="text-[10px] text-slate-400">
                                        {allLeads.find((l) => l.id === ex.leadId)?.brandName ||
                                          brands.find((b) => b.id === camp.brandId)?.name ||
                                          "General"}{" "}
                                        &bull; By {ex.actorName}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Category Create / Edit Modal */}
      {isCategoryModalOpen && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">
                  {editingCategory ? "Edit Category" : "Create Campaign Category"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveCategory} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category Name *</label>
                  <input
                    type="text"
                    required
                    value={categoryNameInput}
                    onChange={(e) => setCategoryNameInput(e.target.value)}
                    placeholder="e.g. Price Objections, Manuscript Half-Done, Warm Callbacks..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Notes (Optional)</label>
                  <input
                    type="text"
                    value={categoryDescInput}
                    onChange={(e) => setCategoryDescInput(e.target.value)}
                    placeholder="Optional targeting notes..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsCategoryModalOpen(false)}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCategory || !categoryNameInput.trim()}
                    className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {isSavingCategory ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    <span>{editingCategory ? "Save Category" : "Create Category"}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </Portal>
      )}

      {/* Multi-Channel Campaign Creation / Edit Modal */}
      <CreateCampaignModal
        isOpen={isCreateCampaignOpen}
        onClose={() => {
          setIsCreateCampaignOpen(false);
          setEditingCampaign(null);
        }}
        categories={categories}
        defaultCategoryId={selectedCategoryId === "unassigned" ? null : selectedCategoryId}
        brands={brands}
        editingCampaign={editingCampaign}
        onCreated={async (created) => {
          toast.success(
            editingCampaign
              ? `Updated "${created.name}"`
              : `Campaign "${created.name}" created`
          );
          setEditingCampaign(null);
          setWorkspaceTab("campaigns");
          if (created.categoryId) setSelectedCategoryId(created.categoryId);
          else setSelectedCategoryId("unassigned");
          await loadAllData();
        }}
      />

      {/* Interactive Power Dialer & Call Outcome Modal */}
      <PowerDialerModal
        isOpen={dialerState.isOpen}
        onClose={() => setDialerState({ isOpen: false, campaign: null, initialLeadId: null })}
        campaign={dialerState.campaign}
        leads={activeExecutionPool}
        initialLeadId={dialerState.initialLeadId}
        users={users}
        currentPersona={currentPersona}
        onExecuted={loadAllData}
      />

      {/* Automated One-After-Another Text / SMS Sequence Runner */}
      <SmsRunnerModal
        isOpen={Boolean(smsRunnerCampaign)}
        onClose={() => setSmsRunnerCampaign(null)}
        campaign={smsRunnerCampaign}
        leads={activeExecutionPool}
        onExecuted={loadAllData}
      />

      {/* Email Drip, A/B Split, Live Preview & Throttled Runner */}
      <EmailRunnerModal
        isOpen={Boolean(emailRunnerCampaign)}
        onClose={() => setEmailRunnerCampaign(null)}
        campaign={emailRunnerCampaign}
        leads={activeExecutionPool}
        onExecuted={loadAllData}
      />

      {/* Timeline, Transcript & Interaction Modals */}
      {timelineModalLead && (
        <NegotiationTimelineModal
          isOpen={Boolean(timelineModalLead)}
          onClose={() => setTimelineModalLead(null)}
          lead={timelineModalLead}
          onOpenTranscript={() => setTranscriptModalLead(timelineModalLead)}
        />
      )}

      {transcriptModalLead && (
        <LeadTranscriptModal
          isOpen={Boolean(transcriptModalLead)}
          onClose={() => setTranscriptModalLead(null)}
          authorName={transcriptModalLead.authorName}
          brandName={transcriptModalLead.brandName}
          transcript={transcriptModalLead.chatHistory}
        />
      )}

      {interactionModalContext && (
        <LogInteractionModal
          isOpen={Boolean(interactionModalContext)}
          onClose={() => setInteractionModalContext(null)}
          lead={interactionModalContext.lead}
          currentPersonaName={currentPersona}
          approachingBrandId={interactionModalContext.approachingBrandId}
          approachingBrandName={interactionModalContext.approachingBrandName}
          presetChannel={interactionModalContext.presetChannel}
          presetDirection={interactionModalContext.presetDirection}
          presetType={interactionModalContext.presetType}
          lockChannel={interactionModalContext.lockChannel}
          campaignId={interactionModalContext.campaignId}
          campaignName={interactionModalContext.campaignName}
          executionLogId={interactionModalContext.executionLogId}
          titleOverride={interactionModalContext.titleOverride}
          onSaved={loadAllData}
        />
      )}
    </div>
  );
}
