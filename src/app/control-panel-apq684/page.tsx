"use client";

import React, { useEffect, useState } from "react";
import {
  ShieldAlert,
  Building2,
  Database,
  HardDrive,
  RefreshCw,
  Power,
  Plus,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Lock,
  Trash2,
  Edit3,
  X,
  Activity,
  Server,
} from "lucide-react";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { PublishFlowLogo } from "@/components/common/PublishFlowLogo";
import { SAAS_SLOGAN } from "@/lib/branding";

interface ControlTenantRow {
  id: string;
  slug: string;
  name: string;
  ownerName?: string;
  ownerUsername?: string;
  ownerEmail: string;
  status: "active" | "suspended" | "pending_setup";
  plan: string;
  notes?: string;
  dbMode: "managed" | "byo_postgres";
  dbHostMasked?: string;
  hasCustomDatabase: boolean;
  schemaVersion: string | null;
  migrationStatus: "synced" | "pending" | "error";
  lastMigrationAt?: string | null;
  lastMigrationError?: string | null;
  storage?: {
    provider?: string;
    bucket?: string;
  } | null;
  createdAt: string;
}

interface ControlLogRow {
  id: string;
  createdAt: string;
  tenantId?: string | null;
  tenantName?: string | null;
  action: string;
  details: string;
  status: "ok" | "warning" | "error";
}

