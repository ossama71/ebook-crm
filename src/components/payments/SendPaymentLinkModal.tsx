"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Portal } from "@/components/common/Portal";
import { useAuth } from "@/context/AuthContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  sumPackageItems,
  type PackageLineItem,
  type SalesPackageItem,
} from "@/types/packages";
import type { PackagePaymentHandoff } from "@/components/packages/PackagesModal";
import {
  CreditCard,
  X,
  Send,
  Copy,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Building2,
  DollarSign,
  Package,
  Plus,
  Trash2,
} from "lucide-react";

export interface SendPaymentLeadContext {
  leadId?: string | null;
  visitorId?: string | null;
  clientName?: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
  bookTitle?: string | null;
  dealValue?: number | string | null;
  depositAmount?: number | string | null;
  brandId?: string | null;
  brandName?: string | null;
}

export function buildPaymentContextFromLead(l: any): SendPaymentLeadContext {
  if (!l) return {};
  const books = Array.isArray(l.books) ? l.books : [];
  return {
    leadId: l.id || null,
    visitorId: l.visitorId || null,
    clientName: l.authorName || null,
    clientEmail: l.emailAddress || null,
    clientPhone: l.phoneNumber || null,
    bookTitle: l.bookTitle || books[0]?.title || null,
    dealValue: l.dealValue ?? null,
    depositAmount: l.depositRequirement ?? null,
    brandId: l.brandId || null,
    brandName: l.brandName || null,
  };
}

interface SendPaymentLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: "chat" | "email_insert" | "general";
  leadContext?: SendPaymentLeadContext | null;
  initialPackage?: PackagePaymentHandoff | null;
  onSentToChat?: (messageText: string, paymentLink: any) => void;
  onInsertToEmail?: (htmlBlock: string, plainText: string, paymentLink: any) => void;
  onCreated?: (paymentLink: any) => void;
}

