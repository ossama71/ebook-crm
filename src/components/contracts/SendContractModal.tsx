"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Portal } from "@/components/common/Portal";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import type {
  ContractBrandSetupItem,
  ContractPlaceholderField,
  ContractTemplateItem,
} from "@/types/contracts";
import type { ChatFileAttachment } from "@/types/radar";
import {
  FileSignature,
  X,
  Send,
  Download,
  Eye,
  Loader2,
  Paperclip,
  AlertCircle,
  CheckCircle2,
  Building2,
  UserCheck,
  FileEdit,
} from "lucide-react";

export interface SendContractLeadContext {
  leadId?: string | null;
  visitorId?: string | null;
  clientName?: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
  clientAddress?: string | null;
  bookTitle?: string | null;
  genre?: string | null;
  dealValue?: number | string | null;
  depositAmount?: number | string | null;
  paymentPlan?: string | null;
  brandId?: string | null;
  brandName?: string | null;
}

export interface SendContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Context where the modal was launched */
  mode?: "chat" | "email_attach" | "general";
  initialContractId?: string | null;
  leadContext?: SendContractLeadContext | null;
  /** Callback when mode === "chat" */
  onSentToChat?: (attachment: ChatFileAttachment, companionText?: string) => void;
  /** Callback when mode === "email_attach" */
  onAttachToEmail?: (attachment: {
    name: string;
    size: string;
    type: string;
    fileUrl: string;
    isOfficial: boolean;
  }) => void;
  /** Callback after any email/download/chat dispatch completes */
  onDispatched?: () => void;
}

function formatMoney(v?: number | string | null): string {
  if (v === undefined || v === null || v === "") return "";
  const num = Number(String(v).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(num) || num <= 0) return String(v);
  return `$${num.toLocaleString()}`;
}

export function buildLeadContextFromLead(l: any): SendContractLeadContext {
  if (!l) return {};
  const books = Array.isArray(l.books) ? l.books : [];
  const address = [l.city, l.stateProvince, l.country].filter(Boolean).join(", ");
  const paymentPlan =
    l.paymentType === "plan"
      ? [l.paymentPlanTenure, l.paymentPlanMilestones].filter(Boolean).join(" • ") || "Installment Plan"
      : l.paymentType === "tbd"
      ? "To Be Decided"
      : "Full Payment";
  return {
    leadId: l.id || null,
    visitorId: l.visitorId || null,
    clientName: l.authorName || null,
    clientEmail: l.emailAddress || null,
    clientPhone: l.phoneNumber || null,
    clientAddress: address || null,
    bookTitle: l.bookTitle || books[0]?.title || null,
    genre: l.genre || books[0]?.genre || null,
    dealValue: l.dealValue ?? null,
    depositAmount: l.depositRequirement ?? null,
    paymentPlan,
    brandId: l.brandId || null,
    brandName: l.brandName || null,
  };
}

