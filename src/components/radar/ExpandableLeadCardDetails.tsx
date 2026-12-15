"use client";

import React, { useState } from "react";
import { NegotiationLead } from "@/types/radar";
import { useAuth } from "@/context/AuthContext";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import { resolveVisitTrafficAttribution } from "@/utils/visitorUtils";
import { formatWordCountStatusLabel } from "@/lib/taxonomies";
import { formatLeadLocationDisplay } from "@/lib/locations";
import { evaluateLeadTimeWindow, formatClientLocalTime } from "@/utils/timezoneWindow";
import { SendContractModal, buildLeadContextFromLead } from "@/components/contracts/SendContractModal";
import { SendPaymentLinkModal, buildPaymentContextFromLead } from "@/components/payments/SendPaymentLinkModal";
import { PackagesModal, type PackagePaymentHandoff } from "@/components/packages/PackagesModal";
import {
  ChevronRight,
  Phone,
  PhoneOutgoing,
  PhoneIncoming,
  Mail,
  Inbox,
  Calendar,
  BookOpen,
  DollarSign,
  User,
  CalendarClock,
  Activity,
  MessageSquare,
  MessageCircle,
  Edit3,
  Plus,
  Flame,
  Moon,
  Trophy,
  Snowflake,
  FileText,
  ExternalLink,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileSignature,
  CreditCard,
  Package,
  Loader2,
} from "lucide-react";

interface ExpandableLeadCardDetailsProps {
  lead: NegotiationLead;
  mode: "followups" | "lead_pool" | "emails";
  onEditLead?: (lead: NegotiationLead) => void;
  onScheduleFollowup?: (lead: NegotiationLead) => void;
  onCompleteFollowup?: (lead: NegotiationLead, stepId?: string) => void | Promise<unknown>;
  onRecordInteraction?: (lead: NegotiationLead) => void;
  onOpenTranscript: (lead: NegotiationLead) => void;
  onOpenTimeline?: (lead: NegotiationLead) => void;
  onMoveStage?: (leadId: string, stage: "Hot Assigned" | "Drafting / Cold Snooze" | "Closed-Won") => void | Promise<unknown>;
  onOpenSnooze?: (lead: NegotiationLead) => void;
  onMarkWon?: (lead: NegotiationLead) => void | Promise<unknown>;
  onOpenLeadPoolRelease?: (lead: NegotiationLead) => void;
}

type DetailSectionKey = "contact" | "specs" | "books" | "followups" | "interactions";

function parsePublishingFormats(formats: any): string[] {
  if (!formats) return [];
  if (Array.isArray(formats)) return formats;
  if (typeof formats === "string") {
    try {
      const parsed = JSON.parse(formats);
      return Array.isArray(parsed) ? parsed : [formats];
    } catch {
      return [formats];
    }
  }
  return [];
}

function getInteractionIcon(type: string) {
  switch (type) {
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
      return Activity;
  }
}

