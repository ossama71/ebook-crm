"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { StaffUser, UserRole } from "@/types/auth";
import { getFriendlyErrorMessage } from "@/lib/clientError";
import { formatStaffSubtitle } from "@/utils/repDisplay";
import {
  X,
  UserCheck,
  Crown,
  Shield,
  Zap,
  Megaphone,
  User,
  Mail,
  Clock,
  CheckCircle2,
  Building,
  Building2,
  Check,
  Loader2,
} from "lucide-react";

interface ApproveStaffModalProps {
  applicant: StaffUser | null;
  isOpen: boolean;
  onClose: () => void;
}

export function ApproveStaffModal({ applicant, isOpen, onClose }: ApproveStaffModalProps) {
  const { brands, approveEmployee } = useAuth();
  const toast = useToast();

  const [role, setRole] = useState<UserRole>("sales_rep");
  const [assignedBrandIds, setAssignedBrandIds] = useState<string[]>([]);
  const [primaryBrandId, setPrimaryBrandId] = useState<string>("");
  const [depositTarget, setDepositTarget] = useState<string>("");
  const [leadTarget, setLeadTarget] = useState<string>("");
  const [maxConcurrentChats, setMaxConcurrentChats] = useState(4);
  const [isSaving, setIsSaving] = useState(false);
  const [brandError, setBrandError] = useState("");

  useEffect(() => {
    if (applicant) {
      setRole("sales_rep");
      const defaultIds = brands[0]?.id ? [brands[0].id] : [];
      setAssignedBrandIds(defaultIds);
      setPrimaryBrandId(brands[0]?.id || "");
      setDepositTarget(
        applicant.monthlyDepositTarget && applicant.monthlyDepositTarget > 0
          ? String(applicant.monthlyDepositTarget)
          : ""
      );
      setLeadTarget(
        applicant.monthlyLeadTarget && applicant.monthlyLeadTarget > 0
          ? String(applicant.monthlyLeadTarget)
          : ""
      );
      setMaxConcurrentChats(4);
      setBrandError("");
    }
  }, [applicant, brands]);

  if (!isOpen || !applicant) return null;

  const toggleBrand = (brandId: string) => {
    setBrandError("");
    if (assignedBrandIds.includes(brandId)) {
      if (assignedBrandIds.length === 1) {
        setBrandError("At least one brand must be assigned.");
        return;
      }
      const filtered = assignedBrandIds.filter(id => id !== brandId);
      setAssignedBrandIds(filtered);
      if (primaryBrandId === brandId) {
        setPrimaryBrandId(filtered[0]);
      }
    } else {
      const updated = [...assignedBrandIds, brandId];
      setAssignedBrandIds(updated);
      if (!primaryBrandId) {
        setPrimaryBrandId(brandId);
      }
    }
  };

  const handleRoleChange = (newRole: UserRole) => {
    setRole(newRole);
    if (newRole === "sales_rep") {
      setMaxConcurrentChats(4);
    } else if (newRole === "sales_lead") {
      setMaxConcurrentChats(6);
    } else if (newRole === "owner") {
      setMaxConcurrentChats(10);
    }
  };

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();

    if (brands.length > 0 && assignedBrandIds.length === 0) {
      setBrandError("Please assign at least one brand.");
      return;
    }

    setIsSaving(true);
    try {
      const isMarketer = role === "marketer";
      const parsedDeposit = Number(depositTarget);
      const parsedLeads = Number(leadTarget);

      await approveEmployee(applicant.id, {
        role,
        assignedBrandId: primaryBrandId || undefined,
        assignedBrandIds,
        monthlyDepositTarget: !isMarketer && depositTarget !== "" && parsedDeposit > 0 ? parsedDeposit : null,
        monthlyLeadTarget: isMarketer && leadTarget !== "" && parsedLeads > 0 ? parsedLeads : null,
        maxConcurrentChats: !isMarketer ? Number(maxConcurrentChats) || 4 : undefined,
      });

      toast.success(`Account for ${applicant.realFullName} approved successfully!`);
      onClose();
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, "Failed to approve staff member."));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-emerald-50/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Approve Account & Assign Role</h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Applicant Summary */}
        <div className="p-4 mx-6 mt-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs shrink-0">
              {applicant.realFullName
                .split(" ")
                .map(n => n[0])
                .join("")
                .slice(0, 2)}
            </div>
            <div>
              <span className="font-bold text-slate-900 block">{applicant.realFullName}</span>
              {formatStaffSubtitle(applicant) && (
                <span className="text-[11px] text-slate-500 font-mono block">
                  {formatStaffSubtitle(applicant)}
                </span>
              )}
            </div>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 uppercase">
            Pending Approval
          </span>
        </div>

        {/* Form Body */}
        <form onSubmit={handleApprove} className="p-6 space-y-4 overflow-y-auto flex-1">
          {brandError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {brandError}
            </div>
          )}

          {/* 1. Select Role */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              1. Assign Sales Floor Role
            </label>
            <div className="grid grid-cols-2 gap-2">
              {/* Sales Rep */}
              <div
                onClick={() => handleRoleChange("sales_rep")}
                className={`p-3 rounded-2xl border cursor-pointer transition flex items-start gap-2.5 ${
                  role === "sales_rep"
                    ? "bg-indigo-50/80 border-indigo-500 shadow-2xs"
                    : "border-slate-200 hover:border-slate-300 bg-white"
                }`}
              >
                <div
                  className={`p-1.5 rounded-lg shrink-0 ${
                    role === "sales_rep" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900">Sales Rep</h4>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Inbound chat closer, manuscript qualification, contracts
                  </p>
                </div>
              </div>

              {/* Sales Team Lead */}
              <div
                onClick={() => handleRoleChange("sales_lead")}
                className={`p-3 rounded-2xl border cursor-pointer transition flex items-start gap-2.5 ${
                  role === "sales_lead"
                    ? "bg-sky-50/80 border-sky-500 shadow-2xs"
                    : "border-slate-200 hover:border-slate-300 bg-white"
                }`}
              >
                <div
                  className={`p-1.5 rounded-lg shrink-0 ${
                    role === "sales_lead" ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  <Shield className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1">
                    <span>Sales Team Lead</span>
                    <span className="text-[9px] px-1 rounded bg-sky-200 text-sky-800 font-bold">Supervisor</span>
                  </h4>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Closes deals + monitors floor chats, rotates stalled leads
                  </p>
                </div>
              </div>

              {/* Marketer */}
              <div
                onClick={() => handleRoleChange("marketer")}
                className={`p-3 rounded-2xl border cursor-pointer transition flex items-start gap-2.5 ${
                  role === "marketer"
                    ? "bg-purple-50/80 border-purple-500 shadow-2xs"
                    : "border-slate-200 hover:border-slate-300 bg-white"
                }`}
              >
                <div
                  className={`p-1.5 rounded-lg shrink-0 ${
                    role === "marketer" ? "bg-purple-600 text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  <Megaphone className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900">Marketer</h4>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Traffic acquisition, behavioral chat triggers & drip campaigns
                  </p>
                </div>
              </div>

              {/* Owner */}
              <div
                onClick={() => handleRoleChange("owner")}
                className={`p-3 rounded-2xl border cursor-pointer transition flex items-start gap-2.5 ${
                  role === "owner"
                    ? "bg-amber-50/80 border-amber-500 shadow-2xs"
                    : "border-slate-200 hover:border-slate-300 bg-white"
                }`}
              >
                <div
                  className={`p-1.5 rounded-lg shrink-0 ${
                    role === "owner" ? "bg-amber-600 text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  <Crown className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900">Agency Owner</h4>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Full executive authority & floor oversight
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Multi-Brand Allocation */}
          <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                2. Assigned Brands
              </span>
              <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                {assignedBrandIds.length} Brand{assignedBrandIds.length > 1 ? "s" : ""} Selected
              </span>
            </div>

            {brandError && (
              <p className="text-[11px] font-medium text-rose-600">{brandError}</p>
            )}

            {/* Multi-Brand Checkbox Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {brands.map(brand => {
                const isChecked = assignedBrandIds.includes(brand.id);
                const isPrimary = primaryBrandId === brand.id;

                return (
                  <div
                    key={brand.id}
                    onClick={() => toggleBrand(brand.id)}
                    className={`p-2.5 rounded-xl border transition cursor-pointer flex flex-col justify-between ${
                      isChecked
                        ? "bg-white border-indigo-500 shadow-2xs"
                        : "bg-white/70 border-slate-200 hover:border-slate-300 opacity-70"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <div
                        className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center text-[10px] shrink-0 transition ${
                          isChecked
                            ? "bg-indigo-600 text-white"
                            : "border border-slate-300 bg-white"
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <div className="leading-tight">
                        <span className="text-[11px] font-bold text-slate-900 block">
                          {brand.name}
                        </span>
                        <span className="text-[9px] text-slate-400 font-mono block truncate">
                          {brand.defaultDomain}
                        </span>
                      </div>
                    </div>

                    {isChecked && (
                      <div className="mt-2 pt-1 border-t border-slate-100 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setPrimaryBrandId(brand.id);
                          }}
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded transition ${
                            isPrimary
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                              : "text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {isPrimary ? "Primary Front" : "Set Primary"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Performance Targets & Capacity */}
          <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-3">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
              3. Performance Targets & Capacity
            </span>

            {role === "marketer" ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Monthly Qualified Leads Target <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <div className="relative max-w-xs">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={leadTarget}
                      onChange={e => setLeadTarget(e.target.value)}
                      className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      placeholder="e.g. 25 or 250 (optional)"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 font-medium">
                      MQLs/mo
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-purple-900 text-[11px] leading-relaxed">
                  📢 <strong>Marketer Operations:</strong> Marketers manage traffic channels, behavioral chat triggers, and automated email drips. Marketers do not chat directly with authors or customers on the sales floor.
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Monthly Closed Target ($ USD) <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                        $
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={depositTarget}
                        onChange={e => setDepositTarget(e.target.value)}
                        className="w-full pl-7 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        placeholder="e.g. 500 or 5000 (optional)"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-bold text-slate-700">
                        Max Concurrent Chats
                      </label>
                      <span className="text-[11px] font-bold text-indigo-700">
                        {maxConcurrentChats} simultaneous
                      </span>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="10"
                      value={maxConcurrentChats}
                      onChange={e => setMaxConcurrentChats(Number(e.target.value))}
                      className="w-full accent-indigo-600 cursor-pointer mt-1.5"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition flex items-center gap-2 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Approving Account...</span>
                </>
              ) : (
                <>
                  <UserCheck className="w-4 h-4" />
                  <span>Confirm & Activate Account</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
