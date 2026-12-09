"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import {
  NegotiationLead,
  FollowupStep,
  FollowupChannel,
  PipelineStage,
} from "@/types/radar";
import {
  getStoredNegotiationLeads,
  saveStoredNegotiationLeads,
  subscribeToLeadUpdates,
  mapDbLeadToNegotiationLead,
} from "@/utils/leadStorage";
import { useRealtime } from "@/context/RealtimeContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { useToast } from "@/context/ToastContext";
import { LogFollowupModal, ScheduleFollowupPayload } from "@/components/radar/LogFollowupModal";
import { NegotiationTimelineModal } from "@/components/radar/NegotiationTimelineModal";
import { AddLeadModal } from "@/components/radar/AddLeadModal";
import { SnoozeLeadModal } from "@/components/radar/SnoozeLeadModal";
import { ExpandableLeadCardDetails } from "@/components/radar/ExpandableLeadCardDetails";
import { LeadTranscriptModal } from "@/components/radar/LeadTranscriptModal";
import { LogInteractionModal } from "@/components/radar/LogInteractionModal";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { Skeleton, ErrorStateCard } from "@/components/common/Skeleton";
import {
  Clock,
  Phone,
  Mail,
  MessageSquare,
  FileText,
  Search,
  Plus,
  ChevronRight,
  ChevronDown,
  BookOpen,
  Calendar,
  CreditCard,
  CheckCircle2,
  AlertCircle,
  Activity,
  Copy,
  Check,
  Loader2,
  Flame,
  Moon,
  Trophy,
  Play,
  Sparkles,
  CalendarDays,
  PauseCircle,
  HelpCircle,
  Edit3,
  Snowflake,
  X,
} from "lucide-react";

type MainPipelineStage = "active" | "snoozed" | "won";
type TimeFilter = "all" | "today" | "this_week" | "this_month" | "overdue" | "calls" | "emails" | "next_month" | "later";

function getChannelIcon(channel: FollowupChannel) {
  switch (channel) {
    case "Phone Call":
      return Phone;
    case "Email":
      return Mail;
    case "Text / SMS":
      return MessageSquare;
    case "Payment Follow-up":
      return CreditCard;
    case "Proposal / Contract Review":
      return FileText;
    default:
      return Clock;
  }
}

