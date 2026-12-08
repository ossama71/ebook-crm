"use client";

import React, { useState, useEffect } from "react";
import { StaffUser } from "@/types/auth";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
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
} from "lucide-react";

interface ManageUserBrandEmailsModalProps {
  user: StaffUser | null;
  isOpen: boolean;
  onClose: () => void;
}

interface PersonaFormRow {
  brandId: string;
  brandName: string;
  defaultDomain: string;
  primaryColor: string;
  pseudonymName: string;
  pseudonymTitle: string;
  virtualPhoneDid: string;
  brandEmail: string;
  useCustomSmtp: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpEncryption: string;
  smtpUsername: string;
  smtpPassword: string;
}

export function ManageUserBrandEmailsModal({
  user,
  isOpen,
  onClose,
}: ManageUserBrandEmailsModalProps) {
  const { brands, refreshEmployees } = useAuth();
  const toast = useToast();

  const [rows, setRows] = useState<PersonaFormRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingBrandId, setSavingBrandId] = useState<string | null>(null);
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

        const personasList: any[] = data?.personas || [];
        const byBrand = new Map(personasList.map((p) => [p.brandId, p]));

        const built: PersonaFormRow[] = targetBrands.map((b: any) => {
          const existing = byBrand.get(b.id);
          const slug = (existing?.pseudonymName || user.westernPersonaName || user.realFullName || "rep")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ".")
            .replace(/^\.+|\.+$/g, "");
          return {
            brandId: b.id,
            brandName: b.name,
            defaultDomain: b.defaultDomain || "agency.com",
            primaryColor: b.primaryColor || "#4f46e5",
            pseudonymName: existing?.pseudonymName || user.westernPersonaName || "",
            pseudonymTitle: existing?.pseudonymTitle || user.westernPersonaTitle || "Senior Acquisitions Specialist",
            virtualPhoneDid: existing?.virtualPhoneDid || user.virtualPhoneDid || "",
            brandEmail: existing?.brandEmail || `${slug}@${b.defaultDomain || "agency.com"}`,
            useCustomSmtp: Boolean(existing?.useCustomSmtp),
            smtpHost: existing?.smtpHost || "smtp.gmail.com",
            smtpPort: existing?.smtpPort || 587,
            smtpEncryption: existing?.smtpEncryption || "starttls",
            smtpUsername: existing?.smtpUsername || existing?.brandEmail || "",
            smtpPassword: existing?.hasSmtpPassword ? "••••••••" : "",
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
          brandEmail: row.brandEmail.trim() || null,
          useCustomSmtp: row.useCustomSmtp,
          smtpHost: row.smtpHost,
          smtpPort: row.smtpPort,
          smtpEncryption: row.smtpEncryption,
          smtpUsername: row.smtpUsername,
          smtpPassword: row.smtpPassword,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        toast.error(await extractApiErrorMessage(res, "Failed to save brand identity.", data));
        return;
      }
      setSavedBrandId(row.brandId);
      setTimeout(() => setSavedBrandId(null), 2200);
      toast.success(`Saved ${row.pseudonymName} (${row.brandEmail}) for ${row.brandName}`);
      await refreshEmployees();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to save brand identity."));
    } finally {
      setSavingBrandId(null);
    }
  };

  const handleTestRowSmtp = async (row: PersonaFormRow) => {
    if (!row.smtpHost || !row.smtpUsername || !row.smtpPassword || /^•+$/.test(row.smtpPassword)) {
      toast.error("Enter the mailbox SMTP password to test connection");
      return;
    }
    setTestingBrandId(row.brandId);
    try {
      const res = await fetch("/api/settings/email/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Mail className="w-4 h-4 text-emerald-400" />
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
            rows.map((row) => (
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
                    <span>{savedBrandId === row.brandId ? "Saved!" : "Save Identity"}</span>
                  </button>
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
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                      <Mail className="w-3 h-3 text-emerald-600" />
                      <span>Assigned Brand Email *</span>
                    </label>
                    <input
                      type="email"
                      value={row.brandEmail}
                      onChange={(e) => updateRow(row.brandId, { brandEmail: e.target.value })}
                      placeholder={`mark@${row.defaultDomain}`}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900"
                    />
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
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-1 items-end">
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
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
