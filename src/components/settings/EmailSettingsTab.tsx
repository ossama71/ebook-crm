"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { EMAIL_PROVIDER_PRESETS, getEmailProviderPreset } from "@/lib/emailProviders";
import {
  Mail,
  Server,
  ShieldCheck,
  Send,
  CheckCircle2,
  Loader2,
  Eye,
  EyeOff,
  Copy,
  Check,
  Sparkles,
  Globe,
  Sliders,
  Terminal,
  Building2,
  Plus,
  Trash2,
  UserCheck,
  Pencil,
  AlertCircle,
} from "lucide-react";
import { ToggleSwitch } from "@/components/common/ToggleSwitch";

interface BrandItem {
  id: string;
  name: string;
  primaryColor: string;
  defaultDomain: string;
  officialSupportEmail?: string;
  officialPhoneDid?: string;
  legalEntityName?: string;
}

interface BrandEmailAccount {
  id: string;
  brandId: string;
  brandName: string;
  fromEmail: string;
  fromName: string;
  replyToEmail?: string;
  useCustomSmtp: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpEncryption?: string;
  smtpUsername?: string;
  smtpPassword?: string;
  spfRecord: string;
  dkimRecord: string;
  isSpfVerified: boolean;
  isDkimVerified: boolean;
}

interface EmailSettingsData {
  id: string;
  providerType: string;
  smtpHost: string;
  smtpPort: number;
  smtpEncryption: string;
  smtpUsername: string;
  smtpPassword?: string;
  defaultFromName: string;
  defaultFromEmail: string;
  defaultReplyToEmail: string;
  enableOpenTracking: boolean;
  enableClickTracking: boolean;
  enableUnsubscribeFooter: boolean;
  maxEmailsPerHour: number;
  signatureHtml?: string;
  inboundWebhookSecret?: string;
}

interface SmtpDiagnosticStep {
  step: string;
  status: "success" | "warning" | "error" | "info";
  message: string;
  timestamp: string;
}

interface BrandMailboxItem {
  id: string;
  brandId: string;
  brandName: string;
  email: string;
  fromName: string;
  replyToEmail?: string | null;
  providerType: string;
  useCustomSmtp: boolean;
  smtpHost?: string | null;
  smtpPort?: number | null;
  smtpEncryption?: string | null;
  smtpUsername?: string | null;
  smtpPassword?: string | null;
  hasSmtpPassword?: boolean;
  assignedUserId?: string | null;
  isActive: boolean;
}

interface StaffSummary {
  id: string;
  realFullName: string;
  role: string;
  assignedBrandId?: string | null;
  assignedBrandIds: string[];
  westernPersonaName?: string | null;
}

