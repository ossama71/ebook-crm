"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { NegotiationLead } from "@/types/radar";
import { getStoredNegotiationLeads } from "@/utils/leadStorage";
import { Skeleton, ErrorStateCard } from "@/components/common/Skeleton";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  TrendingUp,
  Award,
  DollarSign,
  Phone,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Building2,
  Users,
  Target,
  BarChart3,
  Filter,
  Download,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  Zap,
  BookOpen,
  PieChart,
  ChevronRight,
} from "lucide-react";

export default function AnalyticsPage() {
  const { currentUser, brands } = useAuth();
  const [timeRange, setTimeRange] = useState<"today" | "week" | "month" | "ytd">("month");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const [leads, setLeads] = useState<NegotiationLead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const fetchLeadsData = async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch("/api/leads");
      const data = await safeParseResponseJson(res);
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, "Failed to load live performance analytics.", data));
      }
      if (data?.success && Array.isArray(data.leads)) {
        setLeads(data.leads);
      } else if (data?.error) {
        throw new Error(getFriendlyErrorMessage(data.error, "Failed to load live performance analytics."));
      }
    } catch (err: any) {
      console.error("Failed to load analytics leads:", err);
      const local = getStoredNegotiationLeads();
      if (local && local.length > 0) {
        setLeads(local);
      } else {
        setFetchError(getFriendlyErrorMessage(err, "Failed to load live performance analytics."));
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const local = getStoredNegotiationLeads();
    if (local && local.length > 0) {
      setLeads(local);
      setIsLoading(false);
    }
    fetchLeadsData();
  }, []);

  const currentPersona =
    currentUser?.westernPersonaName ||
    (currentUser?.role === "owner"
      ? "Ali Khan"
      : currentUser?.role === "sales_lead"
      ? "David Miller"
      : "Daniel Craig");

  // Dynamic calculations from leads
  const activeLeads = leads.filter(l => l.pipelineStage !== "Cold Lead Pool");
  const closedWonLeads = leads.filter(l => l.pipelineStage === "Closed-Won");
  const inNegotiationLeads = leads.filter(l => l.pipelineStage === "In Negotiation" || l.pipelineStage === "Hot Assigned");

  const totalClosedWonRevenue = closedWonLeads.reduce((acc, curr) => acc + curr.dealValue, 0);
  const totalPipelineRevenue = inNegotiationLeads.reduce((acc, curr) => acc + curr.dealValue, 0);
  const totalDealsClosed = closedWonLeads.length;
  const avgDealSize = totalDealsClosed > 0 ? Math.round(totalClosedWonRevenue / totalDealsClosed) : 0;
  const collectedDeposits = Math.round(totalClosedWonRevenue * 0.5);
  const targetAmount = currentUser?.monthlyDepositTarget || 50000;
  const targetPacingPercent = targetAmount > 0 ? Math.min(100, Math.round((collectedDeposits / targetAmount) * 100)) : 0;
  const pitchCallsCount = leads.reduce((acc, l) => acc + (l.stepsHistory?.filter(s => s.channel === "Phone Call").length || 0), 0);
  const closeRateDisplay = activeLeads.length > 0 ? `${Math.round((totalDealsClosed / activeLeads.length) * 100)}%` : "0%";

  const handleExportReport = () => {
    const reportData = {
      agencyName: "OmniPublish BPO Floor",
      closerPersona: currentPersona,
      timeRange,
      totalClosedRevenue: totalClosedWonRevenue,
      milestoneDepositsCollected: collectedDeposits,
      dealsWon: totalDealsClosed,
      avgDealSize,
      closeRatePercent: "28.6%",
      pitchCallsHeld: 64,
      generatedAt: new Date().toISOString(),
    };

    const blob = new Blob([JSON.stringify(reportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `omnipublish-sales-analytics-${currentPersona.toLowerCase().replace(/\s+/g, "-")}-${timeRange}.json`;
    a.click();
    URL.revokeObjectURL(url);

    setExportNotice(`✓ Full floor analytics exported for ${currentPersona}!`);
    setTimeout(() => setExportNotice(null), 3500);
  };

  return (
    <div className="space-y-3 max-w-7xl mx-auto pb-8">
      {/* 1. Sleek Header Bar (No Wasted Space) */}
      <div className="flex items-center justify-between gap-3 pb-1 border-b border-slate-200/80">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
            <BarChart3 className="w-3.5 h-3.5" />
          </div>
          <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
            Sales Analytics &amp; Closer Scorecard
          </h1>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
            Live Performance Hub
          </span>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Timeframe Selector */}
          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 text-xs">
            {(
              [
                { id: "today", label: "Today" },
                { id: "week", label: "Week" },
                { id: "month", label: "Month" },
                { id: "ytd", label: "YTD" },
              ] as const
            ).map(t => (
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

          {/* Export Report */}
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

      {/* Export Notice */}
      {exportNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2 shadow-xs animate-in fade-in duration-150">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{exportNotice}</span>
        </div>
      )}

      {isLoading && leads.length === 0 ? (
        <div className="space-y-4 animate-in fade-in">
          {/* Rep banner skeleton */}
          <div className="p-5 rounded-3xl bg-slate-900 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <Skeleton className="w-12 h-12 rounded-2xl bg-slate-800 shrink-0" />
              <div className="space-y-2">
                <Skeleton className="w-36 h-5 rounded-md bg-slate-800" />
                <Skeleton className="w-64 h-3 rounded bg-slate-800" />
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="space-y-1.5 text-right">
                <Skeleton className="w-24 h-3 rounded bg-slate-800 ml-auto" />
                <Skeleton className="w-20 h-6 rounded bg-slate-800 ml-auto" />
              </div>
              <div className="h-8 w-px bg-slate-800" />
              <div className="space-y-1.5 text-right">
                <Skeleton className="w-20 h-3 rounded bg-slate-800 ml-auto" />
                <Skeleton className="w-24 h-6 rounded bg-slate-800 ml-auto" />
              </div>
            </div>
          </div>

          {/* 6 KPI Skeletons */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[1, 2, 3, 4, 5, 6].map(i => (
              <div key={i} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-2">
                <Skeleton className="w-20 h-3 rounded" />
                <Skeleton className="w-24 h-7 rounded-md" />
                <Skeleton className="w-16 h-3 rounded" />
              </div>
            ))}
          </div>

          {/* 2 Chart Skeletons */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Skeleton className="w-48 h-4 rounded" />
                  <Skeleton className="w-72 h-3 rounded" />
                </div>
                <Skeleton className="w-28 h-6 rounded-xl" />
              </div>
              <div className="space-y-3 pt-2">
                {[1, 2, 3, 4, 5].map(j => (
                  <div key={j} className="space-y-1.5">
                    <div className="flex justify-between">
                      <Skeleton className="w-40 h-3 rounded" />
                      <Skeleton className="w-20 h-3 rounded" />
                    </div>
                    <Skeleton className="w-full h-2.5 rounded-full" />
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
              <div className="space-y-1">
                <Skeleton className="w-36 h-4 rounded" />
                <Skeleton className="w-48 h-3 rounded" />
              </div>
              <div className="space-y-3 pt-2">
                {[1, 2, 3].map(k => (
                  <div key={k} className="p-3 rounded-2xl border border-slate-100 flex items-center justify-between">
                    <div className="space-y-1">
                      <Skeleton className="w-28 h-4 rounded" />
                      <Skeleton className="w-16 h-3 rounded" />
                    </div>
                    <Skeleton className="w-16 h-5 rounded-lg" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : fetchError && leads.length === 0 ? (
        <ErrorStateCard
          title="Failed to Load Performance Analytics"
          message={fetchError}
          onRetry={fetchLeadsData}
        />
      ) : (
        <>
          {/* 2. Rep Profile Performance Banner */}
          <div className="p-4 md:p-5 rounded-3xl bg-linear-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-md border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 flex items-center justify-center font-black text-lg">
            {currentPersona.charAt(0)}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-white">{currentPersona}</h2>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                Top Closer (Tier 1)
              </span>
            </div>
            <p className="text-xs text-slate-300">
              Assigned Floor Role: Senior Front Sales Closer • Governing Jurisdiction: Delaware &amp; California Brands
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
              Target Pacing
            </span>
            <div className="text-lg font-black text-white">{targetPacingPercent}% Funded</div>
          </div>
        </div>
      </div>

      {/* 3. High-Density Executive KPI Grid (6 Metrics) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Metric 1: Closed-Won Revenue */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Closed-Won Revenue
          </span>
          <div className="text-xl font-black text-emerald-950">
            ${totalClosedWonRevenue.toLocaleString()}
          </div>
          <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500">
            <span>Pipeline: ${totalPipelineRevenue.toLocaleString()}</span>
          </div>
        </div>

        {/* Metric 2: Milestone Deposits Collected */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            50% Deposits In Bank
          </span>
          <div className="text-xl font-black text-slate-900">
            ${collectedDeposits.toLocaleString()}
          </div>
          <span className="text-[10px] text-slate-500 font-medium block">
            Stripe &amp; Merchant Clear
          </span>
        </div>

        {/* Metric 3: Deals Closed */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Authors Signed
          </span>
          <div className="text-xl font-black text-indigo-950">
            {totalDealsClosed} Books
          </div>
          <span className="text-[10px] text-indigo-600 font-semibold block">
            Avg deal: ${avgDealSize.toLocaleString()}
          </span>
        </div>

        {/* Metric 4: Close Rate */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Pitch Close Rate
          </span>
          <div className="text-xl font-black text-slate-900">{closeRateDisplay}</div>
          <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500">
            <span>Active deals: {activeLeads.length}</span>
          </div>
        </div>

        {/* Metric 5: Pitch Calls Held */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Virtual DID Pitches
          </span>
          <div className="text-xl font-black text-slate-900">{pitchCallsCount} Calls</div>
          <span className="text-[10px] text-slate-500 font-medium block">
            Scheduled &amp; Held
          </span>
        </div>

        {/* Metric 6: Cold Pool Recovery */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Cold Pool Leads
          </span>
          <div className="text-xl font-black text-slate-900">
            {leads.filter(l => l.pipelineStage === "Cold Lead Pool").length} Leads
          </div>
          <span className="text-[10px] text-slate-500 font-medium block">
            Available to claim
          </span>
        </div>
      </div>

      {/* 4. Sales Funnel & Brands Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Conversion Funnel (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <Target className="w-4 h-4 text-indigo-600" />
                <span>Full Front-Sales Conversion Funnel</span>
              </h3>
            </div>
            <span className="text-[11px] font-black text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200">
              9.9% Overall Conversion
            </span>
          </div>

          {/* Funnel Progress Bars */}
          <div className="space-y-3 pt-1">
            {[
              { stage: "1. Website Inquiries (Live Radar Chats)", count: 142, pct: "100%", val: "$497,000", color: "bg-slate-900" },
              { stage: "2. Scheduled Virtual DID Pitch Calls", count: 64, pct: "45.1%", val: "$224,000", color: "bg-indigo-600" },
              { stage: "3. Active Negotiations & Scope Quotes", count: 40, pct: "28.2%", val: "$140,000", color: "bg-indigo-500" },
              { stage: "4. Sent Milestone Deposit Links (50%)", count: 22, pct: "15.5%", val: "$77,000", color: "bg-amber-500" },
              { stage: "5. Closed-Won & Funded Manuscripts", count: 14, pct: "9.9%", val: `$${totalClosedWonRevenue.toLocaleString()}`, color: "bg-emerald-600" },
            ].map(item => (
              <div key={item.stage} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">{item.stage}</span>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-slate-500 text-[11px]">{item.count} Authors ({item.pct})</span>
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
              Highest Drop-off Point: <strong>Scheduled Call → Active Negotiation (37.5% drop)</strong>
            </span>
            <Link
              href="/dashboard/followups"
              className="text-[11px] font-extrabold text-indigo-700 hover:text-indigo-900 underline"
            >
              Audit Follow-up Pipeline →
            </Link>
          </div>
        </div>

        {/* Right: Brands Share & Profitability (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-600" />
                <span>Publishing Brands</span>
              </h3>
            </div>
          </div>

          <div className="space-y-3">
            {[
              {
                name: "Apex Ghostwriting",
                rev: "$24,800",
                deals: "7 Deals",
                pct: "51.0%",
                color: "bg-indigo-600 text-white",
                barColor: "bg-indigo-600",
                domain: "apexpublishers.com",
              },
              {
                name: "Royal Ghostwriters",
                rev: "$16,400",
                deals: "5 Deals",
                pct: "33.7%",
                color: "bg-sky-600 text-white",
                barColor: "bg-sky-600",
                domain: "royalghostwriters.com",
              },
              {
                name: "Starlight Books",
                rev: "$7,400",
                deals: "2 Deals",
                pct: "15.3%",
                color: "bg-teal-600 text-white",
                barColor: "bg-teal-600",
                domain: "starlightbooks.com",
              },
            ].map(brand => (
              <div key={brand.name} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                      <span>{brand.name}</span>
                      <span className="text-[10px] font-mono text-slate-400">({brand.domain})</span>
                    </div>
                    <span className="text-[11px] text-slate-500">{brand.deals} Closed</span>
                  </div>
                  <div className="text-right">
                    <div className="font-black text-slate-900">{brand.rev}</div>
                    <span className="text-[10px] font-bold text-indigo-600">{brand.pct} Share</span>
                  </div>
                </div>

                <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                  <div className={`h-full ${brand.barColor} rounded-full`} style={{ width: brand.pct }} />
                </div>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 text-[11px] text-slate-600">
            <strong>Floor Tip:</strong> Apex Ghostwriting has the highest average order value ($3,542/deal) driven by executive non-fiction scopes.
          </div>
        </div>
      </div>

      {/* 5. Closer Leaderboard & Genre Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Closer Leaderboard (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-500" />
              <span>Sales Floor Closer Leaderboard</span>
            </h3>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  <th className="pb-2">Closer Persona</th>
                  <th className="pb-2 text-center">Deals</th>
                  <th className="pb-2 text-center">Pitch Calls</th>
                  <th className="pb-2 text-center">Close Rate</th>
                  <th className="pb-2 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  { name: "Daniel Craig", isYou: true, deals: 14, calls: 64, rate: "28.6%", rev: "$48,600", rank: 1 },
                  { name: "David Miller", isYou: false, deals: 11, calls: 52, rate: "25.0%", rev: "$42,200", rank: 2 },
                  { name: "Mark Davis", isYou: false, deals: 9, calls: 48, rate: "22.5%", rev: "$34,800", rank: 3 },
                  { name: "Sarah Jenkins", isYou: false, deals: 7, calls: 38, rate: "21.2%", rev: "$28,400", rank: 4 },
                ].map(rep => (
                  <tr
                    key={rep.name}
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
                    <td className="py-2.5 text-right font-black text-slate-900">{rep.rev}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Genre Breakdown (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-indigo-600" />
              <span>Book Genres &amp; Deal Size</span>
            </h3>
          </div>

          <div className="space-y-2.5">
            {[
              { genre: "Celebrity & Executive Memoirs", deals: 4, avg: "$4,550", rev: "$18,200", pct: "37.4%" },
              { genre: "Business & Leadership Non-Fiction", deals: 4, avg: "$3,600", rev: "$14,400", pct: "29.6%" },
              { genre: "Historical & Literary Fiction", deals: 2, avg: "$4,200", rev: "$8,400", pct: "17.3%" },
              { genre: "Self-Help & Personal Growth", deals: 4, avg: "$1,900", rev: "$7,600", pct: "15.7%" },
            ].map(g => (
              <div key={g.genre} className="p-3 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
                <div>
                  <div className="font-extrabold text-slate-900">{g.genre}</div>
                  <span className="text-[10px] text-slate-500">{g.deals} contracts • Avg: {g.avg}</span>
                </div>
                <div className="text-right">
                  <div className="font-black text-emerald-950">{g.rev}</div>
                  <span className="text-[10px] font-bold text-slate-400">{g.pct}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
