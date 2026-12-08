"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "@/context/AuthContext";
import { useRealtime } from "@/context/RealtimeContext";
import { useRadarNotifications } from "@/context/RadarNotificationContext";
import { useTabNavigation } from "@/context/TabNavigationContext";
import { useToast } from "@/context/ToastContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { Portal } from "@/components/common/Portal";
import {
  Bell,
  AlertTriangle,
  Clock,
  Phone,
  MessageSquare,
  Check,
  CheckCheck,
  X,
  RefreshCw,
  UserCheck,
  Shield,
  Mail,
  DollarSign,
  Users,
  CalendarClock,
  Loader2,
  Search,
  CheckCircle2,
  ArrowUpRight,
  Flame,
  Activity,
} from "lucide-react";

interface AppNotificationRow {
  id: string;
  dedupKey: string;
  recipientId?: string | null;
  roleScope: string;
  category: string;
  severity: "urgent" | "warning" | "info" | "success" | string;
  title: string;
  message: string;
  brandName?: string | null;
  leadId?: string | null;
  visitorId?: string | null;
  followupId?: string | null;
  actionPhone?: string | null;
  metadata?: Record<string, unknown> | null;
  isRead: boolean;
  isDismissed: boolean;
  actionStatus?: string | null;
  createdAt: string;
}

type NotifFilter = "all" | "unread" | "action_required" | "urgent" | "activity";

const FOLLOWUP_OUTCOME_OPTIONS = [
  "Attended Call / Completed",
  "Connected — Positive Discussion",
  "Requested Callback / Rescheduled",
  "No Answer / Voicemail",
  "Proposal Sent",
  "Closed-Won / Deal Closed",
  "Not Interested / Declined",
];

const ACTIVITY_CATEGORIES = new Set([
  "lead_entertained",
  "lead_coverage",
  "lead_transfer",
  "inbound_reply",
  "lead_online",
  "payment_paid",
  "contract_signed",
  "staff_approval",
]);

function formatRelativeTime(isoDate: string): string {
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return isoDate;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });
}

