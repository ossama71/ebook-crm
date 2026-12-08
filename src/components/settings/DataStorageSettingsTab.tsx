"use client";

import React, { useEffect, useState } from "react";
import {
  Database,
  HardDrive,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  PlugZap,
  Lock,
  Trash2,
  ExternalLink,
} from "lucide-react";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";

interface WorkspaceInfraStatus {
  id: string;
  slug: string;
  name: string;
  status: string;
  dbMode: "managed" | "byo_postgres";
  maskedDatabaseUrl: string | null;
  hasCustomDatabase: boolean;
  schemaVersion: string | null;
  currentSchemaVersion: string;
  migrationStatus: string;
  lastMigrationAt?: string | null;
  lastMigrationError?: string | null;
  storage: {
    provider: string;
    bucket: string;
    region: string;
    endpoint: string;
    publicBaseUrl?: string;
    accessKeyMasked: string;
  } | null;
}

export function DataStorageSettingsTab() {
  const [infra, setInfra] = useState<WorkspaceInfraStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // BYO PostgreSQL form state
  const [databaseUrl, setDatabaseUrl] = useState("");
  const [isTestingDb, setIsTestingDb] = useState(false);
  const [isSavingDb, setIsSavingDb] = useState(false);
  const [isSyncingSchema, setIsSyncingSchema] = useState(false);

  // BYO Object Storage (S3/R2) form state
  const [provider, setProvider] = useState("cloudflare_r2");
  const [bucket, setBucket] = useState("");
  const [region, setRegion] = useState("auto");
  const [endpoint, setEndpoint] = useState("");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [publicBaseUrl, setPublicBaseUrl] = useState("");
  const [isTestingStorage, setIsTestingStorage] = useState(false);
  const [isSavingStorage, setIsSavingStorage] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/settings/data-storage");
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data.workspace) {
        setInfra(data.workspace);
        if (data.workspace.storage) {
          setProvider(data.workspace.storage.provider || "cloudflare_r2");
          setBucket(data.workspace.storage.bucket || "");
          setRegion(data.workspace.storage.region || "auto");
          setEndpoint(data.workspace.storage.endpoint || "");
          setPublicBaseUrl(data.workspace.storage.publicBaseUrl || "");
        }
      } else {
        setStatusMsg({
          type: "error",
          text: await extractApiErrorMessage(res, "Unable to load data & storage status.", data),
        });
      }
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: getFriendlyErrorMessage(err, "Network error loading data & storage settings."),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const applyStoragePreset = (nextProvider: string) => {
    setProvider(nextProvider);
    if (nextProvider === "cloudflare_r2") {
      setRegion("auto");
      setEndpoint("https://<ACCOUNT_ID>.r2.cloudflarestorage.com");
    } else if (nextProvider === "aws_s3") {
      setRegion("us-east-1");
      setEndpoint("https://s3.us-east-1.amazonaws.com");
    } else if (nextProvider === "do_spaces") {
      setRegion("nyc3");
      setEndpoint("https://nyc3.digitaloceanspaces.com");
    } else if (nextProvider === "backblaze_b2") {
      setRegion("us-west-004");
      setEndpoint("https://s3.us-west-004.backblazeb2.com");
    }
  };

  const handleDbAction = async (action: "test_db" | "save_db" | "sync_schema") => {
    setStatusMsg(null);
    if (action === "test_db") setIsTestingDb(true);
    if (action === "save_db") setIsSavingDb(true);
    if (action === "sync_schema") setIsSyncingSchema(true);

    try {
      const res = await fetch("/api/settings/data-storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, databaseUrl }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setStatusMsg({
          type: "error",
          text: await extractApiErrorMessage(res, "Database action failed.", data),
        });
      } else {
        setStatusMsg({
          type: "success",
          text: data.message || "Operation completed.",
        });
        if (action === "save_db") setDatabaseUrl("");
        await loadStatus();
      }
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to complete database operation."),
      });
    } finally {
      setIsTestingDb(false);
      setIsSavingDb(false);
      setIsSyncingSchema(false);
    }
  };

  const handleStorageAction = async (action: "test_storage" | "save_storage" | "clear_storage") => {
    setStatusMsg(null);
    if (action === "test_storage") setIsTestingStorage(true);
    if (action === "save_storage" || action === "clear_storage") setIsSavingStorage(true);

    try {
      const res = await fetch("/api/settings/data-storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          provider,
          bucket,
          region,
          endpoint,
          accessKeyId,
          secretAccessKey,
          publicBaseUrl,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setStatusMsg({
          type: "error",
          text: await extractApiErrorMessage(res, "Storage action failed.", data),
        });
      } else {
        setStatusMsg({
          type: "success",
          text: data.message || "Storage configuration updated.",
        });
        if (action === "save_storage") {
          setAccessKeyId("");
          setSecretAccessKey("");
        }
        await loadStatus();
      }
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to complete storage operation."),
      });
    } finally {
      setIsTestingStorage(false);
      setIsSavingStorage(false);
    }
  };

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div
          className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs ${
            statusMsg.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {statusMsg.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          )}
          <span className="font-medium leading-relaxed">{statusMsg.text}</span>
        </div>
      )}

      {/* Workspace Summary Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-extrabold text-slate-900">
              Bring Your Own Database &amp; Object Storage (BYO-Data)
            </h3>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Connect your agency&apos;s own PostgreSQL database (Neon / Supabase / RDS) and S3-compatible bucket (Cloudflare R2 / AWS S3). All credentials are encrypted with AES-256-GCM at rest.
          </p>
        </div>
        {infra && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">
              Workspace: <span className="font-mono text-indigo-700">{infra.slug}</span>
            </span>
            <span
              className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                infra.dbMode === "byo_postgres"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {infra.dbMode === "byo_postgres" ? "BYO PostgreSQL Active" : "Platform Default DB"}
            </span>
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          Loading workspace infrastructure status...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Card 1: BYO External PostgreSQL */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-indigo-600" />
                  <span>1. External Client PostgreSQL Database</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-1">
                  Leads, chats, invoices, emails, and contracts route exclusively to your database URL.
                </p>
              </div>
              {infra?.hasCustomDatabase && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Encrypted
                </span>
              )}
            </div>

            {infra?.hasCustomDatabase && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-semibold">Schema Version</span>
                  <span className="font-mono font-bold text-slate-900">
                    {infra.schemaVersion || "pending"} ({infra.migrationStatus})
                  </span>
                </div>
                {infra.maskedDatabaseUrl && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-semibold">Host</span>
                    <span className="font-mono text-slate-700 truncate max-w-[210px]">
                      {infra.maskedDatabaseUrl}
                    </span>
                  </div>
                )}
                {infra.lastMigrationAt && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-semibold">Last Synced</span>
                    <span className="text-slate-700">
                      {new Date(infra.lastMigrationAt).toLocaleString()}
                    </span>
                  </div>
                )}
                {infra.lastMigrationError && (
                  <p className="text-rose-600 font-medium">{infra.lastMigrationError}</p>
                )}
                <button
                  type="button"
                  disabled={isSyncingSchema}
                  onClick={() => handleDbAction("sync_schema")}
                  className="mt-1 w-full py-2 px-3 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSchema ? "animate-spin" : ""}`} />
                  <span>{isSyncingSchema ? "Syncing Schema Tables..." : "Sync Latest CRM Tables Now"}</span>
                </button>
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-[11px] font-bold text-slate-700">
                PostgreSQL Connection String (SSL required)
              </label>
              <input
                type="password"
                value={databaseUrl}
                onChange={(e) => setDatabaseUrl(e.target.value)}
                placeholder="postgresql://user:password@ep-xyz.us-east-2.aws.neon.tech/neondb?sslmode=require"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white font-mono text-[11px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <p className="text-[10px] text-slate-500 leading-relaxed">
                Recommended free tiers: <span className="font-semibold text-slate-700">Neon.tech</span> or{" "}
                <span className="font-semibold text-slate-700">Supabase</span>. Rotating your DB password revokes platform access immediately.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                disabled={isTestingDb || !databaseUrl.trim()}
                onClick={() => handleDbAction("test_db")}
                className="flex-1 py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <PlugZap className="w-3.5 h-3.5 text-indigo-600" />
                <span>{isTestingDb ? "Testing SSL..." : "Test Connection"}</span>
              </button>
              <button
                type="button"
                disabled={isSavingDb || !databaseUrl.trim()}
                onClick={() => handleDbAction("save_db")}
                className="flex-1 py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{isSavingDb ? "Provisioning Tables..." : "Connect & Auto-Migrate"}</span>
              </button>
            </div>
          </div>

          {/* Card 2: BYO S3 / Cloudflare R2 Storage */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-emerald-600" />
                  <span>2. S3-Compatible File &amp; Contract Storage</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-1">
                  Uploaded manuscripts, signed PDF contracts, and chat attachments upload directly into your bucket.
                </p>
              </div>
              {infra?.storage && (
                <button
                  type="button"
                  disabled={isSavingStorage}
                  onClick={() => handleStorageAction("clear_storage")}
                  className="text-[10px] font-bold px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> Clear
                </button>
              )}
            </div>

            {infra?.storage && (
              <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-[11px] text-emerald-900 flex items-center justify-between">
                <span>
                  Active Bucket: <span className="font-mono font-bold">{infra.storage.bucket}</span> (
                  {infra.storage.provider})
                </span>
                <span className="font-mono text-[10px] text-emerald-700">
                  Key: {infra.storage.accessKeyMasked}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Provider Preset</label>
                <select
                  value={provider}
                  onChange={(e) => applyStoragePreset(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900"
                >
                  <option value="cloudflare_r2">Cloudflare R2 (Recommended)</option>
                  <option value="aws_s3">Amazon S3</option>
                  <option value="do_spaces">DigitalOcean Spaces</option>
                  <option value="backblaze_b2">Backblaze B2</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Bucket Name</label>
                <input
                  type="text"
                  value={bucket}
                  onChange={(e) => setBucket(e.target.value)}
                  placeholder="my-agency-crm-files"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">S3 Endpoint URL</label>
                <input
                  type="text"
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  placeholder="https://<account>.r2.cloudflarestorage.com"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white font-mono text-[11px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Region</label>
                <input
                  type="text"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  placeholder="auto"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Access Key ID</label>
                <input
                  type="password"
                  value={accessKeyId}
                  onChange={(e) => setAccessKeyId(e.target.value)}
                  placeholder="Enter S3 Access Key ID"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white font-mono text-[11px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Secret Access Key</label>
                <input
                  type="password"
                  value={secretAccessKey}
                  onChange={(e) => setSecretAccessKey(e.target.value)}
                  placeholder="Enter S3 Secret Key"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white font-mono text-[11px] text-slate-900"
                />
              </div>
            </div>

            <div className="flex items-center justify-end text-[11px]">
              <a
                href="https://dash.cloudflare.com/"
                target="_blank"
                rel="noreferrer"
                className="text-indigo-600 font-semibold hover:underline flex items-center gap-1"
              >
                <span>Cloudflare R2 Console</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                disabled={isTestingStorage || !bucket.trim() || !endpoint.trim() || !accessKeyId.trim() || !secretAccessKey.trim()}
                onClick={() => handleStorageAction("test_storage")}
                className="flex-1 py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <PlugZap className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isTestingStorage ? "Testing Upload..." : "Test Bucket"}</span>
              </button>
              <button
                type="button"
                disabled={isSavingStorage || !bucket.trim() || !endpoint.trim() || !accessKeyId.trim() || !secretAccessKey.trim()}
                onClick={() => handleStorageAction("save_storage")}
                className="flex-1 py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>{isSavingStorage ? "Saving..." : "Save Encrypted Bucket"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
