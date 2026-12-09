"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { safeParseResponseJson } from "@/lib/clientError";
import {
  Megaphone,
  TrendingUp,
  Target,
  Building2,
  Compass,
  Sparkles,
  Users,
} from "lucide-react";

interface AttributionVisitor {
  id: string;
  authorName: string;
  brandId?: string | null;
  brandName: string;
  referralSource?: string | null;
  searchKeyword?: string | null;
  locationCity?: string | null;
  flagEmoji?: string | null;
  intentLevel?: string | null;
  isOnline?: boolean;
  leadId?: string | null;
}

interface AttributionLead {
  id: string;
  brandId?: string | null;
  brandName?: string | null;
  referralSource?: string | null;
  searchKeyword?: string | null;
  pipelineStage: string;
  dealValue?: number | null;
}

export function MarketerAttributionView() {
  const { brands } = useAuth();
  const [visitors, setVisitors] = useState<AttributionVisitor[]>([]);
  const [leads, setLeads] = useState<AttributionLead[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [visRes, leadsRes] = await Promise.all([
          fetch("/api/radar/visitors", { cache: "no-store" }),
          fetch("/api/leads", { cache: "no-store" }),
        ]);
        const visData = await safeParseResponseJson(visRes);
        const leadData = await safeParseResponseJson(leadsRes);
        if (!active) return;
        if (visRes.ok && Array.isArray(visData?.visitors)) {
          setVisitors(visData.visitors);
        }
        if (leadsRes.ok && Array.isArray(leadData?.leads)) {
          setLeads(leadData.leads);
        }
      } catch {
        // non-blocking
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const closedDeals = useMemo(
    () => leads.filter((l) => l.pipelineStage === "Closed-Won"),
    [leads]
  );
  const closedRevenue = useMemo(
    () => closedDeals.reduce((sum, l) => sum + (Number(l.dealValue) || 0), 0),
    [closedDeals]
  );
  const onlineVisitors = useMemo(
    () => visitors.filter((v) => v.isOnline),
    [visitors]
  );

  const sourceBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        source: string;
        brands: Set<string>;
        visitors: number;
        leads: number;
        closedDeals: number;
        revenue: number;
        keywords: Set<string>;
      }
    >();

    for (const v of visitors) {
      const src = (v.referralSource || "Direct / Organic").trim();
      const entry = map.get(src) || {
        source: src,
        brands: new Set<string>(),
        visitors: 0,
        leads: 0,
        closedDeals: 0,
        revenue: 0,
        keywords: new Set<string>(),
      };
      entry.visitors += 1;
      if (v.brandName) entry.brands.add(v.brandName);
      if (v.searchKeyword) entry.keywords.add(v.searchKeyword);
      map.set(src, entry);
    }

    for (const l of leads) {
      const src = (l.referralSource || "Direct / CRM Entry").trim();
      const entry = map.get(src) || {
        source: src,
        brands: new Set<string>(),
        visitors: 0,
        leads: 0,
        closedDeals: 0,
        revenue: 0,
        keywords: new Set<string>(),
      };
      entry.leads += 1;
      if (l.brandName) entry.brands.add(l.brandName);
      if (l.searchKeyword) entry.keywords.add(l.searchKeyword);
      if (l.pipelineStage === "Closed-Won") {
        entry.closedDeals += 1;
        entry.revenue += Number(l.dealValue) || 0;
      }
      map.set(src, entry);
    }

    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue || b.leads - a.leads);
  }, [visitors, leads]);

  const keywordVisitors = useMemo(
    () => visitors.filter((v) => Boolean(v.searchKeyword?.trim())).slice(0, 8),
    [visitors]
  );

  return (
    <div className="flex-1 p-6 space-y-6 overflow-y-auto bg-slate-50/60">
      <div className="p-4 rounded-2xl bg-purple-50 border border-purple-200/90 shadow-xs flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-purple-600 text-white flex items-center justify-center font-bold shadow-xs">
            <Megaphone className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-extrabold text-purple-950">
                Inbound Traffic &amp; Campaign Attribution Radar
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-200/70 text-purple-900 border border-purple-300">
                Live DB Attribution
              </span>
            </div>
            <p className="text-xs text-purple-800/80 mt-0.5">
              Real-time website visitor sources, search keywords, and brand conversion performance.
            </p>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2">
          <span className="text-xs font-bold text-purple-900 bg-white px-3 py-1.5 rounded-xl border border-purple-200 shadow-2xs">
            {brands.length} Active Brand{brands.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Leads</span>
            <Target className="w-4 h-4 text-purple-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">{loading ? "…" : leads.length}</div>
          <span className="text-[10px] text-slate-500 block mt-1.5">
            Attributed across all active brands
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Closed-Won Revenue</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {loading ? "…" : `$${closedRevenue.toLocaleString()}`}
          </div>
          <span className="text-[10px] text-emerald-700 font-semibold block mt-1.5">
            {closedDeals.length} closed contract{closedDeals.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Tracked Sessions</span>
            <Users className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">{loading ? "…" : visitors.length}</div>
          <span className="text-[10px] text-indigo-600 font-semibold block mt-1.5">
            Unique widget sessions captured
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Online Right Now</span>
            <Compass className="w-4 h-4 text-sky-600" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">
              {loading ? "…" : onlineVisitors.length}
            </span>
            <span className="text-xs text-sky-600 font-bold bg-sky-50 px-1.5 rounded">
              Live
            </span>
          </div>
          <span className="text-[10px] text-slate-400 block mt-1.5">
            Active visitors on connected sites
          </span>
        </div>
      </div>

      <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <span>Acquisition Source &amp; Revenue Attribution</span>
          </h3>
          <span className="text-xs font-mono font-bold text-slate-500">Live PostgreSQL Data</span>
        </div>

        {sourceBreakdown.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
            No attributed visitor traffic or leads recorded yet. Connect the chat widget on your brand sites to populate attribution metrics automatically.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-2.5 px-3">Source / Campaign</th>
                  <th className="py-2.5 px-3">Brands</th>
                  <th className="py-2.5 px-3">Visitors</th>
                  <th className="py-2.5 px-3">Leads</th>
                  <th className="py-2.5 px-3">Closed Deals</th>
                  <th className="py-2.5 px-3 text-right">Closed Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sourceBreakdown.map((row) => (
                  <tr key={row.source} className="hover:bg-slate-50/60 transition">
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900">{row.source}</div>
                      {row.keywords.size > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {Array.from(row.keywords).slice(0, 3).map((kw) => (
                            <span
                              key={kw}
                              className="font-mono text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      {Array.from(row.brands).join(", ") || "—"}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-slate-700">{row.visitors}</td>
                    <td className="py-3 px-3">
                      <span className="font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                        {row.leads}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-800">{row.closedDeals}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">
                      ${row.revenue.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-sky-600" />
            <span>Inbound Search Keywords</span>
          </h3>
          <div className="space-y-2 text-xs">
            {keywordVisitors.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                No inbound search queries recorded yet. Search terms appear here automatically when visitors arrive from paid/organic search.
              </div>
            ) : (
              keywordVisitors.map((v) => (
                <div
                  key={v.id}
                  className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-mono text-indigo-700 font-bold block text-[11px]">
                      &ldquo;{v.searchKeyword}&rdquo;
                    </span>
                    <span className="text-[10px] text-slate-500 mt-0.5 block">
                      {v.flagEmoji || "🌐"} {v.authorName}
                      {v.locationCity ? ` (${v.locationCity})` : ""} on <strong>{v.brandName}</strong>
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded uppercase bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                    {v.intentLevel || "warm"}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-purple-600" />
              <span>Attribution &amp; Hand-Off Pipeline</span>
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Every visitor arriving through your embedded PublishFlow widget carries referrer,
              keyword, and brand context directly into the Sales Floor and Cold Lead Pool so
              marketing and closers share the same live pipeline numbers.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
            <span>PublishFlow Acquisition Engine</span>
            <span className="font-mono text-emerald-600 font-bold">Live Tracking Active</span>
          </div>
        </div>
      </div>
    </div>
  );
}
