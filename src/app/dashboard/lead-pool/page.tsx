"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useAuth } from "@/context/AuthContext";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import { useRealtime } from "@/context/RealtimeContext";
import { useToast } from "@/context/ToastContext";
import { NegotiationLead } from "@/types/radar";
import {
  getStoredNegotiationLeads,
  subscribeToLeadUpdates,
  saveStoredNegotiationLeads,
  claimLeadsToCampaigns,
  mapDbLeadToNegotiationLead,
} from "@/utils/leadStorage";
import { NegotiationTimelineModal } from "@/components/radar/NegotiationTimelineModal";
import { ExpandableLeadCardDetails } from "@/components/radar/ExpandableLeadCardDetails";
import { LeadTranscriptModal } from "@/components/radar/LeadTranscriptModal";
import { ClaimLeadModal, ClaimDestinationPayload } from "@/components/radar/ClaimLeadModal";
import { Skeleton, ErrorStateCard } from "@/components/common/Skeleton";
import { useTaxonomies } from "@/hooks/useTaxonomies";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { CONTACT_ROLE_GROUPS, WORD_COUNT_STATUS_OPTIONS } from "@/lib/taxonomies";
import {
  Snowflake,
  UserCheck,
  Search,
  Loader2,
  CheckSquare,
  Square,
  ChevronRight,
  Trophy,
  SlidersHorizontal,
  RotateCcw,
  X,
} from "lucide-react";

