"use client";

import React, { useState, useEffect, useMemo } from "react";
import { NegotiationLead, InteractionType } from "@/types/radar";
import { useAuth } from "@/context/AuthContext";
import { Calendar, Check, Loader2, Building2, UserCheck, Sparkles, Clock } from "lucide-react";
import { formatClientLocalTime } from "@/utils/timezoneWindow";
import { getFriendlyErrorMessage } from "@/lib/clientError";

export type UniversalChannel =
  | "Phone Call"
  | "Text / SMS"
  | "Email"
  | "Meeting"
  | "Proposal"
  | "Payment"
  | "Note"
  | "Other";

export interface UniversalInteractionSubmitData {
  type: InteractionType;
  direction: "inbound" | "outbound" | "internal";
  channel: UniversalChannel;
  selectedBrandId: string | null;
  selectedBrandName: string;
  outcome: string;
  sentiment: string;
  objectionCategory: string;
  campaignSegment: string;
  summary: string;
  details: string;
  rawTranscript?: string;
  durationSec?: number;
  promoteToFollowups: boolean;
  callbackAt?: string;
  callbackTimeOptional?: boolean;
  occurredAt?: string;
}

interface UniversalInteractionFormProps {
  lead: NegotiationLead;
  repDisplayLabel?: string;
  approachingBrandId?: string | null;
  approachingBrandName?: string | null;
  presetChannel?: UniversalChannel;
  presetDirection?: "inbound" | "outbound" | "internal";
  presetType?: InteractionType;
  lockChannel?: boolean;
  campaignName?: string;
  campaignCategoryName?: string;
  showMoveToFollowups?: boolean;
  defaultPromoteToFollowups?: boolean;
  showCallDuration?: boolean;
  showTimestampEdit?: boolean;
  defaultCallDurationSec?: number;
  defaultNotes?: string;
  submitLabel?: string;
  onSubmit: (data: UniversalInteractionSubmitData) => Promise<void> | void;
  onCancel?: () => void;
}

const CHANNEL_CHIPS: {
  channel: UniversalChannel;
  shortLabel: string;
  supportsDirection: boolean;
  outboundType: InteractionType;
  inboundType: InteractionType;
}[] = [
  { channel: "Phone Call", shortLabel: "Call", supportsDirection: true, outboundType: "call_outbound", inboundType: "call_inbound" },
  { channel: "Text / SMS", shortLabel: "Text / SMS", supportsDirection: true, outboundType: "sms_outbound", inboundType: "sms_inbound" },
  { channel: "Email", shortLabel: "Email", supportsDirection: true, outboundType: "email_sent", inboundType: "email_received" },
  { channel: "Meeting", shortLabel: "Meeting", supportsDirection: false, outboundType: "meeting", inboundType: "meeting" },
  { channel: "Proposal", shortLabel: "Proposal", supportsDirection: false, outboundType: "proposal_sent", inboundType: "proposal_sent" },
  { channel: "Payment", shortLabel: "Payment", supportsDirection: false, outboundType: "payment_link", inboundType: "payment_link" },
  { channel: "Note", shortLabel: "Note", supportsDirection: false, outboundType: "note", inboundType: "note" },
  { channel: "Other", shortLabel: "Other", supportsDirection: false, outboundType: "other", inboundType: "other" },
];

const QUICK_OUTCOMES_BY_CHANNEL: Record<
  UniversalChannel,
  { label: string; outcome: string; promote: boolean; sentiment: string }[]
