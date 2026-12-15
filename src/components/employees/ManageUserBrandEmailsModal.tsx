"use client";

import React, { useState, useEffect } from "react";
import { StaffUser } from "@/types/auth";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { EMAIL_PROVIDER_PRESETS, getEmailProviderPreset } from "@/lib/emailProviders";
import {
  X,
  Mail,
  Phone,
  UserCheck,
  Server,
  Save,
  Check,
  Loader2,
  Send,
  Plus,
  Trash2,
  AlertCircle,
} from "lucide-react";

interface ManageUserBrandEmailsModalProps {
  user: StaffUser | null;
  isOpen: boolean;
  onClose: () => void;
}

interface BrandMailboxOption {
  id: string;
  brandId: string;
  email: string;
  fromName: string;
  providerType?: string;
  useCustomSmtp: boolean;
  smtpHost?: string | null;
  smtpPort?: number | null;
  smtpEncryption?: string | null;
  smtpUsername?: string | null;
  hasSmtpPassword?: boolean;
  assignedUserId?: string | null;
}

interface PersonaFormRow {
  brandId: string;
  brandName: string;
  defaultDomain: string;
  primaryColor: string;
  pseudonymName: string;
  pseudonymTitle: string;
  virtualPhoneDid: string;
  selectedMailboxId: string;
  isAddingNewEmail: boolean;
  brandEmail: string;
  providerType: string;
  useCustomSmtp: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpEncryption: string;
  smtpUsername: string;
  smtpPassword: string;
  skipSmtpVerify?: boolean;
  smtpError?: string | null;
}

