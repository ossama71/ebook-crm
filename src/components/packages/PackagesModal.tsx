"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Portal } from "@/components/common/Portal";
import { useAuth } from "@/context/AuthContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  formatPackageChatMessage,
  formatPackageEmailHtml,
  sumPackageItems,
  type PackageLineItem,
  type SalesPackageItem,
} from "@/types/packages";
import type { ChatFileAttachment } from "@/types/radar";
import { buildPackageCardAttachment } from "@/lib/chatCards";
import {
  Package,
  X,
  Plus,
  Trash2,
  Save,
  Send,
  CreditCard,
  Search,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Copy,
  Sparkles,
  BookmarkPlus,
} from "lucide-react";

export interface PackagesLeadContext {
  leadId?: string | null;
  visitorId?: string | null;
  clientName?: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
  bookTitle?: string | null;
  brandId?: string | null;
  brandName?: string | null;
}

export interface PackagePaymentHandoff {
  packageId?: string | null;
  packageName: string;
  items: PackageLineItem[];
  notes?: string;
}

interface PackagesModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: "chat" | "email_insert" | "general";
  leadContext?: PackagesLeadContext | null;
  onSentToChat?: (
    messageText: string,
    pkgSummary: PackagePaymentHandoff,
    richAttachment?: ChatFileAttachment
  ) => void;
  onInsertToEmail?: (htmlBlock: string, pkgSummary: PackagePaymentHandoff) => void;
  onCreatePaymentLink?: (handoff: PackagePaymentHandoff) => void;
}

const PACKAGE_CATEGORIES = [
  "Bundle",
  "Ghostwriting",
  "Publishing",
  "Editing",
  "Marketing",
  "Audiobook",
  "Custom",
];

const QUICK_SERVICES = [
  { service: "Publishing", price: 500 },
  { service: "Ghostwriting", price: 300 },
  { service: "Developmental Editing", price: 400 },
  { service: "Cover Design & Formatting", price: 250 },
  { service: "Book Marketing Launch", price: 600 },
];