> = {
  "Phone Call": [
    { label: "Accepted", outcome: "Accepted — Interested / Moving Forward", promote: true, sentiment: "Hot — Ready to Proceed" },
    { label: "Call Me Later", outcome: "Call Me Later — Requested Callback", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "Proposal Sent", outcome: "Requested Proposal / Formal Quote", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "No Answer", outcome: "No Answer / Ringing", promote: false, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Voicemail", outcome: "Left Voicemail", promote: false, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Line Busy", outcome: "Line Busy / Call Dropped", promote: false, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Declined", outcome: "Declined / Not Interested", promote: false, sentiment: "Negative — Declined / Not a Fit" },
    { label: "DNC", outcome: "Do Not Call (DNC)", promote: false, sentiment: "Negative — Declined / Not a Fit" },
  ],
  "Text / SMS": [
    { label: "Sent / Delivered", outcome: "Text Sent — Awaiting Reply", promote: false, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Positive Reply", outcome: "Positive SMS Reply (+Follow-ups)", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "Callback Req.", outcome: "Requested Call Back (+Follow-ups)", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "Questions", outcome: "Neutral / Questions Asked", promote: false, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Declined", outcome: "Declined / Not Interested", promote: false, sentiment: "Negative — Declined / Not a Fit" },
    { label: "STOP / Opt-Out", outcome: "STOP / Opt-Out Received", promote: false, sentiment: "Negative — Declined / Not a Fit" },
  ],
  Email: [
    { label: "Email Sent", outcome: "Email Delivered", promote: false, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Replied Positive", outcome: "Email / Message Replied (Positive)", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "Proposal Req.", outcome: "Requested Proposal / Formal Quote", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "Payment Link", outcome: "Requested Payment Link / Invoice", promote: true, sentiment: "Hot — Ready to Proceed" },
    { label: "Bounced", outcome: "Email Bounced", promote: false, sentiment: "Cold — Unresponsive / Stalled" },
    { label: "Unsubscribed", outcome: "Opted Out / Unsubscribed", promote: false, sentiment: "Negative — Declined / Not a Fit" },
  ],
  Meeting: [
    { label: "Positive Meeting", outcome: "Connected — Positive Discussion", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "Verbal Yes", outcome: "Verbal Agreement / Ready to Buy", promote: true, sentiment: "Hot — Ready to Proceed" },
    { label: "Follow-up Req.", outcome: "Needs Follow-up / Still Deciding", promote: true, sentiment: "Cool — Hesitant / Slowing Down" },
    { label: "No Show", outcome: "Scheduled Call / Meeting Cancelled", promote: false, sentiment: "Cool — Hesitant / Slowing Down" },
  ],
  Proposal: [
    { label: "Proposal Sent", outcome: "Requested Proposal / Formal Quote", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "Reviewing", outcome: "Reviewing Terms with Partner / Team", promote: true, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Approved", outcome: "Verbal Agreement / Ready to Buy", promote: true, sentiment: "Hot — Ready to Proceed" },
  ],
  Payment: [
    { label: "Link Sent", outcome: "Requested Payment Link / Invoice", promote: true, sentiment: "Hot — Ready to Proceed" },
    { label: "Deposit Promised", outcome: "Deposit / Payment Promised", promote: true, sentiment: "Hot — Ready to Proceed" },
    { label: "Payment Hold", outcome: "Waiting on Budget / Funds Clearance", promote: true, sentiment: "Cool — Hesitant / Slowing Down" },
  ],
  Note: [
    { label: "Internal Update", outcome: "Neutral / General Discussion", promote: false, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Ready to Buy", outcome: "Verbal Agreement / Ready to Buy", promote: true, sentiment: "Hot — Ready to Proceed" },
    { label: "Needs Time", outcome: "Not Ready Yet / Still Deciding", promote: false, sentiment: "Cool — Hesitant / Slowing Down" },
  ],
  Other: [
    { label: "Positive", outcome: "Connected — Positive Discussion", promote: true, sentiment: "Warm — Interested & Engaged" },
    { label: "Neutral", outcome: "Neutral / General Discussion", promote: false, sentiment: "Neutral — Exploring / Undecided" },
    { label: "Other", outcome: "Other (See Notes)", promote: false, sentiment: "Neutral — Exploring / Undecided" },
  ],
};

const ALL_OUTCOME_GROUPS: { group: string; options: string[] }[] = [
  {
    group: "Positive Progress",
    options: [
      "Accepted — Interested / Moving Forward",
      "Connected — Positive Discussion",
      "Verbal Agreement / Ready to Buy",
      "Requested Proposal / Formal Quote",
      "Requested Work Samples / Portfolio",
      "Requested Contract / NDA",
      "Requested Payment Link / Invoice",
      "Deposit / Payment Promised",
      "Manuscript / Files Submitted",
      "Positive SMS Reply (+Follow-ups)",
      "Email / Message Replied (Positive)",
    ],
  },
  {
    group: "Callback & Follow-up Requested",
    options: [
      "Call Me Later — Requested Callback",
      "Requested Call Back (+Follow-ups)",
      "Callback Requested by Lead",
      "Needs Follow-up / Still Deciding",
      "Reviewing Terms with Partner / Team",
      "Waiting on Budget / Funds Clearance",
    ],
  },
  {
    group: "Attempted / No Contact",
    options: [
      "No Answer / Ringing",
      "Left Voicemail",
      "Line Busy / Call Dropped",
      "Text Sent — Awaiting Reply",
      "Message Sent — Awaiting Reply",
      "Gatekeeper / Assistant Spoken To",
      "Wrong / Disconnected Number",
      "Scheduled Call / Meeting Cancelled",
    ],
  },
  {
    group: "Email Activity",
    options: [
      "Email Delivered",
      "Email Bounced",
      "Opted Out / Unsubscribed",
    ],
  },
  {
    group: "Objections, Declined & Do Not Contact",
    options: [
      "Neutral / General Discussion",
      "Neutral / Questions Asked",
      "Raised Objections",
      "Not Ready Yet / Still Deciding",
      "Declined / Not Interested",
      "Declined — Price Too High",
      "STOP / Opt-Out Received",
      "Do Not Call (DNC)",
      "Opted Out / Not Interested",
      "N/A",
      "Other (See Notes)",
    ],
  },
];

const SENTIMENT_OPTIONS = [
  "Hot — Ready to Proceed",
  "Warm — Interested & Engaged",
  "Neutral — Exploring / Undecided",
  "Skeptical — Needs Reassurance",
  "Cool — Hesitant / Slowing Down",
  "Cold — Unresponsive / Stalled",
  "Negative — Declined / Not a Fit",
  "N/A",
];

const OBJECTION_OPTIONS = [
  "None / No Objection",
  "Price / Package Budget Too High",
  "Needs Installment / Split Deposit",
  "Spouse / Co-Author / Partner Approval",
  "Manuscript Not Finished / Still Writing",
  "Timeline / Launch Date Delayed",
  "Trust / Skepticism (Past Experience)",
  "Comparing Competitor Publishers",
  "Royalties / Copyright / Ownership Questions",
  "Needs Work Samples / Proof First",
  "Technical / Upload / Process Difficulty",
  "N/A",
  "Other (Explain in Notes)",
];

function inferPromoteFromOutcome(outcome: string): boolean {
  if (/declined|rejected|not interested|opted out|uninterested|\bdnc\b|do not call|no answer|voicemail|wrong number|disconnected/i.test(outcome)) {
    return false;
  }
  return /accepted|interested|verbal|proposal|samples|contract|payment|deposit|callback|call back|call me later|positive|replied/i.test(
    outcome
  );
}

function getDefaultLocalDateTime(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function UniversalInteractionForm({
  lead,
  repDisplayLabel,
  approachingBrandId,
  approachingBrandName,
  presetChannel = "Phone Call",
  presetDirection = "outbound",
  presetType,
  lockChannel = false,
  campaignName,
  campaignCategoryName,
  showMoveToFollowups = false,
  defaultPromoteToFollowups,
  showCallDuration = false,
  showTimestampEdit = false,
  defaultCallDurationSec,
  defaultNotes = "",
  submitLabel = "Save Interaction",
  onSubmit,
  onCancel,
}: UniversalInteractionFormProps) {
  const { brands } = useAuth();
  const resolveDefaultBrand = () => {
    if (approachingBrandId) {
      const b = brands.find((x) => x.id === approachingBrandId);
      if (b) return { id: b.id, name: b.name };
    }
    if (approachingBrandName) {
      const b = brands.find((x) => x.name.toLowerCase() === approachingBrandName.toLowerCase());
      if (b) return { id: b.id, name: b.name };
      return { id: "", name: approachingBrandName };
    }
    if (lead.brandId) {
      const b = brands.find((x) => x.id === lead.brandId);
      if (b) return { id: b.id, name: b.name };
    }
    if (lead.brandName) {
      const b = brands.find((x) => x.name.toLowerCase() === lead.brandName.toLowerCase());
      if (b) return { id: b.id, name: b.name };
    }
    return { id: brands[0]?.id || "", name: lead.brandName || brands[0]?.name || "Publishing Desk" };
  };

  const [selectedBrandId, setSelectedBrandId] = useState<string>(() => resolveDefaultBrand().id);
  const [selectedBrandName, setSelectedBrandName] = useState<string>(() => resolveDefaultBrand().name);
  const [channel, setChannel] = useState<UniversalChannel>(presetChannel);
  const [direction, setDirection] = useState<"inbound" | "outbound" | "internal">(presetDirection);
  const quickList = useMemo(
    () => QUICK_OUTCOMES_BY_CHANNEL[channel] || QUICK_OUTCOMES_BY_CHANNEL["Other"],
    [channel]
  );

  const [outcome, setOutcome] = useState<string>(() => quickList[0]?.outcome || "Connected — Positive Discussion");
  const [sentiment, setSentiment] = useState<string>(() => quickList[0]?.sentiment || "Neutral — Exploring / Undecided");
  const [objectionCategory, setObjectionCategory] = useState<string>("None / No Objection");
  const [notes, setNotes] = useState<string>(defaultNotes);
  const [rawTranscript, setRawTranscript] = useState<string>("");
  const [durationSec, setDurationSec] = useState<string>(
    defaultCallDurationSec !== undefined ? String(defaultCallDurationSec) : ""
  );
  const [promoteToFollowups, setPromoteToFollowups] = useState<boolean>(
    defaultPromoteToFollowups ?? Boolean(quickList[0]?.promote)
  );
  const [scheduleCallback, setScheduleCallback] = useState(false);
  const [callbackAt, setCallbackAt] = useState("");
  const [callbackTimeOptional, setCallbackTimeOptional] = useState(false);
  const [occurredAt, setOccurredAt] = useState(getDefaultLocalDateTime());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const defBrand = resolveDefaultBrand();
    setSelectedBrandId(defBrand.id);
    setSelectedBrandName(defBrand.name);
    setChannel(presetChannel);
    setDirection(presetDirection);
    const list = QUICK_OUTCOMES_BY_CHANNEL[presetChannel] || QUICK_OUTCOMES_BY_CHANNEL["Other"];
    setOutcome(list[0]?.outcome || "Connected — Positive Discussion");
    setSentiment(list[0]?.sentiment || "Neutral — Exploring / Undecided");
    setObjectionCategory("None / No Objection");
    setNotes(defaultNotes || "");
    setRawTranscript("");
    setDurationSec(defaultCallDurationSec !== undefined ? String(defaultCallDurationSec) : "");
    setPromoteToFollowups(defaultPromoteToFollowups ?? Boolean(list[0]?.promote));
    setScheduleCallback(false);
    setCallbackAt("");
    setCallbackTimeOptional(false);
    setOccurredAt(getDefaultLocalDateTime());
    setErrorMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id, approachingBrandId, approachingBrandName, brands.length, presetChannel, presetDirection, defaultNotes, defaultPromoteToFollowups, defaultCallDurationSec]);

  const channelMeta =
    CHANNEL_CHIPS.find((c) => c.channel === channel) || CHANNEL_CHIPS[0];

  const resolvedType: InteractionType =
    presetType && lockChannel
      ? presetType
      : channelMeta.supportsDirection
      ? direction === "inbound"
        ? channelMeta.inboundType
        : channelMeta.outboundType
      : channelMeta.outboundType;

  const needsCallback =
    scheduleCallback || /call me later|callback|call back/i.test(outcome);

  const handleChannelSelect = (nextChannel: UniversalChannel) => {
    setChannel(nextChannel);
    const meta = CHANNEL_CHIPS.find((c) => c.channel === nextChannel) || CHANNEL_CHIPS[0];
    if (!meta.supportsDirection) {
      setDirection(nextChannel === "Note" ? "internal" : "outbound");
    } else if (direction === "internal") {
      setDirection("outbound");
    }
    const nextList = QUICK_OUTCOMES_BY_CHANNEL[nextChannel] || QUICK_OUTCOMES_BY_CHANNEL["Other"];
    if (nextList[0]) {
      setOutcome(nextList[0].outcome);
      setSentiment(nextList[0].sentiment);
      setPromoteToFollowups(defaultPromoteToFollowups ?? nextList[0].promote);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const prefix = campaignName ? `[${campaignName}] ` : "";
      const summary = `${prefix}${channel} — ${outcome}`;
      await onSubmit({
        type: resolvedType,
        direction,
        channel,
        selectedBrandId: selectedBrandId || null,
        selectedBrandName: selectedBrandName || lead.brandName,
        outcome,
        sentiment,
        objectionCategory,
        campaignSegment: campaignCategoryName || "No Campaign Needed",
        summary,
        details: notes.trim(),
        rawTranscript: rawTranscript.trim() || undefined,
        durationSec: durationSec ? Math.max(0, Number(durationSec) || 0) : undefined,
        promoteToFollowups,
        callbackAt: needsCallback && !callbackTimeOptional && callbackAt ? callbackAt : undefined,
        callbackTimeOptional: needsCallback ? callbackTimeOptional : false,
        occurredAt: occurredAt ? new Date(occurredAt).toISOString() : undefined,
      });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Failed to save interaction."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleFormSubmit} className="space-y-3 text-xs">
      {errorMsg && (
        <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Brand + Rep + Context Strip (Brand pre-selected by default, switchable per interaction) */}
      <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-bold text-slate-900">
            {channel}
            {channelMeta.supportsDirection ? ` (${direction === "inbound" ? "Inbound" : "Outbound"})` : ""}
          </span>
          {campaignName && (
            <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 font-semibold">
              {campaignName}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-slate-600 flex-wrap">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
            <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
            {brands.length > 0 ? (
              <select
                value={selectedBrandId}
                onChange={(e) => {
                  const id = e.target.value;
                  const found = brands.find((b) => b.id === id);
                  setSelectedBrandId(id);
                  if (found) setSelectedBrandName(found.name);
                }}
                aria-label="Approaching Brand"
                className="bg-white border border-slate-200 rounded-md px-1.5 py-0.5 text-[11px] font-bold text-slate-900 cursor-pointer focus:outline-none"
              >
                {!selectedBrandId && (
                  <option value="">{selectedBrandName || lead.brandName}</option>
                )}
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            ) : (
              <span>{selectedBrandName || lead.brandName}</span>
            )}
          </span>
          <span className="text-slate-300">&bull;</span>
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
            <UserCheck className="w-3 h-3 text-slate-400" />
            {repDisplayLabel || lead.closerPersona}
          </span>
        </div>
      </div>

      {/* Channel & Direction Selector — HIDDEN automatically when context locks channel (Calls, Text Campaigns, etc.) */}
      {!lockChannel && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Channel
            </span>
            {channelMeta.supportsDirection && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-bold">
                {(["outbound", "inbound"] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setDirection(dir)}
                    className={`px-2 py-0.5 rounded-md cursor-pointer transition ${
                      direction === dir
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {dir === "outbound" ? "Outbound" : "Inbound"}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CHANNEL_CHIPS.map((c) => (
              <button
                key={c.channel}
                type="button"
                onClick={() => handleChannelSelect(c.channel)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                  channel === c.channel
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {c.shortLabel}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Context-Aware Quick Outcome Chips */}
      <div className="space-y-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
          Quick Outcome
        </span>
        <div className="flex flex-wrap gap-1.5">
          {quickList.map((btn) => {
            const active = outcome === btn.outcome;
            return (
              <button
                key={btn.label}
                type="button"
                onClick={() => {
                  setOutcome(btn.outcome);
                  setSentiment(btn.sentiment);
                  setPromoteToFollowups(btn.promote);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  active
                    ? "bg-slate-900 text-white border-slate-900 shadow-2xs"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Full Outcome Select (All Possible Outcomes) */}
      <div>
        <label className="text-[11px] font-bold text-slate-700 block mb-1">
          Specific Outcome *
        </label>
        <select
          value={outcome}
          onChange={(e) => {
            const val = e.target.value;
            setOutcome(val);
            setPromoteToFollowups(inferPromoteFromOutcome(val));
          }}
          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold text-slate-900 focus:outline-none"
        >
          {ALL_OUTCOME_GROUPS.map((grp) => (
            <optgroup key={grp.group} label={grp.group}>
              {grp.options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      {/* Sentiment & Objection Compact Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="text-[10px] font-bold text-slate-500 block mb-1">Sentiment</label>
          <select
            value={sentiment}
            onChange={(e) => setSentiment(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-800"
          >
            {SENTIMENT_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[10px] font-bold text-slate-500 block mb-1">Objection / Blocker</label>
          <select
            value={objectionCategory}
            onChange={(e) => setObjectionCategory(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-800"
          >
            {OBJECTION_OPTIONS.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Callback / Follow-up Reminder (auto-shown when Callback outcome chosen OR manually toggled) */}
      {needsCallback ? (
        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-800 text-[11px] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-600" />
              Schedule Callback / Next Touch
            </span>
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={callbackTimeOptional}
                onChange={(e) => setCallbackTimeOptional(e.target.checked)}
              />
              <span>Time Optional</span>
            </label>
          </div>
          {!callbackTimeOptional && (
            <input
              type="datetime-local"
              value={callbackAt}
              onChange={(e) => setCallbackAt(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
            />
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setScheduleCallback(true)}
          className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
        >
          <Calendar className="w-3 h-3" />
          <span>+ Schedule follow-up date/time</span>
        </button>
      )}

      {/* Optional Call Duration + Timestamp */}
      {(showCallDuration || showTimestampEdit) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {showCallDuration && (
            <div>
              <label className="text-[10px] font-bold text-slate-500 block mb-1">
                Call Duration (sec, optional)
              </label>
              <input
                type="number"
                min={0}
                value={durationSec}
                onChange={(e) => setDurationSec(e.target.value)}
                placeholder="e.g. 120"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
              />
            </div>
          )}
          {showTimestampEdit && (
            <div>
              <label className="text-[10px] font-bold text-slate-500 block mb-1">Date &amp; Time</label>
              <input
                type="datetime-local"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
              />
            </div>
          )}
        </div>
      )}

      {/* Notes */}
      <div>
        <label className="text-[11px] font-bold text-slate-700 block mb-1">
          Notes {outcome.startsWith("Other") ? "*" : "(Optional)"}
        </label>
        <textarea
          rows={2}
          required={outcome.startsWith("Other")}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="What happened, key points, or next steps..."
          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900 focus:outline-none"
        />
      </div>

      {/* Paste Call Transcript, SMS Thread, or Interaction Content for Automatic AI Summary */}
      <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <label className="text-[11px] font-bold text-indigo-950 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>
              {channel === "Phone Call"
                ? "Paste Call Transcript (Auto AI Summary)"
                : channel === "Text / SMS"
                ? "Paste Text / SMS Messages Thread (Auto AI Summary)"
                : channel === "Email"
                ? "Paste Email Content / Exchange (Auto AI Summary)"
                : `Paste ${channel} Transcript / Full Details (Auto AI Summary)`}
            </span>
          </label>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200">
            Auto-summarized on Save &bull; Syncs with Timeline
          </span>
        </div>
        <textarea
          rows={3}
          value={rawTranscript}
          onChange={(e) => setRawTranscript(e.target.value)}
          placeholder={
            channel === "Phone Call"
              ? "Optional: Paste raw call transcript here. Saving automatically generates AI summary bullet points and syncs with Chat Summary & Timeline."
              : channel === "Text / SMS"
              ? "Optional: Paste the SMS / text messages exchanged here. Saving automatically summarizes what happened into Interactions & Timeline."
              : "Optional: Paste full email, meeting notes, or conversation details here (or write detailed notes above) for automatic AI summarization."
          }
          className="w-full px-3 py-2 rounded-xl border border-indigo-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-indigo-400"
        />
        {(() => {
          const clientTime = formatClientLocalTime(
            occurredAt ? new Date(occurredAt) : new Date(),
            lead
          ).clientTimeLabel;
          return clientTime ? (
            <p className="text-[10px] text-slate-500 flex items-center gap-1">
              <Clock className="w-3 h-3 text-indigo-500 shrink-0" />
              <span>
                Recorded timestamp will include client local time:{" "}
                <strong className="text-slate-700">(Client: {clientTime})</strong>
              </span>
            </p>
          ) : null;
        })()}
      </div>

      {/* Move to Follow-ups Toggle */}
      {showMoveToFollowups && !/do not call|\bdnc\b|opt.?out|unsubscribe/i.test(outcome) && (
        <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={promoteToFollowups}
            onChange={(e) => setPromoteToFollowups(e.target.checked)}
          />
          <span className="text-[11px]">Move lead to Active Follow-ups</span>
        </label>
      )}

      {/* Footer Submit */}
      <div className="pt-1 flex items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs cursor-pointer"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
        >
          {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 text-indigo-100" />}
          <span>
            {isSubmitting
              ? rawTranscript.trim() || notes.trim().length >= 25
                ? "Summarizing & Saving..."
                : "Saving..."
              : submitLabel}
          </span>
        </button>
      </div>
    </form>
  );
}