export function ManageUserBrandEmailsModal({
  user,
  isOpen,
  onClose,
}: ManageUserBrandEmailsModalProps) {
  const { brands, refreshEmployees, currentUser, refreshCurrentUser } = useAuth();
  const toast = useToast();

  const [rows, setRows] = useState<PersonaFormRow[]>([]);
  const [brandMailboxes, setBrandMailboxes] = useState<BrandMailboxOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingBrandId, setSavingBrandId] = useState<string | null>(null);
  const [removingBrandId, setRemovingBrandId] = useState<string | null>(null);
  const [testingBrandId, setTestingBrandId] = useState<string | null>(null);
  const [savedBrandId, setSavedBrandId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !user) return;
    let active = true;

    async function loadUserPersonas() {
      if (!user) return;
      setLoading(true);
      try {
        const res = await fetch(`/api/personas?userId=${encodeURIComponent(user.id)}`);
        const data = await safeParseResponseJson(res);
        if (!active) return;
        if (!res.ok) {
          toast.error(await extractApiErrorMessage(res, "Failed to load brand identities.", data));
        }

        const targetBrands =
          data?.allowedBrands && data.allowedBrands.length > 0
            ? data.allowedBrands
            : user.role === "owner"
            ? brands
            : brands.filter(
                (b) =>
                  user.assignedBrandIds?.includes(b.id) || user.assignedBrandId === b.id
              );

        const mailboxesList: BrandMailboxOption[] = data?.brandMailboxes || [];
        setBrandMailboxes(mailboxesList);

        const personasList: any[] = data?.personas || [];
        const byBrand = new Map(personasList.map((p) => [p.brandId, p]));

        const built: PersonaFormRow[] = targetBrands.map((b: any) => {
          const existing = byBrand.get(b.id);
          const matchedMailbox = mailboxesList.find(
            (mb) =>
              mb.brandId === b.id &&
              (mb.assignedUserId === user.id ||
                (existing?.brandEmail && mb.email.toLowerCase() === existing.brandEmail.toLowerCase()))
          );
          const resolvedEmail = matchedMailbox?.email || existing?.brandEmail || "";
          return {
            brandId: b.id,
            brandName: b.name,
            defaultDomain: b.defaultDomain || "agency.com",
            primaryColor: b.primaryColor || "#4f46e5",
            pseudonymName: existing?.pseudonymName || user.westernPersonaName || user.realFullName || "",
            pseudonymTitle: existing?.pseudonymTitle || user.westernPersonaTitle || "Senior Acquisitions Specialist",
            virtualPhoneDid: existing?.virtualPhoneDid || user.virtualPhoneDid || "",
            selectedMailboxId: matchedMailbox?.id || "",
            isAddingNewEmail: false,
            brandEmail: resolvedEmail,
            providerType: matchedMailbox?.providerType || "google_workspace",
            useCustomSmtp: Boolean(matchedMailbox?.useCustomSmtp ?? existing?.useCustomSmtp),
            smtpHost: matchedMailbox?.smtpHost || existing?.smtpHost || "smtp.gmail.com",
            smtpPort: matchedMailbox?.smtpPort || existing?.smtpPort || 587,
            smtpEncryption: matchedMailbox?.smtpEncryption || existing?.smtpEncryption || "starttls",
            smtpUsername: matchedMailbox?.smtpUsername || existing?.smtpUsername || resolvedEmail,
            smtpPassword:
              matchedMailbox?.hasSmtpPassword || existing?.hasSmtpPassword ? "••••••••" : "",
          };
        });
        setRows(built);
      } catch (err) {
        if (active) toast.error(getFriendlyErrorMessage(err, "Unable to load brand identities."));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadUserPersonas();
    return () => {
      active = false;
    };
  }, [isOpen, user, brands, toast]);

  if (!isOpen || !user) return null;

  const updateRow = (brandId: string, patch: Partial<PersonaFormRow>) => {
    setRows((prev) => prev.map((r) => (r.brandId === brandId ? { ...r, ...patch } : r)));
  };

  const handleSaveRow = async (row: PersonaFormRow) => {
    if (!row.pseudonymName.trim()) {
      toast.error(`Enter a pseudonym name for ${row.brandName}`);
      return;
    }
    setSavingBrandId(row.brandId);
    updateRow(row.brandId, { smtpError: null });
    try {
      const res = await fetch("/api/personas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: user.id,
          brandId: row.brandId,
          pseudonymName: row.pseudonymName.trim(),
          pseudonymTitle: row.pseudonymTitle.trim() || "Senior Acquisitions Specialist",
          virtualPhoneDid: row.virtualPhoneDid.trim() || null,
          mailboxId: !row.isAddingNewEmail && row.selectedMailboxId ? row.selectedMailboxId : undefined,
          brandEmail: row.brandEmail.trim() || null,
          useCustomSmtp: row.useCustomSmtp,
          smtpHost: row.smtpHost,
          smtpPort: row.smtpPort,
          smtpEncryption: row.smtpEncryption,
          smtpUsername: row.smtpUsername,
          smtpPassword: row.smtpPassword,
          skipSmtpVerify: Boolean(row.skipSmtpVerify),
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        const msg = await extractApiErrorMessage(res, "Failed to save brand identity.", data);
        if (data?.smtpVerificationFailed) {
          updateRow(row.brandId, { smtpError: msg });
        }
        toast.error(msg);
        return;
      }
      setSavedBrandId(row.brandId);
      setTimeout(() => setSavedBrandId(null), 2200);
      updateRow(row.brandId, {
        isAddingNewEmail: false,
        smtpError: null,
        skipSmtpVerify: false,
        brandEmail: data.persona?.brandEmail || row.brandEmail,
      });
      toast.success(
        row.brandEmail.trim()
          ? `Assigned ${row.brandEmail.trim()} (${row.pseudonymName}) for ${row.brandName}`
          : `Saved identity for ${row.brandName}`
      );
      await refreshEmployees();
      if (currentUser?.id === user.id) {
        await refreshCurrentUser();
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to save brand identity."));
    } finally {
      setSavingBrandId(null);
    }
  };

  const handleRemoveBrandEmail = async (row: PersonaFormRow) => {
    setRemovingBrandId(row.brandId);
    try {
      const res = await fetch("/api/personas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: user.id,
          brandId: row.brandId,
          pseudonymName: row.pseudonymName.trim() || user.realFullName,
          pseudonymTitle: row.pseudonymTitle.trim() || "Senior Acquisitions Specialist",
          removeBrandEmail: true,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        toast.error(await extractApiErrorMessage(res, "Failed to remove brand email.", data));
        return;
      }
      updateRow(row.brandId, {
        selectedMailboxId: "",
        isAddingNewEmail: false,
        brandEmail: "",
        useCustomSmtp: false,
        smtpUsername: "",
        smtpPassword: "",
      });
      setBrandMailboxes((prev) =>
        prev.map((mb) =>
          mb.brandId === row.brandId && mb.assignedUserId === user.id
            ? { ...mb, assignedUserId: null }
            : mb
        )
      );
      toast.success(`Removed assigned email from ${user.realFullName} for ${row.brandName}`);
      await refreshEmployees();
      if (currentUser?.id === user.id) {
        await refreshCurrentUser();
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to remove brand email."));
    } finally {
      setRemovingBrandId(null);
    }
  };

  const handleTestRowSmtp = async (row: PersonaFormRow) => {
    const hasMaskedPassword = !row.smtpPassword || /^•+$/.test(row.smtpPassword);
    if (!row.smtpHost || !row.smtpUsername || (hasMaskedPassword && !row.selectedMailboxId)) {
      toast.error("Enter the mailbox SMTP password to test connection");
      return;
    }
    setTestingBrandId(row.brandId);
    try {
      const res = await fetch("/api/settings/email/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mailboxId: row.selectedMailboxId || undefined,
          host: row.smtpHost,
          port: row.smtpPort,
          encryption: row.smtpEncryption,
          username: row.smtpUsername,
          password: row.smtpPassword,
          fromEmail: row.brandEmail || row.smtpUsername,
          fromName: row.pseudonymName,
          brandName: row.brandName,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        toast.success(`SMTP verified for ${row.brandEmail}!`);
      } else {
        toast.error(await extractApiErrorMessage(res, "SMTP verification failed.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to test SMTP connection."));
    } finally {
      setTestingBrandId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Brand Pseudonyms &amp; Emails &mdash; {user.realFullName}
              </h3>
              <p className="text-[11px] text-slate-500">
                Assign a distinct pseudonym, phone DID, brand email, and optional dedicated mailbox login per brand.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading assigned brand identities...</span>
            </div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-600">
              Assign at least one Brand to this rep first using the <strong>Brands</strong> button.
            </div>
          ) : (
            rows.map((row) => {
              const availableBrandMailboxes = brandMailboxes.filter(
                (mb) => mb.brandId === row.brandId
              );
              return (
              <div key={row.brandId} className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-7 h-7 rounded-lg text-white font-bold flex items-center justify-center text-[11px]"
                      style={{ backgroundColor: row.primaryColor }}
                    >
                      {row.brandName.slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <span className="font-extrabold text-slate-900 block">{row.brandName}</span>
                      <span className="text-[10px] font-mono text-slate-400">{row.defaultDomain}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {row.brandEmail && (
                      <button
                        type="button"
                        disabled={removingBrandId === row.brandId}
                        onClick={() => handleRemoveBrandEmail(row)}
                        className="px-2.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs flex items-center gap-1 cursor-pointer transition"
                        title="Remove assigned email from this rep"
                      >
                        {removingBrandId === row.brandId ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                        <span>Remove Email</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={savingBrandId === row.brandId}
                      onClick={() => handleSaveRow(row)}
                      className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer transition ${
                        savedBrandId === row.brandId
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-900 hover:bg-slate-800 text-white"
                      }`}
                    >
                      {savingBrandId === row.brandId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : savedBrandId === row.brandId ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {savingBrandId === row.brandId
                          ? row.useCustomSmtp && row.isAddingNewEmail && !row.skipSmtpVerify
                            ? "Verifying..."
                            : "Saving..."
                          : savedBrandId === row.brandId
                          ? "Saved!"
                          : "Save & Assign"}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                      <UserCheck className="w-3 h-3 text-indigo-600" />
                      <span>Pseudonym Name *</span>
                    </label>
                    <input
                      type="text"
                      value={row.pseudonymName}
                      onChange={(e) => updateRow(row.brandId, { pseudonymName: e.target.value })}
                      placeholder="e.g. Mark Harry"
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Corporate Title</label>
                    <input
                      type="text"
                      value={row.pseudonymTitle}
                      onChange={(e) => updateRow(row.brandId, { pseudonymTitle: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                        <Mail className="w-3 h-3 text-emerald-600" />
                        <span>Assigned Brand Email</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          updateRow(row.brandId, {
                            isAddingNewEmail: !row.isAddingNewEmail,
                            selectedMailboxId: "",
                          })
                        }
                        className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-0.5 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{row.isAddingNewEmail ? "Pick Existing" : "Add New Email"}</span>
                      </button>
                    </div>

                    {!row.isAddingNewEmail && availableBrandMailboxes.length > 0 ? (
                      <select
                        value={row.selectedMailboxId}
                        onChange={(e) => {
                          const mb = availableBrandMailboxes.find((m) => m.id === e.target.value);
                          if (!mb) {
                            updateRow(row.brandId, {
                              selectedMailboxId: "",
                              brandEmail: "",
                              useCustomSmtp: false,
                            });
                          } else {
                            updateRow(row.brandId, {
                              selectedMailboxId: mb.id,
                              brandEmail: mb.email,
                              providerType: mb.providerType || "custom_smtp",
                              useCustomSmtp: mb.useCustomSmtp,
                              smtpHost: mb.smtpHost || "smtp.gmail.com",
                              smtpPort: mb.smtpPort || 587,
                              smtpEncryption: mb.smtpEncryption || "starttls",
                              smtpUsername: mb.smtpUsername || mb.email,
                              smtpPassword: mb.hasSmtpPassword ? "••••••••" : "",
                            });
                          }
                        }}
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900 cursor-pointer"
                      >
                        <option value="">-- No Brand Email Assigned --</option>
                        {availableBrandMailboxes.map((mb) => (
                          <option key={mb.id} value={mb.id}>
                            {mb.email} {mb.assignedUserId === user.id ? "(Current)" : mb.assignedUserId ? "(Assigned)" : "(Available)"}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="email"
                        value={row.brandEmail}
                        onChange={(e) =>
                          updateRow(row.brandId, {
                            brandEmail: e.target.value,
                            selectedMailboxId: "",
                          })
                        }
                        placeholder={`rep@${row.defaultDomain}`}
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                      <Phone className="w-3 h-3 text-slate-500" />
                      <span>Virtual Phone DID</span>
                    </label>
                    <input
                      type="text"
                      value={row.virtualPhoneDid}
                      onChange={(e) => updateRow(row.brandId, { virtualPhoneDid: e.target.value })}
                      placeholder="+1 (302) 555-0144"
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900"
                    />
                  </div>
                </div>

                {/* Optional Per-Rep Mailbox SMTP Override */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={row.useCustomSmtp}
                        onChange={(e) => updateRow(row.brandId, { useCustomSmtp: e.target.checked })}
                      />
                      <Server className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Use Dedicated Mailbox SMTP Login for {row.brandEmail || "this persona"}</span>
                    </label>
                    <span className="text-[10px] text-slate-500">
                      Leave unchecked to use Brand / Global SMTP relay
                    </span>
                  </div>

                  {row.useCustomSmtp && (
                    <div className="space-y-2 pt-1">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Mail Provider Preset</label>
                        <select
                          value={row.providerType}
                          onChange={(e) => {
                            const preset = getEmailProviderPreset(e.target.value);
                            updateRow(row.brandId, {
                              providerType: preset.id,
                              smtpHost: preset.host,
                              smtpPort: preset.port,
                              smtpEncryption: preset.encryption,
                            });
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold cursor-pointer"
                        >
                          {EMAIL_PROVIDER_PRESETS.map((preset) => (
                            <option key={preset.id} value={preset.id}>
                              {preset.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">SMTP Host</label>
                          <input
                            type="text"
                            value={row.smtpHost}
                            onChange={(e) => updateRow(row.brandId, { smtpHost: e.target.value })}
                            placeholder="smtp.gmail.com"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">Port</label>
                          <input
                            type="number"
                            value={row.smtpPort}
                            onChange={(e) => updateRow(row.brandId, { smtpPort: Number(e.target.value) })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">Encryption</label>
                          <select
                            value={row.smtpEncryption}
                            onChange={(e) => updateRow(row.brandId, { smtpEncryption: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                          >
                            <option value="starttls">STARTTLS (587)</option>
                            <option value="ssl">SSL/TLS (465)</option>
                            <option value="none">None (25)</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">Mailbox Username</label>
                          <input
                            type="text"
                            value={row.smtpUsername}
                            onChange={(e) => updateRow(row.brandId, { smtpUsername: e.target.value })}
                            placeholder={row.brandEmail}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">Mailbox App Password</label>
                          <input
                            type="password"
                            value={row.smtpPassword}
                            onChange={(e) => updateRow(row.brandId, { smtpPassword: e.target.value })}
                            placeholder="16-char App Password"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                          />
                        </div>
                        <div>
                          <button
                            type="button"
                            disabled={testingBrandId === row.brandId}
                            onClick={() => handleTestRowSmtp(row)}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                          >
                            {testingBrandId === row.brandId ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Send className="w-3 h-3" />
                            )}
                            <span>Test</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {row.smtpError && (
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5 text-[11px]">
                      <div className="flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                        <span className="font-semibold">{row.smtpError}</span>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer text-rose-800 font-semibold pl-5">
                        <input
                          type="checkbox"
                          checked={Boolean(row.skipSmtpVerify)}
                          onChange={(e) => updateRow(row.brandId, { skipSmtpVerify: e.target.checked })}
                        />
                        <span>Skip SMTP check &amp; save anyway</span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