export default function LeadPoolPage() {
  const { currentUser, users, brands } = useAuth();
  const { on } = useRealtime();
  const toast = useToast();
  const {
    genresList,
    publishingFormatsList,
    publishingPlatformsList,
    bookStageCategoriesList,
    servicesList,
    purchaseIntentOptionsList,
    refreshTaxonomies,
  } = useTaxonomies();

  const currentPersona =
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : null) ||
    currentUser?.realFullName ||
    "Closer";

  const [allLeads, setAllLeads] = useState<NegotiationLead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isClaiming, setIsClaiming] = useState(false);
  const [claimingSingleId, setClaimingSingleId] = useState<string | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [expandedLeadIds, setExpandedLeadIds] = useState<Set<string>>(new Set());
  const [poolTab, setPoolTab] = useState<"unclosed" | "sold">("unclosed");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Core & Advanced Filter State (synced dynamically with Settings taxonomies & Add Lead fields)
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [selectedTicket, setSelectedTicket] = useState("all");
  const [minDealValue, setMinDealValue] = useState("");
  const [maxDealValue, setMaxDealValue] = useState("");

  // Contact & Location
  const [filterContactType, setFilterContactType] = useState<"all" | "author_only" | "rep_business">("all");
  const [filterClientRole, setFilterClientRole] = useState("all");
  const [filterCountry, setFilterCountry] = useState("all");
  const [filterTimeZone, setFilterTimeZone] = useState("all");
  const [filterCityState, setFilterCityState] = useState("");

  // Manuscript & Book Specs (Settings-Driven)
  const [filterGenre, setFilterGenre] = useState("all");
  const [filterPlatform, setFilterPlatform] = useState("all");
  const [filterFormat, setFilterFormat] = useState("all");
  const [filterService, setFilterService] = useState("all");
  const [filterWordCountStatus, setFilterWordCountStatus] = useState("all");
  const [filterBookCount, setFilterBookCount] = useState("all");
  const [filterBookStages, setFilterBookStages] = useState<Record<string, string>>({});

  // Deal Economics & Purchase Intent (Settings-Driven)
  const [filterPaymentType, setFilterPaymentType] = useState("all");
  const [filterPurchaseIntent, setFilterPurchaseIntent] = useState("all");
  const [filterPurchaseDateWindow, setFilterPurchaseDateWindow] = useState("all");

  // Pool Release & Reachability
  const [selectedReason, setSelectedReason] = useState("all");
  const [filterReleasedBy, setFilterReleasedBy] = useState("all");
  const [filterReachability, setFilterReachability] = useState("all");

  const [timelineModalLead, setTimelineModalLead] = useState<NegotiationLead | null>(null);
  const [transcriptModalLead, setTranscriptModalLead] = useState<NegotiationLead | null>(null);
  const [claimModalLeads, setClaimModalLeads] = useState<NegotiationLead[] | null>(null);

  const resetAllFilters = () => {
    setSearchQuery("");
    setSelectedBrand("all");
    setSelectedTicket("all");
    setMinDealValue("");
    setMaxDealValue("");
    setFilterContactType("all");
    setFilterClientRole("all");
    setFilterCountry("all");
    setFilterTimeZone("all");
    setFilterCityState("");
    setFilterGenre("all");
    setFilterPlatform("all");
    setFilterFormat("all");
    setFilterService("all");
    setFilterWordCountStatus("all");
    setFilterBookCount("all");
    setFilterBookStages({});
    setFilterPaymentType("all");
    setFilterPurchaseIntent("all");
    setFilterPurchaseDateWindow("all");
    setSelectedReason("all");
    setFilterReleasedBy("all");
    setFilterReachability("all");
  };

  const toggleExpand = (id: string) => {
    setExpandedLeadIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectLead = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedLeadIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const fetchLeadsFromApi = async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch("/api/leads");
      const data = await safeParseResponseJson(res);
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, "Failed to load Lead Pool.", data));
      }
      if (data?.success && Array.isArray(data.leads)) {
        const dbLeads: NegotiationLead[] = data.leads.map(mapDbLeadToNegotiationLead);
        saveStoredNegotiationLeads(dbLeads);
        setAllLeads(dbLeads);
      } else if (data?.error) {
        throw new Error(getFriendlyErrorMessage(data.error, "Failed to load Lead Pool."));
      }
    } catch (err: any) {
      console.error("Failed to load leads from DB in pool:", err);
      setFetchError(getFriendlyErrorMessage(err, "Failed to load Lead Pool."));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setAllLeads(getStoredNegotiationLeads());
    fetchLeadsFromApi();
    refreshTaxonomies();

    const unsubscribe = subscribeToLeadUpdates(leads => {
      setAllLeads(leads);
    });
    const unsubWs = on("lead:updated", () => {
      fetchLeadsFromApi();
    });
    return () => {
      unsubscribe();
      unsubWs();
    };
  }, [on, refreshTaxonomies]);

  // Filter Pool Leads by Tab
  const unclosedLeads = useMemo(
    () => allLeads.filter(l => l.pipelineStage === "Cold Lead Pool"),
    [allLeads]
  );
  const soldLeads = useMemo(
    () => allLeads.filter(l => l.pipelineStage === "Closed-Won"),
    [allLeads]
  );

  const currentTabLeads = poolTab === "unclosed" ? unclosedLeads : soldLeads;

  // Dynamic options derived from both Settings & current pool dataset
  const brandOptions = useMemo(() => {
    const set = new Set<string>(brands.map(b => b.name).filter(Boolean));
    currentTabLeads.forEach(l => l.brandName && set.add(l.brandName));
    return Array.from(set);
  }, [brands, currentTabLeads]);

  const genreOptions = useMemo(() => {
    const set = new Set<string>(genresList);
    currentTabLeads.forEach(l => l.genre && set.add(l.genre));
    return Array.from(set);
  }, [genresList, currentTabLeads]);

  const countryOptions = useMemo(() => {
    const set = new Set<string>(["United States", "Canada", "United Kingdom"]);
    currentTabLeads.forEach(l => l.locationCountry && set.add(l.locationCountry));
    return Array.from(set);
  }, [currentTabLeads]);

  const timeZoneOptions = useMemo(() => {
    const set = new Set<string>(["EST", "CST", "MST", "PST", "GMT", "AST"]);
    currentTabLeads.forEach(l => l.timeZone && set.add(l.timeZone));
    return Array.from(set);
  }, [currentTabLeads]);

  const releaseReasonOptions = useMemo(() => {
    const set = new Set<string>();
    unclosedLeads.forEach(l => l.releaseReason && set.add(l.releaseReason));
    return Array.from(set);
  }, [unclosedLeads]);

  const releasedByOptions = useMemo(() => {
    const set = new Set<string>();
    currentTabLeads.forEach(l => (l.releasedByPersona || l.closerPersona) && set.add(l.releasedByPersona || l.closerPersona));
    return Array.from(set);
  }, [currentTabLeads]);

  const purchaseIntentOptions = useMemo(() => {
    const set = new Set<string>(purchaseIntentOptionsList.map(o => o.label));
    currentTabLeads.forEach(l => l.purchaseIntent && set.add(l.purchaseIntent));
    return Array.from(set);
  }, [purchaseIntentOptionsList, currentTabLeads]);

  const activeFilters = useMemo(() => {
    const list: { key: string; label: string; clear: () => void }[] = [];
    if (selectedBrand !== "all") list.push({ key: "brand", label: `Brand: ${selectedBrand}`, clear: () => setSelectedBrand("all") });
    if (selectedTicket !== "all") list.push({ key: "ticket", label: `Ticket: ${selectedTicket}`, clear: () => setSelectedTicket("all") });
    if (minDealValue) list.push({ key: "minDeal", label: `Min: $${minDealValue}`, clear: () => setMinDealValue("") });
    if (maxDealValue) list.push({ key: "maxDeal", label: `Max: $${maxDealValue}`, clear: () => setMaxDealValue("") });
    if (filterContactType !== "all") {
      list.push({
        key: "contactType",
        label: filterContactType === "author_only" ? "Direct Author" : "Rep / Business",
        clear: () => setFilterContactType("all"),
      });
    }
    if (filterClientRole !== "all") list.push({ key: "role", label: `Role: ${filterClientRole}`, clear: () => setFilterClientRole("all") });
    if (filterCountry !== "all") list.push({ key: "country", label: `Country: ${filterCountry}`, clear: () => setFilterCountry("all") });
    if (filterTimeZone !== "all") list.push({ key: "tz", label: `TZ: ${filterTimeZone}`, clear: () => setFilterTimeZone("all") });
    if (filterCityState.trim()) list.push({ key: "city", label: `Location: ${filterCityState}`, clear: () => setFilterCityState("") });
    if (filterGenre !== "all") list.push({ key: "genre", label: `Genre: ${filterGenre}`, clear: () => setFilterGenre("all") });
    if (filterPlatform !== "all") list.push({ key: "platform", label: `Platform: ${filterPlatform}`, clear: () => setFilterPlatform("all") });
    if (filterFormat !== "all") list.push({ key: "format", label: `Format: ${filterFormat}`, clear: () => setFilterFormat("all") });
    if (filterService !== "all") list.push({ key: "service", label: `Service: ${filterService}`, clear: () => setFilterService("all") });
    if (filterWordCountStatus !== "all") list.push({ key: "wc", label: `Words: ${filterWordCountStatus}`, clear: () => setFilterWordCountStatus("all") });
    if (filterBookCount !== "all") list.push({ key: "books", label: `Books: ${filterBookCount}+`, clear: () => setFilterBookCount("all") });
    Object.entries(filterBookStages).forEach(([catName, opt]) => {
      if (opt && opt !== "all") {
        list.push({
          key: `stage_${catName}`,
          label: `${catName}: ${opt}`,
          clear: () =>
            setFilterBookStages(prev => {
              const next = { ...prev };
              delete next[catName];
              return next;
            }),
        });
      }
    });
    if (filterPaymentType !== "all") list.push({ key: "payment", label: `Payment: ${filterPaymentType}`, clear: () => setFilterPaymentType("all") });
    if (filterPurchaseIntent !== "all") list.push({ key: "intent", label: `Intent: ${filterPurchaseIntent}`, clear: () => setFilterPurchaseIntent("all") });
    if (filterPurchaseDateWindow !== "all") list.push({ key: "pdate", label: `Buy Date: ${filterPurchaseDateWindow}`, clear: () => setFilterPurchaseDateWindow("all") });
    if (selectedReason !== "all") list.push({ key: "reason", label: `Reason: ${selectedReason}`, clear: () => setSelectedReason("all") });
    if (filterReleasedBy !== "all") list.push({ key: "rep", label: `Released By: ${filterReleasedBy}`, clear: () => setFilterReleasedBy("all") });
    if (filterReachability !== "all") list.push({ key: "reach", label: `Contactable: ${filterReachability}`, clear: () => setFilterReachability("all") });
    return list;
  }, [
    selectedBrand, selectedTicket, minDealValue, maxDealValue,
    filterContactType, filterClientRole, filterCountry, filterTimeZone, filterCityState,
    filterGenre, filterPlatform, filterFormat, filterService, filterWordCountStatus,
    filterBookCount, filterBookStages, filterPaymentType, filterPurchaseIntent,
    filterPurchaseDateWindow, selectedReason, filterReleasedBy, filterReachability,
  ]);

  const filteredLeads = useMemo(() => {
    const nowMs = Date.now();
    return currentTabLeads.filter(lead => {
      if (selectedBrand !== "all" && (lead.brandName || "").toLowerCase() !== selectedBrand.toLowerCase()) {
        return false;
      }

      if (poolTab === "unclosed" && selectedReason !== "all") {
        const combined = `${lead.releaseReason || ""} ${lead.handOffNotes || ""} ${lead.keyHurdleNote || ""}`.toLowerCase();
        if (selectedReason === "price") {
          if (!combined.includes("price") && !combined.includes("budget") && !combined.includes("cost") && !combined.includes("deposit")) return false;
        } else if (selectedReason === "manuscript") {
          if (!combined.includes("manuscript") && !combined.includes("draft") && !combined.includes("writing")) return false;
        } else if (selectedReason === "ghosted") {
          if (!combined.includes("ghost") && !combined.includes("unresponsive") && !combined.includes("cold") && !combined.includes("stalled")) return false;
        } else if (selectedReason === "timing") {
          if (!combined.includes("spouse") && !combined.includes("timing") && !combined.includes("timeline") && !combined.includes("later") && !combined.includes("hold")) return false;
        } else if ((lead.releaseReason || "").toLowerCase() !== selectedReason.toLowerCase()) {
          return false;
        }
      }

      if (selectedTicket === "high" && lead.dealValue < 4000) return false;
      if (selectedTicket === "mid" && (lead.dealValue < 2500 || lead.dealValue >= 4000)) return false;
      if (selectedTicket === "intro" && (lead.dealValue >= 2500 || lead.dealValueStatus === "tbd" || lead.dealValueStatus === "na")) return false;
      if (selectedTicket === "tbd" && lead.dealValueStatus !== "tbd" && lead.dealValueStatus !== "na") return false;

      if (minDealValue.trim() !== "" && lead.dealValue < Number(minDealValue)) return false;
      if (maxDealValue.trim() !== "" && lead.dealValue > Number(maxDealValue)) return false;

      if (filterContactType === "author_only" && lead.isAuthor === false) return false;
      if (filterContactType === "rep_business" && lead.isAuthor !== false) return false;
      if (filterClientRole !== "all" && (lead.clientRole || "Author") !== filterClientRole) return false;

      if (filterCountry !== "all" && !(lead.locationCountry || "").toLowerCase().includes(filterCountry.toLowerCase())) return false;
      if (filterTimeZone !== "all" && (lead.timeZone || "").toUpperCase() !== filterTimeZone.toUpperCase()) return false;
      if (filterCityState.trim()) {
        const needle = filterCityState.trim().toLowerCase();
        const locStr = `${lead.locationCity || ""} ${lead.locationState || ""} ${lead.locationStateOrCountry || ""}`.toLowerCase();
        if (!locStr.includes(needle)) return false;
      }

      if (filterGenre !== "all") {
        const bookGenres = (lead.books || []).map(b => (b.genre || "").toLowerCase());
        if ((lead.genre || "").toLowerCase() !== filterGenre.toLowerCase() && !bookGenres.includes(filterGenre.toLowerCase())) {
          return false;
        }
      }

      if (filterPlatform !== "all") {
        const plats = new Set<string>([
          ...(lead.publishingPlatforms || []),
          ...(lead.books || []).flatMap(b => b.publishingPlatforms || []),
        ]);
        if (!plats.has(filterPlatform)) return false;
      }

      if (filterFormat !== "all") {
        const fmts = new Set<string>([
          ...(lead.publishingFormats || []),
          ...(lead.books || []).flatMap(b => b.publishingFormats || []),
        ]);
        if (!fmts.has(filterFormat)) return false;
      }

      if (filterService !== "all") {
        if (!(lead.servicesSelected || []).includes(filterService)) return false;
      }

      if (filterWordCountStatus !== "all" && (lead.wordCountStatus || "known") !== filterWordCountStatus) {
        return false;
      }

      if (filterBookCount !== "all") {
        const count = (lead.books || []).length || 1;
        const targetCount = Number(filterBookCount);
        if (targetCount === 1 && count !== 1) return false;
        if (targetCount > 1 && count < targetCount) return false;
      }

      for (const [catName, expectedOpt] of Object.entries(filterBookStages)) {
        if (!expectedOpt || expectedOpt === "all") continue;
        const leadStageVal = lead.bookStages?.[catName];
        const bookStageMatches = (lead.books || []).some(b => b.bookStages?.[catName] === expectedOpt);
        if (leadStageVal !== expectedOpt && !bookStageMatches) return false;
      }

      if (filterPaymentType !== "all") {
        if (filterPaymentType === "plan_tbd") {
          if (lead.paymentType !== "plan" || !lead.paymentPlanTbd) return false;
        } else if ((lead.paymentType || "full") !== filterPaymentType) {
          return false;
        }
      }

      if (filterPurchaseIntent !== "all" && (lead.purchaseIntent || "") !== filterPurchaseIntent) {
        return false;
      }

      if (filterPurchaseDateWindow !== "all") {
        const rawDate = lead.expectedPurchaseDate;
        const ts = rawDate ? new Date(rawDate).getTime() : NaN;
        if (filterPurchaseDateWindow === "has_date" && Number.isNaN(ts)) return false;
        if (filterPurchaseDateWindow === "within_7d") {
          if (Number.isNaN(ts) || ts < nowMs || ts > nowMs + 7 * 86400000) return false;
        }
        if (filterPurchaseDateWindow === "within_30d") {
          if (Number.isNaN(ts) || ts < nowMs || ts > nowMs + 30 * 86400000) return false;
        }
        if (filterPurchaseDateWindow === "overdue") {
          if (Number.isNaN(ts) || ts >= nowMs) return false;
        }
      }

      if (filterReleasedBy !== "all") {
        const rep = lead.releasedByPersona || lead.closerPersona || "";
        if (rep !== filterReleasedBy) return false;
      }

      if (filterReachability === "has_phone" && !lead.phoneNumber?.trim()) return false;
      if (filterReachability === "has_email" && (!lead.emailAddress?.trim() || !lead.emailAddress.includes("@"))) return false;
      if (filterReachability === "callable" && (!lead.phoneNumber?.trim() || lead.doNotCall)) return false;
      if (filterReachability === "emailable" && (!lead.emailAddress?.trim() || !lead.emailAddress.includes("@") || lead.emailOptOut)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const bookTitles = (lead.books || []).map(b => b.title || "").join(" ");
        const haystack = [
          lead.authorName,
          lead.authorNameActual,
          lead.businessName,
          lead.referenceNumber,
          lead.phoneNumber,
          lead.emailAddress,
          lead.locationCity,
          lead.locationState,
          lead.locationCountry,
          lead.genre,
          bookTitles,
          lead.closerPersona,
          lead.releasedByPersona,
          lead.releaseReason,
          lead.handOffNotes,
          lead.keyHurdleNote,
          lead.purchaseIntent,
          lead.expectedPurchaseNote,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    currentTabLeads, poolTab, selectedBrand, selectedReason, selectedTicket, minDealValue, maxDealValue,
    filterContactType, filterClientRole, filterCountry, filterTimeZone, filterCityState,
    filterGenre, filterPlatform, filterFormat, filterService, filterWordCountStatus,
    filterBookCount, filterBookStages, filterPaymentType, filterPurchaseIntent,
    filterPurchaseDateWindow, filterReleasedBy, filterReachability, searchQuery,
  ]);

  const isAllFilteredSelected = filteredLeads.length > 0 && filteredLeads.every(l => selectedLeadIds.has(l.id));

  const toggleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      setSelectedLeadIds(prev => {
        const next = new Set(prev);
        filteredLeads.forEach(l => next.delete(l.id));
        return next;
      });
    } else {
      setSelectedLeadIds(prev => {
        const next = new Set(prev);
        filteredLeads.forEach(l => next.add(l.id));
        return next;
      });
    }
  };

  const openClaimModalForIds = (targetLeadIds?: string[]) => {
    const idsToClaim = targetLeadIds || Array.from(selectedLeadIds);
    if (idsToClaim.length === 0) return;
    const idSet = new Set(idsToClaim);
    const leadsToClaim = currentTabLeads.filter(l => idSet.has(l.id));
    if (leadsToClaim.length > 0) {
      setClaimModalLeads(leadsToClaim);
    }
  };

  const handleConfirmClaimModal = async (payload: ClaimDestinationPayload) => {
    if (!claimModalLeads || claimModalLeads.length === 0) return;
    const idsToClaim = claimModalLeads.map(l => l.id);

    setIsClaiming(true);
    try {
      const res = await fetch("/api/leads/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadIds: idsToClaim,
          closerPersona: currentPersona,
          destination: payload.destination,
          categoryId: payload.categoryId,
          newCategoryName: payload.newCategoryName,
        }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        const updated = claimLeadsToCampaigns(
          idsToClaim,
          currentPersona,
          currentUser?.id,
          payload.destination,
          data.categoryId ?? null,
          data.categoryName ?? null
        );
        setAllLeads(updated);
        setSelectedLeadIds(prev => {
          const next = new Set(prev);
          idsToClaim.forEach(id => next.delete(id));
          return next;
        });
        const destText =
          payload.destination === "followups"
            ? "Follow-ups"
            : `Campaigns (${data.categoryName || "Unassigned"})`;
        toast.success(
          `Claimed ${idsToClaim.length} lead${idsToClaim.length > 1 ? "s" : ""} into ${destText}`
        );
        setClaimModalLeads(null);
        await fetchLeadsFromApi();
      } else {
        toast.error(data.error || "Failed to claim leads");
      }
    } catch (err) {
      console.error("Failed to claim leads:", err);
      toast.error("Failed to claim leads");
    } finally {
      setIsClaiming(false);
      setClaimingSingleId(null);
    }
  };

  return (
    <div className="space-y-3.5 max-w-7xl mx-auto pb-8">
      {/* 1. Clean Header Bar (No redundant top-right navigation buttons) */}
      <div className="flex items-center justify-between gap-3 pb-1 border-b border-slate-200/80">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
            <Snowflake className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              Lead Pool &amp; Archives
            </h1>
          </div>
        </div>
      </div>

      {/* 2. Compact Segmented Stage Tabs Bar (Identical to Follow-ups) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 py-1">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setPoolTab("unclosed")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              poolTab === "unclosed"
                ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
          >
            <Snowflake className={`w-3.5 h-3.5 ${poolTab === "unclosed" ? "text-sky-600" : "text-slate-400"}`} />
            <span>Available to Claim</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                poolTab === "unclosed" ? "bg-sky-100 text-sky-800" : "bg-slate-200 text-slate-600"
              }`}
            >
              {unclosedLeads.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPoolTab("sold")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              poolTab === "sold"
                ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
          >
            <Trophy className={`w-3.5 h-3.5 ${poolTab === "sold" ? "text-emerald-600" : "text-slate-400"}`} />
            <span>Closed-Won Deals</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                poolTab === "sold" ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
              }`}
            >
              {soldLeads.length}
            </span>
          </button>
        </div>

        {/* Batch Claim Bar when leads are checked */}
        {poolTab === "unclosed" && selectedLeadIds.size > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedLeadIds(new Set())}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              Clear ({selectedLeadIds.size})
            </button>
            <button
              type="button"
              disabled={isClaiming}
              onClick={() => openClaimModalForIds()}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold text-xs shadow-2xs transition flex items-center gap-1.5 cursor-pointer"
            >
              {isClaiming ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserCheck className="w-3.5 h-3.5" />
              )}
              <span>{isClaiming ? "Claiming..." : `Claim Selected (${selectedLeadIds.size})`}</span>
            </button>
          </div>
        )}
      </div>

      {/* 3. Compact Filter Bar + Minimalistic Expandable Advanced Filters Drawer */}
      <div className="p-2.5 rounded-xl bg-white border border-slate-200 shadow-2xs space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[220px] relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search name, business, book title, phone, email, city, ref..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 font-medium"
            />
          </div>

          <select
            value={selectedBrand}
            onChange={e => setSelectedBrand(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="all">All Brands</option>
            {brandOptions.map(brand => (
              <option key={brand} value={brand}>
                {brand}
              </option>
            ))}
          </select>

          <select
            value={selectedTicket}
            onChange={e => setSelectedTicket(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="all">All Deal Sizes</option>
            <option value="high">High Ticket ($4k+)</option>
            <option value="mid">Standard ($2.5k - $4k)</option>
            <option value="intro">Starter (&lt; $2.5k)</option>
            <option value="tbd">TBD / N/A</option>
          </select>

          <button
            type="button"
            onClick={() => setShowAdvancedFilters(v => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
              showAdvancedFilters || activeFilters.length > 0
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters{activeFilters.length > 0 ? ` (${activeFilters.length})` : ""}</span>
          </button>

          {(activeFilters.length > 0 || searchQuery.trim()) && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-1 cursor-pointer"
              title="Reset all filters"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}

          {poolTab === "unclosed" && filteredLeads.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="text-xs font-semibold text-slate-700 hover:text-slate-900 flex items-center gap-1.5 cursor-pointer py-1.5 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition ml-auto"
            >
              {isAllFilteredSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-slate-900" />
              ) : (
                <Square className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>{isAllFilteredSelected ? "Deselect All" : `Select All (${filteredLeads.length})`}</span>
            </button>
          )}
        </div>

        {/* Expandable Settings-Synced Advanced Filters */}
        {showAdvancedFilters && (
          <div className="pt-2.5 border-t border-slate-100 space-y-3 animate-in fade-in">
            {/* Group 1: Contact, Location & Timing */}
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                Contact Role &amp; Location
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                <select
                  value={filterContactType}
                  onChange={e => setFilterContactType(e.target.value as any)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Contact Type: All</option>
                  <option value="author_only">Direct Author Only</option>
                  <option value="rep_business">Representative / Family / Business</option>
                </select>

                <select
                  value={filterClientRole}
                  onChange={e => setFilterClientRole(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Contact Role: All</option>
                  {CONTACT_ROLE_GROUPS.map(grp => (
                    <optgroup key={grp.group} label={grp.group}>
                      {grp.options.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                <select
                  value={filterCountry}
                  onChange={e => setFilterCountry(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Country: All</option>
                  {countryOptions.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={filterTimeZone}
                  onChange={e => setFilterTimeZone(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Time Zone: All</option>
                  {timeZoneOptions.map(tz => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={filterCityState}
                  onChange={e => setFilterCityState(e.target.value)}
                  placeholder="City or State (e.g. Toronto, TX)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-800"
                />
              </div>
            </div>

            {/* Group 2: Manuscript & Book Projects (Settings-Synced) */}
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                Manuscript &amp; Book Projects (Synced with Settings)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <select
                  value={filterGenre}
                  onChange={e => setFilterGenre(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Genre: All</option>
                  {genreOptions.map(g => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>

                <select
                  value={filterPlatform}
                  onChange={e => setFilterPlatform(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Platform: All</option>
                  {publishingPlatformsList.map(pl => (
                    <option key={pl} value={pl}>
                      {pl}
                    </option>
                  ))}
                </select>

                <select
                  value={filterFormat}
                  onChange={e => setFilterFormat(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Format: All</option>
                  {publishingFormatsList.map(f => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>

                <select
                  value={filterService}
                  onChange={e => setFilterService(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Services: All</option>
                  {servicesList.map(s => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>

                <select
                  value={filterWordCountStatus}
                  onChange={e => setFilterWordCountStatus(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Word Count Status: All</option>
                  {WORD_COUNT_STATUS_OPTIONS.map(wc => (
                    <option key={wc.id} value={wc.id}>
                      {wc.label}
                    </option>
                  ))}
                </select>

                <select
                  value={filterBookCount}
                  onChange={e => setFilterBookCount(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Book Count: Any</option>
                  <option value="1">1 Book Only</option>
                  <option value="2">2+ Books (Multi-Book)</option>
                  <option value="3">3+ Books</option>
                </select>

                {/* Dynamic Book Stage Categories directly from Settings */}
                {bookStageCategoriesList.map(cat => (
                  <select
                    key={cat.id}
                    value={filterBookStages[cat.name] || "all"}
                    onChange={e => {
                      const val = e.target.value;
                      setFilterBookStages(prev => ({ ...prev, [cat.name]: val }));
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <option value="all">{cat.name}: All</option>
                    {cat.options.map(opt => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ))}
              </div>
            </div>

            {/* Group 3: Deal Economics, Purchase Intent & Pool Context */}
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                Deal Economics, Purchase Intent &amp; Pool Source
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <select
                  value={filterPaymentType}
                  onChange={e => setFilterPaymentType(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Payment Structure: All</option>
                  <option value="full">Full Payment</option>
                  <option value="plan">Payment Plan (All)</option>
                  <option value="plan_tbd">Payment Plan (Terms TBD)</option>
                  <option value="tbd">To Be Decided (TBD)</option>
                </select>

                <select
                  value={filterPurchaseIntent}
                  onChange={e => setFilterPurchaseIntent(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Purchase Intent: All</option>
                  {purchaseIntentOptions.map(intentLabel => (
                    <option key={intentLabel} value={intentLabel}>
                      {intentLabel}
                    </option>
                  ))}
                </select>

                <select
                  value={filterPurchaseDateWindow}
                  onChange={e => setFilterPurchaseDateWindow(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Expected Buy Date: Any</option>
                  <option value="has_date">Has Expected Buy Date</option>
                  <option value="within_7d">Expected Within 7 Days</option>
                  <option value="within_30d">Expected Within 30 Days</option>
                  <option value="overdue">Target Date Passed</option>
                </select>

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    value={minDealValue}
                    onChange={e => setMinDealValue(e.target.value)}
                    placeholder="Min $"
                    className="w-1/2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-800"
                  />
                  <input
                    type="number"
                    min={0}
                    value={maxDealValue}
                    onChange={e => setMaxDealValue(e.target.value)}
                    placeholder="Max $"
                    className="w-1/2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-800"
                  />
                </div>

                {poolTab === "unclosed" && (
                  <select
                    value={selectedReason}
                    onChange={e => setSelectedReason(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <option value="all">Release Reason: All</option>
                    <option value="price">Category: Price / Budget</option>
                    <option value="manuscript">Category: Manuscript Pending</option>
                    <option value="ghosted">Category: Cold / Unresponsive</option>
                    <option value="timing">Category: Timeline Delayed</option>
                    {releaseReasonOptions.map(r => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  value={filterReleasedBy}
                  onChange={e => setFilterReleasedBy(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Released By: All Reps</option>
                  {releasedByOptions.map(rep => (
                    <option key={rep} value={rep}>
                      {rep}
                    </option>
                  ))}
                </select>

                <select
                  value={filterReachability}
                  onChange={e => setFilterReachability(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Reachability: All</option>
                  <option value="callable">Callable (Phone &amp; Not DNC)</option>
                  <option value="emailable">Emailable (Email &amp; Not Opt-Out)</option>
                  <option value="has_phone">Has Phone Number</option>
                  <option value="has_email">Has Email Address</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Active Filter Chips + Filtered Count */}
        {(activeFilters.length > 0 || searchQuery.trim()) && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-bold text-slate-500 mr-1">
              Showing {filteredLeads.length} of {currentTabLeads.length}
            </span>
            {activeFilters.map(f => (
              <button
                key={f.key}
                type="button"
                onClick={f.clear}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer"
              >
                <span>{f.label}</span>
                <X className="w-3 h-3 text-slate-500" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4. Leads List (Identical row & card structure to Follow-ups) */}
      <div className="space-y-1.5">
        {isLoading ? (
          <div className="space-y-1.5 animate-in fade-in">
            {[1, 2, 3, 4].map(i => (
              <div
                key={i}
                className="rounded-2xl border border-slate-200 bg-white px-3 py-2.5 flex items-center justify-between gap-3 shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Skeleton className="w-5 h-5 rounded-lg shrink-0" />
                  <Skeleton className="w-28 h-4 rounded shrink-0" />
                  <Skeleton className="w-16 h-4 rounded-md shrink-0" />
                  <Skeleton className="w-20 h-4 rounded-md shrink-0" />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Skeleton className="w-16 h-4 rounded" />
                  <Skeleton className="w-20 h-6 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : fetchError ? (
          <ErrorStateCard
            title="Failed to Load Lead Pool"
            message={fetchError}
            onRetry={fetchLeadsFromApi}
          />
        ) : filteredLeads.length === 0 ? (
          <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-xs space-y-2 animate-in fade-in">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
              {poolTab === "unclosed" ? <Snowflake className="w-5 h-5" /> : <Trophy className="w-5 h-5" />}
            </div>
            <h3 className="text-xs font-extrabold text-slate-800">
              {poolTab === "unclosed"
                ? "No unclaimed leads in Lead Pool right now"
                : "No closed-won deals archived yet"}
            </h3>
            <p className="text-[11px] text-slate-500 max-w-md mx-auto">
              {poolTab === "unclosed"
                ? "When reps send cold leads to the pool from Follow-ups or Chats, they become available for anyone on the floor to claim here."
                : "Completed Closed-Won deals will also be listed here for archive reference."}
            </p>
          </div>
        ) : (
          filteredLeads.map(lead => {
            const isExpanded = expandedLeadIds.has(lead.id);
            const isSelected = selectedLeadIds.has(lead.id);
            const isSingleClaiming = isClaiming && claimingSingleId === lead.id;

            return (
              <div
                key={lead.id}
                className={`rounded-2xl border transition shadow-2xs overflow-hidden ${
                  poolTab === "sold"
                    ? "bg-emerald-50/30 border-emerald-200/80 hover:border-emerald-300"
                    : isSelected
                    ? "bg-slate-50 border-slate-400"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                {/* Thin Row Header (Identical geometry to Follow-ups) */}
                <div className="flex items-center justify-between px-3 py-1.5 gap-2">
                  {/* Left: Checkbox (unclosed only) + Expand Chevron + Name + Role + Brand + Read-Only Status Pill */}
                  <div className="flex items-center gap-2 min-w-0">
                    {poolTab === "unclosed" && (
                      <button
                        type="button"
                        onClick={e => toggleSelectLead(lead.id, e)}
                        className="text-slate-400 hover:text-slate-800 transition cursor-pointer p-0.5 shrink-0"
                        title={isSelected ? "Deselect lead" : "Select for batch claim"}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-slate-900" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleExpand(lead.id)}
                      className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition cursor-pointer shrink-0"
                      title={isExpanded ? "Collapse details" : "Expand details"}
                    >
                      <ChevronRight
                        className={`w-4 h-4 transition-transform duration-150 ${
                          isExpanded ? "rotate-90 text-slate-900" : ""
                        }`}
                      />
                    </button>

                    <span
                      onClick={() => toggleExpand(lead.id)}
                      className="font-extrabold text-xs text-slate-900 truncate cursor-pointer hover:text-indigo-600 transition"
                      title="Click to view lead details"
                    >
                      {lead.authorName}
                    </span>

                    {lead.isAuthor === false && (
                      <span
                        className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 shrink-0"
                        title={lead.authorNameActual ? `Representative for: ${lead.authorNameActual}` : "Representative / Corporate"}
                      >
                        {lead.clientRole || "Representative"}{lead.businessName ? ` • ${lead.businessName}` : ""}
                      </span>
                    )}

                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                      {lead.brandName}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold rounded-md px-2 py-0.5 border shrink-0 ${
                        poolTab === "unclosed"
                          ? "bg-sky-50 text-sky-800 border-sky-200"
                          : "bg-emerald-50 text-emerald-800 border-emerald-200"
                      }`}
                    >
                      {poolTab === "unclosed" ? "Lead Pool" : "Closed-Won"}
                    </span>

                    {lead.purchaseIntent && (
                      <span className="hidden sm:inline-flex items-center text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0 max-w-[150px] truncate">
                        {lead.purchaseIntent}
                      </span>
                    )}
                  </div>

                  {/* Middle: Pool Reason / Conversion Context */}
                  <div className="hidden md:flex items-center gap-2 flex-1 min-w-0 px-2 text-xs">
                    {poolTab === "unclosed" ? (
                      <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-600">
                        {lead.releasedByPersona && (
                          <span className="shrink-0">
                            Released by{" "}
                            <strong className="text-slate-800">
                              {formatRepFromStaffList(lead.releasedByPersona, users, lead.brandName)}
                            </strong>
                          </span>
                        )}
                        {lead.releaseReason && (
                          <>
                            {lead.releasedByPersona && <span className="text-slate-300">•</span>}
                            <span className="text-slate-500 truncate" title={lead.releaseReason}>
                              {lead.releaseReason}
                            </span>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 truncate text-[11px] text-emerald-800">
                        <span className="font-bold shrink-0">Converted:</span>
                        <span className="text-slate-700 truncate">
                          Deposit: ${lead.depositRequirement.toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Deal Value & Last Closer */}
                  <div className="hidden lg:flex items-center gap-1.5 text-right shrink-0 text-xs">
                    <span className="font-black text-emerald-700">
                      {lead.dealValueStatus === "tbd"
                        ? "TBD"
                        : lead.dealValueStatus === "na"
                        ? "N/A"
                        : `$${lead.dealValue.toLocaleString()}`}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      ({formatRepFromStaffList(lead.releasedByPersona || lead.closerPersona, users, lead.brandName, lead.closerId)})
                    </span>
                  </div>

                  {/* Right Actions (Claim Lead first before working on it) */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {poolTab === "unclosed" && (
                      <button
                        type="button"
                        disabled={isClaiming}
                        onClick={() => {
                          setClaimingSingleId(lead.id);
                          openClaimModalForIds([lead.id]);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold text-[11px] shadow-2xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
                        title="Claim this lead to unlock editing, follow-ups, and chat"
                      >
                        {isSingleClaiming ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <UserCheck className="w-3 h-3" />
                        )}
                        <span>{isSingleClaiming ? "Claiming..." : "Claim Lead"}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Lead Card Options (Identical structure to Follow-ups, read-only until claimed) */}
                {isExpanded && (
                  <ExpandableLeadCardDetails
                    lead={lead}
                    mode="lead_pool"
                    onOpenTranscript={(l) => setTranscriptModalLead(l)}
                    onOpenTimeline={(l) => setTimelineModalLead(l)}
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Unified Timeline Modal */}
      {timelineModalLead && (
        <NegotiationTimelineModal
          lead={timelineModalLead}
          isOpen={Boolean(timelineModalLead)}
          onClose={() => setTimelineModalLead(null)}
          onOpenTranscript={() => setTranscriptModalLead(timelineModalLead)}
        />
      )}

      {/* Full Conversation Transcript Modal */}
      {transcriptModalLead && (
        <LeadTranscriptModal
          isOpen={Boolean(transcriptModalLead)}
          onClose={() => setTranscriptModalLead(null)}
          authorName={transcriptModalLead.authorName}
          brandName={transcriptModalLead.brandName}
          transcript={transcriptModalLead.chatHistory}
        />
      )}

      {/* Claim Lead Destination & Category Modal */}
      {claimModalLeads && (
        <ClaimLeadModal
          isOpen={Boolean(claimModalLeads)}
          onClose={() => {
            setClaimModalLeads(null);
            setClaimingSingleId(null);
          }}
          leads={claimModalLeads}
          repDisplayName={formatRepFromStaffList(currentPersona, users, claimModalLeads[0]?.brandName, currentUser?.id)}
          isSubmitting={isClaiming}
          onConfirmClaim={handleConfirmClaimModal}
        />
      )}
    </div>
  );
}
