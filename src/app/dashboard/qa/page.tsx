"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { safeParseResponseJson } from "@/lib/clientError";
import {
  ShieldCheck,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Star,
  ArrowRight,
  Search,
  RefreshCw,
} from "lucide-react";

interface QaVisitor {
  id: string;
  authorName: string;
  brandId?: string | null;
  brandName?: string;
  assignedRepName?: string | null;
  firstResponseTimeSeconds?: number | null;
  csatRating?: number | null;
  dispositionTag?: string | null;
  status?: string;
  createdAt?: string;
}

interface QaLead {
  id: string;
  authorName: string;
  brandId?: string | null;
  brandName?: string;
  closerPersona?: string | null;
  pipelineStage: string;
  dealValue?: number | null;
  emailAddress?: string;
  phoneNumber?: string;
  followupSlaDeadline?: string | null;
  stepsHistory?: Array<{ id: string; status: string; scheduledAt: string; plannedAction?: string }>;
}

export default function QualityAssurancePage() {
  const { brands } = useAuth();
  const [visitors, setVisitors] = useState<QaVisitor[]>([]);
  const [leads, setLeads] = useState<QaLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"chats" | "deals" | "sla">("chats");
  const [searchQuery, setSearchQuery] = useState("");
  const [brandFilter, setBrandFilter] = useState("all");

  const loadQaData = useCallback(async () => {
    setLoading(true);
    try {
      const [visRes, leadsRes] = await Promise.all([
        fetch("/api/radar/visitors", { cache: "no-store" }),
        fetch("/api/leads", { cache: "no-store" }),
      ]);
      const visData = await safeParseResponseJson(visRes);
      const leadData = await safeParseResponseJson(leadsRes);
      if (visRes.ok && Array.isArray(visData?.visitors)) setVisitors(visData.visitors);
      if (leadsRes.ok && Array.isArray(leadData?.leads)) setLeads(leadData.leads);
    } catch {
      // handled gracefully with empty view
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQaData();
  }, [loadQaData]);

  const matchesFilters = useCallback(
    (item: { brandId?: string | null; brandName?: string; authorName?: string; rep?: string | null }) => {
      if (brandFilter !== "all" && item.brandId !== brandFilter && item.brandName !== brandFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const text = `${item.authorName || ""} ${item.brandName || ""} ${item.rep || ""}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    },
    [brandFilter, searchQuery]
  );

  const flaggedChats = useMemo(() => {
    return visitors
      .filter((v) =>
        matchesFilters({
          brandId: v.brandId,
          brandName: v.brandName,
          authorName: v.authorName,
          rep: v.assignedRepName,
        })
      )
      .filter(
        (v) =>
          (typeof v.csatRating === "number" && v.csatRating <= 3) ||
          (typeof v.firstResponseTimeSeconds === "number" && v.firstResponseTimeSeconds > 60) ||
          Boolean(v.dispositionTag)
      );
  }, [visitors, matchesFilters]);

  const closedDealAudits = useMemo(() => {
    return leads
      .filter((l) => l.pipelineStage === "Closed-Won")
      .filter((l) =>
        matchesFilters({
          brandId: l.brandId,
          brandName: l.brandName,
          authorName: l.authorName,
          rep: l.closerPersona,
        })
      );
  }, [leads, matchesFilters]);

  const overdueSlaLeads = useMemo(() => {
    const now = Date.now();
    return leads
      .filter((l) =>
        matchesFilters({
          brandId: l.brandId,
          brandName: l.brandName,
          authorName: l.authorName,
          rep: l.closerPersona,
        })
      )
      .filter((l) => {
        const hasOverdueStep = (l.stepsHistory || []).some(
          (s) => s.status === "scheduled" && new Date(s.scheduledAt).getTime() < now
        );
        const deadlinePassed = l.followupSlaDeadline
          ? new Date(l.followupSlaDeadline).getTime() < now
          : false;
        return hasOverdueStep || deadlinePassed;
      });
  }, [leads, matchesFilters]);

  const lowCsatCount = useMemo(
    () => visitors.filter((v) => typeof v.csatRating === "number" && v.csatRating <= 2).length,
    [visitors]
  );
  const slowFrtCount = useMemo(
    () => visitors.filter((v) => typeof v.firstResponseTimeSeconds === "number" && v.firstResponseTimeSeconds > 60).length,
    [visitors]
  );

  return (
    <div className="space-y-4 max-w-6xl mx-auto pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
          </div>
          <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
            Quality Assurance &amp; Compliance
          </h1>
          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
            Live Floor Audit
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadQaData}
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <Link
            href="/dashboard/analytics"
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5"
          >
            <span>Analytics</span>
            <ArrowRight className="w-3 h-3 text-slate-400" />
          </Link>
        </div>
      </div>

      {/* Live Audit KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Low CSAT Alerts</span>
            <Star className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{lowCsatCount}</div>
          <span className="text-[10px] text-slate-500">Chats rated 2 stars or lower</span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Slow FRT (&gt;60s)</span>
            <Clock className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{slowFrtCount}</div>
          <span className="text-[10px] text-slate-500">Conversations exceeding 60s response</span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Overdue Follow-ups</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{overdueSlaLeads.length}</div>
          <span className="text-[10px] text-slate-500">Scheduled steps past due</span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Closed-Won Audits</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{closedDealAudits.length}</div>
          <span className="text-[10px] text-slate-500">Won deals ready for compliance check</span>
        </div>
      </div>

      {/* Filters & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200">
        <div className="flex items-center gap-1.5">
          {[
            { id: "chats", label: `Chat FRT & CSAT (${flaggedChats.length})` },
            { id: "deals", label: `Closed Deal Audits (${closedDealAudits.length})` },
            { id: "sla", label: `Overdue SLAs (${overdueSlaLeads.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeTab === tab.id
                  ? "bg-indigo-600 text-white shadow-2xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search author or rep..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          {brands.length > 0 && (
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold outline-none bg-white"
            >
              <option value="all">All Brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Active Audit Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        {activeTab === "chats" && (
          flaggedChats.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No slow-response or rated chat sessions to audit yet.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                <tr>
                  <th className="py-2.5 px-4">Visitor</th>
                  <th className="py-2.5 px-4">Brand</th>
                  <th className="py-2.5 px-4">Rep</th>
                  <th className="py-2.5 px-4">First Response</th>
                  <th className="py-2.5 px-4">CSAT</th>
                  <th className="py-2.5 px-4">Disposition</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {flaggedChats.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-slate-900">{v.authorName}</td>
                    <td className="py-3 px-4 text-slate-600">{v.brandName || "—"}</td>
                    <td className="py-3 px-4 text-slate-700">{v.assignedRepName || "Unassigned"}</td>
                    <td className="py-3 px-4 font-mono">
                      {typeof v.firstResponseTimeSeconds === "number" ? (
                        <span
                          className={
                            v.firstResponseTimeSeconds > 60 ? "text-rose-600 font-bold" : "text-emerald-700"
                          }
                        >
                          {v.firstResponseTimeSeconds}s
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {typeof v.csatRating === "number" ? `${v.csatRating}/5` : "—"}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{v.dispositionTag || v.status || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {activeTab === "deals" && (
          closedDealAudits.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No Closed-Won deals recorded yet.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                <tr>
                  <th className="py-2.5 px-4">Client</th>
                  <th className="py-2.5 px-4">Brand</th>
                  <th className="py-2.5 px-4">Closer</th>
                  <th className="py-2.5 px-4">Deal Value</th>
                  <th className="py-2.5 px-4">Contact Verification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {closedDealAudits.map((l) => {
                  const verified = Boolean(l.emailAddress?.trim() && l.phoneNumber?.trim());
                  return (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-bold text-slate-900">{l.authorName}</td>
                      <td className="py-3 px-4 text-slate-600">{l.brandName || "—"}</td>
                      <td className="py-3 px-4 text-slate-700">{l.closerPersona || "—"}</td>
                      <td className="py-3 px-4 font-mono font-bold text-emerald-700">
                        ${Number(l.dealValue || 0).toLocaleString()}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            verified
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-amber-50 text-amber-800 border border-amber-200"
                          }`}
                        >
                          {verified ? "Email & Phone Verified" : "Missing Contact Info"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        )}

        {activeTab === "sla" && (
          overdueSlaLeads.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              All scheduled follow-ups are on track with zero SLA breaches.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                <tr>
                  <th className="py-2.5 px-4">Lead</th>
                  <th className="py-2.5 px-4">Brand</th>
                  <th className="py-2.5 px-4">Closer</th>
                  <th className="py-2.5 px-4">Stage</th>
                  <th className="py-2.5 px-4">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overdueSlaLeads.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-slate-900">{l.authorName}</td>
                    <td className="py-3 px-4 text-slate-600">{l.brandName || "—"}</td>
                    <td className="py-3 px-4 text-slate-700">{l.closerPersona || "—"}</td>
                    <td className="py-3 px-4 text-amber-700 font-semibold">{l.pipelineStage}</td>
                    <td className="py-3 px-4">
                      <Link
                        href="/dashboard/followups"
                        className="text-indigo-600 hover:underline font-bold"
                      >
                        Review in Follow-ups →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>
    </div>
  );
}
