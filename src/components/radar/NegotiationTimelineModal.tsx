"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Portal } from "@/components/common/Portal";
import { useAuth } from "@/context/AuthContext";
import { StaffUser } from "@/types/auth";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import { formatClientLocalTime } from "@/utils/timezoneWindow";
import {
  NegotiationLead,
  TimelineEventItem,
} from "@/types/radar";
import {
  Clock,
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  Mail,
  Inbox,
  MessageSquare,
  MessageCircle,
  FileText,
  X,
  Activity,
  CalendarClock,
  GitCommit,
  Loader2,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
} from "lucide-react";

interface NegotiationTimelineModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: NegotiationLead | null;
  onOpenTranscript?: () => void;
}

type TimelineFilter = "all" | "interactions" | "followups" | "lifecycle";

function getEventIcon(ev: TimelineEventItem) {
  if (ev.category === "followup") return CalendarClock;
  if (ev.category === "lifecycle") return GitCommit;
  switch (ev.type) {
    case "call_outbound":
      return PhoneOutgoing;
    case "call_inbound":
      return PhoneIncoming;
    case "email_sent":
      return Mail;
    case "email_received":
      return Inbox;
    case "website_chat":
      return MessageCircle;
    case "sms_outbound":
    case "sms_inbound":
      return MessageSquare;
    case "note":
    case "meeting":
      return FileText;
    default:
      return ev.channel?.toLowerCase().includes("phone") ? Phone : Activity;
  }
}