export function ExpandableLeadCardDetails({
  lead,
  mode,
  onEditLead,
  onScheduleFollowup,
  onCompleteFollowup,
  onRecordInteraction,
  onOpenTranscript,
  onOpenTimeline,
  onMoveStage,
  onOpenSnooze,
  onMarkWon,
  onOpenLeadPoolRelease,
}: ExpandableLeadCardDetailsProps) {
  const { users } = useAuth();
  const [openSections, setOpenSections] = useState<Set<DetailSectionKey>>(new Set());
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isPackagesModalOpen, setIsPackagesModalOpen] = useState(false);
  const [paymentPackageHandoff, setPaymentPackageHandoff] = useState<PackagePaymentHandoff | null>(null);
  const [completingStepId, setCompletingStepId] = useState<string | null>(null);
  const [movingStageBusy, setMovingStageBusy] = useState(false);
  const [markingWonBusy, setMarkingWonBusy] = useState(false);
  const [expandedInteractionIds, setExpandedInteractionIds] = useState<Set<string>>(new Set());
  const [showAllInteractions, setShowAllInteractions] = useState(false);

  const toggleInteractionExpanded = (id: string) => {
    setExpandedInteractionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSection = (key: DetailSectionKey) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const isFollowupsMode = mode === "followups";
  const interactions = Array.isArray(lead.interactions) ? lead.interactions : [];
  const scheduledFollowups = (lead.stepsHistory || []).filter((s) => s.status === "scheduled");
  const pastFollowups = (lead.stepsHistory || []).filter((s) => s.status !== "scheduled");
  const totalFollowupsCount = (lead.stepsHistory || []).length;
  const booksCount = lead.books?.length || 0;
  const transcriptLinesCount = lead.chatHistory
    ? lead.chatHistory.split(/\r?\n/).filter((l) => l.trim()).length
    : 0;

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

  const locationText = formatLeadLocationDisplay(
    lead.locationCity,
    lead.locationState || lead.locationStateOrCountry?.split(",")[0]?.trim(),
    lead.locationCountry,
    lead.timeZone,
    lead.phoneNumber
  );
  const localClock = evaluateLeadTimeWindow(lead, { enabled: false });

  return (
    <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-200/80 space-y-2.5 text-xs animate-in fade-in duration-100">
      {/* Top Drawer Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
            Lead Options &amp; Details
          </span>
          {lead.referenceNumber && (
            <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
              {lead.referenceNumber}
            </code>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isFollowupsMode && onEditLead && (
            <button
              type="button"
              onClick={() => onEditLead(lead)}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Edit3 className="w-3.5 h-3.5 text-indigo-600" />
              <span>Edit Lead</span>
            </button>
          )}
        </div>
      </div>

      {/* Expandable Option List */}
      <div className="space-y-2">
        {/* 1. Contact & Attribution */}
        <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => toggleSection("contact")}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ChevronRight
                className={`w-4 h-4 text-slate-400 transition-transform duration-150 shrink-0 ${
                  openSections.has("contact") ? "rotate-90 text-slate-900" : ""
                }`}
              />
              <User className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="font-bold text-slate-900">Contact &amp; Attribution</span>
              <span className="text-[11px] text-slate-400 truncate hidden sm:inline">
                {lead.phoneNumber || "No phone"} &bull; {lead.emailAddress || "No email"}
              </span>
            </div>
            <span className="text-[10px] font-semibold text-slate-500 shrink-0">
              {openSections.has("contact") ? "Hide" : "Expand"}
            </span>
          </button>

          {openSections.has("contact") && (
            <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Contact Info
                </span>
                {(lead.isAuthor === false || lead.clientRole || lead.businessName || lead.secondaryContactName) && (
                  <div className="space-y-1 text-[10px] bg-amber-50/70 p-2 rounded-lg border border-amber-200/80">
                    <div className="font-bold text-amber-900">
                      Role: {lead.clientRole || (lead.isAuthor === false ? "Representative" : "Author")}
                      {lead.contactRelationDetail ? ` (${lead.contactRelationDetail})` : ""}
                      {lead.authorNameActual ? (
                        <span className="text-slate-900"> &bull; Author: {lead.authorNameActual}</span>
                      ) : null}
                    </div>
                    {lead.businessName && (
                      <div className="text-slate-700 font-semibold">
                        Business: <span className="text-slate-900">{lead.businessName}</span>
                        {lead.contactDesignation ? ` (${lead.contactDesignation})` : ""}
                      </div>
                    )}
                    {!lead.businessName && lead.contactDesignation && (
                      <div className="text-slate-700">
                        Designation: <strong className="text-slate-900">{lead.contactDesignation}</strong>
                      </div>
                    )}
                    {lead.decisionMakerRole && (
                      <div className="text-indigo-800 font-semibold">
                        Decision Authority: {lead.decisionMakerRole}
                      </div>
                    )}
                    {lead.secondaryContactName && (
                      <div className="text-slate-700">
                        Other Person: <strong className="text-slate-900">{lead.secondaryContactName}</strong>
                        {lead.secondaryContactRelation ? ` (${lead.secondaryContactRelation})` : ""}
                      </div>
                    )}
                  </div>
                )}
                {isFollowupsMode ? (
                  <a
                    href={lead.phoneNumber ? `tel:${lead.phoneNumber}` : undefined}
                    className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900 hover:text-indigo-600 transition"
                  >
                    <Phone className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>{lead.phoneNumber || "No phone"}</span>
                  </a>
                ) : (
                  <div className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900">
                    <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>{lead.phoneNumber || "No phone"}</span>
                  </div>
                )}
                {Array.isArray(lead.alternatePhones) && lead.alternatePhones.length > 0 && (
                  <div className="text-[10px] text-slate-500 font-mono">
                    Alt: {lead.alternatePhones.join(", ")}
                  </div>
                )}
                <div className="flex items-center gap-1.5 text-slate-700 truncate">
                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{lead.emailAddress || "No email"}</span>
                </div>
                {Array.isArray(lead.alternateEmails) && lead.alternateEmails.length > 0 && (
                  <div className="text-[10px] text-slate-500 truncate">
                    Alt: {lead.alternateEmails.join(", ")}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Location &amp; Timing
                </span>
                <div className="font-semibold text-slate-800">{locationText}</div>
                <div className="text-[11px] text-slate-500">
                  {lead.timeZone || "EDT"} &bull;{" "}
                  <span className="font-semibold text-indigo-700">Local: {localClock.localTimeLabel}</span>
                </div>
                {isFollowupsMode && lead.followupSlaDeadline && (
                  <div className="text-[10px] text-amber-700 font-medium">
                    SLA Due: {lead.followupSlaDeadline}
                  </div>
                )}
              </div>

              <div className="space-y-1 text-[11px]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  {isFollowupsMode ? "Attribution" : "Pool Attribution"}
                </span>
                {isFollowupsMode ? (
                  <div className="text-slate-700 font-semibold">
                    Closer:{" "}
                    <span className="text-indigo-700 font-bold">
                      {formatRepFromStaffList(lead.closerPersona, users, lead.brandName, lead.closerId)}
                    </span>
                  </div>
                ) : (
                  <div className="text-slate-700 font-semibold">
                    Released By:{" "}
                    <span className="text-slate-900 font-bold">
                      {formatRepFromStaffList(lead.releasedByPersona || lead.closerPersona, users, lead.brandName, lead.closerId)}
                    </span>
                  </div>
                )}
                <div className="text-slate-500">
                  Source:{" "}
                  <span className="text-slate-800 font-medium">
                    {lead.leadSource || (lead.visitorId ? "Inbound Live Chat" : "Manual Intake")}
                  </span>
                </div>
                {(() => {
                  const traffic = resolveVisitTrafficAttribution({
                    searchKeyword: lead.searchKeyword,
                    referralSource: lead.referralSource,
                    leadSource: lead.leadSource,
                    landingUrl: lead.landingUrl,
                    firstVisitAt: lead.firstVisitAt,
                    createdAt: lead.leadRecord?.createdAt || lead.createdAt,
                    genre: lead.genre,
                  });
                  return (
                    <>
                      {(traffic.isSearchOrAd || lead.searchKeyword) && (
                        <div className="text-[10px] text-indigo-700 font-semibold">
                          Search / Ad: {traffic.engine} &mdash; {traffic.term}
                        </div>
                      )}
                      {lead.landingUrl && (
                        <div className="text-[10px] text-slate-500 font-mono truncate" title={lead.landingUrl}>
                          Landing: {lead.landingUrl}
                        </div>
                      )}
                      {lead.firstVisitAt && (
                        <div className="text-[10px] text-slate-500">
                          First Visit:{" "}
                          {(() => {
                            try {
                              const d = new Date(lead.firstVisitAt);
                              const label = d.toLocaleString([], {
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              });
                              const cTime = formatClientLocalTime(d, lead).clientTimeLabel;
                              return cTime ? `${label} (Client: ${cTime})` : label;
                            } catch {
                              return lead.firstVisitAt;
                            }
                          })()}
                        </div>
                      )}
                    </>
                  );
                })()}
                {!isFollowupsMode && lead.releasedToPoolAt && (
                  <div className="text-slate-400 text-[10px]">
                    Released: {lead.releasedToPoolAt}
                  </div>
                )}
                {lead.createdAt && (
                  <div className="text-slate-400 text-[10px]">Registered: {lead.createdAt}</div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 2. Deal Economics & Manuscript Specs */}
        <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => toggleSection("specs")}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ChevronRight
                className={`w-4 h-4 text-slate-400 transition-transform duration-150 shrink-0 ${
                  openSections.has("specs") ? "rotate-90 text-slate-900" : ""
                }`}
              />
              <DollarSign className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="font-bold text-slate-900">Deal &amp; Manuscript Specs</span>
              <span className="text-[11px] text-slate-400 truncate hidden sm:inline">
                {lead.dealValueStatus === "tbd"
                  ? "TBD"
                  : lead.dealValueStatus === "na"
                  ? "N/A"
                  : `$${lead.dealValue.toLocaleString()}`}
                {" • "}
                {lead.genre || "General"}
              </span>
            </div>
            <span className="text-[10px] font-semibold text-slate-500 shrink-0">
              {openSections.has("specs") ? "Hide" : "Expand"}
            </span>
          </button>

          {openSections.has("specs") && (
            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">
                    Deal Economics &amp; Payment
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                    <span className="font-black text-emerald-700 text-sm">
                      {lead.dealValueStatus === "tbd"
                        ? "TBD / In Discussion"
                        : lead.dealValueStatus === "na"
                        ? "N/A (Not Applicable)"
                        : `$${lead.dealValue.toLocaleString()}`}
                    </span>
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${
                        lead.paymentType === "plan"
                          ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                          : lead.paymentType === "full"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      }`}
                    >
                      {lead.paymentType === "plan"
                        ? "Payment Plan"
                        : lead.paymentType === "full"
                        ? "Full Payment"
                        : lead.paymentType === "na"
                        ? "N/A"
                        : "TBD"}
                    </span>
                  </div>
                  {lead.paymentType === "plan" && (
                    <div className="text-[10px] text-slate-600 space-y-0.5 mt-1">
                      <div>
                        Upfront:{" "}
                        <strong className="text-slate-800">
                          {lead.paymentPlanTbd
                            ? "To Be Decided"
                            : lead.depositRequirement > 0
                            ? `$${lead.depositRequirement.toLocaleString()}`
                            : "To Be Decided"}
                        </strong>
                      </div>
                      {lead.paymentPlanTenure && (
                        <div>
                          Tenure: <strong className="text-slate-800">{lead.paymentPlanTenure}</strong>
                        </div>
                      )}
                      {lead.paymentPlanMilestones && (
                        <div>
                          Milestones: <strong className="text-slate-800">{lead.paymentPlanMilestones}</strong>
                        </div>
                      )}
                    </div>
                  )}
                  {lead.paymentType !== "plan" && lead.dealValueStatus === "fixed" && lead.depositRequirement > 0 && (
                    <div className="text-slate-500">
                      Upfront / Deposit:{" "}
                      <strong className="text-slate-800">
                        ${lead.depositRequirement.toLocaleString()}
                      </strong>
                    </div>
                  )}
                  {(lead.purchaseIntent || lead.expectedPurchaseDate || lead.expectedPurchaseNote) && (
                    <div className="mt-1.5 pt-1.5 border-t border-slate-100 space-y-0.5">
                      {lead.purchaseIntent && (
                        <div className="text-[10px] font-bold text-indigo-800">
                          Intent: {lead.purchaseIntent}
                        </div>
                      )}
                      {lead.expectedPurchaseDate && (
                        <div className="text-[10px] text-indigo-700 font-semibold flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-indigo-500 shrink-0" />
                          <span>Target Date: {lead.expectedPurchaseDate}</span>
                        </div>
                      )}
                      {lead.expectedPurchaseNote && (
                        <div className="text-[10px] text-slate-500 italic">
                          &ldquo;{lead.expectedPurchaseNote}&rdquo;
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">
                    Word Count
                  </span>
                  <span className="font-mono font-bold text-slate-800">
                    {formatWordCountStatusLabel(lead.wordCountStatus, lead.currentWordCount, lead.wordCount)}
                  </span>
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">
                    Stage of Book
                  </span>
                  {lead.bookStages && Object.keys(lead.bookStages).length > 0 ? (
                    <div className="space-y-1 mt-0.5">
                      {Object.entries(lead.bookStages).map(([cat, val]) => (
                        <div key={cat} className="text-[10px] text-slate-700">
                          <span className="font-semibold text-slate-500">{cat}:</span>{" "}
                          <strong className="text-slate-900">{val}</strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="font-medium text-slate-800">
                      {lead.bookCoverStatus || lead.books?.[0]?.currentStage || "Not specified"}
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">
                      Publishing Platforms
                    </span>
                    {lead.publishingPlatforms && lead.publishingPlatforms.length > 0 ? (
                      <div className="flex flex-wrap gap-1 mt-0.5">
                        {lead.publishingPlatforms.map((plat) => (
                          <span
                            key={plat}
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200"
                          >
                            {plat}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">Not specified</span>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">
                      Publishing Formats
                    </span>
                    {lead.publishingFormats && lead.publishingFormats.length > 0 ? (
                      <div className="flex flex-wrap gap-1 mt-0.5">
                        {lead.publishingFormats.map((fmt) => (
                          <span
                            key={fmt}
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200"
                          >
                            {fmt}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">Not specified</span>
                    )}
                  </div>
                </div>
              </div>

              {lead.servicesSelected && lead.servicesSelected.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block mb-1">
                    Services
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {lead.servicesSelected.map((srv) => (
                      <span
                        key={srv}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200"
                      >
                        {srv}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {(lead.releaseReason || lead.handOffNotes || lead.keyHurdleNote) && (
                <div className="bg-amber-50/70 border border-amber-200/90 rounded-xl p-2.5 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-1 text-[11px]">
                    {lead.releaseReason && (
                      <div className="text-amber-900">
                        <span className="font-extrabold">Release Reason: </span>
                        <span>{lead.releaseReason}</span>
                      </div>
                    )}
                    {lead.handOffNotes && (
                      <div className="text-amber-800 italic">
                        Hand-off Advice: &ldquo;{lead.handOffNotes}&rdquo;
                      </div>
                    )}
                    {lead.keyHurdleNote && (
                      <div className="text-amber-800">
                        <span className="font-bold">Intake / Key Hurdle Notes: </span>
                        <span>{lead.keyHurdleNote}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 3. Book Projects */}
        <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => toggleSection("books")}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ChevronRight
                className={`w-4 h-4 text-slate-400 transition-transform duration-150 shrink-0 ${
                  openSections.has("books") ? "rotate-90 text-slate-900" : ""
                }`}
              />
              <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="font-bold text-slate-900">Book Projects</span>
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-700">
                {booksCount || 1}
              </span>
            </div>
            <span className="text-[10px] font-semibold text-slate-500 shrink-0">
              {openSections.has("books") ? "Hide" : "Expand"}
            </span>
          </button>

          {openSections.has("books") && (
            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100">
              {lead.books && lead.books.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {lead.books.map((b, idx) => {
                    const formats = parsePublishingFormats(b.publishingFormats);
                    return (
                      <div
                        key={b.id || idx}
                        className="bg-slate-50/60 rounded-xl border border-slate-200 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-extrabold text-xs text-slate-900 truncate">
                            {b.title || `Book #${idx + 1}`}
                          </h4>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 shrink-0">
                            {b.currentStage || "Drafting"}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <span className="text-slate-400 block text-[10px]">Genre</span>
                            <strong className="text-slate-800">{b.genre}</strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px]">Word Count</span>
                            <strong className="text-slate-800 font-mono">
                              {formatWordCountStatusLabel(
                                lead.wordCountStatus,
                                undefined,
                                b.targetWordCount || b.estimatedWordCount || 0
                              )}
                            </strong>
                          </div>
                        </div>

                        {b.bookStages && Object.keys(b.bookStages).length > 0 && (
                          <div className="pt-1 border-t border-slate-200/70 flex flex-wrap gap-1">
                            {Object.entries(b.bookStages).map(([cat, val]) => (
                              <span
                                key={cat}
                                className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200"
                              >
                                {cat}: {val}
                              </span>
                            ))}
                          </div>
                        )}

                        {b.publishingGoal && (
                          <div className="text-[10px] text-slate-500 pt-1 border-t border-slate-200/70 truncate">
                            Goal: <span className="font-medium text-slate-700">{b.publishingGoal}</span>
                          </div>
                        )}

                        {formats.length > 0 && (
                          <div className="pt-1 border-t border-slate-200/70 flex flex-wrap gap-1">
                            {formats.map((fmt) => (
                              <span
                                key={fmt}
                                className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-white text-slate-700 border border-slate-200"
                              >
                                {fmt}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs">
                  <BookOpen className="w-4 h-4 text-slate-500" />
                  <span className="font-bold text-slate-800">{lead.genre}</span>
                  <span className="text-slate-300">•</span>
                  <span className="text-slate-600 font-mono">
                    {lead.wordCountStatus === "tbd"
                      ? "Word Count: TBD"
                      : lead.wordCountStatus === "na"
                      ? "Word Count: N/A"
                      : `${lead.wordCount.toLocaleString()} words`}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4. Follow-ups (Remembering & Scheduling — hidden inside Emails view) */}
        {mode !== "emails" && (
        <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => toggleSection("followups")}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ChevronRight
                className={`w-4 h-4 text-slate-400 transition-transform duration-150 shrink-0 ${
                  openSections.has("followups") ? "rotate-90 text-slate-900" : ""
                }`}
              />
              <CalendarClock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="font-bold text-slate-900">Follow-ups</span>
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                {scheduledFollowups.length} Scheduled
              </span>
            </div>
            <span className="text-[10px] font-semibold text-slate-500 shrink-0">
              {openSections.has("followups") ? "Hide" : "Expand"}
            </span>
          </button>

          {openSections.has("followups") && (
            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 space-y-2.5">
              {isFollowupsMode && onScheduleFollowup && (
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => onScheduleFollowup(lead)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] transition flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Schedule Follow-up</span>
                  </button>
                </div>
              )}

              {scheduledFollowups.length === 0 && pastFollowups.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-[11px] text-slate-400">
                  No follow-up reminders scheduled yet.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {scheduledFollowups.map((step) => (
                    <div
                      key={step.id}
                      className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-900">
                            Scheduled
                          </span>
                          <span className="font-bold text-slate-900">{step.channel}</span>
                          <span className="text-[11px] font-semibold text-amber-800">
                            &bull; {step.scheduledAt}
                          </span>
                          {step.priority && step.priority !== "N/A" && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-white border border-amber-200 text-amber-900">
                              {step.priority}
                            </span>
                          )}
                          {step.purpose && step.purpose !== "N/A" && (
                            <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-white border border-slate-200 text-slate-700">
                              {step.purpose}
                            </span>
                          )}
                          {step.campaignTag && step.campaignTag !== "N/A" && (
                            <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-indigo-50 border border-indigo-200 text-indigo-700">
                              {step.campaignTag}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-700 mt-0.5 truncate">
                          {step.plannedAction}
                        </p>
                        {step.notes && (
                          <p className="text-[10px] text-slate-500 mt-0.5 truncate">{step.notes}</p>
                        )}
                        {step.closerPersona && (
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            Scheduled by {formatRepFromStaffList(step.closerPersona, users, lead.brandName, lead.closerId)}
                          </p>
                        )}
                      </div>
                      {isFollowupsMode && onCompleteFollowup && (
                        <button
                          type="button"
                          disabled={completingStepId === step.id}
                          onClick={async () => {
                            if (completingStepId) return;
                            setCompletingStepId(step.id);
                            try {
                              await onCompleteFollowup(lead, step.id);
                            } finally {
                              setCompletingStepId(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] transition flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-60 disabled:cursor-wait"
                        >
                          {completingStepId === step.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          <span>{completingStepId === step.id ? "Completing..." : "Complete"}</span>
                        </button>
                      )}
                    </div>
                  ))}

                  {pastFollowups.slice(0, 4).map((step) => (
                    <div
                      key={step.id}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-white border border-slate-200 text-slate-600">
                            {step.outcomeType || "Completed"}
                          </span>
                          <span className="font-semibold text-slate-800">{step.channel}:</span>
                          <span className="text-slate-600 truncate">{step.plannedAction}</span>
                        </div>
                        {step.notes && (
                          <p className="text-[10px] text-slate-500 mt-0.5 truncate">{step.notes}</p>
                        )}
                        {step.closerPersona && (
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            By {formatRepFromStaffList(step.closerPersona, users, lead.brandName, lead.closerId)}
                          </p>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {step.loggedAt || step.scheduledAt}
                      </span>
                    </div>
                  ))}

                  {onOpenTimeline && totalFollowupsCount > 4 + scheduledFollowups.length && (
                    <button
                      type="button"
                      onClick={() => onOpenTimeline(lead)}
                      className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                    >
                      View all in Timeline &rarr;
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        )}

        {/* 5. Interactions (Recording) */}
        <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => toggleSection("interactions")}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ChevronRight
                className={`w-4 h-4 text-slate-400 transition-transform duration-150 shrink-0 ${
                  openSections.has("interactions") ? "rotate-90 text-slate-900" : ""
                }`}
              />
              <PhoneOutgoing className="w-3.5 h-3.5 text-sky-600 shrink-0" />
              <span className="font-bold text-slate-900">Interactions</span>
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-sky-50 text-sky-800 border border-sky-200">
                {interactions.length}
              </span>
            </div>
            <span className="text-[10px] font-semibold text-slate-500 shrink-0">
              {openSections.has("interactions") ? "Hide" : "Expand"}
            </span>
          </button>

          {openSections.has("interactions") && (
            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 space-y-2.5">
              {isFollowupsMode && onRecordInteraction && (
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => onRecordInteraction(lead)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] transition flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Record Interaction</span>
                  </button>
                </div>
              )}

              {interactions.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-[11px] text-slate-400">
                  {mode === "emails"
                    ? "No interactions recorded yet. Sent and received emails are summarized and logged automatically."
                    : "No interactions recorded yet. Open Timeline to view all automatic email & chat history or click Record Interaction."}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {(showAllInteractions ? interactions : interactions.slice(0, 6)).map((inter) => {
                    const Icon = getInteractionIcon(inter.type);
                    const isRowExpanded = expandedInteractionIds.has(inter.id);
                    let points: string[] = [];
                    if (inter.aiSummaryPointsJson) {
                      try {
                        const parsed = JSON.parse(inter.aiSummaryPointsJson);
                        if (Array.isArray(parsed)) points = parsed.map(String).filter(Boolean);
                      } catch {}
                    }
                    const summaryLine =
                      points[0] ||
                      (inter.details
                        ? inter.details
                            .split(/\r?\n/)
                            .map((l) => l.replace(/^[•\-\*]\s+/, "").trim())
                            .find(Boolean) || ""
                        : "");
                    const hasExpandableDetail = Boolean(
                      inter.rawTranscript?.trim() ||
                        points.length > 1 ||
                        (inter.details && inter.details.trim().length > summaryLine.length + 8)
                    );
                    const transcriptHeading = /call/i.test(inter.channel)
                      ? "Call Transcript / Notes"
                      : /chat/i.test(inter.channel)
                      ? "Website Chat Transcript"
                      : /sms|text/i.test(inter.channel)
                      ? "Text / SMS Messages"
                      : /email/i.test(inter.channel)
                      ? "Full Email Content"
                      : "Full Transcript / Content";

                    return (
                      <div
                        key={inter.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <div className="w-6 h-6 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 shrink-0 mt-0.5">
                              <Icon className="w-3 h-3" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900">{inter.summary}</span>
                                {inter.outcome && inter.outcome !== "N/A" && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-white border border-slate-200 text-slate-600">
                                    {inter.outcome}
                                  </span>
                                )}
                                {inter.sentiment && inter.sentiment !== "N/A" && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-sky-50 border border-sky-200 text-sky-800">
                                    {inter.sentiment}
                                  </span>
                                )}
                                {inter.objectionCategory &&
                                  inter.objectionCategory !== "N/A" &&
                                  inter.objectionCategory !== "None / No Objection" && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-amber-50 border border-amber-200 text-amber-800">
                                      Objection: {inter.objectionCategory}
                                    </span>
                                  )}
                                {inter.campaignSegment &&
                                  inter.campaignSegment !== "N/A" &&
                                  inter.campaignSegment !== "No Campaign Needed" && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-indigo-50 border border-indigo-200 text-indigo-700">
                                      {inter.campaignSegment}
                                    </span>
                                  )}
                              </div>

                              {/* Concise 1-line Summary when collapsed */}
                              {!isRowExpanded && summaryLine && (
                                <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">
                                  {summaryLine}
                                </p>
                              )}

                              <div className="text-[10px] text-slate-500 font-medium flex flex-wrap items-center gap-2 mt-1">
                                <span>
                                  {inter.channel}
                                  {" • "}
                                  <strong className="text-slate-700">{inter.brandName || lead.brandName}</strong>
                                  {" • "}
                                  {inter.direction === "inbound" &&
                                  (inter.type === "email_received" ||
                                    inter.type === "website_chat" ||
                                    inter.type === "sms_inbound") &&
                                  !(inter.pseudonym || inter.repRealName)
                                    ? inter.actorName
                                    : inter.direction === "inbound" &&
                                      (inter.type === "email_received" ||
                                        inter.type === "website_chat" ||
                                        inter.type === "sms_inbound")
                                    ? `${lead.authorName} -> ${inter.pseudonym || ""}${
                                        inter.repRealName ? ` (${inter.repRealName})` : ""
                                      }`
                                    : `By ${formatRepFromStaffList(
                                        inter.actorName,
                                        users,
                                        inter.brandName || lead.brandName,
                                        lead.closerId
                                      )}`}
                                </span>

                                {hasExpandableDetail && (
                                  <button
                                    type="button"
                                    onClick={() => toggleInteractionExpanded(inter.id)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-[10px] font-bold text-indigo-700 cursor-pointer transition"
                                  >
                                    <ChevronRight
                                      className={`w-3 h-3 transition-transform duration-150 ${
                                        isRowExpanded ? "rotate-90" : ""
                                      }`}
                                    />
                                    <span>
                                      {isRowExpanded
                                        ? "Hide Details"
                                        : inter.rawTranscript?.trim()
                                        ? "Read Transcript & Summary"
                                        : "Expand Summary"}
                                    </span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          <span className="text-[10px] text-slate-400 shrink-0 flex items-center gap-1 text-right">
                            <Clock className="w-2.5 h-2.5 shrink-0" />
                            <span>
                              {(() => {
                                const rawDate = inter.occurredAtRaw || inter.occurredAt;
                                let crmFormatted = inter.occurredAt;
                                try {
                                  const parsed = new Date(rawDate);
                                  if (!Number.isNaN(parsed.getTime())) {
                                    crmFormatted = parsed.toLocaleString([], {
                                      month: "short",
                                      day: "numeric",
                                      hour: "numeric",
                                      minute: "2-digit",
                                    });
                                  }
                                } catch {}
                                const clientTime =
                                  inter.clientLocalTimeLabel ||
                                  formatClientLocalTime(rawDate, lead).clientTimeLabel;
                                return clientTime
                                  ? `${crmFormatted} (Client: ${clientTime})`
                                  : crmFormatted;
                              })()}
                            </span>
                          </span>
                        </div>

                        {isRowExpanded && (
                          <div className="ml-8 pt-2 border-t border-slate-200/80 space-y-2 animate-in fade-in">
                            {points.length > 0 && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 block">
                                  AI Key Summary Points
                                </span>
                                <ul className="space-y-0.5">
                                  {points.map((pt, pIdx) => (
                                    <li
                                      key={pIdx}
                                      className="flex items-start gap-1.5 text-[11px] text-slate-700 leading-snug"
                                    >
                                      <CheckCircle2 className="w-3 h-3 text-indigo-500 shrink-0 mt-0.5" />
                                      <span>{pt}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {inter.details && (!points.length || inter.details.trim() !== points.map((p) => `• ${p}`).join("\n")) && (
                              <div className="space-y-0.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                                  Notes &amp; Details
                                </span>
                                <p className="text-[11px] text-slate-700 whitespace-pre-wrap leading-relaxed">
                                  {inter.details}
                                </p>
                              </div>
                            )}

                            {inter.rawTranscript?.trim() && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                                  <FileText className="w-3 h-3" />
                                  <span>{transcriptHeading}</span>
                                </span>
                                <pre className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700 whitespace-pre-wrap font-sans max-h-56 overflow-y-auto leading-relaxed">
                                  {inter.rawTranscript}
                                </pre>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {interactions.length > 6 && (
                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowAllInteractions((v) => !v)}
                        className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                      >
                        {showAllInteractions
                          ? "Show fewer interactions"
                          : `Show all ${interactions.length} interactions`}
                      </button>
                      {onOpenTimeline && (
                        <button
                          type="button"
                          onClick={() => onOpenTimeline(lead)}
                          className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Open Full Timeline &rarr;
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 6 & 7: Dedicated Modal Triggers for Long Details, Timeline, Contract, Payment Link & Packages */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            onOpenTimeline ? "lg:grid-cols-5" : "lg:grid-cols-4"
          } gap-2`}
        >
          <button
            type="button"
            onClick={() => onOpenTranscript(lead)}
            className="bg-white hover:bg-slate-50 rounded-xl border border-slate-200/90 px-3.5 py-2.5 flex items-center justify-between gap-2 transition text-left cursor-pointer shadow-2xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <MessageSquare className="w-3.5 h-3.5 text-slate-700 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-slate-900 block">Conversation Transcript</span>
                <span className="text-[10px] text-slate-400 block truncate">
                  {transcriptLinesCount > 0
                    ? `${transcriptLinesCount} ${transcriptLinesCount === 1 ? "message" : "messages"}`
                    : "No transcript attached"}
                </span>
              </div>
            </div>
            <span className="text-[10px] font-semibold text-indigo-600 flex items-center gap-1 shrink-0">
              <span>View</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </button>

          {onOpenTimeline && (
            <button
              type="button"
              onClick={() => onOpenTimeline(lead)}
              className="bg-white hover:bg-slate-50 rounded-xl border border-slate-200/90 px-3.5 py-2.5 flex items-center justify-between gap-2 transition text-left cursor-pointer shadow-2xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Activity className="w-3.5 h-3.5 text-slate-900 shrink-0" />
                <div className="min-w-0">
                  <span className="font-bold text-slate-900 block">Timeline</span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-indigo-600 flex items-center gap-1 shrink-0">
                <span>Open</span>
                <ExternalLink className="w-3 h-3" />
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsContractModalOpen(true)}
            className="bg-emerald-50/70 hover:bg-emerald-100/70 rounded-xl border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2 transition text-left cursor-pointer shadow-2xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <FileSignature className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-emerald-950 block">Send Contract</span>
                <span className="text-[10px] text-emerald-700 block truncate">
                  Auto-fill PDF &amp; terms
                </span>
              </div>
            </div>
            <span className="text-[10px] font-bold text-emerald-700 flex items-center gap-1 shrink-0">
              <span>Prepare</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsPackagesModalOpen(true)}
            className="bg-indigo-50/70 hover:bg-indigo-100/70 rounded-xl border border-indigo-200 px-3.5 py-2.5 flex items-center justify-between gap-2 transition text-left cursor-pointer shadow-2xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Package className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-indigo-950 block">Send Package</span>
                <span className="text-[10px] text-indigo-700 block truncate">
                  Build / customize bill
                </span>
              </div>
            </div>
            <span className="text-[10px] font-bold text-indigo-700 flex items-center gap-1 shrink-0">
              <span>Open</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsPaymentModalOpen(true)}
            className="bg-amber-50/70 hover:bg-amber-100/70 rounded-xl border border-amber-200 px-3.5 py-2.5 flex items-center justify-between gap-2 transition text-left cursor-pointer shadow-2xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CreditCard className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-amber-950 block">Payment Link</span>
                <span className="text-[10px] text-amber-700 block truncate">
                  Send checkout link
                </span>
              </div>
            </div>
            <span className="text-[10px] font-bold text-amber-700 flex items-center gap-1 shrink-0">
              <span>Send</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </button>
        </div>

        <SendContractModal
          isOpen={isContractModalOpen}
          onClose={() => setIsContractModalOpen(false)}
          mode="general"
          leadContext={buildLeadContextFromLead(lead)}
        />

        <SendPaymentLinkModal
          isOpen={isPaymentModalOpen}
          onClose={() => {
            setIsPaymentModalOpen(false);
            setPaymentPackageHandoff(null);
          }}
          mode="general"
          initialPackage={paymentPackageHandoff}
          leadContext={buildPaymentContextFromLead(lead)}
        />

        <PackagesModal
          isOpen={isPackagesModalOpen}
          onClose={() => setIsPackagesModalOpen(false)}
          mode="general"
          leadContext={buildPaymentContextFromLead(lead)}
          onCreatePaymentLink={(handoff) => {
            setPaymentPackageHandoff(handoff);
            setIsPaymentModalOpen(true);
          }}
        />
      </div>

      {/* Bottom Stage Action Bar (Follow-ups mode only) */}
      {isFollowupsMode && (
        <div className="pt-2.5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/60">
          <span className="text-[11px] text-slate-500 font-semibold mr-1">Move Lead To:</span>

          {!isActiveStage(lead.pipelineStage) && onMoveStage && (
            <button
              type="button"
              disabled={movingStageBusy}
              onClick={async () => {
                if (movingStageBusy) return;
                setMovingStageBusy(true);
                try {
                  await onMoveStage(lead.id, "Hot Assigned");
                } finally {
                  setMovingStageBusy(false);
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-60 disabled:cursor-wait"
            >
              {movingStageBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
              ) : (
                <Flame className="w-3.5 h-3.5 text-amber-600" />
              )}
              <span>{movingStageBusy ? "Moving..." : "Active Follow-up"}</span>
            </button>
          )}

          {!isSnoozedStage(lead.pipelineStage) && onOpenSnooze && (
            <button
              type="button"
              onClick={() => onOpenSnooze(lead)}
              className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Moon className="w-3.5 h-3.5 text-indigo-600" />
              <span>Drafting Snooze</span>
            </button>
          )}

          {!isWonStage(lead.pipelineStage) && onMarkWon && (
            <button
              type="button"
              disabled={markingWonBusy}
              onClick={async () => {
                if (markingWonBusy) return;
                setMarkingWonBusy(true);
                try {
                  await onMarkWon(lead);
                } finally {
                  setMarkingWonBusy(false);
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-60 disabled:cursor-wait"
            >
              {markingWonBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
              ) : (
                <Trophy className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>{markingWonBusy ? "Updating..." : "Closed-Won"}</span>
            </button>
          )}

          {onOpenLeadPoolRelease && (
            <button
              type="button"
              onClick={() => onOpenLeadPoolRelease(lead)}
              className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Snowflake className="w-3.5 h-3.5 text-sky-600" />
              <span>Send to Lead Pool</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