export function SendPaymentLinkModal({
  isOpen,
  onClose,
  mode = "general",
  leadContext,
  initialPackage,
  onSentToChat,
  onInsertToEmail,
  onCreated,
}: SendPaymentLinkModalProps) {
  const { brands, currentUser, getPersonaForBrand } = useAuth();
  const [availableLeads, setAvailableLeads] = useState<any[]>([]);
  const [pickedLeadId, setPickedLeadId] = useState<string>("");
  const [savedPackages, setSavedPackages] = useState<SalesPackageItem[]>([]);
  const [selectedPackageId, setSelectedPackageId] = useState<string>("");
  const [selectedPackageName, setSelectedPackageName] = useState<string>("");
  const [lineItems, setLineItems] = useState<PackageLineItem[]>([]);

  const [brandId, setBrandId] = useState<string>("");
  const [clientName, setClientName] = useState<string>("");
  const [clientEmail, setClientEmail] = useState<string>("");
  const [clientPhone, setClientPhone] = useState<string>("");
  const [paymentType, setPaymentType] = useState<"deposit" | "full" | "milestone" | "custom">(
    "deposit"
  );
  const [amount, setAmount] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [deliveryMethod, setDeliveryMethod] = useState<"email" | "manual">("email");
  const [emailSubject, setEmailSubject] = useState<string>("");
  const [emailBody, setEmailBody] = useState<string>("");
  const [chatMessage, setChatMessage] = useState<string>("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setCreatedUrl(null);
    setPickedLeadId("");

    if (!leadContext?.leadId) {
      fetch("/api/leads", { cache: "no-store" })
        .then((r) => safeParseResponseJson(r))
        .then((d) => {
          if (d?.success && Array.isArray(d.leads)) setAvailableLeads(d.leads);
        })
        .catch(() => {});
    }

    fetch("/api/packages", { cache: "no-store" })
      .then((r) => safeParseResponseJson(r))
      .then((d) => {
        if (d?.success && Array.isArray(d.packages)) setSavedPackages(d.packages);
      })
      .catch(() => {});
  }, [isOpen, leadContext?.leadId]);

  const effectiveCtx = useMemo<SendPaymentLeadContext>(() => {
    if (leadContext?.leadId) return leadContext;
    if (pickedLeadId) {
      const found = availableLeads.find((l) => l.id === pickedLeadId);
      if (found) return buildPaymentContextFromLead(found);
    }
    return leadContext || {};
  }, [leadContext, pickedLeadId, availableLeads]);

  useEffect(() => {
    if (!isOpen) return;
    const matchedBrand =
      (effectiveCtx.brandId && brands.find((b) => b.id === effectiveCtx.brandId)) ||
      (effectiveCtx.brandName &&
        brands.find(
          (b) => b.name.toLowerCase() === effectiveCtx.brandName!.toLowerCase()
        )) ||
      brands[0] ||
      null;
    const bId = matchedBrand?.id || "";
    const bName = matchedBrand?.name || effectiveCtx.brandName || "Publishing Desk";
    setBrandId(bId);
    setClientName(effectiveCtx.clientName || "");
    setClientEmail(effectiveCtx.clientEmail || "");
    setClientPhone(effectiveCtx.clientPhone || "");

    const dep = Number(effectiveCtx.depositAmount) || 0;
    const deal = Number(effectiveCtx.dealValue) || 0;

    if (initialPackage && initialPackage.items.length > 0) {
      const copied = initialPackage.items.map((it) => ({ ...it }));
      const total = sumPackageItems(copied);
      setLineItems(copied);
      setSelectedPackageId(initialPackage.packageId || "");
      setSelectedPackageName(initialPackage.packageName);
      setPaymentType("full");
      setAmount(total > 0 ? String(total) : "");
      setTitle(initialPackage.packageName);
      setNotes(initialPackage.notes || "");
      setDeliveryMethod(effectiveCtx.clientEmail ? "email" : "manual");
      setEmailSubject(`Payment Link: ${initialPackage.packageName} ($${total.toLocaleString()}) | ${bName}`);
      setEmailBody(
        `Hello ${
          effectiveCtx.clientName || "there"
        },\n\nPlease use the secure payment link below for ${initialPackage.packageName}.\n\nLet me know if you need any assistance.`
      );
      setChatMessage(`Here is your itemized payment link for ${initialPackage.packageName}:`);
    } else {
      const initialType: "deposit" | "full" = dep > 0 ? "deposit" : "full";
      const initialAmount = dep > 0 ? dep : deal > 0 ? deal : 0;

      setLineItems([]);
      setSelectedPackageId("");
      setSelectedPackageName("");
      setPaymentType(initialType);
      setAmount(initialAmount > 0 ? String(initialAmount) : "");
      const itemDesc = effectiveCtx.bookTitle ? ` — ${effectiveCtx.bookTitle}` : "";
      const defaultTitle =
        initialType === "deposit" ? `Initiation Deposit${itemDesc}` : `Publishing Scope${itemDesc}`;
      setTitle(defaultTitle);
      setNotes("");
      setDeliveryMethod(effectiveCtx.clientEmail ? "email" : "manual");
      setEmailSubject(`Payment Link: ${defaultTitle} | ${bName}`);
      setEmailBody(
        `Hello ${
          effectiveCtx.clientName || "there"
        },\n\nPlease use the secure payment link below to complete your ${defaultTitle.toLowerCase()}.\n\nLet me know if you need any assistance.`
      );
      setChatMessage(`Here is your payment link for ${defaultTitle}:`);
    }
  }, [isOpen, effectiveCtx, brands, initialPackage]);

  if (!isOpen) return null;

  const activeBrand = brands.find((b) => b.id === brandId) || brands[0] || null;
  const activePersona = activeBrand ? getPersonaForBrand(activeBrand.id) : null;
  const repPseudonym =
    activePersona?.pseudonymName ||
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : currentUser?.realFullName) ||
    "Representative";

  const handleSelectAmountPreset = (kind: "deposit" | "full" | "milestone" | "custom") => {
    setPaymentType(kind);
    const dep = Number(effectiveCtx.depositAmount) || 0;
    const deal = Number(effectiveCtx.dealValue) || 0;
    const bookSuffix = effectiveCtx.bookTitle ? ` — ${effectiveCtx.bookTitle}` : "";
    if (kind === "deposit") {
      if (dep > 0) setAmount(String(dep));
      setTitle(`Initiation Deposit${bookSuffix}`);
    } else if (kind === "full") {
      if (deal > 0) setAmount(String(deal));
      setTitle(`Full Publishing Scope${bookSuffix}`);
    } else if (kind === "milestone") {
      if (dep > 0) setAmount(String(dep));
      setTitle(`Milestone Payment${bookSuffix}`);
    }
  };

  const handleImportPackage = (pkgId: string) => {
    setSelectedPackageId(pkgId);
    if (!pkgId) {
      setSelectedPackageName("");
      return;
    }
    const pkg = savedPackages.find((p) => p.id === pkgId);
    if (!pkg) return;
    const copied = pkg.items.map((it) => ({ ...it }));
    const total = sumPackageItems(copied);
    setLineItems(copied);
    setSelectedPackageName(pkg.name);
    setTitle(pkg.name);
    setPaymentType("full");
    setAmount(String(total));
    if (pkg.notes) setNotes(pkg.notes);
    setChatMessage(`Here is your itemized payment link for ${pkg.name}:`);
    setEmailSubject(`Payment Link: ${pkg.name} ($${total.toLocaleString()}) | ${activeBrand?.name || ""}`);
  };

  const syncLineItemsTotal = (next: PackageLineItem[]) => {
    setLineItems(next);
    if (next.length > 0) {
      setAmount(String(sumPackageItems(next)));
    }
  };

  const handleAddLineItem = () => {
    syncLineItemsTotal([
      ...lineItems,
      {
        id: `pli_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        service: "",
        description: "",
        price: 0,
      },
    ]);
  };

  const cleanLineItems = lineItems.filter((li) => li.service.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = cleanLineItems.length > 0 ? sumPackageItems(cleanLineItems) : Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setErrorMsg("Please enter a valid payment amount greater than 0");
      return;
    }
    if (!clientName.trim()) {
      setErrorMsg("Please enter the client name");
      return;
    }

    const effectiveChannel =
      mode === "chat"
        ? "chat"
        : mode === "email_insert"
        ? "email_insert"
        : deliveryMethod;

    if (effectiveChannel === "email" && (!clientEmail.trim() || !clientEmail.includes("@"))) {
      setErrorMsg("Please enter a valid client email address");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: activeBrand?.id || brandId || null,
          brandName: activeBrand?.name || effectiveCtx.brandName || "Publishing Desk",
          leadId: effectiveCtx.leadId || null,
          visitorId: effectiveCtx.visitorId || null,
          clientName: clientName.trim(),
          clientEmail: clientEmail.trim() || null,
          clientPhone: clientPhone.trim() || null,
          title: title.trim() || "Publishing Payment",
          paymentType,
          amount: numAmt,
          lineItems: cleanLineItems,
          packageId: selectedPackageId || null,
          packageName: selectedPackageName || null,
          notes: notes.trim() || null,
          channel: effectiveChannel,
          emailSubject,
          emailBody,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success || !data?.paymentLink) {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to generate payment link.", data));
        return;
      }

      const pl = data.paymentLink;
      onCreated?.(pl);

      if (mode === "chat" && onSentToChat) {
        const itemsText =
          cleanLineItems.length > 0
            ? "\n" +
              cleanLineItems
                .map((li) => `• ${li.service}: $${Number(li.price).toLocaleString()}`)
                .join("\n")
            : "";
        const msg = `${
          chatMessage.trim() || `Here is your payment link for ${pl.title}:`
        }\n💳 ${pl.title}${itemsText}\nTotal: $${Number(pl.amount).toLocaleString()} USD (${pl.referenceCode})\n${pl.paymentUrl}`;
        onSentToChat(msg, pl);
        onClose();
        return;
      }

      if (mode === "email_insert" && onInsertToEmail) {
        const itemsHtml =
          cleanLineItems.length > 0
            ? `<table style="width:100%;border-collapse:collapse;margin:8px 0;background:#ffffff;border:1px solid #e2e8f0;font-size:12px;">
                <tbody>
                  ${cleanLineItems
                    .map(
                      (li) =>
                        `<tr><td style="padding:5px 8px;border-bottom:1px solid #f1f5f9;color:#0f172a;font-weight:600;">${li.service}</td><td style="padding:5px 8px;border-bottom:1px solid #f1f5f9;text-align:right;font-weight:700;color:#0f172a;">$${Number(
                          li.price
                        ).toLocaleString()}</td></tr>`
                    )
                    .join("")}
                </tbody>
              </table>`
            : "";
        const htmlBlock = `<div style="margin:14px 0;padding:14px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;">
          <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">${pl.brandName} &bull; ${pl.referenceCode}</div>
          <div style="font-size:15px;font-weight:800;color:#0f172a;margin:4px 0;">${pl.title}</div>
          ${itemsHtml}
          <div style="font-size:18px;font-weight:800;color:#047857;margin-bottom:10px;">Total: $${Number(pl.amount).toLocaleString()} ${pl.currency}</div>
          <a href="${pl.paymentUrl}" style="display:inline-block;padding:9px 18px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:12px;">Complete Payment</a>
        </div>`;
        const plain = `${pl.title} ($${Number(pl.amount).toLocaleString()}): ${pl.paymentUrl}`;
        onInsertToEmail(htmlBlock, plain, pl);
        onClose();
        return;
      }

      if (effectiveChannel === "manual") {
        setCreatedUrl(pl.paymentUrl);
        try {
          await navigator.clipboard.writeText(pl.paymentUrl);
          setSuccessMsg(`Payment link generated & copied: ${pl.paymentUrl}`);
        } catch {
          setSuccessMsg(`Payment link generated: ${pl.paymentUrl}`);
        }
      } else {
        setSuccessMsg(`Payment link (${pl.referenceCode}) emailed to ${clientEmail.trim()}`);
        setTimeout(() => onClose(), 1000);
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to create payment link right now."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full flex flex-col max-h-[92vh] overflow-hidden text-left animate-in zoom-in-95">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                <CreditCard className="w-4 h-4 text-emerald-400" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {mode === "chat"
                    ? "Send Payment Link in Chat"
                    : mode === "email_insert"
                    ? "Insert Payment Link into Email"
                    : "Create & Send Payment Link"}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Preview mode (merchant pending) — logs tracking link &amp; interaction automatically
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

          <form
            onSubmit={handleSubmit}
            className="flex-1 overflow-y-auto p-5 space-y-3.5 text-xs chat-scrollbar"
          >
            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{successMsg}</span>
                </div>
                {createdUrl && (
                  <a
                    href={createdUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline font-bold shrink-0"
                  >
                    Open
                  </a>
                )}
              </div>
            )}

            {!leadContext?.leadId && availableLeads.length > 0 && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Auto-fill from Saved Lead (Optional)
                </label>
                <select
                  value={pickedLeadId}
                  onChange={(e) => setPickedLeadId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="">— Manual Entry (Unsaved Contact) —</option>
                  {availableLeads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.authorName}
                      {l.depositRequirement ? ` (Dep: $${l.depositRequirement})` : ""}
                      {l.brandName ? ` • ${l.brandName}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Brand + Pseudonym */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Sending Brand *</span>
                </label>
                <select
                  value={brandId}
                  onChange={(e) => setBrandId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white font-semibold text-slate-900 cursor-pointer"
                >
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col justify-end pb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Merchant &amp; Rep
                </span>
                <div className="font-bold text-slate-800 truncate">
                  {repPseudonym} &bull; <span className="text-amber-700">Pending Merchant Setup</span>
                </div>
              </div>
            </div>

            {/* Client Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Client Name *</label>
                <input
                  type="text"
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Client full name..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white font-semibold text-slate-900"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Client Email {mode === "general" && deliveryMethod === "email" ? "*" : ""}
                </label>
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="client@example.com"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                />
              </div>
            </div>

            {/* Import Package & Itemized Service Bill */}
            <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="font-bold text-indigo-950 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Itemized Service Bill (Optional — or Import Package)</span>
                </label>
                <button
                  type="button"
                  onClick={handleAddLineItem}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-indigo-200 text-indigo-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Service Line</span>
                </button>
              </div>

              {savedPackages.length > 0 && (
                <select
                  value={selectedPackageId}
                  onChange={(e) => handleImportPackage(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="">— Import from Saved Packages Library —</option>
                  {savedPackages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — ${Number(p.totalAmount).toLocaleString()} ({p.items.length} services)
                    </option>
                  ))}
                </select>
              )}

              {lineItems.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {lineItems.map((li) => (
                    <div key={li.id} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        value={li.service}
                        onChange={(e) =>
                          syncLineItemsTotal(
                            lineItems.map((x) =>
                              x.id === li.id ? { ...x, service: e.target.value } : x
                            )
                          )
                        }
                        placeholder="Service (e.g. Publishing)"
                        className="col-span-7 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={li.price}
                        onChange={(e) =>
                          syncLineItemsTotal(
                            lineItems.map((x) =>
                              x.id === li.id
                                ? { ...x, price: Number(e.target.value) || 0 }
                                : x
                            )
                          )
                        }
                        placeholder="Price"
                        className="col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-right"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          syncLineItemsTotal(lineItems.filter((x) => x.id !== li.id))
                        }
                        className="col-span-1 p-1 text-slate-400 hover:text-rose-600 flex justify-center cursor-pointer"
                        title="Remove service"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Payment Type + Amount */}
            <div className="space-y-2 p-3 rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="font-bold text-slate-700">Payment Type &amp; Amount *</label>
                <div className="flex items-center gap-1">
                  {(["deposit", "full", "milestone", "custom"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleSelectAmountPreset(k)}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold capitalize cursor-pointer ${
                        paymentType === k
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Description / Line Item *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. 50% Initiation Deposit — The Midnight Horizon"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Amount (USD) *
                  </label>
                  <div className="relative">
                    <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="500"
                      className="w-full pl-7 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white font-bold text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Notes / Invoice Instructions (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional milestone breakdown or reference note..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                />
              </div>
            </div>

            {mode === "chat" && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">Chat Message</label>
                <input
                  type="text"
                  value={chatMessage}
                  onChange={(e) => setChatMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                />
              </div>
            )}

            {mode === "general" && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">Delivery Option</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setDeliveryMethod("email")}
                      className={`px-3 py-1 rounded-md cursor-pointer ${
                        deliveryMethod === "email"
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Email Link
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryMethod("manual")}
                      className={`px-3 py-1 rounded-md cursor-pointer ${
                        deliveryMethod === "manual"
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Generate &amp; Copy
                    </button>
                  </div>
                </div>

                {deliveryMethod === "email" && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder="Email subject..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-900"
                    />
                    <textarea
                      rows={2}
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      placeholder="Cover note..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs cursor-pointer"
              >
                {createdUrl ? "Done" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : mode === "general" && deliveryMethod === "manual" ? (
                  <Copy className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Send className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>
                  {isSubmitting
                    ? "Generating..."
                    : mode === "chat"
                    ? "Send Link in Chat"
                    : mode === "email_insert"
                    ? "Insert Payment Link"
                    : deliveryMethod === "manual"
                    ? "Generate & Copy Link"
                    : "Email Payment Link"}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </Portal>
  );
}