export function EmailSettingsTab() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Settings State
  const [settings, setSettings] = useState<EmailSettingsData>({
    id: "global-email-settings",
    providerType: "google_workspace",
    smtpHost: "smtp.gmail.com",
    smtpPort: 587,
    smtpEncryption: "starttls",
    smtpUsername: "",
    smtpPassword: "",
    defaultFromName: "Acquisitions Desk",
    defaultFromEmail: "",
    defaultReplyToEmail: "",
    enableOpenTracking: true,
    enableClickTracking: true,
    enableUnsubscribeFooter: true,
    maxEmailsPerHour: 50,
  });

  const [brands, setBrands] = useState<BrandItem[]>([]);
  const [brandAccounts, setBrandAccounts] = useState<Record<string, BrandEmailAccount>>({});
  const [mailboxes, setMailboxes] = useState<BrandMailboxItem[]>([]);
  const [staff, setStaff] = useState<StaffSummary[]>([]);
  const [tenantSlug, setTenantSlug] = useState<string>("omni-tenant-01");
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [rotatingWebhookSecret, setRotatingWebhookSecret] = useState(false);
  const [brandRelayPreset, setBrandRelayPreset] = useState<string>("google_workspace");

  // Test Tool State ("brand:<id>" or "mailbox:<id>")
  const [testRecipient, setTestRecipient] = useState("");
  const [testBrandId, setTestBrandId] = useState("");
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [testDiagnostics, setTestDiagnostics] = useState<SmtpDiagnosticStep[]>([]);
  const [testSuccess, setTestSuccess] = useState<boolean | null>(null);
  const [testLatency, setTestLatency] = useState<number | null>(null);

  // Brand SMTP Override Modal State
  const [editingBrandAccount, setEditingBrandAccount] = useState<BrandEmailAccount | null>(null);
  const [brandModalError, setBrandModalError] = useState<string | null>(null);
  const [skipBrandSmtpVerify, setSkipBrandSmtpVerify] = useState(false);
  const [sendBrandVerificationEmail, setSendBrandVerificationEmail] = useState(false);

  // Add / Edit Brand Email Modal State
  const [editingMailbox, setEditingMailbox] = useState<Partial<BrandMailboxItem> & { brandId: string; brandName: string } | null>(null);
  const [mailboxModalError, setMailboxModalError] = useState<string | null>(null);
  const [skipMailboxSmtpVerify, setSkipMailboxSmtpVerify] = useState(false);
  const [sendMailboxVerificationEmail, setSendMailboxVerificationEmail] = useState(false);
  const [savingMailbox, setSavingMailbox] = useState(false);
  const [assigningMailboxId, setAssigningMailboxId] = useState<string | null>(null);
  const { refreshCurrentUser, refreshEmployees } = useAuth();
  const toast = useToast();

  // Fetch Settings
  useEffect(() => {
    async function loadEmailSettings() {
      try {
        setLoading(true);
        const res = await fetch("/api/settings/email");
        const data = await safeParseResponseJson(res);
        if (!res.ok || !data?.success) {
          throw new Error(await extractApiErrorMessage(res, "Failed to load email settings.", data));
        }
        setSettings(data.settings);
        setBrands(data.brands || []);
        setBrandAccounts(data.brandAccounts || {});
        setMailboxes(data.mailboxes || []);
        setStaff((data.staff || []).filter((s: StaffSummary) => s.role !== "marketer"));
        if (data.tenantSlug) setTenantSlug(data.tenantSlug);
        if (data.mailboxes?.length > 0) {
          setTestBrandId(`mailbox:${data.mailboxes[0].id}`);
        } else if (data.brands?.length > 0) {
          setTestBrandId(`brand:${data.brands[0].id}`);
        }
      } catch (err: any) {
        console.error("Error loading email settings:", err);
        toast.error(getFriendlyErrorMessage(err, "Unable to load email settings."));
      } finally {
        setLoading(false);
      }
    }

    loadEmailSettings();
  }, [toast]);

  // Save Settings
  const handleSaveSettings = async () => {
    try {
      setSaving(true);
      const res = await fetch("/api/settings/email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });

      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        if (data.settings) setSettings(data.settings);
        setToastMessage("✓ Outbound email infrastructure settings saved successfully!");
        setTimeout(() => setToastMessage(null), 3500);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to save email settings.", data));
      }
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, "Unable to save email settings right now."));
    } finally {
      setSaving(false);
    }
  };

  // Save Brand Account Override
  const handleSaveBrandAccount = async () => {
    if (!editingBrandAccount) return;
    try {
      setSaving(true);
      setBrandModalError(null);
      const res = await fetch("/api/settings/email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "brand",
          ...editingBrandAccount,
          skipSmtpVerify: skipBrandSmtpVerify,
          sendVerificationEmail: sendBrandVerificationEmail,
        }),
      });

      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setBrandAccounts(prev => ({
          ...prev,
          [editingBrandAccount.brandId]: data.brandAccount,
        }));
        const successText = data.message || `${editingBrandAccount.brandName} email configuration updated!`;
        setEditingBrandAccount(null);
        setBrandModalError(null);
        setSkipBrandSmtpVerify(false);
        setSendBrandVerificationEmail(false);
        setToastMessage(`✓ ${successText}`);
        setTimeout(() => setToastMessage(null), 4000);
      } else {
        const msg = await extractApiErrorMessage(res, "Failed to save brand email account.", data);
        setBrandModalError(msg);
        toast.error(msg);
      }
    } catch (err) {
      const msg = getFriendlyErrorMessage(err, "Unable to update brand email account.");
      setBrandModalError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // Run Live SMTP Diagnostics Test
  const handleRunSmtpTest = async () => {
    try {
      setTestingSmtp(true);
      setTestDiagnostics([]);
      setTestSuccess(null);
      setTestLatency(null);

      const isMailboxTarget = testBrandId.startsWith("mailbox:");
      const targetRawId = testBrandId.replace(/^(mailbox:|brand:)/, "");
      const selectedMailbox = isMailboxTarget
        ? mailboxes.find((m) => m.id === targetRawId)
        : undefined;
      const effectiveBrandId = selectedMailbox ? selectedMailbox.brandId : targetRawId;
      const selectedBrand = brands.find((b) => b.id === effectiveBrandId);
      const brandAccount = brandAccounts[effectiveBrandId];

      const useMbSmtp = Boolean(selectedMailbox?.useCustomSmtp && selectedMailbox.smtpHost);
      const host = useMbSmtp
        ? selectedMailbox!.smtpHost!
        : (brandAccount?.useCustomSmtp && brandAccount.smtpHost) || settings.smtpHost;
      const port = useMbSmtp
        ? selectedMailbox!.smtpPort || 587
        : (brandAccount?.useCustomSmtp && brandAccount.smtpPort) || settings.smtpPort;
      const encryption = useMbSmtp
        ? selectedMailbox!.smtpEncryption || "starttls"
        : (brandAccount?.useCustomSmtp && brandAccount.smtpEncryption) || settings.smtpEncryption;
      const username = useMbSmtp
        ? selectedMailbox!.smtpUsername || selectedMailbox!.email
        : (brandAccount?.useCustomSmtp && brandAccount.smtpUsername) || settings.smtpUsername;
      const password = useMbSmtp
        ? selectedMailbox!.smtpPassword || ""
        : (brandAccount?.useCustomSmtp && brandAccount.smtpPassword) || settings.smtpPassword;
      const fromEmail = selectedMailbox?.email || brandAccount?.fromEmail || settings.defaultFromEmail;
      const fromName = selectedMailbox?.fromName || brandAccount?.fromName || settings.defaultFromName;

      if (!host || (!username && encryption !== "none")) {
        setTestSuccess(false);
        setTestDiagnostics([
          {
            step: "Configuration Check",
            status: "error",
            message: "No SMTP Host or Username configured yet for this mailbox or brand relay. Edit the Brand Email or Brand Relay below to add credentials.",
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);
        return;
      }

      const res = await fetch("/api/settings/email/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host,
          port,
          encryption,
          username,
          password,
          fromEmail,
          fromName,
          testRecipient: testRecipient.trim() || undefined,
          brandName: selectedBrand?.name || "PublishFlow",
          mailboxId: useMbSmtp ? selectedMailbox?.id : undefined,
          brandId: !useMbSmtp && brandAccount?.useCustomSmtp ? effectiveBrandId : undefined,
        }),
      });

      const data = await safeParseResponseJson(res);
      if (!res.ok && !data?.diagnostics?.length) {
        const msg = await extractApiErrorMessage(res, "SMTP diagnostic test failed.", data);
        setTestSuccess(false);
        setTestDiagnostics([
          {
            step: "SMTP Server Check",
            status: "error",
            message: msg,
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);
        return;
      }
      setTestDiagnostics(data?.diagnostics || []);
      setTestSuccess(Boolean(data?.success));
      setTestLatency(data?.latencyMs || null);
    } catch (err: any) {
      setTestSuccess(false);
      setTestDiagnostics([
        {
          step: "Network Exception",
          status: "error",
          message: getFriendlyErrorMessage(err, "Failed to contact diagnostic test server."),
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    } finally {
      setTestingSmtp(false);
    }
  };

  const applyPresetById = (providerId: string) => {
    const preset = getEmailProviderPreset(providerId);
    setSettings(prev => ({
      ...prev,
      providerType: preset.id,
      smtpHost: preset.host,
      smtpPort: preset.port,
      smtpEncryption: preset.encryption,
    }));
  };

  const handleSaveMailbox = async () => {
    if (!editingMailbox || !editingMailbox.email?.trim()) {
      setMailboxModalError("Please enter a valid brand email address.");
      toast.error("Please enter a valid brand email address.");
      return;
    }
    try {
      setSavingMailbox(true);
      setMailboxModalError(null);
      const res = await fetch("/api/settings/email/mailboxes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editingMailbox,
          skipSmtpVerify: skipMailboxSmtpVerify,
          sendVerificationEmail: sendMailboxVerificationEmail,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        const msg = await extractApiErrorMessage(res, "Failed to save brand email.", data);
        setMailboxModalError(msg);
        toast.error(msg);
        return;
      }
      const savedMb: BrandMailboxItem = data.mailbox;
      setMailboxes(prev => {
        const filtered = prev.filter(m => m.id !== savedMb.id);
        return [...filtered.map(m =>
          savedMb.assignedUserId && m.brandId === savedMb.brandId && m.assignedUserId === savedMb.assignedUserId
            ? { ...m, assignedUserId: null }
            : m
        ), savedMb];
      });
      setEditingMailbox(null);
      setMailboxModalError(null);
      setSkipMailboxSmtpVerify(false);
      setSendMailboxVerificationEmail(false);
      setToastMessage(`✓ ${data.message || "Brand email saved!"}`);
      setTimeout(() => setToastMessage(null), 4000);
      refreshCurrentUser().catch(() => {});
      refreshEmployees().catch(() => {});
    } catch (err) {
      const msg = getFriendlyErrorMessage(err, "Unable to save brand email.");
      setMailboxModalError(msg);
      toast.error(msg);
    } finally {
      setSavingMailbox(false);
    }
  };

  const handleAssignMailbox = async (mailbox: BrandMailboxItem, assignedUserId: string) => {
    try {
      setAssigningMailboxId(mailbox.id);
      const nextUserId = assignedUserId.trim() || null;
      const res = await fetch("/api/settings/email/mailboxes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mailboxId: mailbox.id,
          assignedUserId: nextUserId,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        toast.error(await extractApiErrorMessage(res, "Failed to update assignment.", data));
        return;
      }
      const updatedMb: BrandMailboxItem = data.mailbox;
      setMailboxes(prev =>
        prev.map(m => {
          if (m.id === updatedMb.id) return updatedMb;
          if (nextUserId && m.brandId === updatedMb.brandId && m.assignedUserId === nextUserId) {
            return { ...m, assignedUserId: null };
          }
          return m;
        })
      );
      toast.success(data.message || "Updated email assignment.");
      refreshCurrentUser().catch(() => {});
      refreshEmployees().catch(() => {});
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to assign brand email."));
    } finally {
      setAssigningMailboxId(null);
    }
  };

  const handleDeleteMailbox = async (mailbox: BrandMailboxItem) => {
    try {
      const res = await fetch(`/api/settings/email/mailboxes?id=${encodeURIComponent(mailbox.id)}`, {
        method: "DELETE",
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        toast.error(await extractApiErrorMessage(res, "Failed to delete brand email.", data));
        return;
      }
      setMailboxes(prev => {
        const remaining = prev.filter(m => m.id !== mailbox.id);
        if (testBrandId === `mailbox:${mailbox.id}`) {
          if (remaining.length > 0) {
            setTestBrandId(`mailbox:${remaining[0].id}`);
          } else if (brands.length > 0) {
            setTestBrandId(`brand:${brands[0].id}`);
          } else {
            setTestBrandId("");
          }
        }
        return remaining;
      });
      toast.success(`Removed ${mailbox.email}`);
      refreshCurrentUser().catch(() => {});
      refreshEmployees().catch(() => {});
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to remove brand email."));
    }
  };

  const getInboundWebhookUrl = () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://crm.yourdomain.com";
    return `${origin}/api/emails/inbound?tenant=${encodeURIComponent(tenantSlug)}`;
  };

  const copyInboundWebhook = () => {
    navigator.clipboard.writeText(getInboundWebhookUrl());
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  const handleRotateWebhookSecret = async () => {
    try {
      setRotatingWebhookSecret(true);
      const res = await fetch("/api/settings/email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...settings, rotateWebhookSecret: true }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data.settings) {
        setSettings(data.settings);
        setShowWebhookSecret(true);
        toast.success("Generated new inbound webhook secret.");
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to rotate webhook secret.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to rotate webhook secret."));
    } finally {
      setRotatingWebhookSecret(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 flex flex-col items-center justify-center space-y-3 bg-white rounded-2xl border border-slate-200">
        <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
        <p className="text-xs font-semibold text-slate-600">Loading email infrastructure configuration...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Header Banner & Save Action */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                Email Infrastructure &amp; SMTP Configuration
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Active Engine
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSaveSettings}
          disabled={saving}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition flex items-center gap-2 cursor-pointer shrink-0"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin text-white" /> : <CheckCircle2 className="w-3.5 h-3.5 text-indigo-100" />}
          <span>{saving ? "Saving Changes..." : "Save Settings"}</span>
        </button>
      </div>

      {toastMessage && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2 shadow-2xs animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 2. Live SMTP Diagnostics & Test Dispatcher */}
      <div className="bg-slate-900 rounded-2xl p-5 text-white shadow-md space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-indigo-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Live SMTP Handshake &amp; Delivery Workbench
            </h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Select Mailbox or Brand Relay to Test
            </label>
            <select
              value={testBrandId}
              onChange={e => setTestBrandId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {mailboxes.length > 0 && (
                <optgroup label="Individual Brand Mailboxes">
                  {mailboxes.map(mb => (
                    <option key={mb.id} value={`mailbox:${mb.id}`}>
                      {mb.brandName}: {mb.email}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Brand Default Relays">
                {brands.map(b => (
                  <option key={b.id} value={`brand:${b.id}`}>
                    {b.name} Relay ({b.defaultDomain})
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="sm:col-span-5">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Recipient Email (Optional Test Send)
            </label>
            <input
              type="email"
              value={testRecipient}
              onChange={e => setTestRecipient(e.target.value)}
              placeholder="myemail@example.com (leave blank for ping only)"
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-800 border border-slate-700 font-mono text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="button"
              onClick={handleRunSmtpTest}
              disabled={testingSmtp}
              className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {testingSmtp ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                  <span>Connecting...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5 text-indigo-200" />
                  <span>Test Connection</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Terminal Diagnostic Log Box */}
        {testDiagnostics.length > 0 && (
          <div className="mt-4 p-3.5 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs space-y-1.5 animate-in fade-in">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800/80 text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5 font-bold">
                <span className={`w-2 h-2 rounded-full ${testSuccess ? "bg-emerald-400" : "bg-rose-500"}`} />
                {testSuccess ? "DIAGNOSTIC STATUS: PASSED" : "DIAGNOSTIC STATUS: FAILED"}
              </span>
              {testLatency && <span>Round-trip latency: {testLatency}ms</span>}
            </div>

            <div className="space-y-1 pt-1 max-h-48 overflow-y-auto">
              {testDiagnostics.map((diag, idx) => (
                <div key={idx} className="flex items-start gap-2 leading-relaxed">
                  <span className="text-slate-500 text-[10px] shrink-0 font-sans">[{diag.timestamp}]</span>
                  <span
                    className={`text-[9px] font-bold px-1 py-0.2 rounded shrink-0 ${
                      diag.status === "success"
                        ? "bg-emerald-950 text-emerald-400 border border-emerald-800"
                        : diag.status === "error"
                        ? "bg-rose-950 text-rose-400 border border-rose-800"
                        : diag.status === "warning"
                        ? "bg-amber-950 text-amber-400 border border-amber-800"
                        : "bg-slate-800 text-indigo-300 border border-slate-700"
                    }`}
                  >
                    {diag.step.toUpperCase()}
                  </span>
                  <span
                    className={`${
                      diag.status === "error"
                        ? "text-rose-300 font-bold"
                        : diag.status === "success"
                        ? "text-emerald-300"
                        : "text-slate-300"
                    }`}
                  >
                    {diag.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 5. Brands Sending Identities, Mailboxes & Rep Assignment */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <div>
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Brand Emails &amp; Rep Assignments
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Add email addresses per brand and assign them to team members. Assigned emails automatically reflect in each rep&apos;s account.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {brands.map(brand => {
            const acc = brandAccounts[brand.id];
            const fromEmail = acc?.fromEmail || brand.officialSupportEmail || `publishing@${brand.defaultDomain}`;
            const fromName = acc?.fromName || `${brand.name} Acquisitions`;
            const useCustom = Boolean(acc?.useCustomSmtp);
            const brandMailboxes = mailboxes.filter(m => m.brandId === brand.id);
            const eligibleStaff = staff.filter(
              s =>
                s.role === "owner" ||
                s.assignedBrandId === brand.id ||
                s.assignedBrandIds.includes(brand.id)
            );

            return (
              <div key={brand.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/40 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white text-xs shrink-0 shadow-2xs"
                      style={{ backgroundColor: brand.primaryColor || "#4f46e5" }}
                    >
                      {brand.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-900">{brand.name}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 font-semibold">
                          {brand.defaultDomain}
                        </span>
                        {useCustom ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700">
                            Brand SMTP Configured
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                            No Brand Relay SMTP
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Default Brand Identity: <strong>{fromName}</strong> &lt;{fromEmail}&gt;
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setMailboxModalError(null);
                        setSkipMailboxSmtpVerify(false);
                        setSendMailboxVerificationEmail(false);
                        setEditingMailbox({
                          brandId: brand.id,
                          brandName: brand.name,
                          email: "",
                          fromName: `${brand.name} Representative`,
                          replyToEmail: "",
                          providerType: "google_workspace",
                          useCustomSmtp: true,
                          smtpHost: "smtp.gmail.com",
                          smtpPort: 587,
                          smtpEncryption: "starttls",
                          smtpUsername: "",
                          smtpPassword: "",
                          assignedUserId: "",
                        });
                      }}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Add Brand Email</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setBrandModalError(null);
                        setSkipBrandSmtpVerify(false);
                        setSendBrandVerificationEmail(false);
                        setEditingBrandAccount(
                          acc || {
                            id: `acc-${brand.id}`,
                            brandId: brand.id,
                            brandName: brand.name,
                            fromEmail,
                            fromName,
                            replyToEmail: fromEmail,
                            useCustomSmtp: false,
                            spfRecord: "v=spf1 include:_spf.google.com ~all",
                            dkimRecord: "k=rsa; p=MIGfMA0GCSqGSIb3...",
                            isSpfVerified: true,
                            isDkimVerified: true,
                          }
                        );
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                    >
                      <Sliders className="w-3.5 h-3.5 text-slate-400" />
                      <span>Brand Relay</span>
                    </button>
                  </div>
                </div>

                {/* Individual Brand Email Mailboxes & Rep Assignments */}
                {brandMailboxes.length === 0 ? (
                  <div className="p-3 rounded-xl border border-dashed border-slate-200 bg-white text-[11px] text-slate-500">
                    No individual brand email IDs added yet for <strong>{brand.name}</strong>. Click <strong>Add Brand Email</strong> to create emails and assign them to reps.
                  </div>
                ) : (
                  <div className="space-y-2 pt-1">
                    {brandMailboxes.map(mb => (
                      <div
                        key={mb.id}
                        className="p-3 rounded-xl bg-white border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Mail className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                            <span className="text-xs font-bold text-slate-900 font-mono">{mb.email}</span>
                            <span className="text-[11px] text-slate-500">({mb.fromName})</span>
                            {mb.useCustomSmtp ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                Dedicated SMTP ({mb.smtpHost})
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                Brand / Global SMTP
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                          <div className="flex items-center gap-1.5">
                            <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <select
                              value={mb.assignedUserId || ""}
                              disabled={assigningMailboxId === mb.id}
                              onChange={(e) => handleAssignMailbox(mb, e.target.value)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                            >
                              <option value="">Unassigned (Available)</option>
                              {eligibleStaff.map(member => (
                                <option key={member.id} value={member.id}>
                                  {member.realFullName} ({member.role === "owner" ? "Owner" : member.role.replace("_", " ")})
                                </option>
                              ))}
                            </select>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setMailboxModalError(null);
                              setSkipMailboxSmtpVerify(false);
                              setSendMailboxVerificationEmail(false);
                              setEditingMailbox({
                                ...mb,
                                smtpPassword: mb.hasSmtpPassword ? "••••••••" : "",
                              });
                            }}
                            title="Edit Brand Email"
                            className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteMailbox(mb)}
                            title="Delete Brand Email"
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50/50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 6. Deliverability, Tracking & Compliance Controls */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
            Deliverability, Tracking &amp; Legal Compliance
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-900 block">Open Rate Tracking Pixel</span>
            </div>
            <ToggleSwitch
              checked={settings.enableOpenTracking}
              onChange={val => setSettings({ ...settings, enableOpenTracking: val })}
            />
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-900 block">Click Tracking on Proposals</span>
            </div>
            <ToggleSwitch
              checked={settings.enableClickTracking}
              onChange={val => setSettings({ ...settings, enableClickTracking: val })}
            />
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-900 block">Auto-Include Unsubscribe &amp; Compliance Footer</span>
            </div>
            <ToggleSwitch
              checked={settings.enableUnsubscribeFooter}
              onChange={val => setSettings({ ...settings, enableUnsubscribeFooter: val })}
            />
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-900 block">Hourly Rate Limiter / Warm-up</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <input
                type="number"
                value={settings.maxEmailsPerHour}
                onChange={e => setSettings({ ...settings, maxEmailsPerHour: Number(e.target.value) })}
                className="w-16 px-2 py-1 text-xs rounded-lg border border-slate-200 bg-white font-mono text-center font-bold text-slate-800"
              />
              <span className="text-xs text-slate-400">/hr</span>
            </div>
          </div>
        </div>
      </div>

      {/* 7. Inbound Webhook Configuration */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-sky-600" />
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Inbound Webhook &amp; Mail Forwarding Sync
            </h3>
          </div>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          <strong>Automatic 2-Way IMAP Sync:</strong> Connected mailboxes using Hostinger, Gmail, Microsoft 365, Zoho, or cPanel are automatically polled every 15 seconds for incoming replies and new emails (when outbound port 993 is open, such as localhost or Railway Pro). For send-only relays (SendGrid, Cloudflare Email Routing, Mailgun), point incoming MX webhooks to this endpoint with the <code className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px]">x-webhook-secret</code> header.
        </p>

        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
          <code className="text-xs font-mono text-indigo-700 truncate select-all">
            {getInboundWebhookUrl()}
          </code>
          <button
            type="button"
            onClick={copyInboundWebhook}
            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition flex items-center gap-1.5 shrink-0 cursor-pointer shadow-2xs"
          >
            {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
            <span>{copiedWebhook ? "Copied!" : "Copy Endpoint"}</span>
          </button>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-slate-700 block">Webhook Signing Secret (<code className="font-mono">x-webhook-secret</code>)</span>
            <code className="text-xs font-mono text-slate-800 break-all">
              {showWebhookSecret
                ? settings.inboundWebhookSecret || "Not generated yet"
                : settings.inboundWebhookSecret
                ? "••••••••••••••••••••••••"
                : "Not generated yet"}
            </code>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowWebhookSecret((prev) => !prev)}
              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-xs flex items-center gap-1 cursor-pointer"
            >
              {showWebhookSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showWebhookSecret ? "Hide" : "Reveal"}</span>
            </button>
            <button
              type="button"
              disabled={rotatingWebhookSecret}
              onClick={handleRotateWebhookSecret}
              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              {rotatingWebhookSecret && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>Rotate Secret</span>
            </button>
          </div>
        </div>
      </div>

      {/* Brand SMTP Override Modal */}
      {editingBrandAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95">
            <div className="px-5 pt-4 pb-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900">
                Configure {editingBrandAccount.brandName} Mail Identity
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingBrandAccount(null);
                  setBrandModalError(null);
                }}
                className="text-slate-400 hover:text-slate-600 text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Brand Sender Name</label>
                  <input
                    type="text"
                    value={editingBrandAccount.fromName}
                    onChange={e => setEditingBrandAccount({ ...editingBrandAccount, fromName: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Official From Email</label>
                  <input
                    type="email"
                    value={editingBrandAccount.fromEmail}
                    onChange={e => setEditingBrandAccount({ ...editingBrandAccount, fromEmail: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reply-To Email (Optional)</label>
                <input
                  type="email"
                  value={editingBrandAccount.replyToEmail || ""}
                  onChange={e => setEditingBrandAccount({ ...editingBrandAccount, replyToEmail: e.target.value })}
                  placeholder={editingBrandAccount.fromEmail}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-800"
                />
              </div>

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Shared Brand SMTP Credentials</span>
                  <span className="text-[11px] text-slate-500">Used for any brand mailbox that inherits this brand relay.</span>
                </div>
                <ToggleSwitch
                  checked={editingBrandAccount.useCustomSmtp}
                  onChange={val => setEditingBrandAccount({ ...editingBrandAccount, useCustomSmtp: val })}
                />
              </div>

              {editingBrandAccount.useCustomSmtp && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100 animate-in fade-in">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Mail Provider Preset</label>
                    <select
                      value={brandRelayPreset}
                      onChange={e => {
                        const preset = getEmailProviderPreset(e.target.value);
                        setBrandRelayPreset(preset.id);
                        setEditingBrandAccount({
                          ...editingBrandAccount,
                          smtpHost: preset.host,
                          smtpPort: preset.port,
                          smtpEncryption: preset.encryption,
                        });
                      }}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 font-semibold cursor-pointer"
                    >
                      {EMAIL_PROVIDER_PRESETS.map(preset => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">SMTP Host</label>
                      <input
                        type="text"
                        value={editingBrandAccount.smtpHost || ""}
                        onChange={e => setEditingBrandAccount({ ...editingBrandAccount, smtpHost: e.target.value })}
                        placeholder="smtp.gmail.com"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Port</label>
                      <input
                        type="number"
                        value={editingBrandAccount.smtpPort ?? ""}
                        onChange={e =>
                          setEditingBrandAccount({
                            ...editingBrandAccount,
                            smtpPort: e.target.value ? Number(e.target.value) : undefined,
                          })
                        }
                        placeholder="587"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Encryption</label>
                      <select
                        value={editingBrandAccount.smtpEncryption || "starttls"}
                        onChange={e => setEditingBrandAccount({ ...editingBrandAccount, smtpEncryption: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white font-semibold"
                      >
                        <option value="starttls">STARTTLS (587)</option>
                        <option value="ssl">SSL (465)</option>
                        <option value="none">None (25)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Username</label>
                      <input
                        type="text"
                        value={editingBrandAccount.smtpUsername || ""}
                        onChange={e => setEditingBrandAccount({ ...editingBrandAccount, smtpUsername: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Password</label>
                      <input
                        type="password"
                        value={editingBrandAccount.smtpPassword || ""}
                        onChange={e => setEditingBrandAccount({ ...editingBrandAccount, smtpPassword: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              <SmtpSaveVerificationBox
                hasSmtpCredentials={Boolean(editingBrandAccount.useCustomSmtp)}
                targetEmail={editingBrandAccount.fromEmail || editingBrandAccount.smtpUsername || ""}
                sendVerificationEmail={sendBrandVerificationEmail}
                onToggleSendVerification={setSendBrandVerificationEmail}
                skipVerify={skipBrandSmtpVerify}
                onToggleSkipVerify={setSkipBrandSmtpVerify}
                errorMessage={brandModalError}
              />
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setEditingBrandAccount(null);
                  setBrandModalError(null);
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveBrandAccount}
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {saving
                    ? editingBrandAccount.useCustomSmtp && !skipBrandSmtpVerify
                      ? "Verifying SMTP & Saving..."
                      : "Saving..."
                    : "Save Brand Account"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Brand Email Modal */}
      {editingMailbox && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95">
            <div className="px-5 pt-4 pb-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900">
                {editingMailbox.id ? "Edit Brand Email" : `Add Brand Email — ${editingMailbox.brandName}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMailbox(null)}
                className="text-slate-400 hover:text-slate-600 text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Brand Email Address <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    value={editingMailbox.email || ""}
                    onChange={e => setEditingMailbox({ ...editingMailbox, email: e.target.value })}
                    placeholder="rep@yourbrand.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Sender Display Name</label>
                  <input
                    type="text"
                    value={editingMailbox.fromName || ""}
                    onChange={e => setEditingMailbox({ ...editingMailbox, fromName: e.target.value })}
                    placeholder="e.g. Daniel Craig"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Reply-To Email (Optional)</label>
                  <input
                    type="email"
                    value={editingMailbox.replyToEmail || ""}
                    onChange={e => setEditingMailbox({ ...editingMailbox, replyToEmail: e.target.value })}
                    placeholder="Same as Brand Email"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Assign to Representative</label>
                  <select
                    value={editingMailbox.assignedUserId || ""}
                    onChange={e => setEditingMailbox({ ...editingMailbox, assignedUserId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold text-slate-800 cursor-pointer"
                  >
                    <option value="">Unassigned (Keep in Brand Pool)</option>
                    {staff
                      .filter(
                        s =>
                          s.role === "owner" ||
                          s.assignedBrandId === editingMailbox.brandId ||
                          s.assignedBrandIds.includes(editingMailbox.brandId)
                      )
                      .map(member => (
                        <option key={member.id} value={member.id}>
                          {member.realFullName} ({member.role === "owner" ? "Owner" : member.role.replace("_", " ")})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-slate-900 block">Dedicated Mailbox SMTP Credentials</span>
                  <span className="text-[11px] text-slate-500">
                    Leave off to send using the Brand Relay or Global SMTP credentials.
                  </span>
                </div>
                <ToggleSwitch
                  checked={Boolean(editingMailbox.useCustomSmtp)}
                  onChange={val => setEditingMailbox({ ...editingMailbox, useCustomSmtp: val })}
                />
              </div>

              {editingMailbox.useCustomSmtp && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Mail Provider Preset</label>
                    <select
                      value={editingMailbox.providerType || "custom_smtp"}
                      onChange={e => {
                        const preset = getEmailProviderPreset(e.target.value);
                        setEditingMailbox({
                          ...editingMailbox,
                          providerType: preset.id,
                          smtpHost: preset.host,
                          smtpPort: preset.port,
                          smtpEncryption: preset.encryption,
                        });
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-semibold"
                    >
                      {EMAIL_PROVIDER_PRESETS.map(preset => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">SMTP Host</label>
                      <input
                        type="text"
                        value={editingMailbox.smtpHost || ""}
                        onChange={e => setEditingMailbox({ ...editingMailbox, smtpHost: e.target.value })}
                        placeholder="smtp.gmail.com"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Port</label>
                      <input
                        type="number"
                        value={editingMailbox.smtpPort ?? ""}
                        onChange={e =>
                          setEditingMailbox({
                            ...editingMailbox,
                            smtpPort: e.target.value ? Number(e.target.value) : undefined,
                          })
                        }
                        placeholder="587"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Encryption</label>
                      <select
                        value={editingMailbox.smtpEncryption || "starttls"}
                        onChange={e => setEditingMailbox({ ...editingMailbox, smtpEncryption: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      >
                        <option value="starttls">STARTTLS (587)</option>
                        <option value="ssl">SSL (465)</option>
                        <option value="none">None (25)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">SMTP Username</label>
                      <input
                        type="text"
                        value={editingMailbox.smtpUsername || ""}
                        onChange={e => setEditingMailbox({ ...editingMailbox, smtpUsername: e.target.value })}
                        placeholder={editingMailbox.email || "mailbox@brand.com"}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">SMTP / App Password</label>
                      <input
                        type="password"
                        value={editingMailbox.smtpPassword || ""}
                        onChange={e => setEditingMailbox({ ...editingMailbox, smtpPassword: e.target.value })}
                        placeholder="••••••••"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              <SmtpSaveVerificationBox
                hasSmtpCredentials={Boolean(editingMailbox.useCustomSmtp)}
                targetEmail={editingMailbox.email || editingMailbox.smtpUsername || ""}
                sendVerificationEmail={sendMailboxVerificationEmail}
                onToggleSendVerification={setSendMailboxVerificationEmail}
                skipVerify={skipMailboxSmtpVerify}
                onToggleSkipVerify={setSkipMailboxSmtpVerify}
                errorMessage={null}
              />
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 space-y-2.5 shrink-0">
              {mailboxModalError && (
                <SmtpSaveVerificationBox
                  hasSmtpCredentials={Boolean(editingMailbox.useCustomSmtp)}
                  targetEmail={editingMailbox.email || editingMailbox.smtpUsername || ""}
                  sendVerificationEmail={sendMailboxVerificationEmail}
                  onToggleSendVerification={setSendMailboxVerificationEmail}
                  skipVerify={skipMailboxSmtpVerify}
                  onToggleSkipVerify={setSkipMailboxSmtpVerify}
                  errorMessage={mailboxModalError}
                  errorOnly
                />
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingMailbox(null);
                    setMailboxModalError(null);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingMailbox}
                  onClick={handleSaveMailbox}
                  className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  {savingMailbox && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {savingMailbox
                      ? editingMailbox.useCustomSmtp && !skipMailboxSmtpVerify
                        ? "Verifying SMTP & Saving..."
                        : "Saving..."
                      : "Save Brand Email"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SmtpSaveVerificationBox({
  hasSmtpCredentials,
  targetEmail,
  sendVerificationEmail,
  onToggleSendVerification,
  skipVerify,
  onToggleSkipVerify,
  errorMessage,
  errorOnly = false,
}: {
  hasSmtpCredentials: boolean;
  targetEmail: string;
  sendVerificationEmail: boolean;
  onToggleSendVerification: (v: boolean) => void;
  skipVerify: boolean;
  onToggleSkipVerify: (v: boolean) => void;
  errorMessage: string | null;
  errorOnly?: boolean;
}) {
  if ((!hasSmtpCredentials || errorOnly) && !errorMessage) return null;

  return (
    <div className="space-y-2 pt-1">
      {hasSmtpCredentials && !errorOnly && (
        <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200/80 space-y-1.5 text-[11px] text-indigo-900">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>Automatic SMTP login test runs on Save to confirm credentials work.</span>
          </div>
          <label className="flex items-center gap-2 cursor-pointer text-slate-700 font-medium pl-5">
            <input
              type="checkbox"
              checked={sendVerificationEmail}
              onChange={(e) => onToggleSendVerification(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>
              Also send a quick verification email to{" "}
              <strong className="font-mono">{targetEmail || "this address"}</strong>
            </span>
          </label>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2 text-[11px]">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="font-semibold leading-relaxed">{errorMessage}</div>
          </div>
          {hasSmtpCredentials && (
            <label className="flex items-center gap-2 cursor-pointer text-rose-800 font-semibold pl-6">
              <input
                type="checkbox"
                checked={skipVerify}
                onChange={(e) => onToggleSkipVerify(e.target.checked)}
                className="rounded border-rose-300"
              />
              <span>Skip SMTP verification &amp; save anyway (not recommended)</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
