"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { Portal } from "@/components/common/Portal";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { NegotiationLead, OutreachCampaignItem } from "@/types/radar";
import { useAuth } from "@/context/AuthContext";
import {
  evaluateCampaignLeadEligibility,
  renderCampaignTextTokens,
} from "@/utils/campaignSegmentation";
import {
  MessageSquare,
  X,
  Play,
  Pause,
  Square,
  SkipForward,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  Send,
  ExternalLink,
  Activity,
} from "lucide-react";
import {
  UniversalInteractionForm,
  UniversalInteractionSubmitData,
} from "@/components/common/UniversalInteractionForm";

interface SmsRunnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  campaign: OutreachCampaignItem | null;
  leads: NegotiationLead[];
  onExecuted: () => Promise<void> | void;
}

function launchPcSmsApp(phone: string, body: string) {
  const cleanPhone = phone.replace(/[^\d+]/g, "");
  const uri = `sms:${cleanPhone}?body=${encodeURIComponent(body)}`;
  const anchor = document.createElement("a");
  anchor.href = uri;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function SmsRunnerModal({
  isOpen,
  onClose,
  campaign,
  leads,
  onExecuted,
}: SmsRunnerModalProps) {
  const { brands } = useAuth();
  const [approachingBrandId, setApproachingBrandId] = useState<string>("");
  const [workflowMode, setWorkflowMode] = useState<"auto_app_handoff" | "manual_copy">(
    "auto_app_handoff"
  );
  const [intervalSec, setIntervalSec] = useState(15);
  const [messageGapSec, setMessageGapSec] = useState(3);
  const [isAutoRunning, setIsAutoRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isDispatchingOne, setIsDispatchingOne] = useState(false);
  const [dispatchStatusLabel, setDispatchStatusLabel] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showOutcomeForm, setShowOutcomeForm] = useState(false);
  const [feed, setFeed] = useState<
    Array<{ leadName: string; phone: string; text: string; count: number; status: string; at: string }>
  >([]);

  const stopRef = useRef(false);
  const cfg = campaign?.config || {};

  useEffect(() => {
    if (!isOpen || !campaign) return;
    const savedMode =
      campaign.config?.smsExecutionMode === "manual_copy" ||
      campaign.config?.smsExecutionMode === "manual_step"
        ? "manual_copy"
        : "auto_app_handoff";
    setWorkflowMode(savedMode);
    setApproachingBrandId(campaign.brandId || "");
    setIntervalSec(Math.max(2, Number(campaign.config?.sendIntervalSeconds) || 15));
    setMessageGapSec(Math.max(1, Number(campaign.config?.smsMessageGapSeconds) || 3));
    setIsAutoRunning(false);
    setIsPaused(false);
    setCountdown(0);
    setCurrentIdx(0);
    setDispatchStatusLabel("");
    setCopiedKey(null);
    setShowOutcomeForm(false);
    setFeed([]);
    stopRef.current = false;
  }, [isOpen, campaign]);

  const evaluated = useMemo(() => {
    if (!campaign) return { eligible: [], skipped: [] };
    const all = leads.map((l) =>
      evaluateCampaignLeadEligibility(l, campaign, { ignoreTimeWindow: true })
    );
    return {
      eligible: all.filter((x) => x.eligible),
      skipped: all.filter((x) => !x.eligible),
    };
  }, [leads, campaign]);

  const rawTemplates = useMemo<string[]>(() => {
    if (Array.isArray(cfg.smsMessages) && cfg.smsMessages.length > 0) {
      const cleaned = cfg.smsMessages.map((m: unknown) => String(m || "").trim()).filter(Boolean);
      if (cleaned.length > 0) return cleaned;
    }
    return [
      String(
        cfg.messageTemplate ||
          "Hello {{author_first_name}}, this is {{closer_persona}} from {{brand_name}}."
      ).trim(),
    ].filter(Boolean);
  }, [cfg]);

  const resolvedApproachingBrand = approachingBrandId
    ? brands.find((b) => b.id === approachingBrandId) || null
    : null;

  const getLeadRenderedMessages = (lead: NegotiationLead): string[] => {
    const brandName = resolvedApproachingBrand?.name || lead.brandName;
    return rawTemplates.map((tpl) =>
      renderCampaignTextTokens(tpl, lead, lead.closerPersona, { brandName })
    );
  };

  const sleepInterruptible = async (seconds: number): Promise<boolean> => {
    const steps = Math.max(1, Math.ceil((seconds * 1000) / 250));
    for (let i = 0; i < steps; i++) {
      if (stopRef.current) return false;
      await new Promise((r) => setTimeout(r, 250));
    }
    return !stopRef.current;
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {}
  };

  const dispatchSingleLead = async (idx: number, triggerPcApp: boolean) => {
    if (!campaign || !evaluated.eligible[idx]) return false;
    const target = evaluated.eligible[idx];
    const lead = target.lead;
    const renderedMsgs = getLeadRenderedMessages(lead);

    setIsDispatchingOne(true);
    try {
      if (triggerPcApp && lead.phoneNumber) {
        for (let mIdx = 0; mIdx < renderedMsgs.length; mIdx++) {
          if (stopRef.current) return false;
          setDispatchStatusLabel(
            renderedMsgs.length > 1
              ? `Opening Text ${mIdx + 1} of ${renderedMsgs.length} in PC App...`
              : "Opening PC SMS App..."
          );
          try {
            await navigator.clipboard.writeText(renderedMsgs[mIdx]);
          } catch {}
          launchPcSmsApp(lead.phoneNumber, renderedMsgs[mIdx]);

          if (mIdx < renderedMsgs.length - 1) {
            setDispatchStatusLabel(
              `Waiting ${messageGapSec}s before Text ${mIdx + 2}...`
            );
            const ok = await sleepInterruptible(messageGapSec);
            if (!ok) return false;
          }
        }
      }

      setDispatchStatusLabel("Logging dispatch...");
      const res = await fetch(`/api/campaigns/${campaign.id}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadIds: [lead.id],
          ignoreTimeWindow: true,
          approachingBrandId: approachingBrandId || null,
          approachingBrandName: resolvedApproachingBrand?.name || null,
        }),
      });
      const data = await safeParseResponseJson(res);
      const firstResult = data?.results?.[0];
      const isSkippedOrFailed =
        !res.ok || !data?.success || firstResult?.status === "skipped" || firstResult?.status === "failed";
      const errMsg = !res.ok || !data?.success
        ? await extractApiErrorMessage(res, firstResult?.reason || "Failed to log SMS dispatch.", data)
        : firstResult?.status === "skipped" || firstResult?.status === "failed"
        ? firstResult?.reason || `Skipped (${firstResult?.status})`
        : null;

      setFeed((prev) => [
        {
          leadName: lead.authorName,
          phone: lead.phoneNumber || "",
          text: renderedMsgs.join(" -> "),
          count: renderedMsgs.length,
          status: isSkippedOrFailed ? errMsg || "Skipped / Failed" : "Sent / Logged",
          at: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);

      await onExecuted();
      return !isSkippedOrFailed;
    } catch (err) {
      setFeed((prev) => [
        {
          leadName: lead.authorName,
          phone: lead.phoneNumber || "",
          text: renderedMsgs.join(" -> "),
          count: renderedMsgs.length,
          status: getFriendlyErrorMessage(err, "Unable to log SMS dispatch."),
          at: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);
      return false;
    } finally {
      setIsDispatchingOne(false);
      setDispatchStatusLabel("");
    }
  };

  // Auto-sequence timer loop
  useEffect(() => {
    if (!isAutoRunning || isPaused) return;
    if (currentIdx >= evaluated.eligible.length) {
      setIsAutoRunning(false);
      setCountdown(0);
      return;
    }

    if (countdown > 0) {
      const t = setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
      return () => clearTimeout(t);
    }

    (async () => {
      if (stopRef.current) return;
      const completed = await dispatchSingleLead(currentIdx, workflowMode === "auto_app_handoff");
      if (!completed || stopRef.current) return;

      const next = currentIdx + 1;
      if (next >= evaluated.eligible.length) {
        setCurrentIdx(next);
        setIsAutoRunning(false);
        setCountdown(0);
      } else {
        setCurrentIdx(next);
        setCountdown(intervalSec);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAutoRunning, isPaused, countdown, currentIdx]);

  if (!isOpen || !campaign) return null;

  const activeLead = evaluated.eligible[currentIdx]?.lead;
  const activeMessages = activeLead ? getLeadRenderedMessages(activeLead) : [];

  const startAutoSequence = () => {
    stopRef.current = false;
    setIsPaused(false);
    setCountdown(0);
    setIsAutoRunning(true);
  };

  const stopSequence = () => {
    stopRef.current = true;
    setIsAutoRunning(false);
    setIsPaused(false);
    setCountdown(0);
    setDispatchStatusLabel("");
  };

  const handleSmsOutcomeSubmit = async (data: UniversalInteractionSubmitData) => {
    if (!activeLead || !campaign) return;
    const res = await fetch(`/api/leads/${activeLead.id}/interactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: data.type,
        direction: data.direction,
        channel: "Text / SMS",
        summary: data.summary,
        details: data.details || null,
        rawTranscript: data.rawTranscript,
        outcome: data.outcome,
        sentiment: data.sentiment,
        objectionCategory: data.objectionCategory,
        campaignSegment: campaign.categoryName || data.campaignSegment,
        campaignName: campaign.name,
        brandId: data.selectedBrandId || activeLead.brandId || null,
        brandName: data.selectedBrandName || activeLead.brandName,
        promoteToFollowups: data.promoteToFollowups,
        callbackAt: data.callbackAt,
        callbackTimeOptional: data.callbackTimeOptional,
      }),
    });
    const json = await safeParseResponseJson(res);
    if (!res.ok || !json?.success) {
      throw new Error(await extractApiErrorMessage(res, "Failed to log SMS outcome.", json));
    }
    setShowOutcomeForm(false);
    await onExecuted();
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full flex flex-col text-left animate-in zoom-in-95 max-h-[92vh] overflow-hidden">
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/30 text-sky-300 flex items-center justify-center shrink-0">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold truncate">
                  SMS Queue — {campaign.name}
                </h3>
                <p className="text-[11px] text-slate-300">
                  {evaluated.eligible.length} Ready &bull; {evaluated.skipped.length} Skipped &bull;{" "}
                  {rawTemplates.length} {rawTemplates.length === 1 ? "Text" : "Texts"}/Lead &bull; Lead Gap: {intervalSec}s
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                stopSequence();
                onClose();
              }}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs chat-scrollbar">
            {/* Compact Runtime Controls */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Approaching Brand</label>
                <select
                  disabled={isAutoRunning}
                  value={approachingBrandId}
                  onChange={(e) => setApproachingBrandId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold cursor-pointer"
                >
                  <option value="">Lead&apos;s Brand</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Sending Workflow</label>
                <select
                  disabled={isAutoRunning}
                  value={workflowMode}
                  onChange={(e) => setWorkflowMode(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold cursor-pointer"
                >
                  <option value="auto_app_handoff">Auto via PC SMS App</option>
                  <option value="manual_copy">Manual Copy &amp; Send</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Between Messages (sec)</label>
                <input
                  type="number"
                  disabled={isAutoRunning}
                  min={1}
                  max={300}
                  value={messageGapSec}
                  onChange={(e) => setMessageGapSec(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Between Leads (sec)</label>
                <input
                  type="number"
                  disabled={isAutoRunning}
                  min={2}
                  max={3600}
                  value={intervalSec}
                  onChange={(e) => setIntervalSec(Math.max(2, Number(e.target.value) || 2))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                />
              </div>
            </div>

            {/* Active Lead Queue Box */}
            {evaluated.eligible.length === 0 ? (
              <div className="p-8 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-1.5">
                <Clock className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="font-bold text-slate-800">No Eligible Leads in Queue</p>
                <p className="text-[11px] text-slate-500">
                  All leads in this category are missing a phone number or flagged DNC / Opt-Out.
                </p>
              </div>
            ) : currentIdx >= evaluated.eligible.length ? (
              <div className="p-6 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
                <p className="font-bold text-emerald-900 text-sm">
                  Completed Text Queue ({feed.length} {feed.length === 1 ? "lead" : "leads"})
                </p>
              </div>
            ) : (
              activeLead && (
                <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-sky-700">
                        Lead {currentIdx + 1} of {evaluated.eligible.length}
                      </span>
                      <h4 className="font-extrabold text-sm text-slate-900">
                        {activeLead.authorName} &bull;{" "}
                        <span className="font-mono">{activeLead.phoneNumber}</span>
                      </h4>
                      <div className="flex flex-wrap gap-1.5 mt-1 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-bold">
                          {activeLead.brandName} &bull; {activeLead.closerPersona}
                        </span>
                        {activeLead.locationCity && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                            {[activeLead.locationCity, activeLead.locationState, activeLead.locationCountry]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        )}
                        {activeLead.timeZone && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                            {activeLead.timeZone}
                          </span>
                        )}
                        {activeLead.isAuthor === false && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                            {activeLead.clientRole || "Rep"}
                            {activeLead.authorNameActual ? ` for ${activeLead.authorNameActual}` : ""}
                          </span>
                        )}
                        {activeLead.businessName && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 font-semibold">
                            {activeLead.businessName}
                          </span>
                        )}
                      </div>
                    </div>

                    {(isAutoRunning || dispatchStatusLabel) && (
                      <div className="px-3 py-1 rounded-full bg-sky-50 border border-sky-200 text-sky-800 font-bold text-xs flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 animate-pulse" />
                        <span>
                          {dispatchStatusLabel
                            ? dispatchStatusLabel
                            : isPaused
                            ? "Paused"
                            : `Next lead in ${countdown}s`}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Rendered Sequential Messages for Active Lead */}
                  <div className="space-y-2">
                    {activeMessages.map((msgText, mIdx) => {
                      const key = `${activeLead.id}_${mIdx}`;
                      const isCopied = copiedKey === key;
                      return (
                        <div
                          key={key}
                          className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              Text #{mIdx + 1}
                              {mIdx > 0 && ` (+${messageGapSec}s after Text #${mIdx})`}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopy(msgText, key)}
                                className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                              >
                                {isCopied ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{isCopied ? "Copied" : "Copy"}</span>
                              </button>

                              {activeLead.phoneNumber && (
                                <button
                                  type="button"
                                  onClick={() => launchPcSmsApp(activeLead.phoneNumber, msgText)}
                                  className="px-2 py-1 rounded bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Send in PC App</span>
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-slate-900 whitespace-pre-wrap">{msgText}</p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Runner Action Buttons */}
                  <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                    <div className="flex items-center gap-1.5">
                      {activeMessages.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleCopy(activeMessages.join("\n\n"), "all_cur")}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          {copiedKey === "all_cur" ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedKey === "all_cur" ? "Copied All" : "Copy All Messages"}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowOutcomeForm((v) => !v)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                          showOutcomeForm
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-white hover:bg-slate-100 border-slate-200 text-slate-700"
                        }`}
                      >
                        <Activity className="w-3 h-3" />
                        <span>{showOutcomeForm ? "Hide Outcome Form" : "Log SMS Outcome / Reply"}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 ml-auto">
                      {!isAutoRunning ? (
                        <>
                          <button
                            type="button"
                            disabled={isDispatchingOne}
                            onClick={async () => {
                              const ok = await dispatchSingleLead(
                                currentIdx,
                                workflowMode === "auto_app_handoff"
                              );
                              if (ok) setCurrentIdx((i) => i + 1);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Send className="w-3.5 h-3.5 text-sky-600" />
                            <span>
                              {workflowMode === "manual_copy"
                                ? "Mark Sent & Next Lead"
                                : "Send & Next Lead"}
                            </span>
                          </button>

                          {workflowMode === "auto_app_handoff" && (
                            <button
                              type="button"
                              onClick={startAutoSequence}
                              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Start Auto Sequence ({intervalSec}s gap)</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setIsPaused((p) => !p)}
                            className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold text-xs flex items-center gap-1 cursor-pointer"
                          >
                            {isPaused ? (
                              <Play className="w-3.5 h-3.5" />
                            ) : (
                              <Pause className="w-3.5 h-3.5" />
                            )}
                            <span>{isPaused ? "Resume" : "Pause"}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isDispatchingOne}
                            onClick={() => setCountdown(0)}
                            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                            <span>Send Now</span>
                          </button>
                          <button
                            type="button"
                            onClick={stopSequence}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Square className="w-3.5 h-3.5" />
                            <span>Stop</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {showOutcomeForm && (
                    <div className="pt-3 border-t border-slate-200">
                      <UniversalInteractionForm
                        lead={activeLead}
                        repDisplayLabel={activeLead.closerPersona}
                        approachingBrandId={approachingBrandId || activeLead.brandId}
                        approachingBrandName={resolvedApproachingBrand?.name || activeLead.brandName}
                        presetChannel="Text / SMS"
                        presetDirection="inbound"
                        presetType="sms_inbound"
                        lockChannel
                        campaignName={campaign.name}
                        campaignCategoryName={campaign.categoryName || undefined}
                        showMoveToFollowups
                        submitLabel="Log SMS Outcome"
                        onSubmit={handleSmsOutcomeSubmit}
                        onCancel={() => setShowOutcomeForm(false)}
                      />
                    </div>
                  )}
                </div>
              )
            )}

            {/* Dispatched Feed */}
            {feed.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                  Session Log ({feed.length})
                </span>
                {feed.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-bold text-slate-900">{item.leadName}</span>{" "}
                      <span className="text-slate-400">({item.phone})</span>
                      <p className="text-slate-600 truncate">{item.text}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-[10px] shrink-0">
                      {item.count} {item.count === 1 ? "msg" : "msgs"} &bull; {item.at}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