function getBadgeStyle(ev: TimelineEventItem) {
  if (ev.category === "followup") {
    if (ev.type === "followup_scheduled") {
      return "bg-amber-50 text-amber-800 border-amber-200";
    }
    if (ev.type === "followup_missed") {
      return "bg-rose-50 text-rose-700 border-rose-200";
    }
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (ev.category === "lifecycle") {
    return "bg-slate-100 text-slate-700 border-slate-200";
  }
  if (ev.direction === "inbound") {
    return "bg-sky-50 text-sky-700 border-sky-200";
  }
  if (ev.direction === "outbound") {
    return "bg-indigo-50 text-indigo-700 border-indigo-200";
  }
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function getDotStyle(ev: TimelineEventItem) {
  if (ev.category === "followup") {
    if (ev.type === "followup_scheduled") return "bg-amber-500 text-white";
    if (ev.type === "followup_missed") return "bg-rose-500 text-white";
    return "bg-emerald-600 text-white";
  }
  if (ev.category === "lifecycle") return "bg-slate-600 text-white";
  if (ev.direction === "inbound") return "bg-sky-600 text-white";
  return "bg-slate-900 text-white";
}

function buildFallbackEvents(lead: NegotiationLead, users: StaffUser[] = []): TimelineEventItem[] {
  const list: TimelineEventItem[] = [];

  (lead.interactions || []).forEach((inter) => {
    const isInboundCustomer =
      inter.direction === "inbound" &&
      (inter.type === "email_received" || inter.type === "website_chat");
    const rawTs = inter.occurredAtRaw || inter.createdAt || new Date().toISOString();
    let summaryPoints: string[] | undefined = undefined;
    if (inter.aiSummaryPointsJson) {
      try {
        const parsed = JSON.parse(inter.aiSummaryPointsJson);
        if (Array.isArray(parsed) && parsed.length > 0) {
          summaryPoints = parsed.map(String).filter(Boolean);
        }
      } catch {}
    }

    list.push({
      id: `inter-${inter.id}`,
      category: inter.type === "lifecycle" ? "lifecycle" : "interaction",
      type: inter.type,
      direction: inter.direction,
      channel: inter.channel,
      title: inter.summary,
      description: inter.details || null,
      summaryPoints,
      rawTranscript: inter.rawTranscript || null,
      statusOrOutcome: inter.outcome || null,
      brandName: inter.brandName || lead.brandName,
      repRealName: inter.repRealName || null,
      pseudonym: inter.pseudonym || null,
      actorName: isInboundCustomer
        ? inter.actorName
        : formatRepFromStaffList(inter.actorName, users, inter.brandName || lead.brandName, lead.closerId),
      timestamp: inter.occurredAt,
      clientLocalTimeLabel:
        inter.clientLocalTimeLabel || formatClientLocalTime(rawTs, lead).clientTimeLabel,
      timestampRaw: rawTs,
    });
  });

  (lead.stepsHistory || []).forEach((step) => {
    const isScheduled = step.status === "scheduled";
    list.push({
      id: `flw-${step.id}`,
      category: "followup",
      type: isScheduled ? "followup_scheduled" : step.status === "missed" ? "followup_missed" : "followup_completed",
      direction: "internal",
      channel: step.channel,
      title: isScheduled
        ? `Follow-up Reminder Scheduled: ${step.plannedAction}`
        : step.plannedAction || `${step.channel} Follow-up`,
      description: step.notes || null,
      statusOrOutcome: isScheduled ? `Scheduled: ${step.scheduledAt}` : step.outcomeType || "Completed",
      actorName: formatRepFromStaffList(step.closerPersona || lead.closerPersona, users, lead.brandName, lead.closerId),
      timestamp: step.loggedAt || step.scheduledAt,
      timestampRaw: step.createdAt || new Date().toISOString(),
    });
  });

  return list;
}

export function NegotiationTimelineModal({
  isOpen,
  onClose,
  lead,
  onOpenTranscript,
}: NegotiationTimelineModalProps) {
  const { users } = useAuth();
  const [events, setEvents] = useState<TimelineEventItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [filter, setFilter] = useState<TimelineFilter>("all");

  useEffect(() => {
    if (!isOpen || !lead) return;
    setFilter("all");
    setEvents(buildFallbackEvents(lead, users));
    setIsLoading(true);

    fetch(`/api/leads/${lead.id}/timeline`)
      .then((res) => (res.ok ? res.json().catch(() => null) : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.events)) {
          setEvents(data.events);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, [isOpen, lead?.id]);

  const filteredEvents = useMemo(() => {
    if (filter === "all") return events;
    if (filter === "interactions") return events.filter((e) => e.category === "interaction");
    if (filter === "followups") return events.filter((e) => e.category === "followup");
    return events.filter((e) => e.category === "lifecycle");
  }, [events, filter]);

  const counts = useMemo(
    () => ({
      all: events.length,
      interactions: events.filter((e) => e.category === "interaction").length,
      followups: events.filter((e) => e.category === "followup").length,
      lifecycle: events.filter((e) => e.category === "lifecycle").length,
    }),
    [events]
  );

  if (!isOpen || !lead) return null;

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full flex flex-col text-left animate-in zoom-in-95 max-h-[86vh] overflow-hidden">
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Timeline &mdash; {lead.authorName}
                </h3>
                <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                  <span>
                    {events.length} {events.length === 1 ? "event" : "events"}
                  </span>
                  {isLoading && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {lead.chatHistory && onOpenTranscript && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenTranscript();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Transcript</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Filter Strip */}
          <div className="px-5 py-2.5 border-b border-slate-100 bg-slate-50/70 flex items-center gap-1.5 overflow-x-auto shrink-0">
            {(
              [
                { id: "all", label: "All Activity", count: counts.all },
                { id: "interactions", label: "Interactions", count: counts.interactions },
                { id: "followups", label: "Follow-ups", count: counts.followups },
                { id: "lifecycle", label: "Pipeline Events", count: counts.lifecycle },
              ] as { id: TimelineFilter; label: string; count: number }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
                  filter === tab.id
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    filter === tab.id ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Unified Timeline Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs chat-scrollbar">
            {filteredEvents.length === 0 ? (
              <div className="py-10 px-6 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-500 text-xs">
                No events recorded in this view yet.
              </div>
            ) : (
              <div className="relative pl-5 space-y-3 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
                {filteredEvents.map((ev) => {
                  const Icon = getEventIcon(ev);
                  return (
                    <div key={ev.id} className="relative">
                      <div
                        className={`absolute -left-5 top-2.5 w-4 h-4 rounded-full flex items-center justify-center ${getDotStyle(
                          ev
                        )}`}
                      >
                        <Icon className="w-2.5 h-2.5" />
                      </div>

                      <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1.5">
                        <div className="flex items-start justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {ev.category === "followup"
                                ? "Follow-up"
                                : ev.category === "lifecycle"
                                ? "Pipeline"
                                : ev.channel}
                            </span>

                            {ev.category === "interaction" && ev.direction === "inbound" && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-sky-700">
                                <ArrowDownLeft className="w-3 h-3" />
                                <span>Inbound</span>
                              </span>
                            )}
                            {ev.category === "interaction" && ev.direction === "outbound" && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-700">
                                <ArrowUpRight className="w-3 h-3" />
                                <span>Outbound</span>
                              </span>
                            )}

                            <span className="font-bold text-xs text-slate-900">
                              {ev.title}
                            </span>

                            {ev.statusOrOutcome && (
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${getBadgeStyle(
                                  ev
                                )}`}
                              >
                                {ev.statusOrOutcome}
                              </span>
                            )}
                          </div>

                          <span className="text-[11px] text-slate-400 shrink-0 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            <span>
                              {ev.timestamp}
                              {(ev.clientLocalTimeLabel || formatClientLocalTime(ev.timestampRaw, lead).clientTimeLabel) && (
                                <span className="text-slate-500 font-medium">
                                  {" "}
                                  (Client: {ev.clientLocalTimeLabel || formatClientLocalTime(ev.timestampRaw, lead).clientTimeLabel})
                                </span>
                              )}
                            </span>
                          </span>
                        </div>

                        {ev.summaryPoints && ev.summaryPoints.length > 0 ? (
                          <ul className="space-y-1 pt-0.5">
                            {ev.summaryPoints.map((pt, idx) => (
                              <li
                                key={idx}
                                className="flex items-start gap-1.5 text-xs text-slate-700 leading-relaxed"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                                <span>{pt}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          ev.description && (
                            <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap break-words">
                              {ev.description}
                            </p>
                          )
                        )}

                        {ev.rawTranscript && (
                          <details className="pt-1.5">
                            <summary className="text-[11px] font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer inline-flex items-center gap-1 select-none">
                              <FileText className="w-3 h-3" />
                              <span>View pasted transcript / messages</span>
                            </summary>
                            <pre className="mt-1.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 whitespace-pre-wrap font-sans max-h-40 overflow-y-auto">
                              {ev.rawTranscript}
                            </pre>
                          </details>
                        )}

                        <div className="text-[10px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-700">
                            {ev.brandName || lead.brandName}
                          </span>
                          <span className="text-slate-300">&bull;</span>
                          <span>
                            {ev.category === "interaction" &&
                            ev.direction === "inbound" &&
                            (ev.type === "email_received" ||
                              ev.type === "website_chat" ||
                              ev.type === "sms_inbound") ? (
                              <>
                                From <span className="font-medium text-slate-700">{ev.actorName}</span>
                                {(ev.pseudonym || ev.repRealName) && (
                                  <span className="text-slate-500">
                                    {" -> "}
                                    {ev.pseudonym || ""}
                                    {ev.repRealName ? ` (${ev.repRealName})` : ""}
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                By{" "}
                                <span className="font-medium text-slate-700">
                                  {formatRepFromStaffList(
                                    ev.actorName,
                                    users,
                                    ev.brandName || lead.brandName,
                                    lead.closerId
                                  )}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-end bg-slate-50/70 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
