"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { Skeleton, ErrorStateCard } from "@/components/common/Skeleton";
import {
  extractApiErrorMessage,
  getFriendlyErrorMessage,
  safeParseResponseJson,
} from "@/lib/clientError";
import {
  Award,
  CheckCircle2,
  Building2,
  Target,
  BarChart3,
  Download,
  BookOpen,
} from "lucide-react";

interface RawAnalyticsLead {
  id: string;
  authorName?: string;
  brandId?: string | null;
  brandName?: string | null;
  closerId?: string | null;
  closerPersona?: string | null;
  pipelineStage: string;
  dealValue?: number | null;
  depositRequirement?: number | null;
  genre?: string | null;
  createdAt?: string;
  stepsHistory?: Array<{ channel?: string; status?: string; loggedAt?: string; createdAt?: string }>;
  interactions?: Array<{ type?: string; channel?: string }>;
}

interface PaymentSummaryItem {
  id: string;
  brandId?: string | null;
  brandName?: string | null;
  leadId?: string | null;
  amount: number;
  status: string;
  paidAt?: string | null;
  sentAt?: string | null;
}

function getTimeRangeStart(range: "today" | "week" | "month" | "ytd"): Date {
  const now = new Date();
  if (range === "today") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  }
  if (range === "week") {
    const d = new Date(now);
    d.setDate(d.getDate() - 7);
    return d;
  }
  if (range === "month") {
    return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  }
  return new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
}

