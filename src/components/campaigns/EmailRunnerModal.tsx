"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Portal } from "@/components/common/Portal";
import TipTapEmailEditor from "@/components/emails/TipTapEmailEditor";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { sanitizeEmailHtml, stripHtmlToText } from "@/lib/emailHtml";
import { NegotiationLead, OutreachCampaignItem } from "@/types/radar";
import { useAuth } from "@/context/AuthContext";
import {
  evaluateCampaignLeadEligibility,
  renderCampaignTextTokens,
} from "@/utils/campaignSegmentation";
import {
  Mail,
  X,
  Send,
  CheckCircle2,
  AlertCircle,
  Eye,
  FlaskConical,
  Loader2,
  Building2,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Ban,
  FileText,
  UserCheck,
} from "lucide-react";

function resolveSpintaxPreview(text: string): string {
  if (!text) return "";
  return text.replace(/\{([^{}]+)\|([^{}]+)\}/g, (match, first) => first);
}

interface EmailRunnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  campaign: OutreachCampaignItem | null;
  leads: NegotiationLead[];
  onExecuted: () => Promise<void> | void;
}

interface ReviewedAiDraft {
  leadId: string;
  authorName: string;
  email: string;
  subject: string;
  bodyHtml: string;
  points: string[];
  signalsCount: number;
  excluded?: boolean;
  error?: string;
}