function formatFullTime(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getCategoryMeta(cat: string, severity: string) {
  switch (cat) {
    case "csat_alert":
      return {
        label: "CSAT Alert",
        badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
        iconWrap: "bg-rose-50 text-rose-600 border-rose-200",
        Icon: AlertTriangle,
        tone: "urgent" as const,
      };
    case "followup_checkin":
      return {
        label: "2h Check-in",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
        iconWrap: "bg-amber-50 text-amber-600 border-amber-200",
        Icon: CalendarClock,
        tone: "warning" as const,
      };
    case "followup_missed":
      return {
        label: "Missed (>2h)",
        badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
        iconWrap: "bg-rose-50 text-rose-600 border-rose-200",
        Icon: AlertTriangle,
        tone: "urgent" as const,
      };
    case "chat_reroute":
      return {
        label: "Auto-Rerouted",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
        iconWrap: "bg-amber-50 text-amber-600 border-amber-200",
        Icon: Clock,
        tone: "warning" as const,
      };
    case "lead_entertained":
      return {
        label: "Lead Entertained",
        badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
        iconWrap: "bg-indigo-50 text-indigo-600 border-indigo-200",
        Icon: UserCheck,
        tone: "normal" as const,
      };
    case "lead_coverage":
      return {
        label: "Floor Coverage",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
        iconWrap: "bg-amber-50 text-amber-600 border-amber-200",
        Icon: Shield,
        tone: "normal" as const,
      };
    case "lead_transfer":
      return {
        label: "Lead Transfer",
        badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
        iconWrap: "bg-sky-50 text-sky-600 border-sky-200",
        Icon: ArrowUpRight,
        tone: "normal" as const,
      };
    case "lead_online":
      return {
        label: "Lead Online",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
        iconWrap: "bg-emerald-50 text-emerald-600 border-emerald-200",
        Icon: MessageSquare,
        tone: "normal" as const,
      };
    case "inbound_reply":
      return {
        label: "Email Reply",
        badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
        iconWrap: "bg-sky-50 text-sky-600 border-sky-200",
        Icon: Mail,
        tone: "normal" as const,
      };
    case "payment_paid":
      return {
        label: "Payment Paid",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
        iconWrap: "bg-emerald-50 text-emerald-600 border-emerald-200",
        Icon: DollarSign,
        tone: "normal" as const,
      };
    case "staff_approval":
      return {
        label: "Pending Approval",
        badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
        iconWrap: "bg-indigo-50 text-indigo-600 border-indigo-200",
        Icon: Users,
        tone: "normal" as const,
      };
    default:
      return {
        label: severity === "urgent" ? "Urgent" : "Update",
        badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
        iconWrap: "bg-slate-100 text-slate-600 border-slate-200",
        Icon: Bell,
        tone: (severity === "urgent" ? "urgent" : "normal") as "urgent" | "warning" | "normal",
      };
  }
}

export default function NotificationsPage() {
  const { currentUser } = useAuth();
  const { on } = useRealtime();
  const { refreshAppNotifications } = useRadarNotifications();
  const { navigateToTab } = useTabNavigation();
  const toast = useToast();

  const [notifications, setNotifications] = useState<AppNotificationRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [filter, setFilter] = useState<NotifFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [brandFilter, setBrandFilter] = useState("all");

  // Follow-up Outcome Update Modal state
  const [followupNotif, setFollowupNotif] = useState<AppNotificationRow | null>(null);
  const [selectedOutcome, setSelectedOutcome] = useState(FOLLOWUP_OUTCOME_OPTIONS[0]);
  const [outcomeNotes, setOutcomeNotes] = useState("");
  const [isSubmittingOutcome, setIsSubmittingOutcome] = useState(false);
  const [busyNotifActionKey, setBusyNotifActionKey] = useState<string | null>(null);

  const isOwner = currentUser?.role === "owner";

  const fetchNotifications = useCallback(async (forceSync = false) => {
    try {
      const res = await fetch(`/api/notifications${forceSync ? "?sync=1" : ""}`, {
        cache: "no-store",
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        toast.error(await extractApiErrorMessage(res, "Failed to load notifications.", data));
        return;
      }
      setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to load notifications."));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchNotifications(true);
  }, [fetchNotifications]);

  useEffect(() => {
    const unsub = on("notification:new", () => {
      fetchNotifications(false);
    });
    return () => unsub();
  }, [on, fetchNotifications]);

  const handleAction = async (
    action: "mark_read" | "dismiss" | "mark_all_read" | "dismiss_read" | "resolve",
    id?: string
  ) => {
    const key = id ? `${action}:${id}` : action;
    if (busyNotifActionKey === key) return;
    setBusyNotifActionKey(key);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id }),
      });
      if (res.ok) {
        if (action === "mark_all_read") {
          setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
        } else if (action === "dismiss_read") {
          setNotifications((prev) => prev.filter((n) => !n.isRead));
        } else if (action === "mark_read" && id) {
          setNotifications((prev) =>
            prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
          );
        } else if ((action === "dismiss" || action === "resolve") && id) {
          setNotifications((prev) => prev.filter((n) => n.id !== id));
        }
        await refreshAppNotifications();
      } else {
        toast.error(await extractApiErrorMessage(res, "Could not update notification."));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Could not update notification."));
    } finally {
      setBusyNotifActionKey(null);
    }
  };

  const handleSaveFollowupOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followupNotif?.leadId || !followupNotif?.followupId || isSubmittingOutcome) return;

    setIsSubmittingOutcome(true);
    try {
      const meta = followupNotif.metadata || {};
      const res = await fetch(`/api/leads/${followupNotif.leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          completedStep: {
            id: followupNotif.followupId,
            channel: typeof meta.channel === "string" ? meta.channel : "Phone Call",
            scheduledAt:
              typeof meta.scheduledAt === "string" ? meta.scheduledAt : new Date().toISOString(),
            plannedAction:
              typeof meta.plannedAction === "string" ? meta.plannedAction : "Scheduled Follow-up",
            status: "completed",
            outcomeType: selectedOutcome,
            notes: outcomeNotes.trim() || `Logged from Notifications: ${selectedOutcome}`,
          },
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(await extractApiErrorMessage(res, "Failed to update follow-up status.", data));
      }

      await handleAction("resolve", followupNotif.id);
      toast.success("Follow-up updated and logged to lead timeline");
      setFollowupNotif(null);
      setOutcomeNotes("");
      await fetchNotifications(true);
      await refreshAppNotifications();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to save follow-up status."));
    } finally {
      setIsSubmittingOutcome(false);
    }
  };

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    notifications.forEach((n) => {
      if (n.brandName?.trim()) set.add(n.brandName.trim());
    });
    return Array.from(set).sort();
  }, [notifications]);

  const counts = useMemo(() => {
    return {
      all: notifications.length,
      unread: notifications.filter((n) => !n.isRead).length,
      action_required: notifications.filter(
        (n) => n.category === "followup_checkin" || n.category === "followup_missed"
      ).length,
      urgent: notifications.filter(
        (n) =>
          n.severity === "urgent" ||
          n.category === "csat_alert" ||
          n.category === "chat_reroute" ||
          n.category === "followup_missed"
      ).length,
      activity: notifications.filter((n) => ACTIVITY_CATEGORIES.has(n.category)).length,
    };
  }, [notifications]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      if (filter === "unread" && n.isRead) return false;
      if (
        filter === "action_required" &&
        n.category !== "followup_checkin" &&
        n.category !== "followup_missed"
      ) {
        return false;
      }
      if (
        filter === "urgent" &&
        n.severity !== "urgent" &&
        n.category !== "csat_alert" &&
        n.category !== "chat_reroute" &&
        n.category !== "followup_missed"
      ) {
        return false;
      }
      if (filter === "activity" && !ACTIVITY_CATEGORIES.has(n.category)) return false;
      if (brandFilter !== "all" && (n.brandName || "") !== brandFilter) return false;
      if (q) {
        const haystack = `${n.title} ${n.message} ${n.brandName || ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, filter, brandFilter, searchQuery]);

  const groupedSections = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayTs = startOfToday.getTime();

    const priority: AppNotificationRow[] = [];
    const today: AppNotificationRow[] = [];
    const earlier: AppNotificationRow[] = [];

    filtered.forEach((n) => {
      const isPriority =
        n.severity === "urgent" ||
        n.category === "csat_alert" ||
        n.category === "followup_checkin" ||
        n.category === "followup_missed";
      if (isPriority) {
        priority.push(n);
      } else {
        const ts = new Date(n.createdAt).getTime();
        if (!Number.isNaN(ts) && ts >= todayTs) {
          today.push(n);
        } else {
          earlier.push(n);
        }
      }
    });

    return [
      { key: "priority", label: "Requires Attention", items: priority },
      { key: "today", label: "Today", items: today },
      { key: "earlier", label: "Earlier", items: earlier },
    ].filter((sec) => sec.items.length > 0);
  }, [filtered]);

  const hasReadItems = notifications.some((n) => n.isRead);

  return (
    <div className="space-y-3 max-w-6xl mx-auto pb-8">
      {/* 1. Standard CRM Page Header (matches Emails / Follow-ups / Campaigns) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4 text-slate-200" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              Notifications &amp; SLA Alerts
            </h1>
            {counts.unread > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                {counts.unread} Unread
              </span>
            )}
            {counts.action_required > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                {counts.action_required} SLA Check-in
              </span>
            )}
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {isOwner ? "Owner Feed" : "Personal Feed"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => {
              setIsRefreshing(true);
              fetchNotifications(true);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </button>

          {counts.unread > 0 && (
            <button
              type="button"
              disabled={busyNotifActionKey === "mark_all_read"}
              onClick={() => handleAction("mark_all_read")}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-60 disabled:cursor-wait"
            >
              {busyNotifActionKey === "mark_all_read" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCheck className="w-3.5 h-3.5" />
              )}
              <span>{busyNotifActionKey === "mark_all_read" ? "Marking..." : "Mark All Read"}</span>
            </button>
          )}

          {hasReadItems && (
            <button
              type="button"
              disabled={busyNotifActionKey === "dismiss_read"}
              onClick={() => handleAction("dismiss_read")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-600 hover:text-rose-700 font-semibold text-xs transition cursor-pointer shadow-2xs disabled:opacity-60 disabled:cursor-wait"
            >
              {busyNotifActionKey === "dismiss_read" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{busyNotifActionKey === "dismiss_read" ? "Clearing..." : "Clear Read"}</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Segmented Filter Bar + Search (matches Follow-ups & Lead Pool) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 py-0.5">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1 shadow-2xs overflow-x-auto max-w-full">
          {[
            { id: "all" as const, label: "All", count: counts.all, icon: Bell, accent: "text-indigo-600", pill: "bg-indigo-100 text-indigo-800" },
            { id: "unread" as const, label: "Unread", count: counts.unread, icon: Mail, accent: "text-rose-600", pill: "bg-rose-100 text-rose-800" },
            { id: "action_required" as const, label: "Follow-up SLAs", count: counts.action_required, icon: CalendarClock, accent: "text-amber-600", pill: "bg-amber-100 text-amber-800" },
            { id: "urgent" as const, label: "Escalations", count: counts.urgent, icon: Flame, accent: "text-rose-600", pill: "bg-rose-100 text-rose-800" },
            { id: "activity" as const, label: "Activity", count: counts.activity, icon: Activity, accent: "text-emerald-600", pill: "bg-emerald-100 text-emerald-800" },
          ].map((tab) => {
            const isActive = filter === tab.id;
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  isActive
                    ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
                }`}
              >
                <TabIcon className={`w-3.5 h-3.5 ${isActive ? tab.accent : "text-slate-400"}`} />
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                    isActive ? tab.pill : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search author, brand, alert..."
              className="w-48 sm:w-56 pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-400"
            />
          </div>

          {availableBrands.length > 1 && (
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer focus:outline-none focus:border-indigo-400"
            >
              <option value="all">All Brands</option>
              {availableBrands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* 3. Feed Surface */}
      {isLoading ? (
        <div className="bg-white rounded-xl border border-slate-200 py-14 flex items-center justify-center gap-2 text-xs text-slate-500 shadow-2xs">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
          <span className="font-semibold">Loading notifications &amp; follow-up SLAs...</span>
        </div>
      ) : groupedSections.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 py-14 px-6 text-center shadow-2xs space-y-2">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-slate-900">All caught up</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {searchQuery || brandFilter !== "all" || filter !== "all"
              ? "No notifications match your current filter."
              : "Scheduled follow-up SLAs, CSAT escalations, floor coverage, and email replies will show up here."}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden divide-y divide-slate-200">
          {groupedSections.map((section) => (
            <div key={section.key}>
              <div className="bg-slate-50/90 px-4 py-1.5 border-b border-slate-100 flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  {section.label}
                </span>
                <span className="text-[10px] font-bold text-slate-400">
                  {section.items.length}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {section.items.map((n) => {
                  const meta = getCategoryMeta(n.category, n.severity);
                  const Icon = meta.Icon;
                  const isFollowupSla =
                    (n.category === "followup_checkin" || n.category === "followup_missed") &&
                    Boolean(n.leadId && n.followupId);

                  const leftBorder = !n.isRead
                    ? meta.tone === "urgent"
                      ? "border-l-[3px] border-l-rose-500"
                      : meta.tone === "warning"
                      ? "border-l-[3px] border-l-amber-500"
                      : "border-l-[3px] border-l-indigo-600"
                    : "border-l-[3px] border-l-transparent";

                  return (
                    <div
                      key={n.id}
                      className={`px-4 py-3 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${leftBorder} ${
                        n.isRead
                          ? "bg-slate-50/35 hover:bg-slate-50/80"
                          : "bg-white hover:bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${meta.iconWrap}`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {!n.isRead && (
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  meta.tone === "urgent"
                                    ? "bg-rose-500"
                                    : meta.tone === "warning"
                                    ? "bg-amber-500"
                                    : "bg-indigo-600"
                                }`}
                              />
                            )}
                            <span
                              className={`text-xs truncate ${
                                n.isRead
                                  ? "font-semibold text-slate-700"
                                  : "font-extrabold text-slate-900"
                              }`}
                            >
                              {n.title}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.2 rounded-md border ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            {n.brandName && (
                              <span className="text-[10px] font-bold px-2 py-0.2 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                                {n.brandName}
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-600 leading-relaxed">
                            {n.message}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 sm:pl-3">
                        <span
                          className="text-[11px] font-mono text-slate-400 mr-1"
                          title={formatFullTime(n.createdAt)}
                        >
                          {formatRelativeTime(n.createdAt)}
                        </span>

                        {isFollowupSla && (
                          <button
                            type="button"
                            onClick={() => {
                              setFollowupNotif(n);
                              setSelectedOutcome(FOLLOWUP_OUTCOME_OPTIONS[0]);
                              setOutcomeNotes("");
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer shadow-2xs"
                          >
                            Update Status
                          </button>
                        )}

                        {n.visitorId && (
                          <button
                            type="button"
                            onClick={() => {
                              handleAction("mark_read", n.id);
                              navigateToTab(
                                `/dashboard/radar?visitorId=${encodeURIComponent(n.visitorId!)}`
                              );
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                              n.category === "csat_alert"
                                ? "bg-rose-600 hover:bg-rose-700 text-white shadow-2xs"
                                : "bg-slate-900 hover:bg-slate-800 text-white"
                            }`}
                          >
                            {n.category === "csat_alert" ? "Intervene / Chat" : "View Chat"}
                          </button>
                        )}

                        {n.actionPhone && (
                          <a
                            href={`tel:${n.actionPhone}`}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1 transition"
                          >
                            <Phone className="w-3 h-3 text-emerald-600" />
                            <span>Call</span>
                          </a>
                        )}

                        {n.category === "inbound_reply" && (
                          <button
                            type="button"
                            onClick={() => {
                              handleAction("mark_read", n.id);
                              navigateToTab("/dashboard/emails");
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition cursor-pointer"
                          >
                            Open Inbox
                          </button>
                        )}

                        {n.category === "staff_approval" && (
                          <button
                            type="button"
                            onClick={() => {
                              handleAction("mark_read", n.id);
                              navigateToTab("/dashboard/employees");
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition cursor-pointer"
                          >
                            Review Team
                          </button>
                        )}

                        {n.category === "payment_paid" && (
                          <button
                            type="button"
                            onClick={() => {
                              handleAction("mark_read", n.id);
                              navigateToTab("/dashboard/payments");
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition cursor-pointer"
                          >
                            View Payment
                          </button>
                        )}

                        {!n.isRead && (
                          <button
                            type="button"
                            disabled={busyNotifActionKey === `mark_read:${n.id}` || busyNotifActionKey === `dismiss:${n.id}`}
                            onClick={() => handleAction("mark_read", n.id)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                            title="Mark as read"
                          >
                            {busyNotifActionKey === `mark_read:${n.id}` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busyNotifActionKey === `dismiss:${n.id}` || busyNotifActionKey === `mark_read:${n.id}`}
                          onClick={() => handleAction("dismiss", n.id)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-100 disabled:cursor-wait"
                          title={busyNotifActionKey === `dismiss:${n.id}` ? "Dismissing..." : "Dismiss"}
                        >
                          {busyNotifActionKey === `dismiss:${n.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                          ) : (
                            <X className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Follow-up Outcome Modal */}
      {followupNotif && (
        <Portal>
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={handleSaveFollowupOutcome}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Update Follow-up Status
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setFollowupNotif(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200 leading-relaxed">
                  {followupNotif.message}
                </p>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">
                    What happened on this follow-up? *
                  </label>
                  <select
                    value={selectedOutcome}
                    onChange={(e) => setSelectedOutcome(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-400"
                  >
                    {FOLLOWUP_OUTCOME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">
                    Summary / Notes
                  </label>
                  <textarea
                    rows={3}
                    value={outcomeNotes}
                    onChange={(e) => setOutcomeNotes(e.target.value)}
                    placeholder="Write what happened, call feedback, or next step..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900 focus:outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFollowupNotif(null)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingOutcome}
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSubmittingOutcome ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isSubmittingOutcome ? "Saving..." : "Save & Resolve"}</span>
                </button>
              </div>
            </form>
          </div>
        </Portal>
      )}
    </div>
  );
}
