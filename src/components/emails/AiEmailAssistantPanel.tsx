"use client";

import React, { useState } from "react";
import {
  Sparkles,
  ChevronDown,
  ChevronUp,
  Loader2,
  UserCheck,
  Wand2,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import type { EmailAiTone, EmailAiLength } from "@/lib/aiPrompts";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";

interface AiEmailAssistantPanelProps {
  mode: "individual" | "campaign_template";
  emailMode?: "compose" | "reply";
  brandId?: string | null;
  brandName?: string | null;
  repName?: string | null;
  leadId?: string | null;
  recipientName?: string | null;
  recipientEmail?: string | null;
  latestInboundEmail?: string | null;
  campaignName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  existingSubject?: string;
  existingBodyHtml?: string;
  personalizationEnabled: boolean;
  onTogglePersonalization: (next: boolean) => void;
  onApplyResult: (res: {
    subject: string;
    bodyHtml: string;
    personalizationPointsUsed: string[];
    purposeUsed: string;
  }) => void;
  hideSubjectApplyNote?: boolean;
  compact?: boolean;
  defaultOpen?: boolean;
}

const QUICK_PURPOSES_INDIVIDUAL = [
  { label: "Follow up after call", text: "Follow up warmly on our recent conversation, recap the agreed scope, and ask for a quick call or reply." },
  { label: "Send quote & next steps", text: "Present the publishing scope clearly, invite them to review pricing options, and propose next steps to get started." },
  { label: "Handle price objection", text: "Address budget hesitation tactfully by highlighting milestone/split payment flexibility without sounding pushy." },
  { label: "Nudge unsigned contract", text: "Gently follow up on the agreement sent earlier and ask if they have any questions before signing." },
  { label: "Re-engage quiet lead", text: "Friendly check-in to see where things stand with their manuscript and whether they are ready to resume." },
];

const QUICK_PURPOSES_CAMPAIGN = [
  { label: "Re-engage cold leads", text: "Warmly check back in with authors who paused earlier and invite them to reply if they are ready to revisit publishing." },
  { label: "Flexible payment plan offer", text: "Highlight flexible milestone payment options so authors can begin editing and publishing without paying everything upfront." },
  { label: "Manuscript completion check-in", text: "Ask how their manuscript progress is going and offer a complimentary editorial roadmap consultation." },
  { label: "Distribution & marketing push", text: "Introduce our publishing + global retail distribution roadmap and invite interested authors to book a 10-minute chat." },
];

export function AiEmailAssistantPanel({
  mode,
  emailMode = "compose",
  brandId,
  brandName,
  repName,
  leadId,
  recipientName,
  recipientEmail,
  latestInboundEmail,
  campaignName,
  categoryId,
  categoryName,
  existingSubject,
  existingBodyHtml,
  personalizationEnabled,
  onTogglePersonalization,
  onApplyResult,
  compact = false,
  defaultOpen = false,
}: AiEmailAssistantPanelProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [purpose, setPurpose] = useState("");
  const [tone, setTone] = useState<EmailAiTone>("consultative");
  const [length, setLength] = useState<EmailAiLength>("standard");
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hooksUsed, setHooksUsed] = useState<string[]>([]);
  const [statusMeta, setStatusMeta] = useState<string | null>(null);

  const plainExisting = (existingBodyHtml || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const canImprove = plainExisting.length >= 15;

  const quickGoals =
    mode === "campaign_template" ? QUICK_PURPOSES_CAMPAIGN : QUICK_PURPOSES_INDIVIDUAL;

  const runAi = async (action: "generate" | "improve") => {
    if (!purpose.trim() && action === "generate") {
      setErrorMsg("Tell AI the purpose of this email first (or pick a quick goal chip).");
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/ai/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          emailMode,
          purpose: purpose.trim() || "Polish and strengthen this email draft.",
          personalizationEnabled,
          tone,
          length,
          action,
          brandId: brandId || null,
          brandName: brandName || null,
          repName: repName || null,
          leadId: leadId || null,
          recipientName: recipientName || null,
          recipientEmail: recipientEmail || null,
          latestInboundEmail: latestInboundEmail || null,
          campaignName: campaignName || null,
          categoryId: categoryId || null,
          categoryName: categoryName || null,
          existingSubject: existingSubject || "",
          existingDraftHtml: existingBodyHtml || "",
        }),
      });

      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(await extractApiErrorMessage(res, "Failed to generate email with AI.", data));
      }

      const used = Array.isArray(data.personalizationPointsUsed)
        ? data.personalizationPointsUsed
        : [];
      setHooksUsed(used);
      setStatusMeta(
        personalizationEnabled
          ? mode === "campaign_template"
            ? "Personalized template generated with CRM merge tags"
            : data.matchedLeadName
            ? `Personalized using dossier & transcripts for ${data.matchedLeadName} (${data.contextSignalsCount || 0} signals)`
            : "Draft generated (no matching CRM dossier found for this email yet)"
          : "Generated cleanly from purpose only (Personalization OFF)"
      );

      onApplyResult({
        subject: data.subject || existingSubject || "",
        bodyHtml: data.bodyHtml || "<p></p>",
        personalizationPointsUsed: used,
        purposeUsed: purpose.trim(),
      });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "AI email generation failed."));
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/45 overflow-hidden text-xs">
      {/* Compact Header Toggle Bar */}
      <div className="px-3 py-2 flex items-center justify-between gap-2 flex-wrap bg-gradient-to-r from-indigo-50 via-white to-indigo-50/60">
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className="flex items-center gap-2 text-left font-bold text-indigo-950 hover:text-indigo-700 cursor-pointer transition"
        >
          <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Sparkles className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-extrabold">
            {mode === "campaign_template" ? "AI Campaign Email Writer" : "Write Email with AI"}
          </span>
          {isOpen ? (
            <ChevronUp className="w-3.5 h-3.5 text-indigo-500" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-indigo-500" />
          )}
        </button>

        {/* Personalization ON / OFF Switch (Always Visible Even When Collapsed) */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onTogglePersonalization(!personalizationEnabled)}
            title={
              personalizationEnabled
                ? "Click to turn OFF AI personalization"
                : "Click to turn ON AI personalization (reads lead details & call transcripts)"
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
              personalizationEnabled
                ? "bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs"
                : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <UserCheck
              className={`w-3 h-3 ${
                personalizationEnabled ? "text-emerald-600" : "text-slate-400"
              }`}
            />
            <span>Personalization: {personalizationEnabled ? "ON" : "OFF"}</span>
          </button>

          {!isOpen && (
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer transition"
            >
              Open AI Writer
            </button>
          )}
        </div>
      </div>

      {/* Expanded Body */}
      {isOpen && (
        <div className={`px-3.5 ${compact ? "py-2.5" : "py-3"} border-t border-indigo-100 space-y-2.5 bg-white/80`}>
          {/* Personalization status description */}
          <div
            className={`px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between gap-2 flex-wrap ${
              personalizationEnabled
                ? "bg-emerald-50/70 text-emerald-900 border border-emerald-200/70"
                : "bg-slate-50 text-slate-600 border border-slate-200"
            }`}
          >
            <span>
              {personalizationEnabled ? (
                mode === "campaign_template" ? (
                  <>
                    <strong>Personalization ON:</strong> Uses CRM{" "}
                    <code className="px-1 py-0.2 rounded bg-white border border-emerald-200 text-[10px]">
                      {"{{merge_tags}}"}
                    </code>{" "}
                    &amp; real segment insights (plus optional per-lead deep pass in Runner).
                  </>
                ) : (
                  <>
                    <strong>Personalization ON:</strong> AI inspects lead profile, books, pasted call transcripts, SMS &amp; chat summaries for natural hooks.
                  </>
                )
              ) : (
                <>
                  <strong>Personalization OFF:</strong> AI writes cleanly from your purpose below without pulling lead call transcripts or personal history.
                </>
              )}
            </span>
          </div>

          {/* Purpose Input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-[11px] font-bold text-slate-800">
                Purpose of Email *
              </label>
              <span className="text-[10px] text-slate-400">
                Tell AI what you want this email to achieve
              </span>
            </div>
            <textarea
              rows={compact ? 2 : 2}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  runAi("generate");
                }
              }}
              placeholder={
                mode === "campaign_template"
                  ? "e.g., Re-engage leads who asked for pricing last month, offer a 2-milestone split deposit, and invite them to reply..."
                  : emailMode === "reply"
                  ? "e.g., Answer their timeline question, reassure them about copyright ownership, and share next step..."
                  : "e.g., Follow up after yesterday's phone call regarding their thriller manuscript and confirm package quote..."
              }
              className="w-full px-3 py-2 rounded-lg border border-indigo-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
            />

            {/* Quick Goal Starter Chips */}
            <div className="flex flex-wrap gap-1">
              {quickGoals.map((g) => (
                <button
                  key={g.label}
                  type="button"
                  onClick={() => setPurpose(g.text)}
                  className="px-2 py-0.5 rounded-md bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-[10px] font-semibold text-slate-600 hover:text-indigo-800 transition cursor-pointer"
                >
                  + {g.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tone, Length & Generate Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                <span className="text-[10px] font-bold text-slate-500">Tone:</span>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value as EmailAiTone)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="consultative">Consultative</option>
                  <option value="warm">Warm &amp; Friendly</option>
                  <option value="direct">Direct &amp; Crisp</option>
                  <option value="executive">Executive / Formal</option>
                </select>
              </div>

              <div className="flex items-center gap-1">
                <span className="text-[10px] font-bold text-slate-500">Length:</span>
                <select
                  value={length}
                  onChange={(e) => setLength(e.target.value as EmailAiLength)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="short">Short (~80w)</option>
                  <option value="standard">Standard (~140w)</option>
                  <option value="detailed">Detailed (~220w)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {canImprove && (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => runAi("improve")}
                  title="Refine and polish the draft currently inside the editor"
                  className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-white hover:bg-indigo-50 text-indigo-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Wand2 className="w-3 h-3" />
                  <span>Polish My Draft</span>
                </button>
              )}

              <button
                type="button"
                disabled={isGenerating}
                onClick={() => runAi("generate")}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                {isGenerating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{isGenerating ? "Writing..." : "Generate Email"}</span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {(statusMeta || hooksUsed.length > 0) && (
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
              {statusMeta && (
                <p className="text-[10px] font-bold text-slate-600">{statusMeta}</p>
              )}
              {hooksUsed.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {hooksUsed.map((pt, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800"
                    >
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                      <span>{pt}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
