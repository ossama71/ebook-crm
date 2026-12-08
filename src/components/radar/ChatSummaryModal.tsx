"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Sparkles,
  Clock,
  MessageSquare,
  Phone,
  Smartphone,
  Building2,
  UserCheck,
  CheckCircle2,
  Loader2,
  AlertCircle,
  FileText,
} from "lucide-react";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";

export interface ChatSummaryItem {
  id: string;
  visitorId: string;
  leadId?: string | null;
  interactionId?: string | null;
  brandName: string;
  authorName: string;
  channel: string;
  direction?: string;
  repPseudonym?: string | null;
  repRealName?: string | null;
  repDisplay?: string | null;
  conversationNumber: number;
  title: string;
  points: string[];
  rawTranscript?: string | null;
  outcome?: string | null;
  triggerReason: string;
  messageCount: number;
  aiModel?: string | null;
  endedAt: string;
  clientLocalTimeLabel?: string | null;
  clientLocalTimeZone?: string | null;
  createdAt: string;
}

interface ChatSummaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  visitorId: string;
  visitorName: string;
  brandName: string;
}

function getChannelBadge(channel?: string) {
  const c = (channel || "Website Chat").toLowerCase();
  if (c.includes("call") || c.includes("phone")) {
    return {
      label: "Phone Call",
      cls: "bg-sky-50 text-sky-800 border-sky-200",
      Icon: Phone,
    };
  }
  if (c.includes("sms") || c.includes("text")) {
    return {
      label: channel || "Text / SMS",
      cls: "bg-amber-50 text-amber-800 border-amber-200",
      Icon: Smartphone,
    };
  }
  return {
    label: "Website Chat",
    cls: "bg-indigo-50 text-indigo-800 border-indigo-200",
    Icon: MessageSquare,
  };
}

export function ChatSummaryModal({
  isOpen,
  onClose,
  visitorId,
  visitorName,
  brandName,
}: ChatSummaryModalProps) {
  const [summaries, setSummaries] = useState<ChatSummaryItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !visitorId) return;

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    fetch(`/api/radar/visitors/${encodeURIComponent(visitorId)}/summary`)
      .then(async (res) => {
        const data = await safeParseResponseJson(res);
        if (!res.ok || !data?.success) {
          throw new Error(await extractApiErrorMessage(res, "Unable to load chat summary timeline.", data));
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setSummaries(Array.isArray(data.summaries) ? data.summaries : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(getFriendlyErrorMessage(err, "Failed to load chat summaries."));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, visitorId]);

  if (!isOpen) return null;

  const formatTimestampWithClientLocal = (item: ChatSummaryItem) => {
    let base = item.endedAt;
    try {
      const d = new Date(item.endedAt);
      base = d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
    } catch {}
    return item.clientLocalTimeLabel
      ? `${base} (Client: ${item.clientLocalTimeLabel})`
      : base;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-slate-900 truncate">
                Conversation &amp; Call Summary Timeline
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {visitorName} &bull; {brandName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
              <Clock className="w-3 h-3" />
              Synced: Chats + Calls + SMS
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
              title="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {isLoading ? (
            <div className="py-14 flex flex-col items-center justify-center text-slate-500 gap-2.5">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
              <p className="text-xs font-medium">Loading unified summary timeline...</p>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex items-start gap-3 text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-bold">Could not load summaries</p>
                <p className="mt-0.5 text-rose-700">{error}</p>
              </div>
            </div>
          ) : summaries.length === 0 ? (
            <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-800">
                No Summaries Recorded Yet
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto mt-1.5 leading-relaxed">
                Website chat summaries generate automatically when a conversation ends. Call and SMS summaries also appear here automatically whenever a rep pastes a transcript/messages in{" "}
                <span className="font-semibold text-slate-700">Record Interaction</span>.
              </p>
            </div>
          ) : (
            <div className="relative pl-6 space-y-5 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-0.5 before:bg-indigo-100">
              {summaries.map((item) => {
                const badge = getChannelBadge(item.channel);
                const ChannelIcon = badge.Icon;
                const repFullLabel =
                  item.repDisplay ||
                  (item.repPseudonym && item.repRealName
                    ? `${item.repPseudonym} (${item.repRealName})`
                    : item.repPseudonym || item.repRealName || null);

                return (
                  <div key={item.id} className="relative">
                    {/* Timeline node */}
                    <div className="absolute -left-6 top-1 w-6 h-6 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs ring-4 ring-white">
                      {item.conversationNumber}
                    </div>

                    {/* Card */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs hover:border-indigo-200 transition">
                      <div className="flex flex-wrap items-start justify-between gap-2 mb-2.5">
                        <div className="min-w-0 w-full">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}
                            >
                              <ChannelIcon className="w-3 h-3 shrink-0" />
                              {badge.label}
                            </span>
                            <h3 className="text-sm font-bold text-slate-900">
                              {item.title}
                            </h3>
                            {item.outcome && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {item.outcome}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 mt-1.5">
                            <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                              <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                              {formatTimestampWithClientLocal(item)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                              <strong className="text-slate-700">{item.brandName}</strong>
                            </span>
                            {repFullLabel && (
                              <span className="inline-flex items-center gap-1">
                                <UserCheck className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>
                                  Rep: <strong className="text-slate-700">{repFullLabel}</strong>
                                </span>
                              </span>
                            )}
                            {item.messageCount > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <MessageSquare className="w-3 h-3 text-slate-400 shrink-0" />
                                {item.messageCount} {item.channel === "Phone Call" ? "lines" : "messages"}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <ul className="space-y-1.5 mt-2">
                        {item.points.map((point, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>

                      {item.rawTranscript && (
                        <details className="mt-3 pt-2.5 border-t border-slate-100">
                          <summary className="text-[11px] font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer inline-flex items-center gap-1 select-none">
                            <FileText className="w-3 h-3" />
                            <span>View full transcript / messages</span>
                          </summary>
                          <pre className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 whitespace-pre-wrap font-sans max-h-48 overflow-y-auto">
                            {item.rawTranscript}
                          </pre>
                        </details>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer — intentionally read-only with no manual regenerate button */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">
            {summaries.length > 0
              ? `${summaries.length} synced summary point${summaries.length === 1 ? "" : "s"} in timeline`
              : "Auto-synced across Chats, Calls & SMS"}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
