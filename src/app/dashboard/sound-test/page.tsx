"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Volume2,
  VolumeX,
  Trash2,
  FlaskConical,
  Clock,
  Bell,
  Mail,
  MessageSquare,
  Users,
  Phone,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  PauseCircle,
  Ban,
} from "lucide-react";
import {
  SoundDebugEntry,
  clearSoundDebugLogs,
  getSoundDebugLogs,
  getSoundState,
  playVisitorOnlineAlert,
  playNewMessageAlert,
  subscribeSoundLogs,
  subscribeSoundState,
  toggleSoundMuted,
  unlockAudioManually,
} from "@/utils/audioAlerts";

function formatTimeAgo(ts: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 3) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function getCategoryMeta(cat: SoundDebugEntry["category"]) {
  switch (cat) {
    case "visitor":
      return { label: "Visitor", Icon: Users, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "message":
      return { label: "Message", Icon: MessageSquare, cls: "bg-indigo-50 text-indigo-700 border-indigo-200" };
    case "email":
      return { label: "Inbound Email", Icon: Mail, cls: "bg-sky-50 text-sky-700 border-sky-200" };
    case "chat":
      return { label: "New Chat", Icon: MessageSquare, cls: "bg-violet-50 text-violet-700 border-violet-200" };
    case "csat":
      return { label: "CSAT Alert", Icon: AlertTriangle, cls: "bg-rose-50 text-rose-700 border-rose-200" };
    case "call":
      return { label: "Voice Call", Icon: Phone, cls: "bg-amber-50 text-amber-800 border-amber-200" };
    case "preview":
      return { label: "Settings Preview", Icon: Sparkles, cls: "bg-slate-100 text-slate-700 border-slate-200" };
    default:
      return { label: "Test", Icon: Bell, cls: "bg-slate-100 text-slate-700 border-slate-200" };
  }
}

function getOutcomeBadge(outcome: SoundDebugEntry["outcome"]) {
  switch (outcome) {
    case "played":
      return { label: "Played", Icon: CheckCircle2, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "muted":
      return { label: "Muted", Icon: VolumeX, cls: "bg-rose-50 text-rose-700 border-rose-200" };
    case "debounced":
      return { label: "Debounced", Icon: PauseCircle, cls: "bg-amber-50 text-amber-800 border-amber-200" };
    case "blocked":
      return { label: "Autoplay Blocked", Icon: Ban, cls: "bg-orange-50 text-orange-800 border-orange-200" };
  }
}

export default function SoundTestPage() {
  const [logs, setLogs] = useState<SoundDebugEntry[]>([]);
  const [soundState, setSoundState] = useState<{ ready: boolean; muted: boolean }>({
    ready: false,
    muted: false,
  });
  const [filter, setFilter] = useState<"all" | "played" | "muted" | "debounced">("all");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setLogs(getSoundDebugLogs());
    setSoundState(getSoundState());
    const unsubLogs = subscribeSoundLogs(setLogs);
    const unsubState = subscribeSoundState(setSoundState);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      unsubLogs();
      unsubState();
      clearInterval(tick);
    };
  }, []);

  const filteredLogs = useMemo(() => {
    if (filter === "all") return logs;
    return logs.filter((l) => l.outcome === filter);
  }, [logs, filter]);

  const counts = useMemo(
    () => ({
      all: logs.length,
      played: logs.filter((l) => l.outcome === "played").length,
      muted: logs.filter((l) => l.outcome === "muted").length,
      debounced: logs.filter((l) => l.outcome === "debounced").length,
    }),
    [logs]
  );

  return (
    <div className="max-w-5xl mx-auto space-y-4 pb-8">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
            <FlaskConical className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base font-extrabold text-slate-900">
                Sound Alert Activity Log
              </h1>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                Temporary Testing Tab
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Records every notification sound trigger in this browser with its exact reason, detail, outcome, and time ago.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => toggleSoundMuted()}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer active:scale-[0.98] ${
              soundState.muted
                ? "bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700"
                : "bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700"
            }`}
          >
            {soundState.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{soundState.muted ? "Muted — Click to Unmute" : "Sound Active — Click to Mute"}</span>
          </button>

          {!soundState.ready && !soundState.muted && (
            <button
              type="button"
              onClick={() => unlockAudioManually()}
              className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold cursor-pointer"
            >
              Unlock Browser Audio
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              playNewMessageAlert("chime_pulse", "Test Brand", {
                reason: "Manual test message chime",
                detail: "Triggered from Sound Log testing tab",
                source: "manual",
                categoryOverride: "test",
                bypassDebounce: true,
              })
            }
            className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shadow-xs flex items-center gap-1.5"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Test Chime</span>
          </button>

          <button
            type="button"
            onClick={() =>
              playVisitorOnlineAlert("doorbell", "Test Brand", {
                reason: "Manual test visitor doorbell",
                detail: "Triggered from Sound Log testing tab",
                source: "manual",
                categoryOverride: "test",
                bypassDebounce: true,
              })
            }
            className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
          >
            Test Doorbell
          </button>

          <button
            type="button"
            onClick={() => clearSoundDebugLogs()}
            className="px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-600 hover:text-rose-700 text-xs font-bold cursor-pointer flex items-center gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 px-4 py-2.5 shadow-2xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: "all", label: `All (${counts.all})` },
              { id: "played", label: `Played (${counts.played})` },
              { id: "muted", label: `Muted (${counts.muted})` },
              { id: "debounced", label: `Debounced (${counts.debounced})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                filter === f.id
                  ? "bg-indigo-600 text-white shadow-2xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <span className="text-[11px] font-medium text-slate-500">
          Browser Audio:{" "}
          <strong className={soundState.ready ? "text-emerald-700" : "text-amber-700"}>
            {soundState.ready ? "Unlocked & Ready" : "Waiting for interaction / Fallback WAV"}
          </strong>
        </span>
      </div>

      {/* Event List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {filteredLogs.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-2">
            <Volume2 className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-800">No sound events recorded yet</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Whenever any alert sound plays (or gets muted/debounced) anywhere in the dashboard, it appears here right away with the exact reason and elapsed time.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredLogs.map((entry) => {
              const cat = getCategoryMeta(entry.category);
              const out = getOutcomeBadge(entry.outcome);
              const CatIcon = cat.Icon;
              const OutIcon = out.Icon;
              const exactTime = new Date(entry.timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              });

              return (
                <div
                  key={entry.id}
                  className="px-4 py-3 hover:bg-slate-50/80 transition flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${out.cls}`}
                      >
                        <OutIcon className="w-3 h-3 shrink-0" />
                        <span>{out.label}</span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${cat.cls}`}
                      >
                        <CatIcon className="w-3 h-3 shrink-0" />
                        <span>{cat.label}</span>
                      </span>
                      <span className="text-xs font-extrabold text-slate-900">
                        {entry.reason}
                      </span>
                      {entry.brandName && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                          {entry.brandName}
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-2">
                      {entry.detail && <span className="break-words">{entry.detail}</span>}
                      <span className="text-[10px] font-mono text-slate-400">
                        Tone: {entry.presetLabel} &bull; Source: {entry.source}
                      </span>
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end gap-2 sm:gap-0.5 shrink-0 text-right">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{formatTimeAgo(entry.timestamp, nowMs)}</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">{exactTime}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