export function EmailRunnerModal({
  isOpen,
  onClose,
  campaign,
  leads,
  onExecuted,
}: EmailRunnerModalProps) {
  const { brands, currentUser, getPersonaForBrand } = useAuth();
  const [approachingBrandId, setApproachingBrandId] = useState<string>("");
  const [reviewIndex, setReviewIndex] = useState<number>(0);
  const [testEmailAddr, setTestEmailAddr] = useState("");
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testNotice, setTestNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [feed, setFeed] = useState<Array<{ email: string; name: string; status: string }>>([]);
  const [sentLeadIds, setSentLeadIds] = useState<Record<string, boolean>>({});

  // AI Personalized Review Queue State
  const [aiBrief, setAiBrief] = useState("");
  const [aiDraftsByLeadId, setAiDraftsByLeadId] = useState<Record<string, ReviewedAiDraft>>({});
  const [isGeneratingBatch, setIsGeneratingBatch] = useState(false);
  const [genProgress, setGenProgress] = useState<{ current: number; total: number; label: string }>({
    current: 0,
    total: 0,
    label: "",
  });
  const [regeneratingLeadId, setRegeneratingLeadId] = useState<string | null>(null);

  const cfg = campaign?.config || {};
  const isAiCampaign = cfg.emailMode === "ai_personalized";

  useEffect(() => {
    if (!isOpen || !campaign) return;
    setApproachingBrandId(campaign.brandId || "");
    setTestNotice(null);
    setIsSending(false);
    setFeed([]);
    setSentLeadIds({});
    setReviewIndex(0);
    setAiBrief(typeof campaign.config?.aiPurpose === "string" ? campaign.config.aiPurpose : "");
    setAiDraftsByLeadId({});
    setIsGeneratingBatch(false);
    setGenProgress({ current: 0, total: 0, label: "" });
    setRegeneratingLeadId(null);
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

  const eligibleLeads = useMemo(
    () => evaluated.eligible.map((x) => x.lead),
    [evaluated.eligible]
  );

  useEffect(() => {
    if (reviewIndex >= eligibleLeads.length && eligibleLeads.length > 0) {
      setReviewIndex(0);
    }
  }, [eligibleLeads.length, reviewIndex]);

  if (!isOpen || !campaign) return null;

  const activeLead = eligibleLeads[reviewIndex] || eligibleLeads[0] || null;
  const resolvedApproachingBrand = approachingBrandId
    ? brands.find((b) => b.id === approachingBrandId) || null
    : null;
  const effectiveBrandIdForPreview = approachingBrandId || activeLead?.brandId || "";
  const previewBrandPersona = effectiveBrandIdForPreview
    ? getPersonaForBrand(effectiveBrandIdForPreview)
    : null;
  const previewPersonaName =
    previewBrandPersona?.pseudonymName ||
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : null) ||
    currentUser?.realFullName ||
    activeLead?.closerPersona ||
    "Sales Representative";
  const previewCloserDid = previewBrandPersona?.virtualPhoneDid || currentUser?.virtualPhoneDid || "";
  const effectiveBrandName =
    resolvedApproachingBrand?.name || activeLead?.brandName || "Sales Desk";

  const generateDraftForSingleLead = async (
    lead: NegotiationLead
  ): Promise<ReviewedAiDraft> => {
    const brandNameForLead =
      resolvedApproachingBrand?.name || lead.brandName || "Sales Desk";
    const res = await fetch("/api/ai/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "campaign_ai_lead",
        leadId: lead.id,
        purpose: aiBrief.trim() || cfg.aiPurpose || "",
        tone: cfg.aiTone || "consultative",
        length: cfg.aiLength || "standard",
        brandId: approachingBrandId || lead.brandId || null,
        brandName: brandNameForLead,
        campaignName: campaign.name,
      }),
    });
    const data = await safeParseResponseJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(await extractApiErrorMessage(res, "Failed generating AI email.", data));
    }
    return {
      leadId: lead.id,
      authorName: lead.authorName,
      email: lead.emailAddress || "",
      subject: String(data.subject || ""),
      bodyHtml: String(data.bodyHtml || "<p></p>"),
      points: Array.isArray(data.personalizationPointsUsed)
        ? data.personalizationPointsUsed
        : [],
      signalsCount: Number(data.contextSignalsCount || 0),
    };
  };

  const handleGenerateAllAiDrafts = async () => {
    if (eligibleLeads.length === 0 || isGeneratingBatch) return;
    setIsGeneratingBatch(true);
    setFeed([]);
    setTestNotice(null);
    setReviewIndex(0);
    const nextMap: Record<string, ReviewedAiDraft> = {};

    try {
      for (let i = 0; i < eligibleLeads.length; i++) {
        const l = eligibleLeads[i];
        setGenProgress({
          current: i + 1,
          total: eligibleLeads.length,
          label: l.authorName,
        });
        try {
          const draft = await generateDraftForSingleLead(l);
          nextMap[l.id] = draft;
        } catch (err) {
          nextMap[l.id] = {
            leadId: l.id,
            authorName: l.authorName,
            email: l.emailAddress || "",
            subject: `${effectiveBrandName} — Following up`,
            bodyHtml: `<p>Hi ${l.authorName.split(" ")[0] || "there"},</p><p>${aiBrief.trim() || "Wanted to follow up on your book project."}</p>`,
            points: [],
            signalsCount: 0,
            excluded: true,
            error: getFriendlyErrorMessage(err, "AI generation failed (auto-skipped)"),
          };
        }
        setAiDraftsByLeadId({ ...nextMap });
      }
    } finally {
      setIsGeneratingBatch(false);
    }
  };

  const handleRegenerateOne = async (lead: NegotiationLead) => {
    setRegeneratingLeadId(lead.id);
    try {
      const fresh = await generateDraftForSingleLead(lead);
      setAiDraftsByLeadId((prev) => ({
        ...prev,
        [lead.id]: { ...fresh, excluded: false },
      }));
    } catch (err) {
      setTestNotice({
        text: getFriendlyErrorMessage(err, "Failed regenerating AI draft."),
        isError: true,
      });
    } finally {
      setRegeneratingLeadId(null);
    }
  };

  const activeDraft = activeLead ? aiDraftsByLeadId[activeLead.id] : undefined;
  const generatedCount = eligibleLeads.filter((l) => Boolean(aiDraftsByLeadId[l.id])).length;
  const allGenerated = eligibleLeads.length > 0 && generatedCount === eligibleLeads.length;
  const approvedDraftList = eligibleLeads
    .map((l) => aiDraftsByLeadId[l.id])
    .filter(
      (d): d is ReviewedAiDraft =>
        Boolean(d) && !d.excluded && stripHtmlToText(d.bodyHtml || "").trim().length > 0
    );

  const sendBatchNow = async () => {
    if (eligibleLeads.length === 0) return;

    if (isAiCampaign && approvedDraftList.length === 0) {
      setTestNotice({
        text: "Generate AI drafts and ensure at least one non-empty draft is ready before sending.",
        isError: true,
      });
      return;
    }

    setIsSending(true);
    setTestNotice(null);
    try {
      const payload = isAiCampaign
        ? {
            leadIds: approvedDraftList.map((d) => d.leadId),
            approachingBrandId: approachingBrandId || null,
            approachingBrandName: resolvedApproachingBrand?.name || null,
            approvedDrafts: approvedDraftList.map((d) => ({
              leadId: d.leadId,
              subject: d.subject,
              bodyHtml: d.bodyHtml,
            })),
          }
        : {
            leadIds: eligibleLeads.map((l) => l.id),
            approachingBrandId: approachingBrandId || null,
            approachingBrandName: resolvedApproachingBrand?.name || null,
            useAiPerLeadPersonalization: false,
          };

      const res = await fetch(`/api/campaigns/${campaign.id}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        const nextSentMap: Record<string, boolean> = {};
        const nextFeed = (data.results || []).map((r: any) => {
          const matched = leads.find((l) => l.id === r.leadId);
          if (r.status === "sent" && r.leadId) {
            nextSentMap[r.leadId] = true;
          }
          return {
            email: r.to || matched?.emailAddress || r.leadId,
            name: matched?.authorName || r.to || r.leadId,
            status: r.status === "sent" ? "Sent" : r.reason || r.status,
          };
        });
        setSentLeadIds((prev) => ({ ...prev, ...nextSentMap }));
        setFeed(nextFeed);
        await onExecuted();
      } else {
        setTestNotice({
          text: await extractApiErrorMessage(res, "Campaign email dispatch failed.", data),
          isError: true,
        });
      }
    } catch (err) {
      setTestNotice({
        text: getFriendlyErrorMessage(err, "Unable to dispatch campaign emails."),
        isError: true,
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleSendTest = async () => {
    if (!testEmailAddr.trim()) return;
    setIsSendingTest(true);
    setTestNotice(null);
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_test_email",
          sendTestTo: testEmailAddr.trim(),
          approachingBrandId: approachingBrandId || null,
          approachingBrandName: resolvedApproachingBrand?.name || null,
          ...(isAiCampaign && activeDraft
            ? { testSubject: activeDraft.subject, testBodyHtml: activeDraft.bodyHtml }
            : {}),
        }),
      });
      const data = await safeParseResponseJson(res);
      setTestNotice({
        text:
          res.ok && data?.success
            ? `Test email dispatched to ${testEmailAddr.trim()} (${data.mode})`
            : await extractApiErrorMessage(res, "Failed sending test email.", data),
        isError: !(res.ok && data?.success),
      });
    } catch (err) {
      setTestNotice({
        text: getFriendlyErrorMessage(err, "Unable to send test email right now."),
        isError: true,
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full flex flex-col text-left animate-in zoom-in-95 max-h-[92vh] overflow-hidden">
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 bg-white text-slate-900 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                {isAiCampaign ? <Sparkles className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900 truncate">{campaign.name}</h3>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      isAiCampaign
                        ? "bg-indigo-50 border-indigo-200 text-indigo-700"
                        : "bg-slate-100 border-slate-200 text-slate-700"
                    }`}
                  >
                    {isAiCampaign ? "AI Personalization Queue" : "Template Broadcast"}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {evaluated.eligible.length} Eligible &bull; {evaluated.skipped.length} Skipped &bull; Approaching:{" "}
                  {resolvedApproachingBrand?.name || "Lead's Assigned Brand"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs chat-scrollbar">
            {/* Approaching Brand & Test Email Bar */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-slate-500" />
                <span className="font-bold text-slate-700">Approaching Brand:</span>
                <select
                  disabled={isSending || isGeneratingBatch}
                  value={approachingBrandId}
                  onChange={(e) => setApproachingBrandId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900 cursor-pointer"
                >
                  <option value="">Default (Lead&apos;s Assigned Brand)</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="email"
                  value={testEmailAddr}
                  onChange={(e) => setTestEmailAddr(e.target.value)}
                  placeholder="your-test@email.com"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] w-44"
                />
                <button
                  type="button"
                  disabled={isSendingTest || !testEmailAddr.trim()}
                  onClick={handleSendTest}
                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {isSendingTest ? <Loader2 className="w-3 h-3 animate-spin" /> : <FlaskConical className="w-3 h-3 text-indigo-600" />}
                  <span>Send Test</span>
                </button>
              </div>
            </div>

            {testNotice && (
              <div
                className={`p-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-2 ${
                  testNotice.isError
                    ? "bg-rose-50 border-rose-200 text-rose-800"
                    : "bg-indigo-50 border-indigo-200 text-indigo-900"
                }`}
              >
                {testNotice.isError ? (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                )}
                <span>{testNotice.text}</span>
              </div>
            )}

            {/* ==================== AI PERSONALIZED CAMPAIGN QUEUE ==================== */}
            {isAiCampaign ? (
              <>
                <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/45 space-y-2.5">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-start gap-2 min-w-0">
                      <UserCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-slate-900 text-xs">
                          AI Dossier Personalization (Always ON)
                        </p>
                        <p className="text-[11px] text-slate-600">
                          Step 1: Generate individualized emails for all {eligibleLeads.length} leads. Step 2: Click <strong>Previous / Next</strong> to review and edit every email before clicking Send.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isGeneratingBatch || isSending || eligibleLeads.length === 0}
                      onClick={handleGenerateAllAiDrafts}
                      className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0"
                    >
                      {isGeneratingBatch ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isGeneratingBatch
                          ? `Drafting ${genProgress.current} of ${genProgress.total}...`
                          : allGenerated
                          ? `Regenerate All (${eligibleLeads.length})`
                          : `Generate Personalized Drafts (${eligibleLeads.length})`}
                      </span>
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Campaign Brief for AI
                    </label>
                    <input
                      type="text"
                      value={aiBrief}
                      disabled={isGeneratingBatch || isSending}
                      onChange={(e) => setAiBrief(e.target.value)}
                      placeholder="What do you want to convey to these leads?"
                      className="w-full px-3 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs text-slate-900"
                    />
                  </div>

                  {isGeneratingBatch && (
                    <div className="px-3 py-2 rounded-lg bg-white border border-indigo-200 flex items-center justify-between text-[11px] font-semibold text-indigo-800">
                      <span>
                        Reading dossier &amp; drafting for <strong>{genProgress.label}</strong>...
                      </span>
                      <span className="font-mono">
                        {genProgress.current} / {genProgress.total}
                      </span>
                    </div>
                  )}
                </div>

                {/* Empty Eligible Pool Guard */}
                {!activeLead && (
                  <div className="p-6 rounded-xl border border-amber-200 bg-amber-50/70 text-center space-y-1.5">
                    <p className="text-xs font-bold text-amber-900">
                      No eligible leads in this queue right now
                    </p>
                    <p className="text-[11px] text-amber-800">
                      {evaluated.skipped.length > 0
                        ? `All ${evaluated.skipped.length} lead(s) were skipped (${evaluated.skipped
                            .slice(0, 2)
                            .map((s) => `${s.lead.authorName}: ${s.skipReason}`)
                            .join(", ")}). You can still send a test email above.`
                        : "Add leads with valid email addresses to this campaign category first."}
                    </p>
                  </div>
                )}

                {/* Step-by-Step Review Carousel (Prev / Next) */}
                {activeLead && (
                  <div className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
                    {/* Navigation Strip */}
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={reviewIndex <= 0}
                          onClick={() => setReviewIndex((i) => Math.max(0, i - 1))}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>Previous</span>
                        </button>

                        <select
                          value={reviewIndex}
                          onChange={(e) => setReviewIndex(Number(e.target.value))}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900 cursor-pointer"
                        >
                          {eligibleLeads.map((l, idx) => {
                            const d = aiDraftsByLeadId[l.id];
                            const mark = sentLeadIds[l.id]
                              ? "Sent"
                              : !d
                              ? "Pending"
                              : d.error
                              ? "Error"
                              : d.excluded
                              ? "Skipped"
                              : "Ready";
                            return (
                              <option key={l.id} value={idx}>
                                {idx + 1} of {eligibleLeads.length}: {l.authorName} ({mark})
                              </option>
                            );
                          })}
                        </select>

                        <button
                          type="button"
                          disabled={reviewIndex >= eligibleLeads.length - 1}
                          onClick={() =>
                            setReviewIndex((i) => Math.min(eligibleLeads.length - 1, i + 1))
                          }
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <span>Next</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {activeDraft && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={regeneratingLeadId === activeLead.id || isSending}
                            onClick={() => handleRegenerateOne(activeLead)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {regeneratingLeadId === activeLead.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3" />
                            )}
                            <span>Regenerate</span>
                          </button>

                          <button
                            type="button"
                            disabled={isSending}
                            onClick={() =>
                              setAiDraftsByLeadId((prev) => ({
                                ...prev,
                                [activeLead.id]: {
                                  ...prev[activeLead.id],
                                  excluded: !prev[activeLead.id]?.excluded,
                                },
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                              activeDraft.excluded
                                ? "bg-rose-50 border-rose-200 text-rose-700"
                                : "bg-white border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                            }`}
                          >
                            <Ban className="w-3 h-3" />
                            <span>{activeDraft.excluded ? "Skipped (Restore)" : "Skip Lead"}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Lead Context Strip */}
                    <div className="px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">
                        To: {activeLead.authorName} &lt;{activeLead.emailAddress}&gt;
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        Brand: {effectiveBrandName}
                      </span>
                      {activeLead.books?.[0]?.title && (
                        <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold">
                          Book: {activeLead.books[0].title}
                        </span>
                      )}
                      {activeLead.genre && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                          {activeLead.genre}
                        </span>
                      )}
                      {activeLead.dealValue ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                          ${Number(activeLead.dealValue).toLocaleString()}
                        </span>
                      ) : null}
                    </div>

                    {/* Draft Body / Empty Prompt */}
                    <div className="p-4 space-y-3">
                      {!activeDraft ? (
                        <div className="py-10 text-center space-y-2 text-slate-500">
                          <Sparkles className="w-7 h-7 text-indigo-400 mx-auto" />
                          <p className="font-bold text-slate-800 text-xs">
                            Draft not generated for {activeLead.authorName} yet
                          </p>
                          <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                            Click <strong>Generate Personalized Drafts ({eligibleLeads.length})</strong> above so AI writes tailored emails for every lead to review here.
                          </p>
                        </div>
                      ) : (
                        <>
                          {activeDraft.excluded && (
                            <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold">
                              This lead is currently skipped and will not receive an email when you send.
                            </div>
                          )}

                          {activeDraft.error && (
                            <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                              AI personalization note: {activeDraft.error} — Review or click Regenerate.
                            </div>
                          )}

                          {activeDraft.points.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-bold text-slate-500">
                                Signals used ({activeDraft.signalsCount} CRM signals scanned):
                              </span>
                              {activeDraft.points.map((pt, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800"
                                >
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  {pt}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="space-y-1">
                            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              Subject Line (Editable)
                            </label>
                            <input
                              type="text"
                              value={activeDraft.subject}
                              disabled={isSending || Boolean(activeDraft.excluded)}
                              onChange={(e) => {
                                const nextSubj = e.target.value;
                                setAiDraftsByLeadId((prev) => ({
                                  ...prev,
                                  [activeLead.id]: {
                                    ...prev[activeLead.id],
                                    subject: nextSubj,
                                  },
                                }));
                              }}
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs font-bold text-slate-900"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              Personalized Email Body for {activeLead.authorName} (Editable)
                            </label>
                            <TipTapEmailEditor
                              key={`${activeLead.id}-${activeDraft.signalsCount}-${regeneratingLeadId || "idle"}`}
                              content={activeDraft.bodyHtml}
                              onChange={(nextHtml) => {
                                setAiDraftsByLeadId((prev) => ({
                                  ...prev,
                                  [activeLead.id]: {
                                    ...prev[activeLead.id],
                                    bodyHtml: nextHtml,
                                  },
                                }));
                              }}
                              minHeight="210px"
                              brandName={effectiveBrandName}
                              brands={brands}
                            />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : !activeLead ? (
              <div className="p-6 rounded-xl border border-amber-200 bg-amber-50/70 text-center space-y-1.5">
                <p className="text-xs font-bold text-amber-900">
                  No eligible leads in this template queue
                </p>
                <p className="text-[11px] text-amber-800">
                  {evaluated.skipped.length > 0
                    ? `All ${evaluated.skipped.length} lead(s) were skipped (${evaluated.skipped
                        .slice(0, 2)
                        .map((s) => `${s.lead.authorName}: ${s.skipReason}`)
                        .join(", ")}). You can still send a test email above.`
                    : "Add leads with valid email addresses to this campaign category first."}
                </p>
              </div>
            ) : (
              /* ==================== TEMPLATE BROADCAST MODE ==================== */
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-3.5 h-3.5 text-slate-600" />
                    <span className="font-bold text-slate-900">Template Merge Preview:</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={reviewIndex <= 0}
                        onClick={() => setReviewIndex((i) => Math.max(0, i - 1))}
                        className="p-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <select
                        value={reviewIndex}
                        onChange={(e) => setReviewIndex(Number(e.target.value))}
                        className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold"
                      >
                        {eligibleLeads.map((l, idx) => (
                          <option key={l.id} value={idx}>
                            {idx + 1} / {eligibleLeads.length}: {l.authorName} ({l.emailAddress || "no email"})
                            {sentLeadIds[l.id] ? " — Sent" : ""}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={reviewIndex >= eligibleLeads.length - 1}
                        onClick={() =>
                          setReviewIndex((i) => Math.min(eligibleLeads.length - 1, i + 1))
                        }
                        className="p-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    Showing rendered placeholders
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">
                    From: {effectiveBrandName}
                  </span>
                  {activeLead.books?.[0]?.title && (
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                      Book: {activeLead.books[0].title}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                    {activeLead.dealValue ? `$${Number(activeLead.dealValue).toLocaleString()}` : "$0"}
                  </span>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="text-xs font-extrabold text-slate-900">
                    Subject:{" "}
                    {resolveSpintaxPreview(
                      renderCampaignTextTokens(cfg.subject || "", activeLead, previewPersonaName, {
                        brandName: effectiveBrandName,
                        closerDid: previewCloserDid,
                      })
                    )}
                  </div>
                  {(() => {
                    const rendered = resolveSpintaxPreview(
                      renderCampaignTextTokens(
                        cfg.body || "",
                        activeLead,
                        previewPersonaName,
                        { brandName: effectiveBrandName, closerDid: previewCloserDid }
                      )
                    );
                    const isHtml = /<[a-z][\s\S]*>/i.test(rendered);
                    if (isHtml) {
                      return (
                        <div
                          className="crm-email-html overflow-x-auto break-words text-[11px] text-slate-700 leading-relaxed pt-1 border-t border-slate-200 prose prose-xs max-w-none [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4"
                          dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(rendered) }}
                        />
                      );
                    }
                    return (
                      <div className="text-[11px] text-slate-700 whitespace-pre-wrap break-words leading-relaxed pt-1 border-t border-slate-200">
                        {rendered}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Attachments Preview */}
            {Array.isArray(cfg.attachments) && cfg.attachments.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-500">Attachments:</span>
                {cfg.attachments.map((att: any, idx: number) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-[10px] font-semibold text-slate-700"
                  >
                    {att.name} ({att.size || "File"})
                  </span>
                ))}
              </div>
            )}

            {testNotice?.isError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                <span>{testNotice.text}</span>
              </div>
            )}

            {/* Launch Controls */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-200">
              <div className="text-[11px] text-slate-600 font-semibold">
                {evaluated.skipped.length > 0 && (
                  <span>
                    Excluded ({evaluated.skipped.length}):{" "}
                    {evaluated.skipped
                      .slice(0, 3)
                      .map((s) => `${s.lead.authorName} (${s.skipReason})`)
                      .join(", ")}
                    {evaluated.skipped.length > 3 ? "..." : ""}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isAiCampaign && activeDraft && reviewIndex < eligibleLeads.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setReviewIndex((i) => Math.min(eligibleLeads.length - 1, i + 1))}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <span>Next Lead</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    isSending ||
                    isGeneratingBatch ||
                    (isAiCampaign ? approvedDraftList.length === 0 : eligibleLeads.length === 0)
                  }
                  onClick={sendBatchNow}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  {isSending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5 text-indigo-100" />
                  )}
                  <span>
                    {isSending
                      ? "Sending Emails..."
                      : isAiCampaign
                      ? `Send Approved Emails (${approvedDraftList.length} / ${eligibleLeads.length})`
                      : `Send Template Emails (${eligibleLeads.length} leads)`}
                  </span>
                </button>
              </div>
            </div>

            {feed.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Dispatched Emails ({feed.length})</span>
                </div>
                {feed.slice(0, 20).map((f, idx) => (
                  <div
                    key={idx}
                    className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-[11px]"
                  >
                    <span className="font-semibold text-slate-800 truncate">
                      {f.name} ({f.email})
                    </span>
                    <span
                      className={`font-bold shrink-0 ${
                        f.status === "Sent" ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {f.status}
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
