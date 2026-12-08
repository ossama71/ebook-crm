"use client";

import React from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { SAAS_NAME, SAAS_SLOGAN } from "@/lib/branding";
import { PublishFlowLogo } from "@/components/common/PublishFlowLogo";
import {
  ArrowRight,
  Sparkles,
  TrendingUp,
  Zap,
  MessageSquare,
  FileSignature,
  CreditCard,
  ShieldCheck,
  Database,
  CheckCircle2,
  BarChart3,
  Clock,
  RefreshCw,
} from "lucide-react";

function scrollSmoothlyToSection(e: React.MouseEvent<HTMLAnchorElement>, sectionId: string) {
  e.preventDefault();
  const target = document.getElementById(sectionId);
  if (!target) return;

  // Locate nearest vertical scroll container (AppShell wraps "/" in a h-screen overflow-y-auto container)
  let container: HTMLElement | null = target.parentElement;
  while (container && container !== document.body) {
    const style = window.getComputedStyle(container);
    const isScrollable =
      (style.overflowY === "auto" || style.overflowY === "scroll") &&
      container.scrollHeight > container.clientHeight;
    if (isScrollable) break;
    container = container.parentElement;
  }

  const navOffset = 72;
  const startY = container && container !== document.body ? container.scrollTop : window.scrollY;
  const targetTop =
    container && container !== document.body
      ? target.getBoundingClientRect().top - container.getBoundingClientRect().top + startY - navOffset
      : target.getBoundingClientRect().top + startY - navOffset;

  const distance = targetTop - startY;
  const duration = 620;
  let startTime: number | null = null;

  const easeInOutCubic = (t: number) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const step = (timestamp: number) => {
    if (startTime === null) startTime = timestamp;
    const elapsed = timestamp - startTime;
    const progress = Math.min(1, elapsed / duration);
    const nextY = startY + distance * easeInOutCubic(progress);

    if (container && container !== document.body) {
      container.scrollTop = nextY;
    } else {
      window.scrollTo(0, nextY);
    }

    if (progress < 1) {
      window.requestAnimationFrame(step);
    }
  };

  window.requestAnimationFrame(step);
}