export default function AnalyticsPage() {
  const { currentUser, brands, agencyName } = useAuth();
  const [timeRange, setTimeRange] = useState<"today" | "week" | "month" | "ytd">("month");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const [leads, setLeads] = useState<RawAnalyticsLead[]>([]);
  const [payments, setPayments] = useState<PaymentSummaryItem[]>([]);
  const [visitorCount, setVisitorCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const fetchAnalyticsData = useCallback(async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const [leadsRes, paymentsRes, visitorsRes] = await Promise.all([
        fetch("/api/leads", { cache: "no-store" }),
        fetch("/api/payments", { cache: "no-store" }).catch(() => null),
        fetch("/api/radar/visitors", { cache: "no-store" }).catch(() => null),
      ]);

      const leadsData = await safeParseResponseJson(leadsRes);
      if (!leadsRes.ok) {
        throw new Error(
          await extractApiErrorMessage(leadsRes, "Failed to load live performance analytics.", leadsData)
        );
      }
      if (leadsData?.success && Array.isArray(leadsData.leads)) {
        setLeads(leadsData.leads);
      }

      if (paymentsRes?.ok) {
        const payData = await safeParseResponseJson(paymentsRes);
        if (payData?.success && Array.isArray(payData.paymentLinks)) {
          setPayments(payData.paymentLinks);
        }
      }

      if (visitorsRes?.ok) {
        const visData = await safeParseResponseJson(visitorsRes);
        if (visData?.success && Array.isArray(visData.visitors)) {
          setVisitorCount(visData.visitors.length);
        }
      }
    } catch (err: any) {
      setFetchError(getFriendlyErrorMessage(err, "Failed to load live performance analytics."));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAnalyticsData();
  }, [fetchAnalyticsData]);

  const currentPersona =
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : null) ||
    currentUser?.realFullName ||
    "Sales Representative";

  const rangeStart = useMemo(() => getTimeRangeStart(timeRange), [timeRange]);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (selectedBrand !== "all") {
        const matchId = l.brandId === selectedBrand;
        const matchName = l.brandName === selectedBrand;
        if (!matchId && !matchName) return false;
      }
      if (l.createdAt) {
        const d = new Date(l.createdAt);
        if (!Number.isNaN(d.getTime()) && d < rangeStart) return false;
      }
      return true;
    });
  }, [leads, selectedBrand, rangeStart]);

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (selectedBrand !== "all") {
        if (p.brandId !== selectedBrand && p.brandName !== selectedBrand) return false;
      }
      const refDate = p.paidAt || p.sentAt;
      if (refDate) {
        const d = new Date(refDate);
        if (!Number.isNaN(d.getTime()) && d < rangeStart) return false;
      }
      return true;
    });
  }, [payments, selectedBrand, rangeStart]);

  const activeLeads = filteredLeads.filter((l) => l.pipelineStage !== "Cold Lead Pool");
  const closedWonLeads = filteredLeads.filter((l) => l.pipelineStage === "Closed-Won");
  const inNegotiationLeads = filteredLeads.filter(
    (l) => l.pipelineStage === "In Negotiation" || l.pipelineStage === "Hot Assigned"
  );

  const totalClosedWonRevenue = closedWonLeads.reduce((acc, curr) => acc + (Number(curr.dealValue) || 0), 0);
  const totalPipelineRevenue = inNegotiationLeads.reduce((acc, curr) => acc + (Number(curr.dealValue) || 0), 0);
  const totalDealsClosed = closedWonLeads.length;
  const avgDealSize = totalDealsClosed > 0 ? Math.round(totalClosedWonRevenue / totalDealsClosed) : 0;

  const paidPayments = filteredPayments.filter((p) => p.status === "paid");
  const collectedDeposits = paidPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const targetAmount = currentUser?.monthlyDepositTarget || 15000;
  const targetPacingPercent =
    targetAmount > 0 ? Math.min(100, Math.round((collectedDeposits / targetAmount) * 100)) : 0;

  const pitchCallsCount = filteredLeads.reduce((acc, l) => {
    const stepCalls = (l.stepsHistory || []).filter((s) => s.channel === "Phone Call").length;
    const interCalls = (l.interactions || []).filter(
      (i) => i.channel === "Phone Call" || i.type === "call_outbound" || i.type === "call_inbound"
    ).length;
    return acc + Math.max(stepCalls, interCalls);
  }, 0);

  const closeRateNumber = activeLeads.length > 0 ? (totalDealsClosed / activeLeads.length) * 100 : 0;
  const closeRateDisplay = `${closeRateNumber.toFixed(1)}%`;

  // Dynamic Conversion Funnel
  const funnelSteps = useMemo(() => {
    const baseTotal = Math.max(visitorCount, filteredLeads.length, 1);
    const totalPipelineVal = filteredLeads.reduce((s, l) => s + (Number(l.dealValue) || 0), 0);
    const callLeads = filteredLeads.filter(
      (l) =>
        (l.stepsHistory || []).some((s) => s.channel === "Phone Call") ||
        (l.interactions || []).some((i) => i.channel === "Phone Call" || i.type?.includes("call"))
    );
    const sentPayVal = filteredPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);

    const rows = [
      {
        stage: "1. Live Radar Visitors Tracked",
        count: visitorCount,
        val: `${visitorCount} Sessions`,
        color: "bg-slate-900",
      },
      {
        stage: "2. Qualified CRM Leads Created",
        count: filteredLeads.length,
        val: `$${totalPipelineVal.toLocaleString()}`,
        color: "bg-indigo-600",
      },
      {
        stage: "3. Leads Reached via Pitch / Call",
        count: callLeads.length,
        val: `$${callLeads.reduce((s, l) => s + (Number(l.dealValue) || 0), 0).toLocaleString()}`,
        color: "bg-indigo-500",
      },
      {
        stage: "4. Payment Links Dispatched",
        count: filteredPayments.length,
        val: `$${sentPayVal.toLocaleString()}`,
        color: "bg-amber-500",
      },
      {
        stage: "5. Closed-Won Deals",
        count: totalDealsClosed,
        val: `$${totalClosedWonRevenue.toLocaleString()}`,
        color: "bg-emerald-600",
      },
    ];

    return rows.map((r) => ({
      ...r,
      pct: baseTotal > 0 ? `${Math.min(100, Math.round((r.count / baseTotal) * 100))}%` : "0%",
    }));
  }, [visitorCount, filteredLeads, filteredPayments, totalDealsClosed, totalClosedWonRevenue]);

  // Dynamic Brand Breakdown
  const brandBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { name: string; domain: string; rev: number; deals: number; totalLeads: number }
    >();
    for (const b of brands) {
      map.set(b.name, {
        name: b.name,
        domain: b.defaultDomain || "workspace",
        rev: 0,
        deals: 0,
        totalLeads: 0,
      });
    }
    for (const l of filteredLeads) {
      const bName = l.brandName || "Unassigned Brand";
      const entry = map.get(bName) || {
        name: bName,
        domain: "",
        rev: 0,
        deals: 0,
        totalLeads: 0,
      };
      entry.totalLeads += 1;
      if (l.pipelineStage === "Closed-Won") {
        entry.deals += 1;
        entry.rev += Number(l.dealValue) || 0;
      }
      map.set(bName, entry);
    }
    const list = Array.from(map.values()).sort((a, b) => b.rev - a.rev || b.totalLeads - a.totalLeads);
    const totalRev = list.reduce((s, x) => s + x.rev, 0);
    return list.map((b, idx) => ({
      ...b,
      pct: totalRev > 0 ? `${((b.rev / totalRev) * 100).toFixed(1)}%` : "0%",
      barColor: idx % 3 === 0 ? "bg-indigo-600" : idx % 3 === 1 ? "bg-sky-600" : "bg-teal-600",
    }));
  }, [brands, filteredLeads]);

  // Dynamic Closer Leaderboard
  const leaderboard = useMemo(() => {
    const map = new Map<
      string,
      { key: string; name: string; isYou: boolean; deals: number; active: number; calls: number; rev: number }
    >();
    for (const l of filteredLeads) {
      if (!l.closerId && !l.closerPersona) continue;
      if (l.pipelineStage === "Cold Lead Pool") continue;
      const key = l.closerId || l.closerPersona || "unassigned";
      const name =
        l.closerPersona && l.closerPersona !== "Pending Assignment"
          ? l.closerPersona
          : "Sales Representative";
      const existing = map.get(key) || {
        key,
        name,
        isYou: Boolean(currentUser?.id && l.closerId === currentUser.id),
        deals: 0,
        active: 0,
        calls: 0,
        rev: 0,
      };
      existing.active += 1;
      existing.calls += (l.interactions || []).filter((i) => i.channel === "Phone Call" || i.type?.includes("call")).length;
      if (l.pipelineStage === "Closed-Won") {
        existing.deals += 1;
        existing.rev += Number(l.dealValue) || 0;
      }
      map.set(key, existing);
    }
    return Array.from(map.values())
      .sort((a, b) => b.rev - a.rev || b.deals - a.deals)
      .map((rep, idx) => ({
        ...rep,
        rank: idx + 1,
        rate: rep.active > 0 ? `${((rep.deals / rep.active) * 100).toFixed(1)}%` : "0.0%",
      }));
  }, [filteredLeads, currentUser]);

  // Dynamic Genre Breakdown
  const genreBreakdown = useMemo(() => {
    const map = new Map<string, { genre: string; deals: number; total: number; rev: number }>();
    for (const l of filteredLeads) {
      const gName = (l.genre || "General Publishing").trim();
      const entry = map.get(gName) || { genre: gName, deals: 0, total: 0, rev: 0 };
      entry.total += 1;
      if (l.pipelineStage === "Closed-Won") {
        entry.deals += 1;
        entry.rev += Number(l.dealValue) || 0;
      }
      map.set(gName, entry);
    }
    const rows = Array.from(map.values()).sort((a, b) => b.rev - a.rev || b.total - a.total).slice(0, 6);
    const totalRev = rows.reduce((s, r) => s + r.rev, 0);
    return rows.map((r) => ({
      ...r,
      avg: r.deals > 0 ? `$${Math.round(r.rev / r.deals).toLocaleString()}` : "$0",
      pct: totalRev > 0 ? `${((r.rev / totalRev) * 100).toFixed(1)}%` : "0%",
    }));
  }, [filteredLeads]);

  const handleExportReport = () => {
    const reportData = {
      companyName: agencyName || "PublishFlow Workspace",
      repName: currentPersona,
      timeRange,
      selectedBrand,
      totalClosedRevenue: totalClosedWonRevenue,
      pipelineValue: totalPipelineRevenue,
      collectedPayments: collectedDeposits,
      dealsWon: totalDealsClosed,
      avgDealSize,
      closeRatePercent: closeRateDisplay,
      pitchCallsLogged: pitchCallsCount,
      brandBreakdown,
      leaderboard,
      generatedAt: new Date().toISOString(),
    };

    const blob = new Blob([JSON.stringify(reportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `publishflow-analytics-${timeRange}.json`;
    a.click();
    URL.revokeObjectURL(url);

    setExportNotice(`✓ Live analytics exported for ${agencyName || "your workspace"}!`);
    setTimeout(() => setExportNotice(null), 3500);
  };

  return (
    <div className="space-y-3 max-w-7xl mx-auto pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-1 border-b border-slate-200/80">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
            <BarChart3 className="w-3.5 h-3.5" />
          </div>
          <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
            Sales Analytics &amp; Closer Scorecard
          </h1>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
            Live DB Metrics
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {brands.length > 0 && (
            <select
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">All Brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 text-xs">
            {(
              [
                { id: "today", label: "Today" },
                { id: "week", label: "Week" },
                { id: "month", label: "Month" },
                { id: "ytd", label: "YTD" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTimeRange(t.id)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  timeRange === t.id
                    ? "bg-white text-indigo-600 shadow-2xs font-extrabold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportReport}
            className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export Report</span>
          </button>
        </div>
      </div>

      {exportNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2 shadow-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{exportNotice}</span>
        </div>
      )}

      {isLoading && leads.length === 0 ? (
        <div className="space-y-4">
          <div className="p-5 rounded-3xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-4">
            <Skeleton className="w-48 h-8 rounded bg-slate-800" />
            <Skeleton className="w-32 h-8 rounded bg-slate-800" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
                <Skeleton className="w-20 h-3 rounded" />
                <Skeleton className="w-24 h-7 rounded-md" />
              </div>
            ))}
          </div>
        </div>
      ) : fetchError && leads.length === 0 ? (
        <ErrorStateCard
          title="Failed to Load Performance Analytics"
          message={fetchError}
          onRetry={fetchAnalyticsData}
        />
      ) : (
        <>
          <div className="p-4 md:p-5 rounded-3xl bg-linear-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-md border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 flex items-center justify-center font-black text-lg">
                {currentPersona.charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-extrabold text-white">{currentPersona}</h2>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 uppercase">
                    {currentUser?.role?.replace("_", " ") || "Team Member"}
                  </span>
                </div>
                <p className="text-xs text-slate-300">
                  {agencyName || "PublishFlow Workspace"} • {filteredLeads.length} leads in selected timeframe
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 text-right">
              <div>
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                  Monthly Close Target
                </span>
                <div className="text-lg font-black text-emerald-400">${targetAmount.toLocaleString()}</div>
              </div>
              <div className="h-8 w-px bg-slate-800" />
              <div>
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                  Collected Pacing
                </span>
                <div className="text-lg font-black text-white">{targetPacingPercent}% Funded</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Closed-Won Revenue
              </span>
              <div className="text-xl font-black text-emerald-950">
                ${totalClosedWonRevenue.toLocaleString()}
              </div>
              <div className="text-[10px] font-bold text-slate-500">
                Pipeline: ${totalPipelineRevenue.toLocaleString()}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Payments Collected
              </span>
              <div className="text-xl font-black text-slate-900">
                ${collectedDeposits.toLocaleString()}
              </div>
              <span className="text-[10px] text-slate-500 font-medium block">
                {paidPayments.length} confirmed paid
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Deals Won
              </span>
              <div className="text-xl font-black text-indigo-950">
                {totalDealsClosed} Deals
              </div>
              <span className="text-[10px] text-indigo-600 font-semibold block">
                Avg deal: ${avgDealSize.toLocaleString()}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Active Close Rate
              </span>
              <div className="text-xl font-black text-slate-900">{closeRateDisplay}</div>
              <div className="text-[10px] font-bold text-slate-500">
                Active deals: {activeLeads.length}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Pitch Calls Logged
              </span>
              <div className="text-xl font-black text-slate-900">{pitchCallsCount} Calls</div>
              <span className="text-[10px] text-slate-500 font-medium block">
                From lead interactions
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Cold Pool Leads
              </span>
              <div className="text-xl font-black text-slate-900">
                {filteredLeads.filter((l) => l.pipelineStage === "Cold Lead Pool").length} Leads
              </div>
              <span className="text-[10px] text-slate-500 font-medium block">
                Available to claim
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                  <Target className="w-4 h-4 text-indigo-600" />
                  <span>Live Sales Conversion Funnel</span>
                </h3>
                <span className="text-[11px] font-black text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200">
                  {closeRateDisplay} Close Rate
                </span>
              </div>

              <div className="space-y-3 pt-1">
                {funnelSteps.map((item) => (
                  <div key={item.stage} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">{item.stage}</span>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="text-slate-500 text-[11px]">
                          {item.count} ({item.pct})
                        </span>
                        <span className="font-extrabold text-slate-900">{item.val}</span>
                      </div>
                    </div>
                    <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${item.color} rounded-full transition-all duration-500`}
                        style={{ width: item.pct }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 flex items-center justify-between">
                <span className="font-semibold">
                  {inNegotiationLeads.length} leads currently in active negotiation or follow-up.
                </span>
                <Link
                  href="/dashboard/followups"
                  className="text-[11px] font-extrabold text-indigo-700 hover:text-indigo-900 underline"
                >
                  Open Follow-up Pipeline →
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-600" />
                <span>Brands Performance</span>
              </h3>

              {brandBreakdown.length === 0 ? (
                <div className="p-6 text-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                  No brands configured yet. Create a brand in Settings to track per-brand conversion.
                </div>
              ) : (
                <div className="space-y-3">
                  {brandBreakdown.map((brand) => (
                    <div
                      key={brand.name}
                      className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                            <span>{brand.name}</span>
                            {brand.domain && (
                              <span className="text-[10px] font-mono text-slate-400">
                                ({brand.domain})
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500">
                            {brand.deals} Closed / {brand.totalLeads} Leads
                          </span>
                        </div>
                        <div className="text-right">
                          <div className="font-black text-slate-900">${brand.rev.toLocaleString()}</div>
                          <span className="text-[10px] font-bold text-indigo-600">{brand.pct} Share</span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                        <div className={`h-full ${brand.barColor} rounded-full`} style={{ width: brand.pct }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-500" />
                <span>Sales Floor Closer Leaderboard</span>
              </h3>

              {leaderboard.length === 0 ? (
                <div className="p-6 text-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                  No assigned closer activity in this timeframe yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                        <th className="pb-2">Closer Persona</th>
                        <th className="pb-2 text-center">Deals Won</th>
                        <th className="pb-2 text-center">Calls Logged</th>
                        <th className="pb-2 text-center">Close Rate</th>
                        <th className="pb-2 text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {leaderboard.map((rep) => (
                        <tr
                          key={rep.key}
                          className={`transition ${
                            rep.isYou ? "bg-indigo-50/70 font-bold" : "hover:bg-slate-50/80"
                          }`}
                        >
                          <td className="py-2.5 flex items-center gap-2">
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                                rep.rank === 1
                                  ? "bg-amber-400 text-amber-950"
                                  : rep.rank === 2
                                  ? "bg-slate-300 text-slate-800"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {rep.rank}
                            </span>
                            <span className="font-extrabold text-slate-900">{rep.name}</span>
                            {rep.isYou && (
                              <span className="text-[9px] font-black px-1.5 py-0.2 rounded-full bg-indigo-600 text-white">
                                YOU
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 text-center font-bold text-slate-800">{rep.deals}</td>
                          <td className="py-2.5 text-center text-slate-600">{rep.calls}</td>
                          <td className="py-2.5 text-center font-extrabold text-emerald-600">{rep.rate}</td>
                          <td className="py-2.5 text-right font-black text-slate-900">
                            ${rep.rev.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-indigo-600" />
                <span>Book Genres &amp; Deal Size</span>
              </h3>

              {genreBreakdown.length === 0 ? (
                <div className="p-6 text-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                  No genre breakdown available for this timeframe yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {genreBreakdown.map((g) => (
                    <div
                      key={g.genre}
                      className="p-3 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-extrabold text-slate-900">{g.genre}</div>
                        <span className="text-[10px] text-slate-500">
                          {g.deals} won / {g.total} leads • Avg: {g.avg}
                        </span>
                      </div>
                      <div className="text-right">
                        <div className="font-black text-emerald-950">${g.rev.toLocaleString()}</div>
                        <span className="text-[10px] font-bold text-slate-400">{g.pct}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
