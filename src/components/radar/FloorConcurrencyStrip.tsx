"use client";

import React, { useState, useEffect, useRef } from "react";
import { useTabNavigation } from "@/context/TabNavigationContext";
import { useToast } from "@/context/ToastContext";
import { extractApiErrorMessage, getFriendlyErrorMessage } from "@/lib/clientError";
import { RepFloorStatus, RepAvailabilityState } from "@/types/radar";
import {
  Users,
  Zap,
  ChevronDown,
  ChevronUp,
  Activity,
  Award,
  Clock,
  ShieldCheck,
  CheckCircle2,
  PhoneCall,
  Coffee,
  FileEdit,
  CircleDot,
} from "lucide-react";

interface FloorConcurrencyStripProps {
  reps: RepFloorStatus[];
  settings?: {
    targetFrtSeconds?: number;
    criticalFrtAlertSeconds?: number;
    showFloorLeaderboardToReps?: boolean;
    enableGranularRepStatus?: boolean;
    enableNegativeCsatAlert?: boolean;
    negativeCsatThreshold?: number;
    [key: string]: any;
  };
  currentUserId?: string;
  currentUserRole?: string;
  onAvailabilityChange?: (newStatus: RepAvailabilityState) => void;
  isLoading?: boolean;
}

export function FloorConcurrencyStrip({
  reps,
  settings,
  currentUserId,
  currentUserRole,
  onAvailabilityChange,
  isLoading = false,
}: FloorConcurrencyStripProps) {
  // Hidden / collapsed by default whenever the chats tab is opened
  const [isExpanded, setIsExpanded] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [localAvailabilities, setLocalAvailabilities] = useState<Record<string, RepAvailabilityState>>({});

  // Reset to collapsed (hidden) whenever the user switches back to the Chats & Radar tab
  const tabNav = useTabNavigation();
  const toast = useToast();
  const prevTabRef = useRef<string | null>(null);

  useEffect(() => {
    if (tabNav?.activeTab) {
      if (tabNav.activeTab === "/dashboard/radar" && prevTabRef.current && prevTabRef.current !== "/dashboard/radar") {
        setIsExpanded(false);
      }
      prevTabRef.current = tabNav.activeTab;
    }
  }, [tabNav?.activeTab]);

  // Clean up any legacy localStorage key that previously forced it to open
  useEffect(() => {
    try {
      if (typeof window !== "undefined") {
        localStorage.removeItem("floor_concurrency_expanded");
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleExpanded = () => {
    setIsExpanded(prev => !prev);
  };

  const isSupervisorOrOwner = currentUserRole === "owner" || currentUserRole === "sales_lead";
  const canView = isSupervisorOrOwner || (settings?.showFloorLeaderboardToReps ?? true);

  if (!canView || reps.length === 0) {
    return null;
  }

  const targetFrt = settings?.targetFrtSeconds || 30;
  const criticalFrt = settings?.criticalFrtAlertSeconds || 60;
  const enableGranular = settings?.enableGranularRepStatus ?? true;

  // Aggregate metrics
  const totalActiveChats = reps.reduce((sum, r) => sum + r.activeChatCount, 0);
  const totalHandledToday = reps.reduce((sum, r) => sum + r.chatsHandledToday, 0);
  const onlineClosersCount = reps.filter(r => r.isOnline && r.floorAvailability !== "offline").length;

  const repsWithFrt = reps.filter(r => r.avgFrtSeconds !== null && r.avgFrtSeconds !== undefined);
  const floorAvgFrt = repsWithFrt.length > 0
    ? Math.round(repsWithFrt.reduce((sum, r) => sum + (r.avgFrtSeconds || 0), 0) / repsWithFrt.length)
    : null;

  const handleStatusSelect = async (newAvail: RepAvailabilityState) => {
    if (currentUserId) {
      setLocalAvailabilities(prev => ({ ...prev, [currentUserId]: newAvail }));
    }
    if (onAvailabilityChange) {
      onAvailabilityChange(newAvail);
    }
    try {
      setIsUpdatingStatus(true);
      const res = await fetch("/api/radar/rep-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ availability: newAvail }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to update your floor status."));
      }
    } catch (e) {
      console.error("Failed to update status:", e);
      toast.error(getFriendlyErrorMessage(e, "Failed to update your floor status."));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // Sort reps: current logged-in user ALWAYS FIRST in line, then online reps, then offline reps
  const sortedReps = [...reps].sort((a, b) => {
    const aIsMe = a.userId === currentUserId;
    const bIsMe = b.userId === currentUserId;
    if (aIsMe && !bIsMe) return -1;
    if (!aIsMe && bIsMe) return 1;

    const aOnline = a.isOnline && a.floorAvailability !== "offline";
    const bOnline = b.isOnline && b.floorAvailability !== "offline";
    if (aOnline && !bOnline) return -1;
    if (!aOnline && bOnline) return 1;

    const aName = a.realFullName || a.westernPersonaName || "";
    const bName = b.realFullName || b.westernPersonaName || "";
    return aName.localeCompare(bName);
  });

  return (
    <div className="bg-white/95 border-b border-slate-200/90 shadow-2xs backdrop-blur-xs transition-all">
      {/* Strip Header Bar */}
      <div className="px-3.5 py-1.5 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <Activity className="w-3.5 h-3.5 text-indigo-600 animate-pulse" />
            <span className="tracking-tight">Live Floor Concurrency &amp; FRT</span>
          </div>

          <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200 text-slate-500 font-medium">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
              <strong className="text-slate-700">{onlineClosersCount}</strong> Closer{onlineClosersCount !== 1 ? "s" : ""} Online
            </span>
            <span>•</span>
            <span>
              <strong className="text-indigo-600">{totalActiveChats}</strong> Active Chats
            </span>
            <span>•</span>
            <span>
              Floor Avg FRT:{" "}
              {floorAvgFrt !== null ? (
                <strong
                  className={
                    floorAvgFrt <= targetFrt
                      ? "text-emerald-600"
                      : floorAvgFrt <= criticalFrt
                      ? "text-amber-600"
                      : "text-rose-600"
                  }
                >
                  ⚡ {floorAvgFrt}s
                </strong>
              ) : (
                <strong className="text-slate-400">--</strong>
              )}
            </span>
            <span>•</span>
            <span>
              <strong className="text-slate-700">{totalHandledToday}</strong> Today
            </span>
          </div>
        </div>

        <button
          onClick={toggleExpanded}
          className="flex items-center gap-1 px-2 py-0.5 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition font-medium cursor-pointer"
          title={isExpanded ? "Collapse floor strip" : "Expand floor strip"}
        >
          <span>{isExpanded ? "Hide Floor" : "Show Floor"}</span>
          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Expanded Reps Grid */}
      {isExpanded && (
        <div className="px-3 pb-2 pt-1 border-t border-slate-100 flex items-center gap-2 overflow-x-auto scrollbar-thin">
          {sortedReps.map(rep => {
            const isMe = rep.userId === currentUserId;
            const isBusy = rep.activeChatCount >= rep.maxCapacity;
            const frt = rep.avgFrtSeconds;
            const avail = (isMe && localAvailabilities[rep.userId]) || rep.floorAvailability || "online";
            const displayName = rep.realFullName || rep.westernPersonaName;

            // Status styling
            let statusDotColor = "bg-emerald-500";
            let statusLabel = "Available";
            if (avail === "offline") {
              statusDotColor = "bg-slate-400";
              statusLabel = "Offline";
            } else if (avail === "on_call") {
              statusDotColor = "bg-blue-500";
              statusLabel = "On Call 📞";
            } else if (avail === "break") {
              statusDotColor = "bg-amber-500";
              statusLabel = "Break ☕";
            } else if (avail === "wrap_up") {
              statusDotColor = "bg-purple-500";
              statusLabel = "Wrap-Up 📝";
            } else if (isBusy) {
              statusDotColor = "bg-rose-500";
              statusLabel = "Full (Busy)";
            }

            return (
              <div
                key={rep.userId}
                className={`shrink-0 flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${
                  isMe
                    ? "bg-indigo-50/70 border-indigo-200 shadow-2xs"
                    : "bg-slate-50/80 border-slate-200/80 hover:bg-white"
                }`}
              >
                {/* Status Dot & Closer Name */}
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${statusDotColor} ring-2 ring-white shadow-xs shrink-0`}
                    title={`Floor state: ${statusLabel}`}
                  />
                  <div className="flex flex-col">
                    <span
                      className="font-semibold text-slate-800 leading-tight flex items-center gap-1"
                      title={rep.westernPersonaName && rep.westernPersonaName !== displayName ? `Persona: ${rep.westernPersonaName}` : undefined}
                    >
                      {displayName}
                      {isMe && (
                        <span className="text-[9px] bg-indigo-600 text-white font-bold px-1 rounded uppercase tracking-wider">
                          You
                        </span>
                      )}
                    </span>
                    {isMe && enableGranular ? (
                      <select
                        value={avail}
                        disabled={isUpdatingStatus}
                        onChange={e => handleStatusSelect(e.target.value as RepAvailabilityState)}
                        className="text-[10px] text-indigo-700 font-bold bg-transparent border-0 p-0 cursor-pointer focus:outline-none"
                        title="Change your floor availability state"
                      >
                        <option value="online">🟢 Available</option>
                        <option value="on_call">📞 On Call</option>
                        <option value="break">☕ Break</option>
                        <option value="wrap_up">📝 Wrap-Up</option>
                        <option value="offline">⚪ Offline</option>
                      </select>
                    ) : (
                      <span className="text-[10px] text-slate-400 capitalize leading-none">
                        {statusLabel}
                      </span>
                    )}
                  </div>
                </div>

                {/* Capacity Counter */}
                <div
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold border ${
                    isBusy
                      ? "bg-amber-100/80 text-amber-800 border-amber-300"
                      : rep.activeChatCount > 0
                      ? "bg-blue-50 text-blue-700 border-blue-200"
                      : "bg-slate-100 text-slate-500 border-slate-200"
                  }`}
                  title={`Active chats: ${rep.activeChatCount} / Max Cap: ${rep.maxCapacity}`}
                >
                  <span>{rep.activeChatCount}</span>
                  <span className="opacity-50">/</span>
                  <span>{rep.maxCapacity}</span>
                </div>

                {/* FRT Metric */}
                <div
                  className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-bold border ${
                    frt === null
                      ? "bg-slate-100 text-slate-400 border-slate-200"
                      : frt <= targetFrt
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : frt <= criticalFrt
                      ? "bg-amber-50 text-amber-700 border-amber-200"
                      : "bg-rose-50 text-rose-700 border-rose-200"
                  }`}
                  title={
                    frt !== null
                      ? `Average First Response Time: ${frt}s (Target: ${targetFrt}s)`
                      : "No chats responded today"
                  }
                >
                  <Zap className="w-2.5 h-2.5 fill-current" />
                  <span>{frt !== null ? `${frt}s` : "--"}</span>
                </div>

                {/* CSAT or Handled Today */}
                <div className="text-[10px] text-slate-500 pl-1 border-l border-slate-200 flex flex-col leading-tight">
                  <span className="font-semibold text-slate-700">{rep.chatsHandledToday} handled</span>
                  {rep.csatAvg !== null && (
                    <span className="text-amber-600 font-bold">⭐ {rep.csatAvg}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