export default function FollowupsPage() {
  const router = useRouter();
  const { currentUser, users } = useAuth();
  const { on } = useRealtime();
  const toast = useToast();

  const currentPersona =
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : null) ||
    currentUser?.realFullName ||
    "Closer";

  // Negotiations State
  const [negotiations, setNegotiations] = useState<NegotiationLead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // 3 Primary Pipeline Stages: Active Follow-up vs Drafting / Cold Snooze vs Closed-Won
  const [mainStage, setMainStage] = useState<MainPipelineStage>("active");

  // Drawer Expand State
  const [expandedLeadIds, setExpandedLeadIds] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string) => {
    setExpandedLeadIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const formatScheduledAt = (d: any) => {
    if (!d) return "Scheduled";
    const dateObj = new Date(d);
    if (isNaN(dateObj.getTime())) return String(d);
    const isToday = new Date().toDateString() === dateObj.toDateString();
    const timeStr = dateObj.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (isToday) return `Today at ${timeStr}`;
    return `${dateObj.toLocaleDateString([], { month: "short", day: "numeric" })} at ${timeStr}`;
  };

  const loadLeadsFromApi = async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch("/api/leads");
      const data = await safeParseResponseJson(res);
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, "Failed to load leads from server.", data));
      }
      if (data?.success && Array.isArray(data.leads)) {
        const dbLeads: NegotiationLead[] = data.leads.map(mapDbLeadToNegotiationLead);

        saveStoredNegotiationLeads(dbLeads);
        setNegotiations(dbLeads);
      } else if (data?.error) {
        throw new Error(getFriendlyErrorMessage(data.error, "Failed to load negotiations from server."));
      }
    } catch (err: any) {
      console.error("Failed to load leads from DB:", err);
      setFetchError(getFriendlyErrorMessage(err, "Failed to load negotiations from server."));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setNegotiations(getStoredNegotiationLeads());
    loadLeadsFromApi();

    const unsubscribe = subscribeToLeadUpdates(leads => {
      setNegotiations(leads);
    });
    const unsubWsLead = on("lead:updated", () => {
      loadLeadsFromApi();
    });
    const unsubWsVisitor = on("visitor:update", (payload: any) => {
      if (payload?.leadId) {
        loadLeadsFromApi();
      }
    });
    return () => {
      unsubscribe();
      unsubWsLead();
      unsubWsVisitor();
    };
  }, [on]);

  // Search & Filters
  const [timeFilter, setTimeFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [selectedCloser, setSelectedCloser] = useState("all");

  // Modals state
  const [logModalLead, setLogModalLead] = useState<NegotiationLead | null>(null);
  const [timelineModalLead, setTimelineModalLead] = useState<NegotiationLead | null>(null);
  const [transcriptModalLead, setTranscriptModalLead] = useState<NegotiationLead | null>(null);
  const [interactionModalLead, setInteractionModalLead] = useState<NegotiationLead | null>(null);
  const [snoozeModalLead, setSnoozeModalLead] = useState<NegotiationLead | null>(null);
  const [poolModalLead, setPoolModalLead] = useState<NegotiationLead | null>(null);
  const [poolReason, setPoolReason] = useState<string>("Lead gone cold / unresponsive");
  const [poolHandOffNotes, setPoolHandOffNotes] = useState<string>("");
  const [isReleasingToPool, setIsReleasingToPool] = useState(false);
  const [isAddLeadOpen, setIsAddLeadOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<NegotiationLead | null>(null);

  // 1. STAGE CATEGORIZATION (Follow-ups only; excludes Lead Pool and Campaigns)
  const isActiveStage = (stg?: string) => {
    const s = (stg || "").toLowerCase();
    return (
      s === "hot assigned" ||
      s === "in negotiation" ||
      (!s.includes("snooze") &&
        !s.includes("drafting") &&
        !s.includes("won") &&
        !s.includes("sold") &&
        !s.includes("pool") &&
        !s.includes("campaign") &&
        !s.includes("newly claimed"))
    );
  };

  const isSnoozedStage = (stg?: string) => {
    const s = (stg || "").toLowerCase();
    return s.includes("snooze") || s.includes("drafting");
  };

  const isWonStage = (stg?: string) => {
    const s = (stg || "").toLowerCase();
    return s.includes("won") || s.includes("sold");
  };

  const activeLeads = negotiations.filter(n => isActiveStage(n.pipelineStage));
  const snoozedLeads = negotiations.filter(n => isSnoozedStage(n.pipelineStage));
  const wonLeads = negotiations.filter(n => isWonStage(n.pipelineStage));

  const totalWonRevenue = wonLeads.reduce((acc, l) => acc + (Number(l.dealValue) || 0), 0);
  const totalWonDeposit = wonLeads.reduce((acc, l) => acc + (Number(l.depositRequirement) || 0), 0);

  // Time Filter Helper
  const matchesTimeFilter = (lead: NegotiationLead, filter: string): boolean => {
    if (filter === "all") return true;

    if (filter === "calls") {
      return lead.nextStep?.channel === "Phone Call";
    }
    if (filter === "emails") {
      return lead.nextStep?.channel === "Email";
    }

    const now = new Date();
    const todayStr = now.toISOString().split("T")[0]; // YYYY-MM-DD

    const dayOfWeek = now.getDay();
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - dayOfWeek);
    startOfWeek.setHours(0, 0, 0, 0);

    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 7);
    endOfWeek.setHours(23, 59, 59, 999);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    if (mainStage === "snoozed") {
      if (!lead.expectedPurchaseDate) {
        return filter === "later";
      }
      const targetDate = new Date(lead.expectedPurchaseDate);
      if (isNaN(targetDate.getTime())) return filter === "later";

      if (filter === "this_month") {
        return targetDate >= startOfMonth && targetDate <= endOfMonth;
      }
      if (filter === "next_month") {
        const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        const nextMonthEnd = new Date(now.getFullYear(), now.getMonth() + 2, 0, 23, 59, 59, 999);
        return targetDate >= nextMonthStart && targetDate <= nextMonthEnd;
      }
      if (filter === "later") {
        const nextMonthEnd = new Date(now.getFullYear(), now.getMonth() + 2, 0, 23, 59, 59, 999);
        return targetDate > nextMonthEnd;
      }
      return true;
    }

    const rawDateStr = lead.nextStep?.scheduledAt || lead.followupSlaDeadline || "";
    const lowerStr = rawDateStr.toLowerCase();

    const isTodayText = lowerStr.includes("today");
    const isOverdueText = lowerStr.includes("overdue");
    const isTomorrowText = lowerStr.includes("tomorrow");

    if (filter === "today" && isTodayText) return true;
    if (filter === "overdue" && isOverdueText) return true;

    // Parse both ISO dates and formatted labels like "Dec 10 at 10:00 AM" or "Dec 10, 2026 at 10:00 AM"
    const normalizedDateInput = rawDateStr
      .replace(/\s+at\s+/i, " ")
      .replace(/^(today|tomorrow)\s*/i, "")
      .trim();
    let parsed = new Date(rawDateStr);
    if (isNaN(parsed.getTime()) && normalizedDateInput) {
      parsed = new Date(`${normalizedDateInput}, ${now.getFullYear()}`);
      if (isNaN(parsed.getTime())) {
        parsed = new Date(normalizedDateInput);
      }
    }
    const isValidDate = !isNaN(parsed.getTime());

    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (filter === "today") {
      return isValidDate && parsed >= startOfToday && parsed <= endOfToday;
    }

    if (filter === "overdue") {
      return isValidDate && parsed < startOfToday;
    }

    if (filter === "this_week") {
      if (isTodayText || isTomorrowText) return true;
      return isValidDate && parsed >= startOfWeek && parsed <= endOfWeek;
    }

    if (filter === "this_month") {
      if (isTodayText || isTomorrowText) return true;
      return isValidDate && parsed >= startOfMonth && parsed <= endOfMonth;
    }

    return true;
  };

  // Active counts for filter dropdown
  const dueTodayCount = activeLeads.filter(n => matchesTimeFilter(n, "today")).length;
  const dueWeekCount = activeLeads.filter(n => matchesTimeFilter(n, "this_week")).length;
  const dueMonthCount = activeLeads.filter(n => matchesTimeFilter(n, "this_month")).length;
  const overdueCount = activeLeads.filter(n => matchesTimeFilter(n, "overdue")).length;
  const scheduledCallsCount = activeLeads.filter(n => n.nextStep?.channel === "Phone Call").length;
  const emailsCount = activeLeads.filter(n => n.nextStep?.channel === "Email").length;

  // Filter leads based on current mainStage, timeFilter, brand, closer & search
  const currentPool =
    mainStage === "active"
      ? activeLeads
      : mainStage === "snoozed"
      ? snoozedLeads
      : wonLeads;

  const filteredLeads = currentPool.filter(n => {
    if (!matchesTimeFilter(n, timeFilter)) {
      return false;
    }

    if (selectedBrand !== "all" && !n.brandName.toLowerCase().includes(selectedBrand.toLowerCase())) {
      return false;
    }

    if (selectedCloser !== "all" && n.closerPersona !== selectedCloser) {
      return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = n.authorName.toLowerCase().includes(q);
      const matchPhone = n.phoneNumber.toLowerCase().includes(q);
      const matchEmail = n.emailAddress.toLowerCase().includes(q);
      const matchGenre = n.genre.toLowerCase().includes(q);
      const matchAction = n.nextStep?.plannedAction.toLowerCase().includes(q);
      const matchNote = n.expectedPurchaseNote?.toLowerCase().includes(q);
      const matchActualAuthor = n.authorNameActual?.toLowerCase().includes(q);
      const matchBusiness = n.businessName?.toLowerCase().includes(q);
      const matchIntent = n.purchaseIntent?.toLowerCase().includes(q);
      const matchRole = n.clientRole?.toLowerCase().includes(q);
      if (!matchName && !matchPhone && !matchEmail && !matchGenre && !matchAction && !matchNote && !matchActualAuthor && !matchBusiness && !matchIntent && !matchRole) {
        return false;
      }
    }

    return true;
  });

  // Universal Lead Relocation Handler (Move between Active, Snoozed, and Closed-Won)
  const handleMoveStage = async (leadId: string, targetStage: PipelineStage) => {
    const currentLead = negotiations.find(l => l.id === leadId);
    if (!currentLead) return;

    let patchBody: any = { pipelineStage: targetStage };

    if (isActiveStage(targetStage)) {
      // Reopening / waking to Active: restore SLA deadline & set a next touchpoint step
      patchBody.followupSlaDeadline = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      patchBody.newNextStep = {
        channel: "Phone Call",
        scheduledAt: "Tomorrow at 11:00 AM",
        plannedAction: isWonStage(currentLead.pipelineStage)
          ? "Reopened from Closed-Won — Resume active follow-up"
          : isSnoozedStage(currentLead.pipelineStage)
          ? "Woken from Drafting Snooze — Milestone reached"
          : "Active follow-up touchpoint",
      };
    } else if (isSnoozedStage(targetStage)) {
      // Moving to Snooze: pause SLA alarms
      patchBody.followupSlaDeadline = null;
      patchBody.expectedPurchaseDate = currentLead.expectedPurchaseDate || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
      patchBody.expectedPurchaseNote = currentLead.expectedPurchaseNote || "Awaiting manuscript milestone";
    } else if (isWonStage(targetStage)) {
      // Moving to Won: clear SLA alarms
      patchBody.followupSlaDeadline = null;
    }

    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patchBody),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to update lead stage."));
        return;
      }

      setNegotiations(prev => {
        const next = prev.map(l => {
          if (l.id !== leadId) return l;

          const stageHistoryStep: FollowupStep = {
            id: `flw-stage-${Date.now()}`,
            leadId: l.id,
            authorName: l.authorName,
            brandName: l.brandName,
            closerPersona: currentPersona,
            channel: "Proposal / Contract Review",
            scheduledAt: "Stage Updated",
            plannedAction: `Pipeline stage moved to ${targetStage}`,
            status: "completed",
            notes: `Moved from ${l.pipelineStage} to ${targetStage} by ${currentPersona}`,
            loggedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            createdAt: new Date().toISOString(),
          };

          const newNextStep = patchBody.newNextStep
            ? {
                id: `flw-next-${Date.now()}`,
                leadId: l.id,
                authorName: l.authorName,
                brandName: l.brandName,
                closerPersona: l.closerPersona,
                channel: patchBody.newNextStep.channel as FollowupChannel,
                scheduledAt: patchBody.newNextStep.scheduledAt,
                plannedAction: patchBody.newNextStep.plannedAction,
                status: "scheduled" as const,
                createdAt: new Date().toISOString(),
              }
            : l.nextStep;

          return {
            ...l,
            pipelineStage: targetStage,
            nextStep: newNextStep,
            followupSlaDeadline: patchBody.followupSlaDeadline !== undefined ? patchBody.followupSlaDeadline : l.followupSlaDeadline,
            expectedPurchaseDate: patchBody.expectedPurchaseDate ?? l.expectedPurchaseDate,
            expectedPurchaseNote: patchBody.expectedPurchaseNote ?? l.expectedPurchaseNote,
            stepsHistory: [stageHistoryStep, ...l.stepsHistory],
            updatedAt: "Just now",
          };
        });
        saveStoredNegotiationLeads(next);
        return next;
      });
    } catch (err) {
      console.error("Failed to move lead stage:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to update lead stage."));
    }
  };

  // Quick Mark Closed-Won Handler
  const handleQuickMarkWon = async (lead: NegotiationLead) => {
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipelineStage: "Closed-Won",
          followupSlaDeadline: null,
        }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to mark lead Closed-Won."));
        return;
      }

      setNegotiations(prev => {
        const next = prev.map(l => {
          if (l.id !== lead.id) return l;

          const victoryStep: FollowupStep = {
            id: `flw-won-${Date.now()}`,
            leadId: l.id,
            authorName: l.authorName,
            brandName: l.brandName,
            closerPersona: currentPersona,
            channel: "Payment Follow-up",
            scheduledAt: "Completed Today",
            plannedAction: `Marked Sold (Closed-Won) — $${(l.dealValue || 0).toLocaleString()} deal closed`,
            status: "completed",
            outcomeType: "Marked Sold (Closed-Won)",
            notes: `Marked as Closed-Won by ${currentPersona}`,
            loggedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            createdAt: new Date().toISOString(),
          };

          return {
            ...l,
            pipelineStage: "Closed-Won" as PipelineStage,
            followupSlaDeadline: undefined,
            stepsHistory: [victoryStep, ...l.stepsHistory],
            updatedAt: "Just now",
          };
        });
        saveStoredNegotiationLeads(next);
        return next;
      });
    } catch (err) {
      console.error("Failed to mark won:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to mark lead Closed-Won."));
    }
  };

  // Action: Wake Lead (Move from Drafting / Cold Snooze -> Active Follow-up)
  const handleWakeLead = async (leadId: string) => {
    await handleMoveStage(leadId, "Hot Assigned");
  };

  // Action: Confirm Snooze (Move from Active -> Drafting / Cold Snooze)
  const handleConfirmSnooze = async (
    leadId: string,
    expectedPurchaseDate: string,
    expectedPurchaseNote: string
  ) => {
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipelineStage: "Drafting / Cold Snooze",
          followupSlaDeadline: null,
          expectedPurchaseDate: expectedPurchaseDate || undefined,
          expectedPurchaseNote: expectedPurchaseNote || undefined,
        }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to snooze lead."));
        return;
      }

      setNegotiations(prev => {
        const next = prev.map(l =>
          l.id === leadId
            ? {
                ...l,
                pipelineStage: "Drafting / Cold Snooze" as PipelineStage,
                followupSlaDeadline: undefined,
                expectedPurchaseDate: expectedPurchaseDate || l.expectedPurchaseDate,
                expectedPurchaseNote: expectedPurchaseNote || l.expectedPurchaseNote,
              }
            : l
        );
        saveStoredNegotiationLeads(next);
        return next;
      });
    } catch (err) {
      console.error("Failed to snooze lead:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to snooze lead."));
    }
  };

  // Action: Send Gone-Cold Lead to Shared Lead Pool (leaves Follow-ups, visible to all reps in Lead Pool)
  const handleSendToLeadPool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poolModalLead || isReleasingToPool) return;
    setIsReleasingToPool(true);

    const targetLead = poolModalLead;
    const reasonText = poolReason.trim() || "Lead gone cold";
    const notesText = poolHandOffNotes.trim();

    try {
      const res = await fetch(`/api/leads/${targetLead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipelineStage: "Cold Lead Pool",
          closerId: null,
          followupSlaDeadline: null,
          releasedToPoolAt: new Date().toISOString(),
          releasedByPersona: currentPersona,
          releaseReason: reasonText,
          handOffNotes: notesText || undefined,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success || !data?.lead) {
        toast.error(await extractApiErrorMessage(res, "Failed to send lead to Lead Pool.", data));
        return;
      }

      const mapped = mapDbLeadToNegotiationLead(data.lead);
      setNegotiations(prev => {
        const next = prev.map(l => (l.id === targetLead.id ? mapped : l));
        saveStoredNegotiationLeads(next);
        return next;
      });
      setExpandedLeadIds(prev => {
        const next = new Set(prev);
        next.delete(targetLead.id);
        return next;
      });
      toast.success(`"${targetLead.authorName}" moved to Lead Pool — accessible to all team reps`);
      setPoolModalLead(null);
      setPoolHandOffNotes("");
    } catch (err) {
      console.error("Failed to send lead to Lead Pool:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to send lead to Lead Pool."));
    } finally {
      setIsReleasingToPool(false);
    }
  };

  // Handler: Schedule a Follow-up Reminder (Remembering & Scheduling only)
  const handleScheduleFollowup = async (leadId: string, payload: ScheduleFollowupPayload) => {
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          markExistingScheduledDone: payload.markExistingDone,
          newNextStep: {
            channel: payload.channel,
            purpose: payload.purpose,
            priority: payload.priority,
            campaignTag: payload.campaignTag,
            scheduledAt: payload.scheduledAt,
            plannedAction: payload.plannedAction,
            notes: payload.notes,
            closerPersona: currentPersona,
          },
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data?.lead) {
        const mapped = mapDbLeadToNegotiationLead(data.lead);
        setNegotiations((prev) => {
          const next = prev.map((item) => (item.id === leadId ? mapped : item));
          saveStoredNegotiationLeads(next);
          return next;
        });
        toast.success("Follow-up reminder scheduled");
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to schedule follow-up.", data));
      }
    } catch (err) {
      console.error("Failed to persist scheduled follow-up:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to schedule follow-up."));
    }
  };

  // Handler: Mark a scheduled follow-up reminder completed cleanly
  const handleCompleteFollowupStep = async (leadId: string, stepId?: string) => {
    const targetLead = negotiations.find((l) => l.id === leadId);
    const resolvedStepId = stepId || targetLead?.nextStep?.id;
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(resolvedStepId ? { completeFollowupStepId: resolvedStepId } : { markExistingScheduledDone: true }),
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data?.lead) {
        const mapped = mapDbLeadToNegotiationLead(data.lead);
        setNegotiations((prev) => {
          const next = prev.map((item) => (item.id === leadId ? mapped : item));
          saveStoredNegotiationLeads(next);
          return next;
        });
        toast.success("Follow-up reminder marked completed");
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to update reminder.", data));
      }
    } catch (err) {
      console.error("Failed to mark follow-up completed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to update reminder."));
    }
  };

  return (
    <div className="space-y-3.5 max-w-7xl mx-auto pb-8">
      {/* 1. Header Bar */}
      <div className="flex items-center justify-between gap-3 pb-1 border-b border-slate-200/80">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              Follow-ups &amp; Negotiations Pipeline
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsAddLeadOpen(true)}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs tracking-wide shadow-2xs transition flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Lead</span>
          </button>
        </div>
      </div>

      {/* 2. COMPACT SEGMENTED STAGE TABS BAR (Ultra Clean & Professional) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 py-1">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1 shadow-2xs">
          {/* Tab 1: Active Follow-up */}
          <button
            type="button"
            onClick={() => {
              setMainStage("active");
              setTimeFilter("all");
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              mainStage === "active"
                ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
          >
            <Flame className={`w-3.5 h-3.5 ${mainStage === "active" ? "text-amber-500 fill-amber-500" : "text-slate-400"}`} />
            <span>Active Follow-up</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                mainStage === "active"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              {activeLeads.length}
            </span>
          </button>

          {/* Tab 2: Drafting / Cold Snooze */}
          <button
            type="button"
            onClick={() => {
              setMainStage("snoozed");
              setTimeFilter("all");
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              mainStage === "snoozed"
                ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
          >
            <Moon className={`w-3.5 h-3.5 ${mainStage === "snoozed" ? "text-indigo-600 fill-indigo-600/20" : "text-slate-400"}`} />
            <span>Drafting / Cold Snooze</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                mainStage === "snoozed"
                  ? "bg-indigo-100 text-indigo-800"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              {snoozedLeads.length}
            </span>
          </button>

          {/* Tab 3: Closed-Won Deals */}
          <button
            type="button"
            onClick={() => {
              setMainStage("won");
              setTimeFilter("all");
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              mainStage === "won"
                ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
          >
            <Trophy className={`w-3.5 h-3.5 ${mainStage === "won" ? "text-emerald-600" : "text-slate-400"}`} />
            <span>Closed-Won Deals</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                mainStage === "won"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              {wonLeads.length}
            </span>
          </button>
        </div>

        {/* Dynamic Context Header Stats */}
        {mainStage === "won" && (
          <div className="flex items-center gap-3 text-xs bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200 text-emerald-900">
            <span>
              Total Converted: <strong className="font-black text-emerald-950">${totalWonRevenue.toLocaleString()}</strong>
            </span>
            <span className="text-emerald-300">•</span>
            <span>
              Deposits: <strong className="font-black text-emerald-950">${totalWonDeposit.toLocaleString()}</strong>
            </span>
          </div>
        )}
        {mainStage === "snoozed" && (
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1.5 rounded-xl border border-indigo-200">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse"></span>
            <span>Alarms paused while authors finish drafts • Closer assignment retained</span>
          </div>
        )}
      </div>

      {/* 3. Unified Compact Filter Toolbar (1 Single Row!) */}
      <div className="p-2 rounded-xl bg-white border border-slate-200 shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          {/* Search Box */}
          <div className={`${mainStage === "active" || mainStage === "snoozed" ? "sm:col-span-4" : "sm:col-span-6"} relative`}>
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search prospect, phone, email, notes..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 font-medium"
            />
          </div>

          {/* Timeframe Dropdown for Active Follow-up */}
          {mainStage === "active" && (
            <div className="sm:col-span-3">
              <select
                value={timeFilter}
                onChange={e => setTimeFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 cursor-pointer"
              >
                <option value="all">All Active Follow-ups ({activeLeads.length})</option>
                <option value="today">Due Today ({dueTodayCount})</option>
                <option value="this_week">Due This Week ({dueWeekCount})</option>
                <option value="this_month">Due This Month ({dueMonthCount})</option>
                <option value="overdue">Overdue ({overdueCount})</option>
                <option value="calls">Scheduled Calls ({scheduledCallsCount})</option>
                <option value="emails">Emails ({emailsCount})</option>
              </select>
            </div>
          )}

          {/* Timeframe Dropdown for Snoozed View */}
          {mainStage === "snoozed" && (
            <div className="sm:col-span-3">
              <select
                value={timeFilter}
                onChange={e => setTimeFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 cursor-pointer"
              >
                <option value="all">All Snoozed Prospects ({snoozedLeads.length})</option>
                <option value="this_month">Milestone Target This Month</option>
                <option value="next_month">Milestone Target Next Month</option>
                <option value="later">Milestone Target Later / TBD</option>
              </select>
            </div>
          )}

          {/* Brand Filter */}
          <div className="sm:col-span-2">
            <select
              value={selectedBrand}
              onChange={e => setSelectedBrand(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 cursor-pointer"
            >
              <option value="all">All Brands</option>
              {Array.from(new Set(negotiations.map(n => n.brandName).filter(Boolean))).map(brand => (
                <option key={brand} value={brand}>
                  {brand}
                </option>
              ))}
            </select>
          </div>

          {/* Closer Filter */}
          <div className={`${mainStage === "active" || mainStage === "snoozed" ? "sm:col-span-3" : "sm:col-span-4"}`}>
            <select
              value={selectedCloser}
              onChange={e => setSelectedCloser(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 cursor-pointer"
            >
              <option value="all">All Closers</option>
              {currentUser && (
                <option value={currentPersona}>
                  My Leads ({currentPersona})
                </option>
              )}
              {Array.from(new Set(negotiations.map(n => n.closerPersona).filter(Boolean)))
                .filter(p => p !== currentPersona)
                .map(persona => (
                  <option key={persona} value={persona}>
                    {formatRepFromStaffList(persona, users)}
                  </option>
                ))}
            </select>
          </div>
        </div>
      </div>

      {/* 5. Leads List */}
      <div className="space-y-1.5">
        {isLoading ? (
          <div className="space-y-1.5 animate-in fade-in">
            {[1, 2, 3, 4, 5].map(i => (
              <div
                key={i}
                className="rounded-2xl border border-slate-200 bg-white px-3 py-2.5 flex items-center justify-between gap-3 shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Skeleton className="w-5 h-5 rounded-lg shrink-0" />
                  <Skeleton className="w-28 h-4 rounded shrink-0" />
                  <Skeleton className="w-16 h-4 rounded-md shrink-0" />
                  <Skeleton className="w-20 h-4 rounded-md shrink-0" />
                  <Skeleton className="w-24 h-4 rounded-full shrink-0" />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Skeleton className="w-20 h-4 rounded" />
                  <Skeleton className="w-16 h-6 rounded-lg" />
                  <Skeleton className="w-20 h-6 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : fetchError ? (
          <ErrorStateCard
            title="Failed to Load Negotiations"
            message={fetchError}
            onRetry={loadLeadsFromApi}
          />
        ) : filteredLeads.length === 0 ? (
          <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-xs space-y-2 animate-in fade-in">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
              {mainStage === "active" ? (
                <Flame className="w-5 h-5" />
              ) : mainStage === "snoozed" ? (
                <Moon className="w-5 h-5" />
              ) : (
                <Trophy className="w-5 h-5" />
              )}
            </div>
            <h3 className="text-xs font-extrabold text-slate-800">
              {mainStage === "active"
                ? "No active follow-up deals found"
                : mainStage === "snoozed"
                ? "No snoozed drafting prospects currently"
                : "No closed-won deals recorded yet"}
            </h3>
            <p className="text-[11px] text-slate-500 max-w-md mx-auto">
              {mainStage === "active"
                ? "All deals may be in the Snoozed/Drafting queue, Closed-Won, or try adjusting your search filters above."
                : mainStage === "snoozed"
                ? "When leads are drafting manuscripts or awaiting next month, snooze them here to pause daily alarms."
                : "When negotiations close, mark them Closed-Won to record revenue and unlock onboarding."}
            </p>
          </div>
        ) : (
          filteredLeads.map(lead => {
            const isDueToday =
              lead.nextStep &&
              (lead.nextStep.scheduledAt.includes("Today") ||
                lead.nextStep.scheduledAt.includes("Overdue"));
            const isExpanded = expandedLeadIds.has(lead.id);

            return (
              <div
                key={lead.id}
                className={`rounded-2xl border transition shadow-2xs overflow-hidden ${
                  mainStage === "snoozed"
                    ? "bg-indigo-50/30 border-indigo-200/80 hover:border-indigo-300"
                    : mainStage === "won"
                    ? "bg-emerald-50/30 border-emerald-200/80 hover:border-emerald-300"
                    : isDueToday
                    ? "bg-amber-50/50 border-amber-300 ring-1 ring-amber-400/20"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                {/* Thin Row Header (Single Line, ~38px) */}
                <div className="flex items-center justify-between px-3 py-1.5 gap-2">
                  {/* Left: Expand Chevron + Prospect Name + Rep Badge + Brand Badge */}
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleExpand(lead.id)}
                      className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition cursor-pointer shrink-0"
                      title={isExpanded ? "Collapse details" : "Expand details"}
                    >
                      <ChevronRight
                        className={`w-4 h-4 transition-transform duration-150 ${
                          isExpanded ? "rotate-90 text-indigo-600" : ""
                        }`}
                      />
                    </button>

                    <span
                      onClick={() => toggleExpand(lead.id)}
                      className="font-extrabold text-xs text-slate-900 truncate cursor-pointer hover:text-indigo-600 transition"
                      title="Click to view details"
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

                    {/* Read-Only Pipeline Status Badge */}
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold rounded-md px-2 py-0.5 border shrink-0 ${
                        isActiveStage(lead.pipelineStage)
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : isSnoozedStage(lead.pipelineStage)
                          ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                          : "bg-emerald-50 text-emerald-800 border-emerald-200"
                      }`}
                    >
                      {isActiveStage(lead.pipelineStage)
                        ? "Active"
                        : isSnoozedStage(lead.pipelineStage)
                        ? "Snoozed"
                        : "Closed-Won"}
                    </span>

                    {lead.purchaseIntent && (
                      <span
                        className="hidden sm:inline-flex items-center text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0 max-w-[160px] truncate"
                        title={lead.purchaseIntent}
                      >
                        {lead.purchaseIntent}
                      </span>
                    )}

                    {lead.paymentType === "plan" && (
                      <span className="hidden lg:inline-flex items-center text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                        Payment Plan
                      </span>
                    )}

                    {lead.expectedPurchaseDate && (
                      <span
                        className="hidden sm:inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0"
                        title={`Target Buy Date: ${lead.expectedPurchaseDate}${lead.expectedPurchaseNote ? ` (${lead.expectedPurchaseNote})` : ""}`}
                      >
                        <Calendar className="w-2.5 h-2.5 text-indigo-600" />
                        <span>Target: {lead.expectedPurchaseDate}</span>
                      </span>
                    )}
                  </div>

                  {/* Middle: Step / Milestone Preview */}
                  <div className="hidden md:flex items-center gap-2 flex-1 min-w-0 px-2 text-xs">
                    {mainStage === "snoozed" ? (
                      <div className="flex items-center gap-1.5 truncate text-[11px] text-indigo-900">
                        <span className="font-bold text-indigo-800 shrink-0">
                          Draft Milestone:
                        </span>
                        <span className="font-semibold text-slate-700 truncate">
                          {lead.expectedPurchaseDate
                            ? `Expected completion on ${lead.expectedPurchaseDate}`
                            : "Drafting in progress (Alarms paused)"}
                        </span>
                        {lead.expectedPurchaseNote && (
                          <span className="text-slate-400 italic truncate">
                            — &ldquo;{lead.expectedPurchaseNote}&rdquo;
                          </span>
                        )}
                      </div>
                    ) : mainStage === "won" ? (
                      <div className="flex items-center gap-1.5 truncate text-[11px] text-emerald-800">
                        <span className="font-bold shrink-0">
                          Converted:
                        </span>
                        <span className="text-slate-700 truncate">
                          Revenue credited • Deposit: ${lead.depositRequirement.toLocaleString()}
                        </span>
                      </div>
                    ) : lead.nextStep ? (
                      <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-600">
                        <span className="font-bold text-slate-800 shrink-0">
                          {lead.nextStep.channel}:
                        </span>
                        <span
                          className={`font-extrabold shrink-0 ${
                            isDueToday ? "text-amber-700" : "text-slate-700"
                          }`}
                        >
                          {lead.nextStep.scheduledAt}
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="text-slate-500 truncate" title={lead.nextStep.plannedAction}>
                          {lead.nextStep.plannedAction}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  {/* Deal Value & Closer */}
                  <div className="hidden lg:flex items-center gap-1.5 text-right shrink-0 text-xs">
                    <span className="font-black text-emerald-700">
                      {lead.dealValueStatus === "tbd"
                        ? "TBD"
                        : lead.dealValueStatus === "na"
                        ? "N/A"
                        : `$${lead.dealValue.toLocaleString()}`}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      ({formatRepFromStaffList(lead.closerPersona, users, lead.brandName, lead.closerId)})
                    </span>
                  </div>

                  {/* Right Actions (Zero duplicated stage/edit icons — stage transitions & Edit Lead live in expanded card) */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {mainStage === "active" && (
                      <button
                        type="button"
                        onClick={() => setLogModalLead(lead)}
                        className={`px-2.5 py-1 rounded-lg font-bold text-[11px] shadow-2xs transition flex items-center gap-1 cursor-pointer shrink-0 ${
                          lead.nextStep
                            ? "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200"
                            : "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200"
                        }`}
                        title={lead.nextStep ? "Schedule or reschedule follow-up reminder" : "Schedule follow-up reminder"}
                      >
                        {lead.nextStep ? (
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Plus className="w-3.5 h-3.5 text-indigo-600" />
                        )}
                        <span>Follow-up</span>
                      </button>
                    )}

                    {lead.visitorId && (
                      <Link
                        href={`/dashboard/radar?visitorId=${lead.visitorId}`}
                        className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-sky-600 shadow-2xs transition shrink-0"
                        title="Open Live Chat with this Prospect"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                      </Link>
                    )}
                  </div>
                </div>

                {/* Expandable Lead Card Options (Contact, Specs, Books, Follow-ups, Interactions, Transcript Modal, Timeline Modal) */}
                {isExpanded && (
                  <ExpandableLeadCardDetails
                    lead={lead}
                    mode="followups"
                    onEditLead={(l) => setEditingLead(l)}
                    onScheduleFollowup={(l) => setLogModalLead(l)}
                    onCompleteFollowup={(l, stepId) => handleCompleteFollowupStep(l.id, stepId)}
                    onRecordInteraction={(l) => setInteractionModalLead(l)}
                    onOpenTranscript={(l) => setTranscriptModalLead(l)}
                    onOpenTimeline={(l) => setTimelineModalLead(l)}
                    onMoveStage={(leadId, stage) => handleMoveStage(leadId, stage)}
                    onOpenSnooze={(l) => setSnoozeModalLead(l)}
                    onMarkWon={(l) => handleQuickMarkWon(l)}
                    onOpenLeadPoolRelease={(l) => {
                      setPoolModalLead(l);
                      setPoolReason("Lead gone cold / unresponsive");
                      setPoolHandOffNotes("");
                    }}
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Schedule Follow-up Modal */}
      {logModalLead && (
        <LogFollowupModal
          isOpen={!!logModalLead}
          onClose={() => setLogModalLead(null)}
          lead={logModalLead}
          currentPersonaName={currentPersona}
          onScheduleFollowup={handleScheduleFollowup}
        />
      )}

      {/* Timeline Modal */}
      {timelineModalLead && (
        <NegotiationTimelineModal
          isOpen={!!timelineModalLead}
          onClose={() => setTimelineModalLead(null)}
          lead={timelineModalLead}
          onOpenTranscript={() => setTranscriptModalLead(timelineModalLead)}
        />
      )}

      {/* Full Conversation Transcript Modal */}
      {transcriptModalLead && (
        <LeadTranscriptModal
          isOpen={!!transcriptModalLead}
          onClose={() => setTranscriptModalLead(null)}
          authorName={transcriptModalLead.authorName}
          brandName={transcriptModalLead.brandName}
          transcript={transcriptModalLead.chatHistory}
        />
      )}

      {/* Record Interaction Modal */}
      {interactionModalLead && (
        <LogInteractionModal
          isOpen={!!interactionModalLead}
          onClose={() => setInteractionModalLead(null)}
          lead={interactionModalLead}
          currentPersonaName={currentPersona}
          onSaved={loadLeadsFromApi}
        />
      )}

      {/* Snooze Lead Modal */}
      {snoozeModalLead && (
        <SnoozeLeadModal
          isOpen={!!snoozeModalLead}
          onClose={() => setSnoozeModalLead(null)}
          leadId={snoozeModalLead.id}
          leadName={snoozeModalLead.authorName}
          currentDate={snoozeModalLead.expectedPurchaseDate}
          currentNote={snoozeModalLead.expectedPurchaseNote}
          onConfirmSnooze={handleConfirmSnooze}
        />
      )}

      {/* Send Cold Lead to Shared Lead Pool Modal */}
      {poolModalLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4 text-left animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200 text-sky-600 flex items-center justify-center shrink-0">
                  <Snowflake className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Send Lead to Shared Lead Pool
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {poolModalLead.authorName} &bull; Accessible to all reps in Lead Pool
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPoolModalLead(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendToLeadPool} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Reason Lead Went Cold *
                </label>
                <div className="grid grid-cols-1 gap-1.5 mb-2">
                  {[
                    "Lead gone cold / unresponsive",
                    "Budget or pricing mismatch",
                    "Delayed project timeline",
                    "Needs fresh rep perspective",
                  ].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPoolReason(preset)}
                      className={`text-left px-3 py-1.5 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                        poolReason === preset
                          ? "bg-sky-600 text-white border-sky-600 font-bold"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <label className="block text-[10px] font-semibold text-slate-500 mt-2 mb-1">
                  Or type a custom reason
                </label>
                <input
                  type="text"
                  required
                  value={poolReason}
                  onChange={e => setPoolReason(e.target.value)}
                  placeholder="Enter custom reason..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Hand-off Notes for Other Reps (Optional)
                </label>
                <textarea
                  rows={2}
                  value={poolHandOffNotes}
                  onChange={e => setPoolHandOffNotes(e.target.value)}
                  placeholder="Any helpful context before releasing this lead to the shared pool..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPoolModalLead(null)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReleasingToPool}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Snowflake className="w-3.5 h-3.5" />
                  <span>{isReleasingToPool ? "Sending..." : "Confirm & Move to Lead Pool"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Lead Modal */}
      {isAddLeadOpen && (
        <AddLeadModal
          isOpen={isAddLeadOpen}
          onClose={() => setIsAddLeadOpen(false)}
          currentUser={currentUser}
          onSaveLead={async (newLeadRecord) => {
            try {
              const res = await fetch("/api/leads", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(newLeadRecord),
              });
              const data = await safeParseResponseJson(res);
              if (!res.ok || !data?.success || !data?.lead) {
                toast.error(await extractApiErrorMessage(res, "Failed to create lead.", data));
                return;
              }
              const mapped = mapDbLeadToNegotiationLead(data.lead);

              setNegotiations(prev => {
                const updated = [mapped, ...prev.filter(l => l.id !== mapped.id)];
                saveStoredNegotiationLeads(updated);
                return updated;
              });
              toast.success(
                mapped.pipelineStage === "Cold Lead Pool"
                  ? `Lead "${mapped.authorName}" routed to Lead Pool`
                  : `Lead "${mapped.authorName}" saved to Follow-ups`
              );

              if (isSnoozedStage(mapped.pipelineStage)) {
                setMainStage("snoozed");
              } else if (isWonStage(mapped.pipelineStage)) {
                setMainStage("won");
              } else {
                setMainStage("active");
              }
            } catch (err) {
              console.error("Failed to create lead:", err);
              toast.error(getFriendlyErrorMessage(err, "Failed to create lead."));
            }
          }}
        />
      )}

      {/* Edit Lead Modal */}
      {editingLead && (
        <AddLeadModal
          isOpen={!!editingLead}
          onClose={() => setEditingLead(null)}
          lead={editingLead}
          currentUser={currentUser}
          onSaveLead={async (savedLeadRecord) => {
            try {
              const res = await fetch("/api/leads", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  ...savedLeadRecord,
                  id: editingLead.id,
                  visitorId: editingLead.visitorId,
                }),
              });
              const data = await safeParseResponseJson(res);
              if (!res.ok || !data?.success || !data?.lead) {
                toast.error(await extractApiErrorMessage(res, "Failed to update lead.", data));
                return;
              }
              const mapped = mapDbLeadToNegotiationLead(data.lead);

              setNegotiations(prev => {
                const next = prev.map(l => (l.id === editingLead.id ? mapped : l));
                saveStoredNegotiationLeads(next);
                return next;
              });
              toast.success(`Lead "${mapped.authorName}" updated`);

              if (isSnoozedStage(mapped.pipelineStage)) {
                setMainStage("snoozed");
              } else if (isWonStage(mapped.pipelineStage)) {
                setMainStage("won");
              } else if (isActiveStage(mapped.pipelineStage)) {
                setMainStage("active");
              }

              setEditingLead(null);
            } catch (err) {
              console.error("Failed to update lead:", err);
              toast.error(getFriendlyErrorMessage(err, "Failed to update lead."));
            }
          }}
        />
      )}
    </div>
  );
}
