"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { SendPaymentLinkModal } from "@/components/payments/SendPaymentLinkModal";
import { PackagesModal, type PackagePaymentHandoff } from "@/components/packages/PackagesModal";
import {
  Plus,
  Search,
  CheckCircle2,
  Copy,
  ExternalLink,
  Trash2,
  RefreshCw,
  Loader2,
  Package,
  CreditCard,
  Clock,
  DollarSign,
  XCircle,
} from "lucide-react";

interface PaymentLinkItem {
  id: string;
  referenceCode: string;
  brandId?: string | null;
  brandName: string;
  leadId?: string | null;
  visitorId?: string | null;
  clientName: string;
  clientEmail?: string | null;
  clientPhone?: string | null;
  title: string;
  paymentType: string;
  amount: number;
  currency: string;
  lineItemsJson?: string | null;
  packageName?: string | null;
  notes?: string | null;
  merchantProvider: string;
  paymentUrl: string;
  status: "pending" | "paid" | "expired" | "cancelled";
  channel: string;
  repRealName?: string | null;
  repPseudonym: string;
  sentAt: string;
  paidAt?: string | null;
}

type StatusTab = "all" | "pending" | "paid" | "expired" | "cancelled";

export default function PaymentsPage() {
  const { brands, currentUser } = useAuth();
  const [links, setLinks] = useState<PaymentLinkItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusTab>("all");
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [isSendModalOpen, setIsSendModalOpen] = useState(false);
  const [isPackagesModalOpen, setIsPackagesModalOpen] = useState(false);
  const [paymentPackageHandoff, setPaymentPackageHandoff] = useState<PackagePaymentHandoff | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((c) => (c === msg ? null : c)), 3500);
  };

  const fetchPaymentLinks = async (manual = false) => {
    if (manual) setIsRefreshing(true);
    else setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch("/api/payments", { cache: "no-store" });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setFetchError(await extractApiErrorMessage(res, "Failed to load payment links.", data));
        return;
      }
      if (Array.isArray(data.paymentLinks)) {
        setLinks(data.paymentLinks);
      }
    } catch (err) {
      setFetchError(getFriendlyErrorMessage(err, "Unable to reach the payments service."));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchPaymentLinks();
  }, []);

  const metrics = useMemo(() => {
    let totalCount = links.length;
    let paidAmount = 0;
    let paidCount = 0;
    let pendingAmount = 0;
    let pendingCount = 0;
    let expiredCount = 0;
    let cancelledCount = 0;
    for (const l of links) {
      if (l.status === "paid") {
        paidAmount += Number(l.amount) || 0;
        paidCount += 1;
      } else if (l.status === "pending") {
        pendingAmount += Number(l.amount) || 0;
        pendingCount += 1;
      } else if (l.status === "expired") {
        expiredCount += 1;
      } else if (l.status === "cancelled") {
        cancelledCount += 1;
      }
    }
    return {
      totalCount,
      paidAmount,
      paidCount,
      pendingAmount,
      pendingCount,
      expiredCount,
      cancelledCount,
    };
  }, [links]);

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return links.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (brandFilter !== "all" && item.brandId !== brandFilter) return false;
      if (!q) return true;
      return (
        item.clientName.toLowerCase().includes(q) ||
        (item.clientEmail || "").toLowerCase().includes(q) ||
        item.referenceCode.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.brandName.toLowerCase().includes(q) ||
        item.repPseudonym.toLowerCase().includes(q)
      );
    });
  }, [links, searchQuery, statusFilter, brandFilter]);

  const handleStatusChange = async (id: string, nextStatus: PaymentLinkItem["status"]) => {
    setUpdatingStatusId(id);
    try {
      const res = await fetch(`/api/payments/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setLinks((prev) => prev.map((l) => (l.id === id ? data.paymentLink : l)));
        showNotice(`Updated status to ${nextStatus.toUpperCase()}`);
      } else {
        setFetchError(await extractApiErrorMessage(res, "Failed to update payment status.", data));
      }
    } catch (err) {
      setFetchError(getFriendlyErrorMessage(err, "Failed to update payment status."));
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingPaymentId) return;
    setDeletingPaymentId(id);
    try {
      const res = await fetch(`/api/payments/${id}`, { method: "DELETE" });
      if (res.ok) {
        setLinks((prev) => prev.filter((l) => l.id !== id));
        showNotice("Payment link removed");
      } else {
        setFetchError(await extractApiErrorMessage(res, "Failed to remove payment link."));
      }
    } catch (err) {
      setFetchError(getFriendlyErrorMessage(err, "Failed to remove payment link."));
    } finally {
      setDeletingPaymentId(null);
    }
  };

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showNotice("Payment URL copied to clipboard");
    } catch {}
  };

  return (
    <div className="space-y-3 max-w-7xl mx-auto pb-8">
      {/* 1. Standard CRM Page Header (matches Emails / Follow-ups / Campaigns) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              Payments &amp; Checkout Links
            </h1>
            <span
              className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200"
              title="Links record audit metadata and open a branded preview invoice until a live gateway (Stripe, Square, NMI, Authorize.Net, PayPal) is connected."
            >
              Preview Mode · Gateway Pending
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {metrics.totalCount} Links
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => fetchPaymentLinks(true)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={() => setIsPackagesModalOpen(true)}
            className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
          >
            <Package className="w-3.5 h-3.5 text-indigo-600" />
            <span>Packages Library</span>
          </button>
          <button
            type="button"
            onClick={() => setIsSendModalOpen(true)}
            className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span>Send Payment Link</span>
          </button>
        </div>
      </div>

      {fetchError && (
        <ErrorBanner
          message={fetchError}
          onRetry={() => fetchPaymentLinks(true)}
          onDismiss={() => setFetchError(null)}
        />
      )}

      {notice && (
        <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* 2. Compact KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Total Links Sent
          </span>
          <div className="text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
            {metrics.totalCount}
          </div>
          <span className="text-[11px] text-slate-500">All dispatch channels</span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600">
            Pending Collection
          </span>
          <div className="text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
            ${metrics.pendingAmount.toLocaleString()}
          </div>
          <span className="text-[11px] text-slate-500">{metrics.pendingCount} pending links</span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
            Collected / Paid
          </span>
          <div className="text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
            ${metrics.paidAmount.toLocaleString()}
          </div>
          <span className="text-[11px] text-slate-500">{metrics.paidCount} paid links</span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Connected Gateway
          </span>
          <div className="text-sm font-extrabold text-amber-700 mt-1.5">Pending Setup</div>
          <span className="text-[11px] text-slate-500">Preview checkout active</span>
        </div>
      </div>

      {/* 3. Segmented Status Bar + Search & Brand Filters (matches Follow-ups) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 py-0.5">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1 shadow-2xs overflow-x-auto max-w-full">
          {[
            { id: "all" as const, label: "All", count: metrics.totalCount, icon: DollarSign, accent: "text-indigo-600", pill: "bg-indigo-100 text-indigo-800" },
            { id: "pending" as const, label: "Pending", count: metrics.pendingCount, icon: Clock, accent: "text-amber-600", pill: "bg-amber-100 text-amber-800" },
            { id: "paid" as const, label: "Paid", count: metrics.paidCount, icon: CheckCircle2, accent: "text-emerald-600", pill: "bg-emerald-100 text-emerald-800" },
            { id: "expired" as const, label: "Expired", count: metrics.expiredCount, icon: XCircle, accent: "text-slate-600", pill: "bg-slate-200 text-slate-700" },
            { id: "cancelled" as const, label: "Cancelled", count: metrics.cancelledCount, icon: XCircle, accent: "text-rose-600", pill: "bg-rose-100 text-rose-800" },
          ].map((tab) => {
            const isActive = statusFilter === tab.id;
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  isActive
                    ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
                }`}
              >
                <TabIcon className={`w-3.5 h-3.5 ${isActive ? tab.accent : "text-slate-400"}`} />
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                    isActive ? tab.pill : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search client, ref, brand, rep..."
              className="w-52 sm:w-60 pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-400"
            />
          </div>

          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer focus:outline-none focus:border-indigo-400"
          >
            <option value="all">All Brands</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4. Ledger Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs text-xs">
        {isLoading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
            <span className="font-semibold">Loading payment links...</span>
          </div>
        ) : filteredLinks.length === 0 ? (
          <div className="p-12 text-center space-y-2 text-slate-500">
            <DollarSign className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="font-bold text-slate-700">No payment links found</p>
            <p className="text-[11px] text-slate-400">
              Send a payment link from Chats, Email, Lead cards, or click &ldquo;Send Payment Link&rdquo; above.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5">Ref &amp; Sent Time</th>
                  <th className="px-4 py-2.5">Lead / Client</th>
                  <th className="px-4 py-2.5">Description &amp; Type</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Brand / Rep</th>
                  <th className="px-4 py-2.5">Channel</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLinks.map((item) => {
                  let lis: Array<{ service?: string; price?: number }> = [];
                  try {
                    const p = JSON.parse(item.lineItemsJson || "[]");
                    if (Array.isArray(p)) lis = p;
                  } catch {}

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <div className="font-mono font-bold text-slate-900">{item.referenceCode}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {new Date(item.sentAt).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </div>
                        {item.paidAt && (
                          <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                            Paid {new Date(item.paidAt).toLocaleDateString()}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-bold text-slate-900">{item.clientName}</div>
                        {item.clientEmail && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{item.clientEmail}</div>
                        )}
                        {item.leadId && (
                          <span className="inline-block mt-1 text-[9px] px-1.5 py-0.2 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold">
                            Linked Lead
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 max-w-[260px] align-top">
                        <div className="font-semibold text-slate-800 truncate">{item.title}</div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400">
                            {item.paymentType}
                          </span>
                          {item.packageName && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold">
                              {item.packageName}
                            </span>
                          )}
                        </div>
                        {lis.length > 0 && (
                          <div className="text-[10px] text-slate-600 mt-1 space-y-0.5">
                            {lis.map((li, i) => (
                              <div key={i} className="truncate">
                                &bull; {li.service}:{" "}
                                <strong>${Number(li.price || 0).toLocaleString()}</strong>
                              </div>
                            ))}
                          </div>
                        )}
                        {item.notes && (
                          <div className="text-[10px] text-slate-500 truncate mt-0.5">{item.notes}</div>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <span className="font-extrabold text-slate-900 tabular-nums">
                          ${Number(item.amount).toLocaleString()}
                        </span>{" "}
                        <span className="text-[10px] text-slate-400">{item.currency}</span>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-indigo-700">{item.brandName}</div>
                        <div className="text-[10px] text-slate-600 mt-0.5">{item.repPseudonym}</div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <div className="uppercase font-bold text-[10px] text-slate-700">
                          {item.channel === "email_insert" ? "Email Compose" : item.channel}
                        </div>
                        <div className="text-[10px] text-amber-700 mt-0.5">
                          {item.merchantProvider}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <div className="inline-flex items-center gap-1.5">
                          <select
                            disabled={updatingStatusId === item.id}
                            value={item.status}
                            onChange={(e) =>
                              handleStatusChange(item.id, e.target.value as PaymentLinkItem["status"])
                            }
                            className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-60 disabled:cursor-wait ${
                              item.status === "paid"
                                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                : item.status === "pending"
                                ? "bg-amber-50 border-amber-200 text-amber-800"
                                : "bg-rose-50 border-rose-200 text-rose-700"
                            }`}
                          >
                            <option value="pending">Pending</option>
                            <option value="paid">Paid</option>
                            <option value="expired">Expired</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                          {updatingStatusId === item.id && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap align-top">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCopy(item.paymentUrl)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer transition"
                            title="Copy payment link"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <a
                            href={item.paymentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-indigo-600 transition"
                            title="Open checkout preview"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          {currentUser?.role === "owner" && (
                            <button
                              type="button"
                              disabled={deletingPaymentId === item.id}
                              onClick={() => handleDelete(item.id)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-400 hover:text-rose-600 cursor-pointer transition disabled:opacity-100 disabled:cursor-wait"
                              title={deletingPaymentId === item.id ? "Deleting record..." : "Delete record (Owner only)"}
                            >
                              {deletingPaymentId === item.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <SendPaymentLinkModal
        isOpen={isSendModalOpen}
        onClose={() => {
          setIsSendModalOpen(false);
          setPaymentPackageHandoff(null);
        }}
        mode="general"
        initialPackage={paymentPackageHandoff}
        onCreated={() => fetchPaymentLinks()}
      />

      <PackagesModal
        isOpen={isPackagesModalOpen}
        onClose={() => setIsPackagesModalOpen(false)}
        mode="general"
        onCreatePaymentLink={(handoff) => {
          setPaymentPackageHandoff(handoff);
          setIsSendModalOpen(true);
        }}
      />
    </div>
  );
}
