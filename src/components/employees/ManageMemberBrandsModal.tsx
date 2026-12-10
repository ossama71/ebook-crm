"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { StaffUser } from "@/types/auth";
import { getFriendlyErrorMessage } from "@/lib/clientError";
import { formatStaffSubtitle } from "@/utils/repDisplay";
import {
  X,
  Building2,
  Check,
  Crown,
  Shield,
  Zap,
  Megaphone,
  Loader2,
} from "lucide-react";

interface ManageMemberBrandsModalProps {
  user: StaffUser | null;
  isOpen: boolean;
  onClose: () => void;
}

export function ManageMemberBrandsModal({
  user,
  isOpen,
  onClose,
}: ManageMemberBrandsModalProps) {
  const { brands, assignBrandsToMember } = useAuth();
  const toast = useToast();

  const [selectedBrandIds, setSelectedBrandIds] = useState<string[]>([]);
  const [primaryBrandId, setPrimaryBrandId] = useState<string>("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const isOwner = user?.role === "owner";

  useEffect(() => {
    if (user) {
      // Only keep IDs that match existing real brands
      const validBrandIds = (user.assignedBrandIds || []).filter(id =>
        brands.some(b => b.id === id)
      );

      setSelectedBrandIds(validBrandIds);
      setPrimaryBrandId(
        user.assignedBrandId && brands.some(b => b.id === user.assignedBrandId)
          ? user.assignedBrandId
          : validBrandIds[0] || (brands[0]?.id || "")
      );
      setErrorMsg("");
    }
  }, [user, brands]);

  if (!isOpen || !user) return null;

  const toggleBrand = (brandId: string) => {
    setErrorMsg("");
    if (selectedBrandIds.includes(brandId)) {
      if (selectedBrandIds.length === 1) {
        setErrorMsg("A sales staff member must retain at least one assigned brand.");
        return;
      }
      const filtered = selectedBrandIds.filter(id => id !== brandId);
      setSelectedBrandIds(filtered);
      if (primaryBrandId === brandId) {
        setPrimaryBrandId(filtered[0] || "");
      }
    } else {
      const updated = [...selectedBrandIds, brandId];
      setSelectedBrandIds(updated);
      if (!primaryBrandId) {
        setPrimaryBrandId(brandId);
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (!isOwner && brands.length > 0 && selectedBrandIds.length === 0) {
      setErrorMsg("Please select at least one assigned brand.");
      return;
    }

    setIsSaving(true);
    try {
      const result = await assignBrandsToMember(
        user.id,
        isOwner ? [] : selectedBrandIds,
        isOwner ? undefined : primaryBrandId || undefined
      );

      if (result.success) {
        toast.success(`Brand allocations for ${user.realFullName} updated.`);
        onClose();
      } else {
        const msg = getFriendlyErrorMessage(result.error, "Failed to update brand allocations.");
        setErrorMsg(msg);
        toast.error(msg);
      }
    } catch (err: any) {
      const msg = getFriendlyErrorMessage(err, "An unexpected error occurred updating brand allocations.");
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case "owner":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <Crown className="w-3 h-3 text-amber-600" />
            Agency Owner
          </span>
        );
      case "sales_lead":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
            <Shield className="w-3 h-3 text-sky-600" />
            Team Lead
          </span>
        );
      case "sales_rep":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
            <Zap className="w-3 h-3 text-indigo-600" />
            Sales Rep
          </span>
        );
      case "marketer":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-50 text-purple-800 border border-purple-200">
            <Megaphone className="w-3 h-3 text-purple-600" />
            Marketer
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Brand Allocations</h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Member Profile Summary Card */}
        <div className="p-4 mx-6 mt-4 rounded-xl bg-slate-50/80 border border-slate-200/80 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-xs shrink-0">
              {user.realFullName
                .split(" ")
                .map(n => n[0])
                .join("")
                .slice(0, 2)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 text-xs">
                  {user.realFullName}
                </span>
                {getRoleBadge(user.role)}
              </div>
              {formatStaffSubtitle(user) && (
                <span className="text-[11px] text-slate-500 font-mono block mt-0.5">
                  {formatStaffSubtitle(user)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {isOwner ? (
            <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 text-xs space-y-1">
              <div className="flex items-center gap-2 font-bold text-amber-950">
                <Crown className="w-4 h-4 text-amber-600" />
                <span>All Brands (Universal Access)</span>
              </div>
              <p className="text-amber-800 text-[11px] leading-relaxed">
                As the Agency Owner, this account automatically has unrestricted administrative access to every brand configured in the agency.
              </p>
            </div>
          ) : brands.length === 0 ? (
            <div className="p-6 text-center space-y-2 border border-dashed border-slate-200 rounded-xl">
              <Building2 className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-700">No Brands Configured</p>
              <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                No publishing brands have been added to the system yet. Please create brands under Settings &gt; Brands before assigning team members.
              </p>
            </div>
          ) : (
            <div>
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wider block mb-2">
                Select Active Brands
              </label>

              <div className="space-y-2">
                {brands.map(brand => {
                  const isSelected = selectedBrandIds.includes(brand.id);
                  const isPrimary = primaryBrandId === brand.id;

                  return (
                    <div
                      key={brand.id}
                      onClick={() => toggleBrand(brand.id)}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected
                          ? "bg-indigo-50/60 border-indigo-500 shadow-2xs"
                          : "bg-white border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center text-[10px] shrink-0 transition ${
                            isSelected
                              ? "bg-indigo-600 text-white"
                              : "border border-slate-300 bg-white"
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>

                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-xs font-bold text-slate-900">{brand.name}</h4>
                            {isPrimary && (
                              <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Primary Front
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-400 font-mono">
                            {brand.defaultDomain}
                          </p>
                        </div>
                      </div>

                      {/* Set Primary Radio */}
                      {isSelected && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setPrimaryBrandId(brand.id);
                          }}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer ${
                            isPrimary
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                          }`}
                        >
                          {isPrimary ? "Primary Active" : "Set Primary"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || isOwner}
              className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Save Allocations</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