export function SendContractModal({
  isOpen,
  onClose,
  mode = "general",
  initialContractId,
  leadContext,
  onSentToChat,
  onAttachToEmail,
  onDispatched,
}: SendContractModalProps) {
  const [templates, setTemplates] = useState<ContractTemplateItem[]>([]);
  const [brandSetups, setBrandSetups] = useState<ContractBrandSetupItem[]>([]);
  const [availableLeads, setAvailableLeads] = useState<any[]>([]);
  const [pickedLeadId, setPickedLeadId] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [selectedBrandId, setSelectedBrandId] = useState<string>("");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [customTerms, setCustomTerms] = useState<string>("");
  const [appendAddendum, setAppendAddendum] = useState<boolean>(false);

  const [recipientName, setRecipientName] = useState<string>("");
  const [recipientEmail, setRecipientEmail] = useState<string>("");
  const [chatNote, setChatNote] = useState<string>("");
  const [deliveryMethod, setDeliveryMethod] = useState<"email" | "download">(
    mode === "general" ? "email" : "email"
  );
  const [emailSubject, setEmailSubject] = useState<string>("");
  const [emailBody, setEmailBody] = useState<string>("");

  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Load templates & brand setups on open
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setPreviewPdfUrl(null);
    setPickedLeadId("");
    setIsLoading(true);

    if (!leadContext?.leadId) {
      fetch("/api/leads", { cache: "no-store" })
        .then((r) => safeParseResponseJson(r))
        .then((d) => {
          if (d?.success && Array.isArray(d.leads)) setAvailableLeads(d.leads);
        })
        .catch(() => {});
    }

    fetch("/api/contracts", { cache: "no-store" })
      .then(async (r) => {
        const data = await safeParseResponseJson(r);
        if (!r.ok || !data?.success) {
          throw new Error(await extractApiErrorMessage(r, "Failed to load contracts.", data));
        }
        return data;
      })
      .then((data) => {
        const activeTpls: ContractTemplateItem[] = (data.templates || []).filter(
          (t: ContractTemplateItem) => t.isActive !== false
        );
        const setups: ContractBrandSetupItem[] = data.brandSetups || [];
        setTemplates(activeTpls);
        setBrandSetups(setups);

        const defaultTpl =
          (initialContractId && activeTpls.find((t) => t.id === initialContractId)) ||
          activeTpls[0] ||
          null;
        setSelectedTemplateId(defaultTpl?.id || "");

        const matchedBrand =
          (leadContext?.brandId && setups.find((b) => b.brandId === leadContext.brandId)) ||
          (leadContext?.brandName &&
            setups.find(
              (b) => b.brandName.toLowerCase() === leadContext.brandName!.toLowerCase()
            )) ||
          (defaultTpl?.brandId && setups.find((b) => b.brandId === defaultTpl.brandId)) ||
          setups[0] ||
          null;
        setSelectedBrandId(matchedBrand?.brandId || "");
      })
      .catch((err) => setErrorMsg(getFriendlyErrorMessage(err, "Unable to load contracts.")))
      .finally(() => setIsLoading(false));
  }, [isOpen, initialContractId, leadContext?.brandId, leadContext?.brandName]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId]
  );

  const activeBrandSetup = useMemo(
    () => brandSetups.find((b) => b.brandId === selectedBrandId) || brandSetups[0] || null,
    [brandSetups, selectedBrandId]
  );

  const effectiveLeadContext = useMemo<SendContractLeadContext>(() => {
    if (leadContext?.leadId) return leadContext;
    if (pickedLeadId) {
      const found = availableLeads.find((l) => l.id === pickedLeadId);
      if (found) return buildLeadContextFromLead(found);
    }
    return leadContext || {};
  }, [leadContext, pickedLeadId, availableLeads]);

  // Compute auto-filled values when contract, brand, or lead context changes
  useEffect(() => {
    if (!isOpen || !activeTemplate) return;
    const ctx = effectiveLeadContext;
    const brand = activeBrandSetup;
    const todayStr = new Date().toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });

    const sourceValue = (ph: ContractPlaceholderField): string => {
      switch (ph.source) {
        case "lead_name":
          return ctx.clientName || ph.defaultValue || "";
        case "lead_email":
          return ctx.clientEmail || ph.defaultValue || "";
        case "lead_phone":
          return ctx.clientPhone || ph.defaultValue || "";
        case "lead_address":
          return ctx.clientAddress || ph.defaultValue || "";
        case "book_title":
          return ctx.bookTitle || ph.defaultValue || "";
        case "genre":
          return ctx.genre || ph.defaultValue || "";
        case "deal_value":
          return formatMoney(ctx.dealValue) || ph.defaultValue || "";
        case "deposit":
          return formatMoney(ctx.depositAmount) || ph.defaultValue || "";
        case "payment_plan":
          return ctx.paymentPlan || ph.defaultValue || "";
        case "today_date":
          return todayStr;
        case "brand_name":
          return brand?.brandName || ctx.brandName || ph.defaultValue || "";
        case "brand_legal_entity":
          return brand?.brandLegalEntity || brand?.brandName || ph.defaultValue || "";
        case "brand_address":
          return brand?.brandAddress || ph.defaultValue || "";
        case "rep_pseudonym":
          return brand?.repPseudonym || ph.defaultValue || "";
        case "rep_title":
          return brand?.repTitle || ph.defaultValue || "";
        case "rep_email":
          return brand?.repEmail || ph.defaultValue || "";
        case "rep_phone":
          return brand?.repPhone || ph.defaultValue || "";
        case "rep_signature":
          return brand?.signatureText || brand?.repPseudonym || "";
        case "custom_terms":
          return activeTemplate.defaultTerms || ph.defaultValue || "";
        case "manual":
        default:
          return ph.defaultValue || "";
      }
    };

    const nextValues: Record<string, string> = {};
    for (const ph of activeTemplate.placeholders || []) {
      nextValues[ph.key] = sourceValue(ph);
    }
    setFieldValues(nextValues);
    setCustomTerms(activeTemplate.defaultTerms || "");

    const cName = ctx.clientName || nextValues.client_name || "";
    const cEmail = ctx.clientEmail || nextValues.client_email || "";
    setRecipientName(cName);
    setRecipientEmail(cEmail);
    setChatNote(
      `Please find your ${activeTemplate.title} attached${
        brand?.brandName ? ` from ${brand.brandName}` : ""
      }. Let me know if you'd like any adjustments.`
    );
    setEmailSubject(`${activeTemplate.title}${cName ? ` — ${cName}` : ""} | ${brand?.brandName || ""}`.trim());
    setEmailBody(
      `Hello ${cName || "there"},\n\nPlease find attached your ${
        activeTemplate.title
      } prepared for your review.\n\nLet me know if you have any questions or would like to proceed.\n\nBest regards,\n${
        brand?.repPseudonym || "Representative"
      }\n${brand?.brandName || ""}`
    );
  }, [isOpen, activeTemplate, activeBrandSetup, effectiveLeadContext]);

  if (!isOpen) return null;

  const isSavedLead = Boolean(effectiveLeadContext?.leadId);

  const handleFieldChange = (key: string, val: string) => {
    setFieldValues((prev) => ({ ...prev, [key]: val }));
    if (key === "client_name") setRecipientName(val);
    if (key === "client_email") setRecipientEmail(val);
  };

  const handlePreviewPdf = async () => {
    if (!activeTemplate) return;
    setIsPreviewing(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/contracts/${activeTemplate.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: activeBrandSetup?.brandId,
          brandName: activeBrandSetup?.brandName,
          recipientName: recipientName || fieldValues.client_name || "Client",
          values: fieldValues,
          customTerms,
          appendTermsAddendum: appendAddendum,
          channel: "preview",
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to build preview PDF.", data));
        return;
      }
      setPreviewPdfUrl(data.fileUrl);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to generate PDF preview."));
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTemplate) {
      setErrorMsg("Please select a contract template");
      return;
    }

    // Check required fields configured on template
    for (const ph of activeTemplate.placeholders || []) {
      if (ph.required && ph.source !== "rep_signature") {
        const v = ph.source === "custom_terms" ? customTerms : fieldValues[ph.key];
        if (!String(v || "").trim()) {
          setErrorMsg(`Please fill required field: ${ph.label}`);
          return;
        }
      }
    }

    const effectiveChannel =
      mode === "chat"
        ? "chat"
        : mode === "email_attach"
        ? "email_attach"
        : deliveryMethod;

    if (effectiveChannel === "email" && (!recipientEmail.trim() || !recipientEmail.includes("@"))) {
      setErrorMsg("Please enter a valid client email address");
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch(`/api/contracts/${activeTemplate.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: activeBrandSetup?.brandId,
          brandName: activeBrandSetup?.brandName,
          leadId: effectiveLeadContext?.leadId || null,
          visitorId: effectiveLeadContext?.visitorId || null,
          recipientName: recipientName.trim() || fieldValues.client_name || "Client",
          recipientEmail: recipientEmail.trim() || fieldValues.client_email || undefined,
          values: fieldValues,
          customTerms,
          appendTermsAddendum: appendAddendum,
          channel: effectiveChannel,
          emailSubject,
          emailBody,
        }),
      });

      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to generate and send contract.", data));
        return;
      }

      if (mode === "chat" && onSentToChat) {
        onSentToChat(
          {
            fileName: data.fileName,
            fileSize: data.fileSize,
            fileType: "pdf",
            category: "Contract",
            previewUrl: data.fileUrl,
          },
          chatNote.trim() || undefined
        );
        onDispatched?.();
        onClose();
        return;
      }

      if (mode === "email_attach" && onAttachToEmail) {
        onAttachToEmail({
          name: data.fileName,
          size: data.fileSize,
          type: "application/pdf",
          fileUrl: data.fileUrl,
          isOfficial: true,
        });
        onDispatched?.();
        onClose();
        return;
      }

      if (effectiveChannel === "download") {
        const a = document.createElement("a");
        a.href = data.fileUrl;
        a.download = data.fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setSuccessMsg(`Generated & downloaded ${data.fileName}`);
      } else {
        setSuccessMsg(`Contract emailed to ${recipientEmail.trim()} (${data.fileName})`);
      }

      onDispatched?.();
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to dispatch contract right now."));
    } finally {
      setIsGenerating(false);
    }
  };

  const nonSignatureFields = (activeTemplate?.placeholders || []).filter(
    (p) => p.source !== "rep_signature" && p.fieldType !== "signature" && p.source !== "custom_terms"
  );
  const hasSignatureField = (activeTemplate?.placeholders || []).some(
    (p) => p.source === "rep_signature" || p.fieldType === "signature"
  );

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full flex flex-col max-h-[92vh] overflow-hidden text-left animate-in zoom-in-95">
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                <FileSignature className="w-4 h-4 text-emerald-400" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {mode === "chat"
                    ? "Prepare & Send Contract in Chat"
                    : mode === "email_attach"
                    ? "Prepare & Attach Contract PDF"
                    : "Prepare & Send Client Contract"}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {isSavedLead
                    ? "Auto-filled from saved lead profile — review values & edit terms before sending"
                    : "Manual fill supported — enter client details & review terms before sending"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <form
            onSubmit={handleDispatch}
            className="flex-1 overflow-y-auto p-5 space-y-4 text-xs chat-scrollbar"
          >
            {isLoading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                <span>Loading contracts &amp; brand setups...</span>
              </div>
            ) : templates.length === 0 ? (
              <div className="p-6 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-center space-y-2">
                <AlertCircle className="w-6 h-6 text-amber-600 mx-auto" />
                <p className="font-bold">No contract templates uploaded yet</p>
                <p className="text-[11px] text-amber-800">
                  Go to the <strong>Contracts</strong> tab in the left sidebar to upload your contract PDFs,
                  set per-brand signatures, and map placeholders first.
                </p>
              </div>
            ) : (
              <>
                {errorMsg && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {successMsg && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{successMsg}</span>
                  </div>
                )}

                {/* Step 1: Select Contract & Brand */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Contract Template *</label>
                    <select
                      value={selectedTemplateId}
                      onChange={(e) => {
                        setSelectedTemplateId(e.target.value);
                        setPreviewPdfUrl(null);
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold text-slate-900 cursor-pointer"
                    >
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.contractType})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Sending Brand &amp; Rep Identity *</span>
                    </label>
                    <select
                      value={selectedBrandId}
                      onChange={(e) => {
                        setSelectedBrandId(e.target.value);
                        setPreviewPdfUrl(null);
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold text-slate-900 cursor-pointer"
                    >
                      {brandSetups.map((b) => (
                        <option key={b.brandId} value={b.brandId}>
                          {b.brandName} — {b.repPseudonym || "Set Pseudonym"}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!leadContext?.leadId && availableLeads.length > 0 && (
                    <div className="sm:col-span-2">
                      <label className="block font-bold text-slate-700 mb-1">
                        Auto-fill from Saved Lead (Optional — leave blank to enter manually)
                      </label>
                      <select
                        value={pickedLeadId}
                        onChange={(e) => {
                          const lid = e.target.value;
                          setPickedLeadId(lid);
                          const l = availableLeads.find((x) => x.id === lid);
                          if (l?.brandId) {
                            const hasBrand = brandSetups.find((b) => b.brandId === l.brandId);
                            if (hasBrand) setSelectedBrandId(hasBrand.brandId);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800 cursor-pointer"
                      >
                        <option value="">— Manual Entry (Unsaved Contact) —</option>
                        {availableLeads.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.authorName}
                            {l.emailAddress ? ` (${l.emailAddress})` : ""}
                            {l.brandName ? ` • ${l.brandName}` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Brand Signature Summary Strip */}
                  {activeBrandSetup && (
                    <div className="sm:col-span-2 pt-2 border-t border-slate-200/80 flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2 text-[11px] text-slate-600">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          Signer: <strong className="text-slate-900">{activeBrandSetup.repPseudonym || "Not set"}</strong>
                          {activeBrandSetup.repTitle ? ` (${activeBrandSetup.repTitle})` : ""}
                          {activeBrandSetup.repEmail ? ` • ${activeBrandSetup.repEmail}` : ""}
                        </span>
                      </div>

                      {activeBrandSetup.signatureDataUrl ? (
                        <div className="flex items-center gap-1.5 bg-white px-2 py-1 rounded-lg border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400">Signature:</span>
                          <img
                            src={activeBrandSetup.signatureDataUrl}
                            alt="Rep signature"
                            className="h-6 object-contain"
                          />
                        </div>
                      ) : (
                        <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          {hasSignatureField
                            ? "No drawn signature saved for this brand yet — will use script text fallback"
                            : "Signature image optional (configure in Contracts → Brand Setup)"}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Step 2: Contract Placeholders (Auto-filled from Lead OR Manual entry) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-slate-800">
                      Contract Fields &amp; Placeholders ({nonSignatureFields.length})
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {isSavedLead
                        ? "Pre-filled from saved lead — you can adjust any field for this contract"
                        : "Fill client details manually before generating the PDF"}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Ensure Recipient Name & Email are always accessible even if template didn't define separate inputs */}
                    {!nonSignatureFields.some((f) => f.key === "client_name") && (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Client Name *</label>
                        <input
                          type="text"
                          required
                          value={recipientName}
                          onChange={(e) => setRecipientName(e.target.value)}
                          placeholder="Full name of client..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none text-slate-900 font-semibold"
                        />
                      </div>
                    )}

                    {(mode === "general" || !nonSignatureFields.some((f) => f.key === "client_email")) && (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Client Email {mode === "general" && deliveryMethod === "email" ? "*" : ""}
                        </label>
                        <input
                          type="email"
                          value={recipientEmail}
                          onChange={(e) => setRecipientEmail(e.target.value)}
                          placeholder="client@example.com"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none text-slate-900"
                        />
                      </div>
                    )}

                    {nonSignatureFields.map((ph) => (
                      <div
                        key={ph.id}
                        className={ph.fieldType === "textarea" ? "sm:col-span-2" : ""}
                      >
                        <label className="block font-bold text-slate-700 mb-1">
                          {ph.label}
                          {ph.required ? " *" : ""}
                        </label>
                        {ph.fieldType === "textarea" ? (
                          <textarea
                            rows={2}
                            value={fieldValues[ph.key] ?? ""}
                            onChange={(e) => handleFieldChange(ph.key, e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none text-slate-900"
                          />
                        ) : (
                          <input
                            type="text"
                            required={Boolean(ph.required)}
                            value={fieldValues[ph.key] ?? ""}
                            onChange={(e) => handleFieldChange(ph.key, e.target.value)}
                            placeholder={`Enter ${ph.label.toLowerCase()}...`}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none text-slate-900 font-medium"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Step 3: Edit Terms / Deal-Specific Modifications Before Sending */}
                <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="font-bold text-indigo-950 flex items-center gap-1.5">
                      <FileEdit className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Terms &amp; Client-Specific Changes Before Sending (Optional)</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={appendAddendum}
                        onChange={(e) => setAppendAddendum(e.target.checked)}
                      />
                      <span>Always attach signed Terms Schedule page</span>
                    </label>
                  </div>
                  <textarea
                    rows={3}
                    value={customTerms}
                    onChange={(e) => setCustomTerms(e.target.value)}
                    placeholder="Adjust payment milestones, deliverables, turnaround guarantees, or special clauses for this client only (does not alter master template)..."
                    className="w-full px-3 py-2 rounded-lg border border-indigo-200 bg-white text-xs text-slate-900 leading-relaxed focus:outline-none focus:border-indigo-400"
                  />
                </div>

                {/* Channel-specific Send Options */}
                {mode === "chat" && (
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                    <label className="block font-bold text-slate-700">
                      Chat Message With Contract
                    </label>
                    <input
                      type="text"
                      value={chatNote}
                      onChange={(e) => setChatNote(e.target.value)}
                      placeholder="Short note to accompany the PDF in chat..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                    />
                  </div>
                )}

                {mode === "general" && (
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-slate-800">Delivery Method</span>
                      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setDeliveryMethod("email")}
                          className={`px-3 py-1 rounded-md cursor-pointer transition ${
                            deliveryMethod === "email"
                              ? "bg-slate-900 text-white"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Email to Client
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeliveryMethod("download")}
                          className={`px-3 py-1 rounded-md cursor-pointer transition ${
                            deliveryMethod === "download"
                              ? "bg-slate-900 text-white"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Download PDF Only
                        </button>
                      </div>
                    </div>

                    {deliveryMethod === "email" && (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={emailSubject}
                          onChange={(e) => setEmailSubject(e.target.value)}
                          placeholder="Email Subject..."
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-900"
                        />
                        <textarea
                          rows={3}
                          value={emailBody}
                          onChange={(e) => setEmailBody(e.target.value)}
                          placeholder="Email cover note..."
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Generated PDF Preview */}
                {previewPdfUrl && (
                  <div className="rounded-xl border border-slate-300 overflow-hidden bg-slate-100">
                    <div className="px-3 py-1.5 bg-slate-800 text-white text-[11px] font-bold flex items-center justify-between">
                      <span>Generated Contract PDF Preview</span>
                      <a
                        href={previewPdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-emerald-300 hover:text-emerald-200"
                      >
                        Open in New Tab
                      </a>
                    </div>
                    <iframe
                      src={previewPdfUrl}
                      title="Filled Contract PDF Preview"
                      className="w-full h-80 bg-white"
                    />
                  </div>
                )}
              </>
            )}

            {/* Footer */}
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                disabled={!activeTemplate || isPreviewing}
                onClick={handlePreviewPdf}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                {isPreviewing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Eye className="w-3.5 h-3.5 text-indigo-600" />
                )}
                <span>Preview Filled PDF</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!activeTemplate || isGenerating}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  {isGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : mode === "email_attach" ? (
                    <Paperclip className="w-3.5 h-3.5 text-emerald-400" />
                  ) : mode === "general" && deliveryMethod === "download" ? (
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Send className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>
                    {isGenerating
                      ? "Generating PDF..."
                      : mode === "chat"
                      ? "Send Contract in Chat"
                      : mode === "email_attach"
                      ? "Attach Filled Contract PDF"
                      : deliveryMethod === "download"
                      ? "Generate & Download PDF"
                      : "Generate & Email Contract"}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </Portal>
  );
}