function newItem(service = "", price = 0): PackageLineItem {
  return {
    id: `li_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    service,
    description: "",
    price,
  };
}

export function PackagesModal({
  isOpen,
  onClose,
  mode = "general",
  leadContext,
  onSentToChat,
  onInsertToEmail,
  onCreatePaymentLink,
}: PackagesModalProps) {
  const { brands, currentUser, getPersonaForBrand } = useAuth();
  const [packages, setPackages] = useState<SalesPackageItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Builder / working copy state (either loaded from saved package or written on the moment)
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [pkgName, setPkgName] = useState("Custom Publishing Package");
  const [pkgCategory, setPkgCategory] = useState("Bundle");
  const [brandId, setBrandId] = useState<string>("");
  const [items, setItems] = useState<PackageLineItem[]>([
    newItem("Publishing", 500),
    newItem("Ghostwriting", 300),
  ]);
  const [notes, setNotes] = useState("");

  // Email / General send options
  const [generalAction, setGeneralAction] = useState<"email" | "copy">("email");
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");

  const [isSavingLib, setIsSavingLib] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [deletingPackageId, setDeletingPackageId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const showNotice = (type: "ok" | "err", text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice((c) => (c?.text === text ? null : c)), 3500);
  };

  const loadPackages = async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/packages", { cache: "no-store" });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNotice("err", await extractApiErrorMessage(res, "Failed to load packages library.", data));
        return;
      }
      if (Array.isArray(data.packages)) {
        setPackages(data.packages);
      }
    } catch (err) {
      showNotice("err", getFriendlyErrorMessage(err, "Unable to load packages library."));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    loadPackages();

    const matchedBrand =
      (leadContext?.brandId && brands.find((b) => b.id === leadContext.brandId)) ||
      (leadContext?.brandName &&
        brands.find(
          (b) => b.name.toLowerCase() === leadContext.brandName!.toLowerCase()
        )) ||
      brands[0] ||
      null;
    setBrandId(matchedBrand?.id || "");
    setClientName(leadContext?.clientName || "");
    setClientEmail(leadContext?.clientEmail || "");
    setGeneralAction(leadContext?.clientEmail ? "email" : "copy");
    setEmailSubject("");
    setEmailBody("");
  }, [isOpen, leadContext, brands]);

  const activeBrand = brands.find((b) => b.id === brandId) || brands[0] || null;
  const activePersona = activeBrand ? getPersonaForBrand(activeBrand.id) : null;
  const repPseudonym =
    activePersona?.pseudonymName ||
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : currentUser?.realFullName) ||
    "Representative";

  const totalAmount = useMemo(() => sumPackageItems(items), [items]);
  const validItems = useMemo(
    () => items.filter((i) => i.service.trim()),
    [items]
  );

  if (!isOpen) return null;

  const handleSelectSavedPackage = (pkg: SalesPackageItem) => {
    setSelectedPackageId(pkg.id);
    setPkgName(pkg.name);
    setPkgCategory(pkg.category || "Bundle");
    if (pkg.brandId && brands.some((b) => b.id === pkg.brandId)) {
      setBrandId(pkg.brandId);
    }
    setItems(
      pkg.items.length > 0
        ? pkg.items.map((it) => ({ ...it }))
        : [newItem("Service", Number(pkg.totalAmount) || 0)]
    );
    setNotes(pkg.notes || "");
    setNotice(null);
  };

  const handleStartCustomPackage = () => {
    setSelectedPackageId(null);
    setPkgName(
      leadContext?.bookTitle
        ? `Custom Package — ${leadContext.bookTitle}`
        : "Custom Service Package"
    );
    setPkgCategory("Custom");
    setItems([newItem("", 0)]);
    setNotes("");
    setNotice(null);
  };

  const handleAddRow = (preset?: { service: string; price: number }) => {
    setItems((prev) => [...prev, newItem(preset?.service || "", preset?.price || 0)]);
  };

  const handleUpdateRow = (id: string, patch: Partial<PackageLineItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleRemoveRow = (id: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
  };

  const handleSaveAsNewPackage = async () => {
    if (!pkgName.trim() || validItems.length === 0) {
      showNotice("err", "Package name and at least one service are required to save");
      return;
    }
    setIsSavingLib(true);
    try {
      const res = await fetch("/api/packages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: pkgName.trim(),
          category: pkgCategory,
          brandId: brandId || null,
          items: validItems,
          notes: notes.trim() || null,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNotice("err", await extractApiErrorMessage(res, "Failed to save package.", data));
        return;
      }
      setPackages((prev) => [data.package, ...prev]);
      setSelectedPackageId(data.package.id);
      showNotice("ok", `Saved "${data.package.name}" to Packages library`);
    } catch (err) {
      showNotice("err", getFriendlyErrorMessage(err, "Unable to save package."));
    } finally {
      setIsSavingLib(false);
    }
  };

  const handleUpdateSavedPackage = async () => {
    if (!selectedPackageId) return;
    if (!pkgName.trim() || validItems.length === 0) {
      showNotice("err", "Package name and at least one service are required");
      return;
    }
    setIsSavingLib(true);
    try {
      const res = await fetch(`/api/packages/${selectedPackageId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: pkgName.trim(),
          category: pkgCategory,
          brandId: brandId || null,
          items: validItems,
          notes: notes.trim() || null,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNotice("err", await extractApiErrorMessage(res, "Failed to update package.", data));
        return;
      }
      setPackages((prev) =>
        prev.map((p) => (p.id === selectedPackageId ? data.package : p))
      );
      showNotice("ok", `Updated "${data.package.name}" in library`);
    } catch (err) {
      showNotice("err", getFriendlyErrorMessage(err, "Unable to update package."));
    } finally {
      setIsSavingLib(false);
    }
  };

  const handleDeletePackage = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (deletingPackageId) return;
    setDeletingPackageId(id);
    try {
      const res = await fetch(`/api/packages/${id}`, { method: "DELETE" });
      if (res.ok) {
        setPackages((prev) => prev.filter((p) => p.id !== id));
        if (selectedPackageId === id) {
          setSelectedPackageId(null);
        }
        showNotice("ok", "Package deleted from library");
      } else {
        showNotice("err", await extractApiErrorMessage(res, "Failed to delete package."));
      }
    } catch (err) {
      showNotice("err", getFriendlyErrorMessage(err, "Unable to delete package."));
    } finally {
      setDeletingPackageId(null);
    }
  };

  const handleSendPackage = async () => {
    if (validItems.length === 0) {
      showNotice("err", "Add at least one service with a name before sending");
      return;
    }

    const handoff: PackagePaymentHandoff = {
      packageId: selectedPackageId,
      packageName: pkgName.trim() || "Custom Service Package",
      items: validItems,
      notes: notes.trim() || undefined,
    };

    if (mode === "chat" && onSentToChat) {
      const text = formatPackageChatMessage({
        packageName: handoff.packageName,
        items: validItems,
        totalAmount,
        notes: handoff.notes,
        brandName: activeBrand?.name,
      });
      // Fire interaction log if lead/visitor linked
      fetch("/api/packages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageName: handoff.packageName,
          items: validItems,
          notes: handoff.notes,
          brandId: activeBrand?.id || null,
          brandName: activeBrand?.name || null,
          leadId: leadContext?.leadId || null,
          visitorId: leadContext?.visitorId || null,
          clientName: clientName || leadContext?.clientName || "Visitor",
          channel: "chat",
        }),
      }).catch(() => {});

      const richAttachment = buildPackageCardAttachment({
        packageName: handoff.packageName,
        brandName: activeBrand?.name || undefined,
        category: pkgCategory || undefined,
        items: validItems,
        totalAmount,
        notes: handoff.notes,
      });

      onSentToChat(text, handoff, richAttachment);
      onClose();
      return;
    }

    if (mode === "email_insert" && onInsertToEmail) {
      const htmlBlock = formatPackageEmailHtml({
        packageName: handoff.packageName,
        items: validItems,
        totalAmount,
        notes: handoff.notes,
        brandName: activeBrand?.name,
        repPseudonym,
      });
      onInsertToEmail(htmlBlock, handoff);
      onClose();
      return;
    }

    // General mode: either Email directly or Copy breakdown
    if (generalAction === "copy") {
      const text = formatPackageChatMessage({
        packageName: handoff.packageName,
        items: validItems,
        totalAmount,
        notes: handoff.notes,
        brandName: activeBrand?.name,
      });
      try {
        await navigator.clipboard.writeText(text);
        showNotice("ok", "Copied package bill breakdown to clipboard");
      } catch {}
      return;
    }

    if (!clientEmail.trim() || !clientEmail.includes("@")) {
      showNotice("err", "Please enter a valid client email address");
      return;
    }

    setIsSending(true);
    try {
      const res = await fetch("/api/packages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageName: handoff.packageName,
          items: validItems,
          notes: handoff.notes,
          brandId: activeBrand?.id || null,
          brandName: activeBrand?.name || null,
          leadId: leadContext?.leadId || null,
          visitorId: leadContext?.visitorId || null,
          clientName: clientName.trim() || "Client",
          clientEmail: clientEmail.trim(),
          channel: "email",
          emailSubject:
            emailSubject.trim() ||
            `Service Package: ${handoff.packageName} ($${totalAmount.toLocaleString()}) — ${
              activeBrand?.name || ""
            }`,
          emailBody: emailBody.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice("err", data.error || "Failed to send package email");
        return;
      }
      showNotice("ok", `Package emailed to ${clientEmail.trim()}`);
      setTimeout(() => onClose(), 900);
    } catch {
      showNotice("err", "Network error sending package");
    } finally {
      setIsSending(false);
    }
  };

  const handleTurnIntoPaymentLink = () => {
    if (validItems.length === 0) {
      showNotice("err", "Add at least one service before creating a payment link");
      return;
    }
    const handoff: PackagePaymentHandoff = {
      packageId: selectedPackageId,
      packageName: pkgName.trim() || "Custom Service Package",
      items: validItems,
      notes: notes.trim() || undefined,
    };
    onClose();
    onCreatePaymentLink?.(handoff);
  };

  const filteredPackages = packages.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.items.some((i) => i.service.toLowerCase().includes(q))
    );
  });

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full flex flex-col max-h-[92vh] overflow-hidden text-left animate-in zoom-in-95">
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
                <Package className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Service Packages &amp; Custom Proposals
                </h3>
                <p className="text-[11px] text-slate-500">
                  Create, edit, or delete saved packages — or customize any package / write one on the spot for this client.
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

          {/* Body: Split Library + Customizer */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* Left: Saved Packages List */}
            <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/70 p-4 flex flex-col gap-3 min-h-0 overflow-hidden">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Saved Packages ({packages.length})
                </span>
                <button
                  type="button"
                  onClick={handleStartCustomPackage}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  title="Write a new or one-off package from scratch"
                >
                  <Sparkles className="w-3 h-3 text-emerald-400" />
                  <span>Write New / One-Off</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search packages or services..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none"
                />
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 chat-scrollbar max-h-56 lg:max-h-none">
                {isLoading ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading packages...</span>
                  </div>
                ) : filteredPackages.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-white text-center text-xs text-slate-400">
                    No saved packages yet. Build one on the right and click &ldquo;Save to Library&rdquo;.
                  </div>
                ) : (
                  filteredPackages.map((pkg) => {
                    const active = pkg.id === selectedPackageId;
                    return (
                      <div
                        key={pkg.id}
                        onClick={() => handleSelectSavedPackage(pkg)}
                        className={`p-3 rounded-xl border cursor-pointer transition space-y-1 ${
                          active
                            ? "bg-indigo-50 border-indigo-400 shadow-2xs"
                            : "bg-white border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {pkg.name}
                            </div>
                            <span className="text-[10px] font-semibold text-indigo-700">
                              {pkg.category}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-xs font-extrabold text-emerald-700">
                              ${Number(pkg.totalAmount).toLocaleString()}
                            </span>
                            {currentUser?.role === "owner" && (
                              <button
                                type="button"
                                disabled={deletingPackageId === pkg.id}
                                onClick={(e) => handleDeletePackage(pkg.id, e)}
                                className="p-1 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-100 disabled:cursor-wait"
                                title={deletingPackageId === pkg.id ? "Deleting package..." : "Delete saved package"}
                              >
                                {deletingPackageId === pkg.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {pkg.items.map((i) => `${i.service} ($${i.price})`).join(" + ")}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Customize / Create On-The-Spot + Send */}
            <div className="lg:col-span-8 p-5 overflow-y-auto space-y-4 text-xs chat-scrollbar">
              {notice && (
                <div
                  className={`p-2.5 rounded-xl border font-semibold flex items-center gap-2 ${
                    notice.type === "ok"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-rose-50 border-rose-200 text-rose-800"
                  }`}
                >
                  {notice.type === "ok" ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{notice.text}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
                  {selectedPackageId
                    ? "Loaded from Library — edits below only affect this send unless you click Save"
                    : "Custom / One-Off Package — ready to send or save to library"}
                </span>

                <div className="flex items-center gap-1.5">
                  {selectedPackageId && (
                    <button
                      type="button"
                      disabled={isSavingLib}
                      onClick={handleUpdateSavedPackage}
                      className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3 h-3" />
                      <span>Update Library</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSavingLib}
                    onClick={handleSaveAsNewPackage}
                    className="px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <BookmarkPlus className="w-3 h-3" />
                    <span>{selectedPackageId ? "Save as New" : "Save to Library"}</span>
                  </button>
                </div>
              </div>

              {/* Package Name / Category / Brand */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-1">
                  <label className="block font-bold text-slate-700 mb-1">Package Name *</label>
                  <input
                    type="text"
                    value={pkgName}
                    onChange={(e) => setPkgName(e.target.value)}
                    placeholder="e.g. Publishing + Ghostwriting Bundle"
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category</label>
                  <select
                    value={pkgCategory}
                    onChange={(e) => setPkgCategory(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-900 cursor-pointer"
                  >
                    {PACKAGE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Brand</label>
                  <select
                    value={brandId}
                    onChange={(e) => setBrandId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-900 cursor-pointer"
                  >
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Itemized Services Bill */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-bold text-slate-800">
                    Services &amp; Itemized Pricing
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddRow()}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-indigo-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Service</span>
                  </button>
                </div>

                {/* Quick-add common services */}
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_SERVICES.map((qs) => (
                    <button
                      key={qs.service}
                      type="button"
                      onClick={() => handleAddRow(qs)}
                      className="px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:border-indigo-300 text-[10px] font-semibold text-slate-700 cursor-pointer"
                    >
                      + {qs.service} (${qs.price})
                    </button>
                  ))}
                </div>

                <div className="space-y-2 pt-1">
                  {items.map((item) => (
                    <div key={item.id} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={item.service}
                        onChange={(e) => handleUpdateRow(item.id, { service: e.target.value })}
                        placeholder="Service (e.g. Publishing)"
                        className="col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-900"
                      />
                      <input
                        type="text"
                        value={item.description || ""}
                        onChange={(e) => handleUpdateRow(item.id, { description: e.target.value })}
                        placeholder="Short scope note (optional)"
                        className="col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700"
                      />
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={item.price}
                        onChange={(e) =>
                          handleUpdateRow(item.id, { price: Number(e.target.value) || 0 })
                        }
                        placeholder="Price"
                        className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-bold text-slate-900 text-right"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(item.id)}
                        className="col-span-1 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex justify-center cursor-pointer"
                        title="Remove line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-500">
                    Calculated Package Total ({validItems.length} items)
                  </span>
                  <span className="text-base font-extrabold text-emerald-700">
                    ${totalAmount.toLocaleString()} USD
                  </span>
                </div>
              </div>

              {/* Deliverables / Notes */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Package Notes / Deliverables (Optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Timeline, revision rounds, 100% copyright & royalties guarantee..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                />
              </div>

              {/* Direct Email options when opened in general/lead-card mode */}
              {mode === "general" && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">Send Package Action</span>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setGeneralAction("email")}
                        className={`px-3 py-1 rounded-md cursor-pointer ${
                          generalAction === "email"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Email Package
                      </button>
                      <button
                        type="button"
                        onClick={() => setGeneralAction("copy")}
                        className={`px-3 py-1 rounded-md cursor-pointer ${
                          generalAction === "copy"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Copy Offer Text
                      </button>
                    </div>
                  </div>

                  {generalAction === "email" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        placeholder="Client name..."
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                      <input
                        type="email"
                        value={clientEmail}
                        onChange={(e) => setClientEmail(e.target.value)}
                        placeholder="Client email *..."
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                      />
                      <input
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        placeholder={`Subject (default: Service Package: ${pkgName})`}
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                      <textarea
                        rows={2}
                        value={emailBody}
                        onChange={(e) => setEmailBody(e.target.value)}
                        placeholder="Optional cover message before the itemized package table..."
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 flex-wrap shrink-0">
            {onCreatePaymentLink ? (
              <button
                type="button"
                onClick={handleTurnIntoPaymentLink}
                className="px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5 text-amber-700" />
                <span>Add Package to Payment Link (${totalAmount.toLocaleString()})</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-xs cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={isSending}
                onClick={handleSendPackage}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                {isSending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : mode === "general" && generalAction === "copy" ? (
                  <Copy className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Send className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>
                  {isSending
                    ? "Sending..."
                    : mode === "chat"
                    ? "Send Package in Chat"
                    : mode === "email_insert"
                    ? "Insert Package in Email"
                    : generalAction === "copy"
                    ? "Copy Package Offer"
                    : "Send Package Email"}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