export default function HomeLandingPage() {
  const { currentUser } = useAuth();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 selection:bg-indigo-500 selection:text-white">
      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <PublishFlowLogo size={36} dark subtitle={SAAS_SLOGAN} />
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-xs font-semibold text-slate-300">
            <a
              href="#outcomes"
              onClick={(e) => scrollSmoothlyToSection(e, "outcomes")}
              className="hover:text-white transition cursor-pointer"
            >
              ROI &amp; Outcomes
            </a>
            <a
              href="#workflow"
              onClick={(e) => scrollSmoothlyToSection(e, "workflow")}
              className="hover:text-white transition cursor-pointer"
            >
              Sales Acceleration
            </a>
            <a
              href="#security"
              onClick={(e) => scrollSmoothlyToSection(e, "security")}
              className="hover:text-white transition cursor-pointer"
            >
              Data Ownership
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {currentUser ? (
              <Link
                href="/dashboard/radar"
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white font-bold text-xs shadow-lg shadow-indigo-600/25 flex items-center gap-1.5 transition"
              >
                <span>Open Sales Cockpit</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-3.5 py-2 rounded-xl border border-slate-700 hover:border-slate-500 text-slate-200 hover:text-white font-bold text-xs transition"
                >
                  Sign In
                </Link>
                <Link
                  href="/login?tab=create_agency"
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white font-bold text-xs shadow-lg shadow-indigo-600/25 flex items-center gap-1.5 transition"
                >
                  <span>Apply for Agency Account</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/80">
        <div className="absolute -top-24 left-1/4 w-[500px] h-[500px] bg-indigo-600/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 right-1/4 w-[420px] h-[420px] bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative max-w-7xl mx-auto px-5 sm:px-8 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-500/10 border border-indigo-400/25 text-indigo-300 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>{SAAS_SLOGAN}</span>
            </div>

            <h1 className="text-3xl sm:text-5xl xl:text-6xl font-black tracking-tight text-white leading-[1.08]">
              Close More Author Deals.{" "}
              <span className="bg-gradient-to-r from-indigo-400 via-sky-400 to-emerald-400 bg-clip-text text-transparent">
                Multiply Revenue Per Rep.
              </span>
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
              Stop losing qualified manuscript leads to slow follow-ups and disconnected spreadsheets.{" "}
              <strong className="text-white">{SAAS_NAME}</strong> gives your self-publishing sales team AI-powered lead intelligence, instant author chat, automated follow-ups, and 1-click contracts + deposit links—turning every inquiry into measurable monthly revenue.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/login?tab=create_agency"
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white font-bold text-sm shadow-xl shadow-indigo-600/25 flex items-center gap-2 transition"
              >
                <span>Apply for Agency Account</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/login"
                className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 font-bold text-sm transition"
              >
                Sign In with Username
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs text-slate-400">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Built-in AI Copilot (Zero AI Setup)
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Multi-Brand Imprint Isolation
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Zero-Trust BYO Database Option
              </span>
            </div>
          </div>

          {/* Right ROI Impact Preview Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-slate-900/90 border border-slate-800 p-6 sm:p-7 shadow-2xl space-y-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                    Agency ROI Benchmark
                  </span>
                  <h2 className="text-base font-black text-white mt-0.5">
                    Built to Pay For Itself on Deal #1
                  </h2>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <TrendingUp className="w-5 h-5" />
                </div>
              </div>

              <div className="space-y-3.5 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800/80 flex items-start gap-3">
                  <Zap className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-white">Higher Speed-to-Lead Conversion</div>
                    <p className="text-slate-400 mt-0.5 leading-relaxed">
                      Engage authors while they are actively browsing your pricing page with live chat sneak-peek and instant voice calls.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800/80 flex items-start gap-3">
                  <RefreshCw className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-white">Zero Dropped Follow-Ups</div>
                    <p className="text-slate-400 mt-0.5 leading-relaxed">
                      Overdue lead alerts, scheduled 1-to-1 email queues, and Cold Pool reassignment recover pipeline revenue that normally leaks away.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800/80 flex items-start gap-3">
                  <BarChart3 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-white">Daily Revenue &amp; Rep Target Visibility</div>
                    <p className="text-slate-400 mt-0.5 leading-relaxed">
                      Track deposits, package quotes, and conversion velocity per rep across every publishing brand in real time.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ROI Metrics / Outcomes Strip */}
      <section id="outcomes" className="scroll-mt-20 border-b border-slate-800/80 bg-slate-900/40">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              metric: "3x Faster",
              label: "Lead Response Time",
              detail: "Real-time radar alerts, AI summary briefs, and instant rep routing eliminate slow handoffs.",
            },
            {
              metric: "2x Output",
              label: "Per Sales Representative",
              detail: "AI-assisted replies, ready email sequences, and auto-filled contracts save hours per rep daily.",
            },
            {
              metric: "Zero Leaks",
              label: "Cold Pool Recovery",
              detail: "Automatic follow-up SLAs surface neglected leads so prospects never go cold silently.",
            },
            {
              metric: "100% Yours",
              label: "Zero-Trust Data Control",
              detail: "Connect your own PostgreSQL database and S3/R2 storage so client records stay under your keys.",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-1.5"
            >
              <div className="text-2xl font-black text-indigo-400">{item.metric}</div>
              <div className="text-xs font-extrabold text-white">{item.label}</div>
              <p className="text-[11px] text-slate-400 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Core Revenue Workflows */}
      <section id="workflow" className="scroll-mt-20 max-w-7xl mx-auto px-5 sm:px-8 py-16 space-y-10">
        <div className="max-w-2xl space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
            End-to-End Revenue Engine
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Every Tool Your Publishing Sales Team Needs to Close Faster
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Replace 5 fragmented tools with one purpose-built revenue cockpit engineered for ghostwriting, editing, book marketing, and self-publishing retainers.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            {
              icon: MessageSquare,
              title: "AI Author Chat & Live Visitor Radar",
              desc: "See authors landing on your site in real time, preview typing live, start browser voice calls, and let AI summarize manuscript needs for instant closer pickup.",
            },
            {
              icon: Clock,
              title: "Follow-Up Disciplines & Cold Pool",
              desc: "Enforce response cadences, schedule timed 1-to-1 follow-ups, and recycle untouched opportunities back to active closers to lift team close rates.",
            },
            {
              icon: FileSignature,
              title: "1-Click Branded Publishing Contracts",
              desc: "Generate pre-filled publishing agreements, ghostwriting scopes, and NDAs per imprint without manual PDF editing delays.",
            },
            {
              icon: CreditCard,
              title: "Instant Deposit & Milestone Invoices",
              desc: "Send branded payment links directly inside chat or email and reconcile collected revenue by closer, package, and imprint.",
            },
            {
              icon: Sparkles,
              title: "Built-In AI Sales Assistant",
              desc: "Pre-configured platform AI drafts high-converting replies, summarizes calls and chats, and scores intent—without making your agency manage AI keys.",
            },
            {
              icon: Database,
              title: "Multi-Brand & BYO-Database Ready",
              desc: "Once your account is approved, connect your own Neon/Supabase PostgreSQL database and S3/R2 storage directly inside Settings.",
            },
          ].map((card) => (
            <div
              key={card.title}
              className="rounded-2xl bg-slate-900/70 border border-slate-800/90 p-6 space-y-3 hover:border-indigo-500/40 transition"
            >
              <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                <card.icon className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-extrabold text-white">{card.title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{card.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Bottom Investment CTA & Zero-Trust Strip */}
      <section
        id="security"
        className="scroll-mt-20 border-t border-slate-800/80 bg-gradient-to-b from-slate-900/60 to-slate-950"
      >
        <div className="max-w-5xl mx-auto px-5 sm:px-8 py-16 text-center space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-bold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Zero-Trust Architecture • 100% Data Ownership</span>
          </div>
          <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
            Ready to Turn More Manuscript Leads Into Collected Revenue?
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 max-w-2xl mx-auto leading-relaxed">
            Submit your company application in under 60 seconds. Once approved, sign in to connect your own PostgreSQL database, launch your sales team, and track every deal from inquiry to deposit.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              href="/login?tab=create_agency"
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 text-white font-bold text-sm shadow-xl flex items-center gap-2 transition"
            >
              <span>Apply for Agency Account</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/login"
              className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-sm transition"
            >
              Sign In to Existing Team
            </Link>
          </div>
          <div className="pt-6 flex flex-col items-center gap-2">
            <PublishFlowLogo size={26} dark />
            <p className="text-[11px] text-slate-500">{SAAS_SLOGAN}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
