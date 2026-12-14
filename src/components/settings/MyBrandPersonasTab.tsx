"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { BrandInfo } from "@/types/auth";
import {
  UserCheck,
  Phone,
  Mail,
  Check,
  Save,
  ShieldCheck,
  AlertCircle,
  Lock,
  Server,
} from "lucide-react";

export function MyBrandPersonasTab() {
  const { currentUser, brands, saveBrandPersona, getPersonaForBrand } = useAuth();

  const isOwner = currentUser?.role === "owner";

  // Determine brands allowed for this user
  const assignedBrands = brands.filter(
    (b) =>
      isOwner ||
      b.id === currentUser?.assignedBrandId ||
      Boolean(currentUser?.assignedBrandIds?.includes(b.id)) ||
      Boolean(currentUser?.leadAssignedBrandIds?.includes(b.id))
  );

  // Form states keyed by brandId
  const [formData, setFormData] = useState<
    Record<
      string,
      {
        pseudonymName: string;
        pseudonymTitle: string;
        virtualPhoneDid: string;
        assignedBrandEmail: string;
        useCustomSmtp: boolean;
      }
    >
  >({});

  const [savingBrandId, setSavingBrandId] = useState<string | null>(null);
  const [savedSuccessId, setSavedSuccessId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Initialize form data per brand without clobbering unsaved edits on other brand cards
  useEffect(() => {
    if (!currentUser) return;
    const safeDefaultName =
      currentUser.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
        ? currentUser.westernPersonaName
        : "";
    setFormData((prev) => {
      const next = { ...prev };
      for (const brand of assignedBrands) {
        const existing = getPersonaForBrand(brand.id);
        const prior = prev[brand.id];
        next[brand.id] = {
          pseudonymName: prior ? prior.pseudonymName : existing?.pseudonymName || safeDefaultName,
          pseudonymTitle:
            prior
              ? prior.pseudonymTitle
              : existing?.pseudonymTitle || currentUser.westernPersonaTitle || "Senior Acquisitions Specialist",
          virtualPhoneDid: prior ? prior.virtualPhoneDid : existing?.virtualPhoneDid || currentUser.virtualPhoneDid || "",
          assignedBrandEmail: existing?.brandEmail || "",
          useCustomSmtp: Boolean(existing?.useCustomSmtp),
        };
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, brands]);

  const handleChange = (
    brandId: string,
    field: "pseudonymName" | "pseudonymTitle" | "virtualPhoneDid",
    value: string
  ) => {
    setFormData(prev => ({
      ...prev,
      [brandId]: {
        ...(prev[brandId] || {
          pseudonymName: "",
          pseudonymTitle: "",
          virtualPhoneDid: "",
          assignedBrandEmail: "",
          useCustomSmtp: false,
        }),
        [field]: value,
      },
    }));
  };

  const handleSave = async (brand: BrandInfo) => {
    const data = formData[brand.id];
    if (!data?.pseudonymName?.trim()) {
      setErrorMsg(`Pseudonym name is required for ${brand.name}.`);
      return;
    }

    setSavingBrandId(brand.id);
    setErrorMsg(null);

    const res = await saveBrandPersona(brand.id, {
      pseudonymName: data.pseudonymName.trim(),
      pseudonymTitle: data.pseudonymTitle.trim() || "Senior Publishing Specialist",
      virtualPhoneDid: data.virtualPhoneDid.trim() || undefined,
    });

    setSavingBrandId(null);
    if (res.success) {
      setSavedSuccessId(brand.id);
      setTimeout(() => setSavedSuccessId(null), 3000);
    } else {
      setErrorMsg(res.error || `Failed to save pseudonym for ${brand.name}.`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Executive Intro Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                  Brand Personas &amp; Customer-Facing Identities
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-600" />
                  <span>Identity Masking Active</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-slate-500 font-medium bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
              {assignedBrands.length} {assignedBrands.length === 1 ? "Brand" : "Brands"} Assigned
            </span>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2 shadow-2xs animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Assigned Brands Roster */}
      {assignedBrands.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-500">
          <Lock className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="font-bold text-slate-700 text-sm">No Brands Assigned</p>
          <p className="text-slate-400 mt-1 max-w-md mx-auto">
            You do not currently have any publishing brands allocated to your profile. The Agency Owner must assign brands under Team Management before you can configure personas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {assignedBrands.map(brand => {
            const data = formData[brand.id] || {
              pseudonymName: "",
              pseudonymTitle: "",
              virtualPhoneDid: "",
              assignedBrandEmail: "",
              useCustomSmtp: false,
            };
            const isSaving = savingBrandId === brand.id;
            const isSaved = savedSuccessId === brand.id;

            return (
              <div
                key={brand.id}
                className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 flex flex-col justify-between space-y-4 hover:border-slate-300 transition"
              >
                {/* Brand Header */}
                <div>
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center text-white font-bold text-xs shrink-0 shadow-2xs"
                        style={{ backgroundColor: brand.primaryColor }}
                      >
                        {brand.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-slate-900 text-xs truncate">{brand.name}</h4>
                        <p className="text-[10px] text-slate-400 font-mono truncate">{brand.defaultDomain}</p>
                      </div>
                    </div>
                    <span
                      style={{ borderColor: brand.primaryColor + "30", color: brand.primaryColor }}
                      className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-50 border uppercase shrink-0"
                    >
                      Active
                    </span>
                  </div>

                  {/* Form Fields for this brand */}
                  <div className="mt-4 space-y-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Customer-Facing Pseudonym (Alias) *
                      </label>
                      <input
                        type="text"
                        value={data.pseudonymName}
                        onChange={e => handleChange(brand.id, "pseudonymName", e.target.value)}
                        placeholder="e.g. Taylor Vance, Mike Davis"
                        className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Corporate Title Under {brand.name}
                      </label>
                      <input
                        type="text"
                        value={data.pseudonymTitle}
                        onChange={e => handleChange(brand.id, "pseudonymTitle", e.target.value)}
                        placeholder="e.g. Senior Acquisitions Director"
                        className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                        <span>Virtual US Phone DID</span>
                        <span className="text-[10px] text-slate-400 font-normal">Customer Facing</span>
                      </label>
                      <div className="relative">
                        <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="text"
                          value={data.virtualPhoneDid}
                          onChange={e => handleChange(brand.id, "virtualPhoneDid", e.target.value)}
                          placeholder="+1 (302) 555-0144"
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                        <span>Assigned Brand Email</span>
                        <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" />
                          Owner Assigned
                        </span>
                      </label>
                      <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {data.assignedBrandEmail ? (
                            <span className="font-mono font-semibold text-slate-900 truncate">
                              {data.assignedBrandEmail}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">
                              No brand email assigned yet
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-1">
                        {isOwner
                          ? "Manage and assign brand email IDs in Settings → Email Infrastructure."
                          : "Assigned by your Company Owner. Contact your owner if this email needs to be updated."}
                      </p>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 text-slate-700 font-semibold">
                        <Server className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span>
                          {!data.assignedBrandEmail
                            ? "No Outbound Email Assigned"
                            : data.useCustomSmtp
                            ? "Dedicated Mailbox SMTP Active"
                            : "Using Brand SMTP Relay"}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                        {data.assignedBrandEmail ? (data.useCustomSmtp ? "Dedicated" : "Relay") : "Unassigned"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Save Button */}
                <div className="pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => handleSave(brand)}
                    disabled={isSaving}
                    className={`w-full py-2 px-3 rounded-xl font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      isSaved
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-900 hover:bg-slate-800 text-white shadow-xs"
                    }`}
                  >
                    {isSaving ? (
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : isSaved ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-white" />
                        <span>Persona Saved!</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        <span>Save Persona for {brand.name}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