export default function SuperAdminControlPanelPage() {
  const [authChecking, setAuthChecking] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);

  // Login / setup form
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Dashboard state
  const [tenants, setTenants] = useState<ControlTenantRow[]>([]);
  const [logs, setLogs] = useState<ControlLogRow[]>([]);
  const [currentSchemaVersion, setCurrentSchemaVersion] = useState<string>("20261208_001_init");
  const [loadingData, setLoadingData] = useState(false);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [busyTenantId, setBusyTenantId] = useState<string | null>(null);
  const [isSweepingAll, setIsSweepingAll] = useState(false);

  // Create tenant modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    slug: "",
    ownerName: "",
    ownerEmail: "",
    ownerPassword: "",
    plan: "pro",
    notes: "",
    databaseUrl: "",
  });
  const [creatingTenant, setCreatingTenant] = useState(false);

  // Edit tenant modal
  const [editingTenant, setEditingTenant] = useState<ControlTenantRow | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    plan: "pro",
    notes: "",
    databaseUrl: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const loadAuthAndData = async () => {
    setAuthChecking(true);
    try {
      const authRes = await fetch("/api/control-panel/auth");
      const authData = await safeParseResponseJson(authRes);
      if (authRes.ok && authData?.success) {
        setConfigured(Boolean(authData.configured));
        setAuthenticated(Boolean(authData.authenticated));
        setAdminEmail(authData.adminEmail || null);
        if (authData.authenticated) {
          await fetchDashboardData();
        }
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to reach control panel service."),
      });
    } finally {
      setAuthChecking(false);
    }
  };

  const fetchDashboardData = async () => {
    setLoadingData(true);
    try {
      const res = await fetch("/api/control-panel/tenants");
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setTenants(Array.isArray(data.tenants) ? data.tenants : []);
        setLogs(Array.isArray(data.activityLogs) ? data.activityLogs : []);
        if (data.currentSchemaVersion) {
          setCurrentSchemaVersion(String(data.currentSchemaVersion));
        }
      } else {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Failed to load tenant telemetry.", data),
        });
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Network error loading tenant workspaces."),
      });
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    loadAuthAndData();
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/control-panel/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: configured ? "login" : "setup",
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Authentication failed.", data),
        });
      } else {
        setConfigured(true);
        setAuthenticated(true);
        setAdminEmail(data.adminEmail || loginEmail.trim());
        setLoginPassword("");
        setBanner({
          type: "success",
          text: data.message || "Signed into Master Control Panel.",
        });
        await fetchDashboardData();
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Control panel login failed."),
      });
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/control-panel/auth", { method: "DELETE" }).catch(() => {});
    setAuthenticated(false);
    setAdminEmail(null);
    setTenants([]);
    setLogs([]);
  };

  const handleToggleStatus = async (tenant: ControlTenantRow) => {
    setBanner(null);
    setBusyTenantId(tenant.id);
    const nextStatus = tenant.status === "suspended" ? "active" : "suspended";
    try {
      const res = await fetch(`/api/control-panel/tenants/${tenant.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Failed to update tenant status.", data),
        });
      } else {
        setBanner({
          type: "success",
          text:
            nextStatus === "suspended"
              ? `Suspended "${tenant.name}". Active sessions and external DB pooling disconnected immediately.`
              : `Reactivated "${tenant.name}".`,
        });
        await fetchDashboardData();
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Failed to change workspace status."),
      });
    } finally {
      setBusyTenantId(null);
    }
  };

  const handleMigrateSingle = async (tenant: ControlTenantRow) => {
    setBanner(null);
    setBusyTenantId(tenant.id);
    try {
      const res = await fetch("/api/control-panel/migrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: tenant.id, force: true }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Migration failed.", data),
        });
      } else {
        setBanner({
          type: "success",
          text: `Schema for "${tenant.name}" synced cleanly to ${data.result?.currentVersion || currentSchemaVersion}.`,
        });
      }
      await fetchDashboardData();
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to run migration."),
      });
    } finally {
      setBusyTenantId(null);
    }
  };

  const handleSweepAllMigrations = async (force: boolean) => {
    setBanner(null);
    setIsSweepingAll(true);
    try {
      const res = await fetch("/api/control-panel/migrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Schema sweep failed.", data),
        });
      } else {
        setBanner({
          type: "success",
          text: `Schema sweep completed: ${data.checked || 0} external DBs checked, ${data.updated || 0} updated, ${data.failed || 0} failed.`,
        });
      }
      await fetchDashboardData();
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to execute schema sweep."),
      });
    } finally {
      setIsSweepingAll(false);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setCreatingTenant(true);
    try {
      const res = await fetch("/api/control-panel/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createForm),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Failed to provision workspace.", data),
        });
      } else {
        setShowCreateModal(false);
        setCreateForm({
          name: "",
          slug: "",
          ownerName: "",
          ownerEmail: "",
          ownerPassword: "",
          plan: "pro",
          notes: "",
          databaseUrl: "",
        });
        setBanner({
          type: "success",
          text: `Agency workspace "${data.tenant?.name}" provisioned and owner login enabled.`,
        });
        await fetchDashboardData();
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to provision agency."),
      });
    } finally {
      setCreatingTenant(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant) return;
    setBanner(null);
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/control-panel/tenants/${editingTenant.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editForm),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Failed to save workspace changes.", data),
        });
      } else {
        setEditingTenant(null);
        setBanner({
          type: "success",
          text: `Updated "${editingTenant.name}" successfully.`,
        });
        await fetchDashboardData();
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to update workspace."),
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteTenant = async (tenant: ControlTenantRow) => {
    if (tenant.id === "omni-tenant-01") return;
    setBanner(null);
    setBusyTenantId(tenant.id);
    try {
      const res = await fetch(`/api/control-panel/tenants/${tenant.id}`, {
        method: "DELETE",
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Failed to delete workspace.", data),
        });
      } else {
        setBanner({
          type: "success",
          text: `Deleted workspace "${tenant.name}".`,
        });
        await fetchDashboardData();
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to remove workspace."),
      });
    } finally {
      setBusyTenantId(null);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm font-semibold">
          <span className="w-4 h-4 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
          <span>Verifying Master Control Plane...</span>
        </div>
      </div>
    );
  }

  // AUTH / BOOTSTRAP VIEW
  if (!authenticated) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-black tracking-tight text-white">
                {configured ? "SaaS Control Panel Login" : "Initialize Super Admin"}
              </h1>
              <p className="text-xs text-slate-400">
                {configured
                  ? "Restricted operator cockpit for tenant licensing & DB orchestration."
                  : "Create the initial Super Admin operator credentials for this deployment."}
              </p>
            </div>
          </div>

          {banner && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                banner.type === "success"
                  ? "bg-emerald-950/60 border-emerald-700/60 text-emerald-300"
                  : "bg-rose-950/60 border-rose-700/60 text-rose-300"
              }`}
            >
              {banner.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{banner.text}</span>
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                Operator Email
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="admin@yourdomain.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                {configured ? "Master Password" : "Create Master Password (min 6 chars)"}
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {authSubmitting
                  ? "Authenticating..."
                  : configured
                  ? "Unlock Control Panel"
                  : "Initialize & Enter Control Panel"}
              </span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const activeCount = tenants.filter((t) => t.status === "active").length;
  const pendingCount = tenants.filter((t) => t.status === "pending_setup").length;
  const suspendedCount = tenants.filter((t) => t.status === "suspended").length;
  const externalCount = tenants.filter((t) => t.dbMode === "byo_postgres").length;
  const needsSyncCount = tenants.filter(
    (t) =>
      t.dbMode === "byo_postgres" &&
      (t.migrationStatus === "error" || t.schemaVersion !== currentSchemaVersion)
  ).length;

  const handleApproveTenant = async (tenant: ControlTenantRow) => {
    setBanner(null);
    setBusyTenantId(tenant.id);
    try {
      const res = await fetch(`/api/control-panel/tenants/${tenant.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "active" }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setBanner({
          type: "error",
          text: await extractApiErrorMessage(res, "Failed to approve company workspace.", data),
        });
      } else {
        setBanner({
          type: "success",
          text: `Approved "${tenant.name}". Owner (@${tenant.ownerUsername || tenant.ownerEmail}) can now sign in and set up their workspace.`,
        });
        await fetchDashboardData();
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: getFriendlyErrorMessage(err, "Unable to approve company workspace."),
      });
    } finally {
      setBusyTenantId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 overflow-y-auto p-6 lg:p-8 space-y-6">
      {/* Top Operator Bar */}
      <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-slate-800">
        <div className="flex items-center gap-4">
          <PublishFlowLogo size={40} dark subtitle={SAAS_SLOGAN} />
          <div className="h-8 w-px bg-slate-800 hidden sm:block" />
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                Master SaaS Control Panel
              </h1>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-mono">
                Schema: {currentSchemaVersion}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Signed in as <span className="text-slate-200 font-semibold">{adminEmail}</span> &bull; Approval Gate &amp; Zero-Trust Orchestrator
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isSweepingAll}
            onClick={() => handleSweepAllMigrations(false)}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isSweepingAll ? "animate-spin" : ""}`} />
            <span>{isSweepingAll ? "Sweeping DBs..." : "Sync Outdated DBs"}</span>
          </button>

          <button
            type="button"
            disabled={isSweepingAll}
            onClick={() => handleSweepAllMigrations(true)}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5 text-indigo-400" />
            <span>Force Verify All</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-indigo-600/20"
          >
            <Plus className="w-4 h-4" />
            <span>Provision Agency</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-rose-950/60 border border-slate-800 hover:border-rose-700 text-xs font-bold text-slate-300 hover:text-rose-300 flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto space-y-6">
        {banner && (
          <div
            className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
              banner.type === "success"
                ? "bg-emerald-950/50 border-emerald-700/60 text-emerald-200"
                : "bg-rose-950/50 border-rose-700/60 text-rose-200"
            }`}
          >
            {banner.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            )}
            <span className="font-medium leading-relaxed">{banner.text}</span>
          </div>
        )}

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Companies</div>
            <div className="text-2xl font-black text-white mt-1">{tenants.length}</div>
            <div className="text-[11px] text-slate-400 mt-1">{externalCount} BYO external PostgreSQL</div>
          </div>
          <div className="bg-slate-900/90 border border-amber-500/30 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-amber-300 uppercase tracking-wider">Pending Approval</div>
            <div className="text-2xl font-black text-amber-400 mt-1">{pendingCount}</div>
            <div className="text-[11px] text-slate-400 mt-1">Awaiting admin review</div>
          </div>
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Active Workspaces</div>
            <div className="text-2xl font-black text-emerald-400 mt-1">{activeCount}</div>
            <div className="text-[11px] text-slate-400 mt-1">Approved &amp; serving teams</div>
          </div>
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Suspended / Locked</div>
            <div className="text-2xl font-black text-rose-400 mt-1">{suspendedCount}</div>
            <div className="text-[11px] text-slate-400 mt-1">Immediate login &amp; API cutoff</div>
          </div>
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Pending / Failed Sync</div>
            <div className="text-2xl font-black text-amber-400 mt-1">{needsSyncCount}</div>
            <div className="text-[11px] text-slate-400 mt-1">Auto-swept daily &amp; on startup</div>
          </div>
        </div>

        {/* Workspaces Table */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-400" />
              <span>Company Workspaces &amp; Applications ({tenants.length})</span>
            </h2>
            {loadingData && <span className="text-xs text-slate-400">Refreshing...</span>}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400 bg-slate-950/50">
                  <th className="py-3 px-4">Company &amp; Owner</th>
                  <th className="py-3 px-4">Approval &amp; Plan</th>
                  <th className="py-3 px-4">Database &amp; Storage</th>
                  <th className="py-3 px-4">Schema State</th>
                  <th className="py-3 px-4 text-right">Operator Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {tenants.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-white flex items-center gap-2">
                        <span>{t.name}</span>
                        {t.id === "omni-tenant-01" && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                            ROOT
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                        {t.ownerUsername ? `@${t.ownerUsername}` : t.slug}
                        {t.ownerEmail && !t.ownerEmail.endsWith(".publishflow") ? ` • ${t.ownerEmail}` : ""}
                      </div>
                      {t.notes && (
                        <div className="text-[11px] text-amber-300/90 mt-1">{t.notes}</div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                          t.status === "active"
                            ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                            : t.status === "pending_setup"
                            ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            t.status === "active"
                              ? "bg-emerald-400"
                              : t.status === "pending_setup"
                              ? "bg-amber-400 animate-pulse"
                              : "bg-rose-400"
                          }`}
                        />
                        {t.status === "pending_setup" ? "PENDING APPROVAL" : t.status.toUpperCase()}
                      </span>
                      <div className="text-[11px] text-slate-400 mt-1 uppercase">{t.plan}</div>
                    </td>

                    <td className="py-3.5 px-4 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Database className="w-3.5 h-3.5 text-indigo-400" />
                        <span className="font-semibold text-slate-200">
                          {t.dbMode === "byo_postgres" ? `BYO Postgres (${t.dbHostMasked || "configured"})` : "Managed Default DB"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                        <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                        <span>
                          {t.storage?.bucket
                            ? `${t.storage.provider}: ${t.storage.bucket}`
                            : "Local Disk / Default Storage"}
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-mono font-bold text-slate-200 text-[11px]">
                        {t.schemaVersion || (t.dbMode === "managed" ? "managed" : "pending")}
                      </div>
                      <div
                        className={`text-[11px] font-semibold mt-0.5 ${
                          t.migrationStatus === "synced"
                            ? "text-emerald-400"
                            : t.migrationStatus === "error"
                            ? "text-rose-400"
                            : "text-amber-400"
                        }`}
                      >
                        {t.migrationStatus}
                      </div>
                      {t.lastMigrationError && (
                        <div className="text-[10px] text-rose-300 max-w-xs truncate" title={t.lastMigrationError}>
                          {t.lastMigrationError}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-2">
                        {t.dbMode === "byo_postgres" && (
                          <button
                            type="button"
                            disabled={busyTenantId === t.id}
                            onClick={() => handleMigrateSingle(t)}
                            title="Run schema migration on this client's external database"
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${busyTenantId === t.id ? "animate-spin" : ""}`} />
                            <span>Sync DB</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setEditingTenant(t);
                            setEditForm({
                              name: t.name,
                              plan: t.plan,
                              notes: t.notes || "",
                              databaseUrl: "",
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>

                        {t.id !== "omni-tenant-01" && (
                          <>
                            {t.status === "pending_setup" ? (
                              <button
                                type="button"
                                disabled={busyTenantId === t.id}
                                onClick={() => handleApproveTenant(t)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Approve</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyTenantId === t.id}
                                onClick={() => handleToggleStatus(t)}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                  t.status === "suspended"
                                    ? "bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30"
                                    : "bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30"
                                }`}
                              >
                                <Power className="w-3 h-3" />
                                <span>{t.status === "suspended" ? "Activate" : "Suspend"}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={busyTenantId === t.id}
                              onClick={() => handleDeleteTenant(t)}
                              title={t.status === "pending_setup" ? "Decline & remove application" : "Remove tenant metadata from control plane"}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/50 text-slate-400 hover:text-rose-300 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Activity & Migration Audit Log */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span>Control Plane Audit &amp; Auto-Migration Log</span>
            </h2>
            <span className="text-[11px] text-slate-400">Latest {logs.length} events</span>
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70">
            {logs.length === 0 ? (
              <div className="p-5 text-xs text-slate-500">No events logged yet.</div>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="px-5 py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] font-bold text-indigo-300">{log.action}</span>
                    {log.tenantName && (
                      <span className="text-[11px] text-slate-400 ml-1.5">[{log.tenantName}]</span>
                    )}
                    <span className="text-slate-300 ml-2">{log.details}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-[11px]">
                    <span
                      className={`font-bold ${
                        log.status === "error"
                          ? "text-rose-400"
                          : log.status === "ok"
                          ? "text-emerald-400"
                          : "text-amber-400"
                      }`}
                    >
                      {log.status}
                    </span>
                    <span className="text-slate-500 font-mono">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Create Agency Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Provision New Agency Workspace</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTenant} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Agency Name</label>
                  <input
                    required
                    value={createForm.name}
                    onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                    placeholder="Beacon Literary Agency"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Workspace Slug</label>
                  <input
                    value={createForm.slug}
                    onChange={(e) => setCreateForm({ ...createForm, slug: e.target.value })}
                    placeholder="beacon-literary"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Owner Name</label>
                  <input
                    required
                    value={createForm.ownerName}
                    onChange={(e) => setCreateForm({ ...createForm, ownerName: e.target.value })}
                    placeholder="Sarah Jenkins"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Owner Email</label>
                  <input
                    type="email"
                    required
                    value={createForm.ownerEmail}
                    onChange={(e) => setCreateForm({ ...createForm, ownerEmail: e.target.value })}
                    placeholder="owner@beaconagency.com"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Initial Password</label>
                  <input
                    type="password"
                    required
                    minLength={5}
                    value={createForm.ownerPassword}
                    onChange={(e) => setCreateForm({ ...createForm, ownerPassword: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Plan</label>
                  <select
                    value={createForm.plan}
                    onChange={(e) => setCreateForm({ ...createForm, plan: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="starter">Starter</option>
                    <option value="pro">Pro</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Client BYO PostgreSQL URL (optional — auto-migrates immediately)
                </label>
                <input
                  type="password"
                  value={createForm.databaseUrl}
                  onChange={(e) => setCreateForm({ ...createForm, databaseUrl: e.target.value })}
                  placeholder="postgresql://user:pass@ep-host.neon.tech/neondb?sslmode=require"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Billing / Retainer Notes</label>
                <input
                  value={createForm.notes}
                  onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })}
                  placeholder="$299/mo due 1st of month"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingTenant}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {creatingTenant ? "Provisioning..." : "Provision Agency"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Tenant Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Edit {editingTenant.name}</h3>
              <button
                type="button"
                onClick={() => setEditingTenant(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Agency Name</label>
                <input
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Plan</label>
                <select
                  value={editForm.plan}
                  onChange={(e) => setEditForm({ ...editForm, plan: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                >
                  <option value="starter">Starter</option>
                  <option value="pro">Pro</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Billing Notes</label>
                <input
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Set / Rotate PostgreSQL URL (optional)
                </label>
                <input
                  type="password"
                  value={editForm.databaseUrl}
                  onChange={(e) => setEditForm({ ...editForm, databaseUrl: e.target.value })}
                  placeholder="Leave blank to keep existing database connection"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white font-mono text-[11px]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTenant(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
