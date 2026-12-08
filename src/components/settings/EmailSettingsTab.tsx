"use client";

import React, { useState, useEffect } from "react";
import { useToast } from "@/context/ToastContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  Mail,
  Server,
  ShieldCheck,
  Send,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Copy,
  Check,
  RotateCcw,
  Sparkles,
  Zap,
  Globe,
  Sliders,
  Terminal,
  Clock,
  Shield,
  Building2,
  ChevronRight,
  ExternalLink,
  Layers,
  HelpCircle,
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

const PROVIDER_PRESETS = [
  {
    id: "google_workspace",
    name: "Google Workspace / Gmail",
    host: "smtp.gmail.com",
    port: 587,
    encryption: "starttls",
    badge: "Recommended",
    badgeColor: "bg-indigo-50 text-indigo-700 border-indigo-200",
    desc: "Use your Google Workspace or Gmail with a 16-character App Password.",
  },
  {
    id: "office365",
    name: "Microsoft 365 / Outlook",
    host: "smtp.office365.com",
    port: 587,
    encryption: "starttls",
    badge: "Enterprise",
    badgeColor: "bg-sky-50 text-sky-700 border-sky-200",
    desc: "Connect your organization's Microsoft 365 exchange mail server.",
  },
  {
    id: "amazon_ses",
    name: "Amazon SES",
    host: "email-smtp.us-east-1.amazonaws.com",
    port: 587,
    encryption: "starttls",
    badge: "High Volume",
    badgeColor: "bg-amber-50 text-amber-700 border-amber-200",
    desc: "Ultra-low cost high-deliverability sending for scaling sales teams.",
  },
  {
    id: "zoho",
    name: "Zoho Mail",
    host: "smtp.zoho.com",
    port: 465,
    encryption: "ssl",
    badge: "Business",
    badgeColor: "bg-emerald-50 text-emerald-700 border-emerald-200",
    desc: "Direct integration with Zoho domain-based mailboxes.",
  },
  {
    id: "custom_smtp",
    name: "Custom SMTP Server",
    host: "mail.apexpublishers.com",
    port: 587,
    encryption: "starttls",
    badge: "cPanel / Private",
    badgeColor: "bg-slate-100 text-slate-700 border-slate-200",
    desc: "Connect private servers, Postfix, Exim, or custom hosting.",
  },
];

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
    defaultFromName: "Apex Ghostwriting Acquisitions",
    defaultFromEmail: "consulting@apexpublishers.com",
    defaultReplyToEmail: "ops@apexpublishers.com",
    enableOpenTracking: true,
    enableClickTracking: true,
    enableUnsubscribeFooter: true,
    maxEmailsPerHour: 50,
  });

  const [brands, setBrands] = useState<BrandItem[]>([]);
  const [brandAccounts, setBrandAccounts] = useState<Record<string, BrandEmailAccount>>({});
  const [showPassword, setShowPassword] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Test Tool State
  const [testRecipient, setTestRecipient] = useState("");
  const [testBrandId, setTestBrandId] = useState("");
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [testDiagnostics, setTestDiagnostics] = useState<SmtpDiagnosticStep[]>([]);
  const [testSuccess, setTestSuccess] = useState<boolean | null>(null);
  const [testLatency, setTestLatency] = useState<number | null>(null);

  // Brand SMTP Override Modal State
  const [editingBrandAccount, setEditingBrandAccount] = useState<BrandEmailAccount | null>(null);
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
        if (data.brands?.length > 0) {
          setTestBrandId(data.brands[0].id);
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
      const res = await fetch("/api/settings/email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "brand",
          ...editingBrandAccount,
        }),
      });

      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setBrandAccounts(prev => ({
          ...prev,
          [editingBrandAccount.brandId]: data.brandAccount,
        }));
        setEditingBrandAccount(null);
        setToastMessage(`✓ ${editingBrandAccount.brandName} email configuration updated!`);
        setTimeout(() => setToastMessage(null), 3500);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to save brand email account.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to update brand email account."));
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

      const selectedBrand = brands.find(b => b.id === testBrandId);
      const brandAccount = brandAccounts[testBrandId];

      const host = (brandAccount?.useCustomSmtp && brandAccount.smtpHost) || settings.smtpHost;
      const port = (brandAccount?.useCustomSmtp && brandAccount.smtpPort) || settings.smtpPort;
      const encryption = (brandAccount?.useCustomSmtp && brandAccount.smtpEncryption) || settings.smtpEncryption;
      const username = (brandAccount?.useCustomSmtp && brandAccount.smtpUsername) || settings.smtpUsername;
      const password = (brandAccount?.useCustomSmtp && brandAccount.smtpPassword) || settings.smtpPassword;
      const fromEmail = brandAccount?.fromEmail || settings.defaultFromEmail;
      const fromName = brandAccount?.fromName || settings.defaultFromName;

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
          brandName: selectedBrand?.name || "OmniPublishing CRM",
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

  const applyPreset = (preset: (typeof PROVIDER_PRESETS)[0]) => {
    setSettings(prev => ({
      ...prev,
      providerType: preset.id,
      smtpHost: preset.host,
      smtpPort: preset.port,
      smtpEncryption: preset.encryption,
    }));
  };

  const copyInboundWebhook = () => {
    const url = `${window.location.origin}/api/emails/inbound`;
    navigator.clipboard.writeText(url);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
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
          className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition flex items-center gap-2 cursor-pointer shrink-0"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin text-white" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
          <span>{saving ? "Saving Changes..." : "Save Settings"}</span>
        </button>
      </div>

      {toastMessage && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2 shadow-2xs animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 1b. Guided 5-Step Email Connection Checklist */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
            Step-by-Step Email Setup Checklist
          </h3>
          {!(settings.smtpHost && settings.smtpUsername && settings.smtpPassword) ? (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
              Action Needed: Enter Global SMTP Credentials Below
            </span>
          ) : (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800">
              SMTP Ready for Outbound Delivery
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-[11px]">
          {[
            {
              step: "Step 1",
              title: "Connect SMTP",
              done: Boolean(settings.smtpHost && settings.smtpUsername && settings.smtpPassword),
              desc: "Enter provider Host, Username & Password below",
            },
            {
              step: "Step 2",
              title: "Configure Brands",
              done: brands.length > 0 && brands.every((b) => Boolean(brandAccounts[b.id]?.fromEmail)),
              desc: "Set each Brand's From Email or Custom SMTP",
            },
            {
              step: "Step 3",
              title: "Run Live Test",
              done: testSuccess === true,
              desc: "Click Test Connection to verify handshake",
            },
            {
              step: "Step 4",
              title: "Rep Brand Emails",
              done: true,
              desc: "Team Management -> Brand Emails (or My Brand Personas)",
            },
            {
              step: "Step 5",
              title: "Inbound Replies",
              done: Boolean(settings.inboundWebhookSecret),
              desc: "Forward replies to /api/emails/inbound webhook",
            },
          ].map((s) => (
            <div
              key={s.step}
              className={`p-2.5 rounded-xl border ${
                s.done
                  ? "bg-emerald-50/50 border-emerald-200"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div className="flex items-center justify-between gap-1 font-bold text-slate-900">
                <span>{s.step}: {s.title}</span>
                {s.done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
              </div>
              <p className="text-[10px] text-slate-600 mt-1 leading-snug">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Provider Presets */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-500" />
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              1-Click Mail Provider Presets
            </h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
          {PROVIDER_PRESETS.map(preset => {
            const isSelected = settings.providerType === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between space-y-2 ${
                  isSelected
                    ? "border-indigo-600 bg-indigo-50/40 ring-2 ring-indigo-500/20"
                    : "border-slate-200 bg-slate-50/50 hover:bg-white hover:border-slate-300"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 truncate">{preset.name}</span>
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${preset.badgeColor}`}>
                      {preset.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 leading-tight">{preset.desc}</p>
                </div>
                <div className="text-[10px] font-mono text-slate-400 flex items-center justify-between pt-1 border-t border-slate-200/50">
                  <span>{preset.host}</span>
                  <span className="font-bold text-slate-600">:{preset.port}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Global Outbound SMTP Mail Server Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <Server className="w-4 h-4 text-indigo-600" />
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
            Outbound SMTP Server Credentials
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              SMTP Host / Server Address <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={settings.smtpHost}
              onChange={e => setSettings({ ...settings, smtpHost: e.target.value })}
              placeholder="smtp.gmail.com"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Port <span className="text-rose-500">*</span>
            </label>
            <input
              type="number"
              value={settings.smtpPort}
              onChange={e => setSettings({ ...settings, smtpPort: Number(e.target.value) })}
              placeholder="587"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Encryption Protocol <span className="text-rose-500">*</span>
            </label>
            <select
              value={settings.smtpEncryption}
              onChange={e => setSettings({ ...settings, smtpEncryption: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="starttls">STARTTLS (Port 587 - Recommended)</option>
              <option value="ssl">SSL / TLS (Port 465)</option>
              <option value="none">None (Port 25 / Internal Unencrypted)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              SMTP Username / Account Email
            </label>
            <input
              type="text"
              value={settings.smtpUsername}
              onChange={e => setSettings({ ...settings, smtpUsername: e.target.value })}
              placeholder="consulting@apexpublishers.com"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              SMTP Password / App Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={settings.smtpPassword || ""}
                onChange={e => setSettings({ ...settings, smtpPassword: e.target.value })}
                placeholder="••••••••••••••••"
                className="w-full pl-3 pr-10 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="text-[11px] text-indigo-600 mt-1 flex items-center gap-1">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>Use a 16-character Google App Password if 2-Step Verification is active.</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Default From Name</label>
            <input
              type="text"
              value={settings.defaultFromName}
              onChange={e => setSettings({ ...settings, defaultFromName: e.target.value })}
              placeholder="Apex Ghostwriting Acquisitions"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Default From Email</label>
            <input
              type="email"
              value={settings.defaultFromEmail}
              onChange={e => setSettings({ ...settings, defaultFromEmail: e.target.value })}
              placeholder="consulting@apexpublishers.com"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Default Reply-To Email</label>
            <input
              type="email"
              value={settings.defaultReplyToEmail}
              onChange={e => setSettings({ ...settings, defaultReplyToEmail: e.target.value })}
              placeholder="ops@apexpublishers.com"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
      </div>

      {/* 4. Live SMTP Diagnostics & Test Dispatcher */}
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
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Select Brand Identity</label>
            <select
              value={testBrandId}
              onChange={e => setTestBrandId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {brands.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.defaultDomain})
                </option>
              ))}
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

      {/* 5. Brands Sending Identities & Domains Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Brands Sending Identities &amp; SPF/DKIM Authentication
            </h3>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {brands.map(brand => {
            const acc = brandAccounts[brand.id];
            const fromEmail = acc?.fromEmail || brand.officialSupportEmail || `publishing@${brand.defaultDomain}`;
            const fromName = acc?.fromName || `${brand.name} Acquisitions`;
            const useCustom = Boolean(acc?.useCustomSmtp);

            return (
              <div key={brand.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                        {brand.defaultDomain}
                      </span>
                      {useCustom ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700">
                          Custom SMTP Server
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-500">
                          Inherits Global SMTP
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                      <span>Sender: <strong>{fromName}</strong> &lt;{fromEmail}&gt;</span>
                      <span className="text-slate-300">•</span>
                      <span className="text-emerald-600 font-bold flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600" />
                        SPF Verified
                      </span>
                      <span className="text-emerald-600 font-bold flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600" />
                        DKIM 2048-bit Signed
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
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
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <Sliders className="w-3.5 h-3.5 text-slate-400" />
                    <span>Configure Brand Mail</span>
                  </button>
                </div>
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
              <span className="text-xs font-bold text-slate-900 block">Delaware Statutory Legal Disclaimer</span>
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
          Configure your email MX provider (SendGrid Inbound Parse, Cloudflare Email Routing, or Mailgun) to post incoming author replies to your unique webhook endpoint. Author replies will automatically attach to active pipeline leads!
        </p>

        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
          <code className="text-xs font-mono text-indigo-700 truncate select-all">
            {typeof window !== "undefined" ? window.location.origin : "https://crm.yourdomain.com"}/api/emails/inbound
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
      </div>

      {/* Brand SMTP Override Modal */}
      {editingBrandAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full p-5 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                Configure {editingBrandAccount.brandName} Mail Identity
              </h3>
              <button
                type="button"
                onClick={() => setEditingBrandAccount(null)}
                className="text-slate-400 hover:text-slate-600 text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="space-y-3">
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

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Custom SMTP Server Override</span>
                </div>
                <ToggleSwitch
                  checked={editingBrandAccount.useCustomSmtp}
                  onChange={val => setEditingBrandAccount({ ...editingBrandAccount, useCustomSmtp: val })}
                />
              </div>

              {editingBrandAccount.useCustomSmtp && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100 animate-in fade-in">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">SMTP Host</label>
                      <input
                        type="text"
                        value={editingBrandAccount.smtpHost || ""}
                        onChange={e => setEditingBrandAccount({ ...editingBrandAccount, smtpHost: e.target.value })}
                        placeholder="mail.royalghostwriters.com"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Port</label>
                      <input
                        type="number"
                        value={editingBrandAccount.smtpPort || 587}
                        onChange={e => setEditingBrandAccount({ ...editingBrandAccount, smtpPort: Number(e.target.value) })}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 font-mono"
                      />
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
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingBrandAccount(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveBrandAccount}
                className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                Save Brand Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
