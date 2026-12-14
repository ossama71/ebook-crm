"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Portal } from "@/components/common/Portal";
import { extractApiErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { NegotiationLead, OutreachCampaignItem } from "@/types/radar";
import { StaffUser } from "@/types/auth";
import { useAuth } from "@/context/AuthContext";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import { evaluateLeadTimeWindow } from "@/utils/timezoneWindow";
import { formatLeadLocationDisplay } from "@/lib/locations";
import { UniversalInteractionForm, UniversalInteractionSubmitData } from "@/components/common/UniversalInteractionForm";
import { formatWordCountStatusLabel } from "@/lib/taxonomies";
import {
  evaluateCampaignLeadEligibility,
  getLeadAttemptSummary,
  renderCampaignTextTokens,
} from "@/utils/campaignSegmentation";
import {
  Phone,
  PhoneCall,
  X,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Clock,
  FileText,
  ShieldAlert,
  Loader2,
  Play,
  Square,
  Voicemail,
  Copy,
  Check,
  Calendar,
  AlertTriangle,
  User,
  BookOpen,
  DollarSign,
  History,
} from "lucide-react";

interface PowerDialerModalProps {
  isOpen: boolean;
  onClose: () => void;
  campaign: OutreachCampaignItem | null;
  leads: NegotiationLead[];
  initialLeadId?: string | null;
  users: StaffUser[];
  currentPersona: string;
  onExecuted: () => Promise<void> | void;
}

export function PowerDialerModal({
  isOpen,
  onClose,
  campaign,
  leads,
  initialLeadId,
  users,
  currentPersona,
  onExecuted,
}: PowerDialerModalProps) {
  const { brands } = useAuth();
  const [queueIndex, setQueueIndex] = useState(0);
  const [leftTab, setLeftTab] = useState<"details" | "script" | "history">("details");
  const [scriptTab, setScriptTab] = useState<"script" | "voicemail" | "objections">("script");
  const [includeOutsideWindow, setIncludeOutsideWindow] = useState(true);
  const [timerActive, setTimerActive] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [copiedPhone, setCopiedPhone] = useState(false);

  const [sessionStats, setSessionStats] = useState({
    dialed: 0,
    accepted: 0,
    callback: 0,
    declined: 0,
    noAnswerOrVm: 0,
  });

  const cfg = campaign?.config || {};

  const evaluatedLeads = useMemo(() => {
    const mapped = leads.map((l) => {
      if (campaign) {
        return evaluateCampaignLeadEligibility(l, campaign, {
          ignoreTimeWindow: includeOutsideWindow,
        });
      }
      const attempts = getLeadAttemptSummary(l, null);
      const tzCheck = evaluateLeadTimeWindow(l, {
        enabled: true,
        windowStart: "09:00",
        windowEnd: "18:00",
      });
      return {
        lead: l,
        eligible: Boolean(l.phoneNumber?.trim()) && !l.doNotCall,
        skipReason: l.doNotCall ? "DNC" : !l.phoneNumber?.trim() ? "No Phone" : null,
        attempts,
        tzCheck,
      };
    });

    const eligibleOnly = mapped.filter((item) => item.eligible || item.lead.id === initialLeadId);

    const order = cfg.callPriorityOrder || "highest_deal";
    eligibleOnly.sort((a, b) => {
      if (order === "highest_deal") return (b.lead.dealValue || 0) - (a.lead.dealValue || 0);
      if (order === "fewest_attempts") return a.attempts.totalCalls - b.attempts.totalCalls;
      if (order === "tz_closing_soon") {
        if (a.tzCheck.inWindow !== b.tzCheck.inWindow) return a.tzCheck.inWindow ? -1 : 1;
        return a.tzCheck.minutesRemainingInWindow - b.tzCheck.minutesRemainingInWindow;
      }
      if (order === "alphabetical") return a.lead.authorName.localeCompare(b.lead.authorName);
      return 0;
    });

    return { ordered: eligibleOnly, skippedCount: mapped.length - eligibleOnly.length };
  }, [leads, campaign, includeOutsideWindow, initialLeadId, cfg.callPriorityOrder]);

  useEffect(() => {
    if (!isOpen) return;
    let startIdx = 0;
    if (initialLeadId) {
      const idx = evaluatedLeads.ordered.findIndex((item) => item.lead.id === initialLeadId);
      if (idx >= 0) startIdx = idx;
    }
    setQueueIndex(startIdx);
    setLeftTab("details");
    setTimerActive(false);
    setElapsedSec(0);
    setCopiedPhone(false);
    setSessionStats({ dialed: 0, accepted: 0, callback: 0, declined: 0, noAnswerOrVm: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, campaign?.id, initialLeadId]);

  useEffect(() => {
    if (!timerActive) return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [timerActive]);

  if (!isOpen) return null;

  const currentItem = evaluatedLeads.ordered[queueIndex];
  const currentLead = currentItem?.lead;
  const mins = Math.floor(elapsedSec / 60).toString().padStart(2, "0");
  const secs = (elapsedSec % 60).toString().padStart(2, "0");

  const resetFormForNextLead = (nextIdx: number) => {
    setQueueIndex(nextIdx);
    setTimerActive(false);
    setElapsedSec(0);
    setLeftTab("details");
  };

  const triggerDialLaunch = async (phone?: string) => {
    if (!phone) return;
    setTimerActive(true);
    const mode = cfg.dialLaunchMode || "tel_and_copy";
    if (mode === "tel_and_copy" || mode === "copy_only") {
      try {
        await navigator.clipboard.writeText(phone);
        setCopiedPhone(true);
        setTimeout(() => setCopiedPhone(false), 2000);
      } catch {}
    }
    if (mode === "tel_and_copy" || mode === "tel_only") {
      window.location.href = `tel:${phone}`;
    }
  };

  const approachingCampaignBrand = campaign?.brandId
    ? brands.find((b) => b.id === campaign.brandId)
    : null;

  const handleUniversalCallSubmit = async (data: UniversalInteractionSubmitData) => {
    if (!currentLead) return;
    const finalOutcome = data.outcome;
    const duration = data.durationSec !== undefined ? data.durationSec : elapsedSec;

    let ok = false;
    if (campaign) {
      const res = await fetch(`/api/campaigns/${campaign.id}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadIds: [currentLead.id],
          callOutcome: finalOutcome,
          callNotes: data.details || finalOutcome,
          callDurationSec: duration,
          sentiment: data.sentiment,
          objectionCategory: data.objectionCategory,
          campaignSegment: data.campaignSegment,
          promoteToFollowups: data.promoteToFollowups,
          rawTranscript: data.rawTranscript,
          callbackAt: data.callbackAt || null,
          callbackTimeOptional: Boolean(data.callbackTimeOptional),
          approachingBrandId: data.selectedBrandId,
          approachingBrandName: data.selectedBrandName,
        }),
      });
      const json = await safeParseResponseJson(res);
      ok = Boolean(res.ok && json?.success);
      if (!ok) throw new Error(await extractApiErrorMessage(res, "Failed saving call outcome.", json));
    } else {
      const res = await fetch(`/api/leads/${currentLead.id}/interactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "call_outbound",
          direction: "outbound",
          channel: "Phone Call",
          summary: `Call: ${finalOutcome}`,
          details: [
            data.details || null,
            duration > 0 ? `Duration: ${duration}s` : null,
          ]
            .filter(Boolean)
            .join(" • ") || null,
          rawTranscript: data.rawTranscript,
          outcome: finalOutcome,
          sentiment: data.sentiment,
          objectionCategory: data.objectionCategory,
          campaignSegment: data.campaignSegment,
          brandId: data.selectedBrandId || currentLead.brandId || null,
          brandName: data.selectedBrandName || currentLead.brandName,
          promoteToFollowups: data.promoteToFollowups,
          callbackAt: data.callbackAt,
          callbackTimeOptional: data.callbackTimeOptional,
        }),
      });
      const json = await safeParseResponseJson(res);
      ok = Boolean(res.ok && json?.success);
      if (!ok) throw new Error(await extractApiErrorMessage(res, "Failed saving call interaction.", json));
      if (/do not call|\bdnc\b/i.test(finalOutcome)) {
        await fetch(`/api/leads/${currentLead.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ doNotCall: true }),
        }).catch(() => {});
      }
    }

    if (ok) {
      setSessionStats((prev) => ({
        dialed: prev.dialed + 1,
        accepted: prev.accepted + (/accepted|verbal/i.test(finalOutcome) ? 1 : 0),
        callback: prev.callback + (/call me later|callback|call back/i.test(finalOutcome) ? 1 : 0),
        declined: prev.declined + (/declined|rejected|not interested|opted out|dnc/i.test(finalOutcome) ? 1 : 0),
        noAnswerOrVm: prev.noAnswerOrVm + (/no answer|voicemail|busy/i.test(finalOutcome) ? 1 : 0),
      }));

      const isDncOutcome = /do not call|\bdnc\b/i.test(finalOutcome);
      const removedFromQueue = Boolean((data.promoteToFollowups && !isDncOutcome) || isDncOutcome);
      const remainingCount = evaluatedLeads.ordered.length - (removedFromQueue ? 1 : 0);
      await onExecuted();

      const nextIdx = removedFromQueue ? queueIndex : queueIndex + 1;
      if (nextIdx < remainingCount) {
        resetFormForNextLead(nextIdx);
        const nextLeadIdx = removedFromQueue ? queueIndex + 1 : nextIdx;
        const nextLead = evaluatedLeads.ordered[nextLeadIdx]?.lead;
        if (cfg.autoAdvanceNextLead && nextLead?.phoneNumber && cfg.dialLaunchMode === "copy_only") {
          try {
            await navigator.clipboard.writeText(nextLead.phoneNumber);
            setCopiedPhone(true);
            setTimeout(() => setCopiedPhone(false), 1800);
          } catch {}
        }
      } else {
        onClose();
      }
    }
  };

  const hasBookStages = currentLead?.bookStages && Object.keys(currentLead.bookStages).length > 0;
  const locationDisplay = currentLead
    ? formatLeadLocationDisplay(
        currentLead.locationCity,
        currentLead.locationState,
        currentLead.locationCountry,
        currentLead.timeZone,
        currentLead.phoneNumber
      )
    : "";

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/45 backdrop-blur-xs animate-in fade-in">
        <div className="bg-slate-50 rounded-2xl border border-slate-200/90 shadow-2xl max-w-5xl w-full flex flex-col text-left animate-in zoom-in-95 max-h-[92vh] overflow-hidden">
          {/* Calm Minimalist Header */}
          <div className="px-5 py-3 border-b border-slate-200 bg-white shrink-0 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <PhoneCall className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    {campaign ? campaign.name : "Call Workspace"}
                  </h3>
                  {evaluatedLeads.ordered.length > 0 && (
                    <select
                      value={queueIndex}
                      onChange={(e) => resetFormForNextLead(Number(e.target.value))}
                      className="px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      title="Switch directly to any lead in queue"
                    >
                      {evaluatedLeads.ordered.map((item, idx) => (
                        <option key={item.lead.id} value={idx}>
                          {idx + 1} / {evaluatedLeads.ordered.length}: {item.lead.authorName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {/* Quiet Session Counters */}
              <div className="hidden md:flex items-center gap-2 text-[11px] text-slate-500 bg-slate-50 px-3 py-1 rounded-lg border border-slate-200/80">
                <span>
                  Dialed <strong className="text-slate-900">{sessionStats.dialed}</strong>
                </span>
                <span className="text-slate-300">&bull;</span>
                <span>
                  Accepted <strong className="text-emerald-700">{sessionStats.accepted}</strong>
                </span>
                <span className="text-slate-300">&bull;</span>
                <span>
                  Later <strong className="text-indigo-700">{sessionStats.callback}</strong>
                </span>
                <span className="text-slate-300">&bull;</span>
                <span>
                  No Ans/VM <strong className="text-amber-700">{sessionStats.noAnswerOrVm}</strong>
                </span>
                <span className="text-slate-300">&bull;</span>
                <span>
                  Declined <strong className="text-rose-700">{sessionStats.declined}</strong>
                </span>
              </div>

              {campaign?.config?.enableTzWindow && (
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeOutsideWindow}
                    onChange={(e) => setIncludeOutsideWindow(e.target.checked)}
                  />
                  <span>All Hours</span>
                </label>
              )}

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!currentLead ? (
            <div className="p-12 text-center space-y-3 text-xs bg-white">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <p className="font-bold text-slate-900 text-sm">No Dialable Leads Remaining</p>
              <p className="text-slate-500">
                {evaluatedLeads.skippedCount > 0
                  ? `${evaluatedLeads.skippedCount} lead(s) were filtered by timezone window, DNC, or missing phone.`
                  : "All leads in this queue have been processed."}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer"
              >
                Close Workspace
              </button>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs chat-scrollbar">
              {/* LEFT PANE (7 cols): Complete Lead Context in Minimalist Hierarchy */}
              <div className="lg:col-span-7 flex flex-col gap-3 min-h-0">
                {/* Identity & Primary Dial Bar */}
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-extrabold text-base text-slate-900 truncate">
                          {currentLead.authorName}
                        </h4>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          {currentLead.brandName}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-900 text-white">
                          Attempt #{currentItem.attempts.totalCalls + 1}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            currentItem.tzCheck.inWindow ? "text-emerald-700" : "text-amber-700"
                          }`}
                        >
                          {currentItem.tzCheck.inWindow ? (
                            <Clock className="w-3 h-3" />
                          ) : (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                          <span>{currentItem.tzCheck.localTimeLabel}</span>
                          <span>({currentItem.tzCheck.reason})</span>
                        </span>
                        {currentLead.isAuthor === false && (
                          <>
                            <span className="text-slate-300">&bull;</span>
                            <span className="text-amber-800 font-semibold">
                              {currentLead.clientRole || "Representative"}
                              {currentLead.authorNameActual ? ` for ${currentLead.authorNameActual}` : ""}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Deal Value
                      </span>
                      <span className="font-black text-base text-emerald-700 tabular-nums">
                        {currentLead.dealValueStatus === "tbd"
                          ? "TBD"
                          : currentLead.dealValueStatus === "na"
                          ? "N/A"
                          : `$${currentLead.dealValue.toLocaleString()}`}
                      </span>
                    </div>
                  </div>

                  {/* Clean Dial Strip */}
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    {currentLead.phoneNumber ? (
                      <>
                        <button
                          type="button"
                          onClick={() => triggerDialLaunch(currentLead.phoneNumber)}
                          className="flex-1 py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 transition cursor-pointer shadow-2xs"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span className="font-mono">{currentLead.phoneNumber}</span>
                          <span className="text-emerald-100 font-semibold text-[11px]">&bull; Dial in PC App</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(currentLead.phoneNumber);
                              setCopiedPhone(true);
                              setTimeout(() => setCopiedPhone(false), 1800);
                            } catch {}
                          }}
                          className="px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer flex items-center gap-1 text-[11px] font-semibold"
                          title="Copy phone number"
                        >
                          {copiedPhone ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedPhone ? "Copied" : "Copy"}</span>
                        </button>
                      </>
                    ) : (
                      <div className="flex-1 py-2 px-3 rounded-xl bg-slate-100 text-slate-500 font-semibold text-center">
                        No Primary Phone
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setTimerActive((prev) => !prev)}
                      className={`px-3 py-2 rounded-xl font-mono font-bold flex items-center gap-1.5 border cursor-pointer transition ${
                        timerActive
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                      title="Toggle call duration timer"
                    >
                      {timerActive ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      <span>{mins}:{secs}</span>
                    </button>
                  </div>
                </div>

                {/* Calm Segmented Sub-Tabs for Everything About the Lead */}
                <div className="bg-white rounded-2xl border border-slate-200/90 flex flex-col flex-1 min-h-0 shadow-2xs overflow-hidden">
                  <div className="px-3 pt-2.5 pb-2 border-b border-slate-100 flex items-center gap-1.5 bg-slate-50/60 shrink-0">
                    <button
                      type="button"
                      onClick={() => setLeftTab("details")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                        leftTab === "details"
                          ? "bg-white text-slate-900 border border-slate-200 shadow-2xs"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>Lead Details</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeftTab("script")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                        leftTab === "script"
                          ? "bg-white text-slate-900 border border-slate-200 shadow-2xs"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Call Script</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeftTab("history")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                        leftTab === "history"
                          ? "bg-white text-slate-900 border border-slate-200 shadow-2xs"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>History &amp; Books ({(currentLead.interactions?.length || 0)})</span>
                    </button>
                  </div>

                  {/* Tab Body */}
                  <div className="p-4 flex-1 overflow-y-auto space-y-4 chat-scrollbar">
                    {leftTab === "details" && (
                      <>
                        {/* Contact & Attribution Grid */}
                        <div className="space-y-2">
                          <h5 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                            <User className="w-3 h-3" />
                            <span>Contact &amp; Location</span>
                          </h5>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 p-3 rounded-xl bg-slate-50/70 border border-slate-200/70 text-[11px]">
                            <div>
                              <span className="text-slate-400 block text-[10px]">Email</span>
                              <span className="font-semibold text-slate-900 break-all">
                                {currentLead.emailAddress || "Not provided"}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[10px]">Location &amp; Timezone</span>
                              <span className="font-semibold text-slate-900">
                                {locationDisplay}
                                {currentLead.timeZone ? ` (${currentLead.timeZone})` : ""}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[10px]">Contact Role / Identity</span>
                              <span className="font-semibold text-slate-900">
                                {currentLead.clientRole || (currentLead.isAuthor === false ? "Representative" : "Author")}
                                {currentLead.contactRelationDetail ? ` (${currentLead.contactRelationDetail})` : ""}
                                {currentLead.authorNameActual ? ` • Author: ${currentLead.authorNameActual}` : ""}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[10px]">Assigned Rep &amp; Source</span>
                              <span className="font-semibold text-slate-900">
                                {formatRepFromStaffList(currentLead.closerPersona, users, currentLead.brandName, currentLead.closerId)}
                                {" • "}
                                {currentLead.leadSource || "Manual Intake"}
                              </span>
                            </div>
                            {(currentLead.businessName || currentLead.contactDesignation) && (
                              <div>
                                <span className="text-slate-400 block text-[10px]">Business / Designation</span>
                                <span className="font-semibold text-slate-900">
                                  {[currentLead.businessName, currentLead.contactDesignation].filter(Boolean).join(" — ")}
                                </span>
                              </div>
                            )}
                            {currentLead.decisionMakerRole && (
                              <div>
                                <span className="text-slate-400 block text-[10px]">Decision Authority</span>
                                <span className="font-semibold text-slate-900">{currentLead.decisionMakerRole}</span>
                              </div>
                            )}
                            {currentLead.secondaryContactName && (
                              <div>
                                <span className="text-slate-400 block text-[10px]">Other Contact Person</span>
                                <span className="font-semibold text-slate-900">
                                  {currentLead.secondaryContactName}
                                  {currentLead.secondaryContactRelation ? ` (${currentLead.secondaryContactRelation})` : ""}
                                </span>
                              </div>
                            )}
                            {Array.isArray(currentLead.alternatePhones) && currentLead.alternatePhones.length > 0 && (
                              <div>
                                <span className="text-slate-400 block text-[10px]">Alternate Phones</span>
                                <span className="font-mono font-semibold text-slate-800">
                                  {currentLead.alternatePhones.join(", ")}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Deal Economics & Intent */}
                        <div className="space-y-2">
                          <h5 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                            <DollarSign className="w-3 h-3" />
                            <span>Deal Economics &amp; Purchase Intent</span>
                          </h5>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 p-3 rounded-xl bg-slate-50/70 border border-slate-200/70 text-[11px]">
                            <div>
                              <span className="text-slate-400 block text-[10px]">Payment Structure</span>
                              <span className="font-semibold text-slate-900">
                                {currentLead.paymentType === "plan"
                                  ? currentLead.paymentPlanTbd
                                    ? "Payment Plan (All Terms To Be Decided)"
                                    : [
                                        "Payment Plan",
                                        currentLead.depositRequirement > 0
                                          ? `Upfront $${currentLead.depositRequirement.toLocaleString()}`
                                          : "Upfront TBD",
                                        currentLead.paymentPlanTenure || null,
                                        currentLead.paymentPlanMilestones || null,
                                      ]
                                        .filter(Boolean)
                                        .join(" • ")
                                  : currentLead.paymentType === "full"
                                  ? "Full Payment (100%)"
                                  : currentLead.paymentType === "na"
                                  ? "N/A"
                                  : "To Be Decided"}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[10px]">Purchase Intent</span>
                              <span className="font-semibold text-slate-900">
                                {currentLead.purchaseIntent || "Not specified"}
                                {currentLead.expectedPurchaseDate ? ` (${currentLead.expectedPurchaseDate})` : ""}
                              </span>
                              {currentLead.expectedPurchaseNote && (
                                <span className="block text-[10px] text-slate-500 italic mt-0.5">
                                  &ldquo;{currentLead.expectedPurchaseNote}&rdquo;
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Manuscript & Scope */}
                        <div className="space-y-2">
                          <h5 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                            <BookOpen className="w-3 h-3" />
                            <span>Manuscript, Stage &amp; Services</span>
                          </h5>
                          <div className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/70 space-y-2.5 text-[11px]">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                              <div>
                                <span className="text-slate-400 block text-[10px]">Book Title &amp; Genre</span>
                                <span className="font-semibold text-slate-900">
                                  {currentLead.books?.[0]?.title ? `${currentLead.books[0].title} — ` : ""}
                                  {currentLead.genre || "Not specified"}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px]">Word Count</span>
                                <span className="font-mono font-semibold text-slate-900">
                                  {formatWordCountStatusLabel(
                                    currentLead.wordCountStatus,
                                    currentLead.currentWordCount,
                                    currentLead.wordCount
                                  )}
                                </span>
                              </div>
                            </div>

                            {hasBookStages && (
                              <div className="pt-2 border-t border-slate-200/60 flex flex-wrap gap-1.5">
                                {Object.entries(currentLead.bookStages!).map(([cat, val]) => (
                                  <span
                                    key={cat}
                                    className="text-[10px] font-medium px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-800"
                                  >
                                    <span className="text-slate-400">{cat}:</span> <strong>{val}</strong>
                                  </span>
                                ))}
                              </div>
                            )}

                            {(currentLead.publishingPlatforms?.length || currentLead.publishingFormats?.length || currentLead.servicesSelected?.length) ? (
                              <div className="pt-2 border-t border-slate-200/60 space-y-1.5">
                                {currentLead.publishingPlatforms && currentLead.publishingPlatforms.length > 0 && (
                                  <div>
                                    <span className="text-slate-400 text-[10px] mr-1.5">Platforms:</span>
                                    <span className="font-medium text-slate-800">{currentLead.publishingPlatforms.join(", ")}</span>
                                  </div>
                                )}
                                {currentLead.publishingFormats && currentLead.publishingFormats.length > 0 && (
                                  <div>
                                    <span className="text-slate-400 text-[10px] mr-1.5">Formats:</span>
                                    <span className="font-medium text-slate-800">{currentLead.publishingFormats.join(", ")}</span>
                                  </div>
                                )}
                                {currentLead.servicesSelected && currentLead.servicesSelected.length > 0 && (
                                  <div>
                                    <span className="text-slate-400 text-[10px] mr-1.5">Services:</span>
                                    <span className="font-semibold text-emerald-800">{currentLead.servicesSelected.join(", ")}</span>
                                  </div>
                                )}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {/* Notes & Prior Call Summary */}
                        {(currentLead.keyHurdleNote || currentItem.attempts.lastCallOutcome) && (
                          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-1 text-[11px]">
                            {currentItem.attempts.lastCallOutcome && (
                              <div className="text-slate-700">
                                <span className="font-bold">Last Call ({currentItem.attempts.lastCallAt || "prior"}):</span>{" "}
                                {currentItem.attempts.lastCallOutcome}
                              </div>
                            )}
                            {currentLead.keyHurdleNote && (
                              <div className="text-amber-950">
                                <span className="font-bold">Notes / Hurdle:</span> {currentLead.keyHurdleNote}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {leftTab === "script" && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-1.5">
                          {[
                            { id: "script", label: "Opening Script", icon: FileText },
                            { id: "voicemail", label: "Voicemail Drop", icon: Voicemail },
                            { id: "objections", label: "Rebuttals", icon: ShieldAlert },
                          ].map((tab) => {
                            const Icon = tab.icon;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setScriptTab(tab.id as any)}
                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition ${
                                  scriptTab === tab.id
                                    ? "bg-slate-900 text-white"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                                <span>{tab.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">
                          {scriptTab === "script" &&
                            renderCampaignTextTokens(
                              cfg.callScript ||
                                "Hi {{author_first_name}}, this is {{closer_persona}} from {{brand_name}} calling about '{{book_title}}'.",
                              currentLead,
                              currentLead.closerPersona
                            )}
                          {scriptTab === "voicemail" &&
                            renderCampaignTextTokens(
                              cfg.voicemailDropScript ||
                                "Hi {{author_first_name}}, {{closer_persona}} at {{brand_name}} calling regarding '{{book_title}}'. Call me back at {{closer_did}}.",
                              currentLead,
                              currentLead.closerPersona
                            )}
                          {scriptTab === "objections" &&
                            renderCampaignTextTokens(
                              cfg.objectionRebuttals ||
                                "• Budget/Price: Offer milestone split starting at {{deposit_amount}}.\n• Timing: Offer callback with flexible timing.",
                              currentLead,
                              currentLead.closerPersona
                            )}
                        </div>
                      </div>
                    )}

                    {leftTab === "history" && (
                      <div className="space-y-4">
                        {currentLead.books && currentLead.books.length > 0 && (
                          <div className="space-y-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                              Book Projects ({currentLead.books.length})
                            </span>
                            {currentLead.books.map((b, idx) => (
                              <div key={b.id || idx} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                                <div className="font-bold text-slate-900">{b.title || `Book #${idx + 1}`}</div>
                                <div className="text-slate-500">
                                  {b.genre} &bull; {(b.targetWordCount || b.estimatedWordCount || 0).toLocaleString()} words
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="space-y-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            Recent Interactions ({currentLead.interactions?.length || 0})
                          </span>
                          {(!currentLead.interactions || currentLead.interactions.length === 0) ? (
                            <p className="text-slate-400 italic text-[11px]">No interactions recorded yet.</p>
                          ) : (
                            <div className="space-y-1.5">
                              {currentLead.interactions.slice(0, 10).map((inter) => (
                                <div key={inter.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900">{inter.summary}</div>
                                    {inter.details && <p className="text-slate-600 mt-0.5">{inter.details}</p>}
                                    <span className="text-[10px] text-slate-500">
                                      {inter.channel} &bull; {inter.brandName || currentLead.brandName} &bull; {inter.actorName}
                                    </span>
                                  </div>
                                  <span className="text-[10px] text-slate-400 shrink-0">{inter.occurredAt}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* RIGHT PANE (5 cols): Universal Interaction Form (Locked to Phone Call) */}
              <div className="lg:col-span-5 flex flex-col">
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs flex-1 flex flex-col">
                  <div className="border-b border-slate-100 pb-2">
                    <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                      Call Interaction Outcome
                    </h4>
                  </div>

                  <UniversalInteractionForm
                    lead={currentLead}
                    repDisplayLabel={formatRepFromStaffList(
                      currentLead.closerPersona || currentPersona,
                      users,
                      approachingCampaignBrand?.name || currentLead.brandName,
                      currentLead.closerId
                    )}
                    approachingBrandId={campaign?.brandId || currentLead.brandId}
                    approachingBrandName={approachingCampaignBrand?.name || currentLead.brandName}
                    presetChannel="Phone Call"
                    presetDirection="outbound"
                    presetType="call_outbound"
                    lockChannel
                    campaignName={campaign?.name}
                    campaignCategoryName={campaign?.categoryName || undefined}
                    showMoveToFollowups
                    defaultPromoteToFollowups={cfg.autoPromoteOnPositiveCall !== false}
                    showCallDuration
                    defaultCallDurationSec={elapsedSec > 0 ? elapsedSec : undefined}
                    submitLabel={
                      queueIndex + 1 < evaluatedLeads.ordered.length
                        ? "Log Outcome & Next Lead"
                        : "Log Outcome & Finish"
                    }
                    onSubmit={handleUniversalCallSubmit}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Calm Bottom Navigation Bar */}
          {currentLead && (
            <div className="px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={queueIndex === 0}
                  onClick={() => resetFormForNextLead(Math.max(0, queueIndex - 1))}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-xs disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Previous Lead</span>
                </button>
                <button
                  type="button"
                  disabled={queueIndex + 1 >= evaluatedLeads.ordered.length}
                  onClick={() => resetFormForNextLead(queueIndex + 1)}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-xs disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <span>Next Lead (Skip)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <span className="text-[11px] text-slate-400">
                Use Log Outcome above to record attempt &amp; advance
              </span>
            </div>
          )}
        </div>
      </div>
    </Portal>
  );
}
