"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { StaffUser, UserRole } from "@/types/auth";
import { getFriendlyErrorMessage } from "@/lib/clientError";
import {
  X,
  UserCog,
  Crown,
  Shield,
  Zap,
  Megaphone,
  Check,
  Trash2,
  AlertTriangle,
  Building2,
  Loader2,
  MinusCircle,
} from "lucide-react";

interface EditEmployeeModalProps {
  user: StaffUser | null;
  isOpen: boolean;
  onClose: () => void;
  onDeleteRequest?: (user: StaffUser) => void;
}

export function EditEmployeeModal({
  user,
  isOpen,
  onClose,
  onDeleteRequest,
}: EditEmployeeModalProps) {
  const { brands, editStaffMember } = useAuth();
  const toast = useToast();

  const [role, setRole] = useState<UserRole>("sales_rep");
  const [realFullName, setRealFullName] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [assignedBrandIds, setAssignedBrandIds] = useState<string[]>([]);
  const [primaryBrandId, setPrimaryBrandId] = useState<string>("");
  const [depositTarget, setDepositTarget] = useState<string>("0");
  const [leadTarget, setLeadTarget] = useState<number>(250);
  const [maxConcurrentChats, setMaxConcurrentChats] = useState<number>(4);
  const [isActive, setIsActive] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState(false);
  const [brandError, setBrandError] = useState("");

  const isOwner = role === "owner";

  useEffect(() => {
    if (user) {
      const uRole = user.role === "unassigned" ? "sales_rep" : (user.role as UserRole);
      setRole(uRole);
      setRealFullName(user.realFullName || "");
      setLoginEmail(user.loginEmail || "");

      // Only retain brand IDs that actually exist in the current database
      const validExistingIds = (user.assignedBrandIds || []).filter(id =>
        brands.some(b => b.id === id)
      );
      setAssignedBrandIds(validExistingIds);
      setPrimaryBrandId(
        user.assignedBrandId && brands.some(b => b.id === user.assignedBrandId)
          ? user.assignedBrandId
          : validExistingIds[0] || (brands[0]?.id || "")
      );

      // Target handling: Owner is optional, default to their target or empty/0
      if (user.monthlyDepositTarget !== null && user.monthlyDepositTarget !== undefined && user.monthlyDepositTarget > 0) {
        setDepositTarget(String(user.monthlyDepositTarget));
      } else {
        setDepositTarget(uRole === "owner" ? "" : "15000");
      }

      setLeadTarget(user.monthlyLeadTarget || 250);
      setMaxConcurrentChats(user.maxConcurrentChats || (uRole === "sales_lead" ? 6 : 4));
      setIsActive(user.isActive !== false);
      setBrandError("");
    }
  }, [user, brands]);

  if (!isOpen || !user) return null;

  const toggleBrand = (brandId: string) => {
    setBrandError("");
    if (assignedBrandIds.includes(brandId)) {
      if (assignedBrandIds.length === 1) {
        setBrandError("At least one brand must remain assigned.");
        return;
      }
      const filtered = assignedBrandIds.filter(id => id !== brandId);
      setAssignedBrandIds(filtered);
      if (primaryBrandId === brandId) {
        setPrimaryBrandId(filtered[0] || "");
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
      setDepositTarget(prev => (!prev || prev === "0" ? "15000" : prev));
      setMaxConcurrentChats(prev => (prev === 6 ? 4 : prev));
    } else if (newRole === "sales_lead") {
      setDepositTarget(prev => (!prev || prev === "0" ? "25000" : prev));
      setMaxConcurrentChats(prev => (prev === 4 ? 6 : prev));
    } else if (newRole === "marketer") {
      setLeadTarget(250);
    } else if (newRole === "owner") {
      // For owner, target is optional
      setMaxConcurrentChats(10);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrandError("");

    if (!realFullName.trim()) {
      toast.error("Please enter a valid full name.");
      return;
    }

    if (!loginEmail.trim()) {
      toast.error("Please enter a valid email address.");
      return;
    }

    // Only enforce brand assignment for non-owners when brands exist
    if (!isOwner && brands.length > 0 && assignedBrandIds.length === 0) {
      setBrandError("Please assign at least one active brand.");
      return;
    }

    setIsSaving(true);
    try {
      const isMarketer = role === "marketer";
      const parsedDeposit = Number(depositTarget);
      const targetVal =
        isOwner
          ? (parsedDeposit > 0 ? parsedDeposit : null)
          : !isMarketer
          ? (parsedDeposit > 0 ? parsedDeposit : null)
          : null;

      const result = await editStaffMember(user.id, {
        realFullName: realFullName.trim(),
        loginEmail: loginEmail.trim(),
        role,
        assignedBrandIds: isOwner ? [] : assignedBrandIds,
        primaryBrandId: isOwner ? undefined : primaryBrandId || undefined,
        monthlyDepositTarget: targetVal !== null ? targetVal : undefined,
        monthlyLeadTarget: isMarketer ? Number(leadTarget) || 250 : undefined,
        maxConcurrentChats: !isMarketer ? Number(maxConcurrentChats) || 4 : undefined,
        isActive,
      });

      if (result.success) {
        toast.success(`Staff details for "${realFullName.trim()}" updated successfully.`);
        onClose();
      } else {
        toast.error(getFriendlyErrorMessage(result.error, "Failed to update staff member details."));
      }
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, "An unexpected error occurred while saving."));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <UserCog className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Edit Staff Member</h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto flex-1">
          {/* 1. Account Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Real Full Name
              </label>
              <input
                type="text"
                required
                value={realFullName}
                onChange={e => setRealFullName(e.target.value)}
                placeholder="e.g. John Doe"
                className="w-full py-2 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Login / Work Email
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={e => setLoginEmail(e.target.value)}
                placeholder="staff@agency.com"
                className="w-full py-2 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition font-mono"
              />
            </div>
          </div>

          {/* 2. Role Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">
              Assigned Floor Role
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div
                onClick={() => handleRoleChange("sales_rep")}
                className={`p-2.5 rounded-xl border cursor-pointer transition flex items-center gap-2 ${
                  role === "sales_rep"
                    ? "bg-indigo-50/80 border-indigo-500 font-bold text-indigo-950 shadow-2xs"
                    : "border-slate-200 hover:border-slate-300 text-slate-700 bg-white"
                }`}
              >
                <Zap className="w-4 h-4 text-indigo-600" />
                <span className="text-xs">Sales Rep (Closer)</span>
              </div>

              <div
                onClick={() => handleRoleChange("sales_lead")}
                className={`p-2.5 rounded-xl border cursor-pointer transition flex items-center gap-2 ${
                  role === "sales_lead"
                    ? "bg-sky-50/80 border-sky-500 font-bold text-sky-950 shadow-2xs"
                    : "border-slate-200 hover:border-slate-300 text-slate-700 bg-white"
                }`}
              >
                <Shield className="w-4 h-4 text-sky-600" />
                <span className="text-xs">Team Lead (Supervisor)</span>
              </div>

              <div
                onClick={() => handleRoleChange("marketer")}
                className={`p-2.5 rounded-xl border cursor-pointer transition flex items-center gap-2 ${
                  role === "marketer"
                    ? "bg-purple-50/80 border-purple-500 font-bold text-purple-950 shadow-2xs"
                    : "border-slate-200 hover:border-slate-300 text-slate-700 bg-white"
                }`}
              >
                <Megaphone className="w-4 h-4 text-purple-600" />
                <span className="text-xs">Marketer (Acquisition)</span>
              </div>

              <div
                onClick={() => handleRoleChange("owner")}
                className={`p-2.5 rounded-xl border cursor-pointer transition flex items-center gap-2 ${
                  role === "owner"
                    ? "bg-amber-50/80 border-amber-500 font-bold text-amber-950 shadow-2xs"
                    : "border-slate-200 hover:border-slate-300 text-slate-700 bg-white"
                }`}
              >
                <Crown className="w-4 h-4 text-amber-600" />
                <span className="text-xs">Agency Owner</span>
              </div>
            </div>
          </div>

          {/* 3. Brands Allocation */}
          {isOwner ? (
            <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200/70 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4 text-amber-600" />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    All Brands (Universal Access)
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
                Universal
              </span>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                  Assigned Brands
                </span>
                <span className="text-[10px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                  {assignedBrandIds.length} of {brands.length} Selected
                </span>
              </div>

              {brandError && (
                <p className="text-[11px] font-medium text-rose-600">{brandError}</p>
              )}

              {brands.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-2">
                  No brands configured in the system yet. Add brands under Settings &gt; Brands.
                </p>
              ) : (
                <div className="space-y-2">
                  {brands.map(brand => {
                    const isChecked = assignedBrandIds.includes(brand.id);
                    const isPrimary = primaryBrandId === brand.id;

                    return (
                      <div
                        key={brand.id}
                        onClick={() => toggleBrand(brand.id)}
                        className={`p-2.5 rounded-lg border transition cursor-pointer flex items-center justify-between gap-3 ${
                          isChecked
                            ? "bg-white border-indigo-500 shadow-2xs"
                            : "bg-white/70 border-slate-200 hover:border-slate-300 opacity-70"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-4 h-4 rounded flex items-center justify-center text-[10px] shrink-0 transition ${
                              isChecked
                                ? "bg-indigo-600 text-white"
                                : "border border-slate-300 bg-white"
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                          </div>
                          <div>
                            <span className="text-xs font-bold text-slate-900 block leading-tight">
                              {brand.name}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono block">
                              {brand.defaultDomain}
                            </span>
                          </div>
                        </div>

                        {isChecked && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setPrimaryBrandId(brand.id);
                            }}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md transition cursor-pointer ${
                              isPrimary
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                : "text-slate-500 hover:text-slate-800 hover:bg-slate-100 bg-slate-50"
                            }`}
                          >
                            {isPrimary ? "Primary Active" : "Set Primary"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 4. Performance Targets & Capacity */}
          <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                Performance Targets &amp; Concurrency
              </span>
              {isOwner && (
                <span className="text-[10px] font-semibold text-slate-500">
                  Target is optional for Owner
                </span>
              )}
            </div>

            {role === "marketer" ? (
              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Monthly Qualified Leads Target (Leads/mo)
                  </label>
                  <div className="relative max-w-xs">
                    <input
                      type="number"
                      min="0"
                      step="10"
                      value={leadTarget}
                      onChange={e => setLeadTarget(Number(e.target.value))}
                      className="w-full py-2 px-3 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 font-medium">
                      Leads/mo
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold text-slate-700">
                      Monthly Closed Deposit Target ($ USD)
                    </label>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => setDepositTarget(prev => (prev === "" || prev === "0" ? "50000" : ""))}
                        className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 transition cursor-pointer"
                      >
                        {depositTarget === "" || depositTarget === "0" ? "+ Set Target" : "Clear (No Target)"}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                      $
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="500"
                      placeholder={isOwner ? "No Target (Optional)" : "0"}
                      value={depositTarget}
                      onChange={e => setDepositTarget(e.target.value)}
                      className="w-full pl-7 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                    />
                  </div>
                  {isOwner && (!depositTarget || depositTarget === "0") && (
                    <p className="text-[10px] text-slate-400 mt-1">
                      No target set. Will display as &ldquo;No Target (Optional)&rdquo;.
                    </p>
                  )}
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
            )}
          </div>

          {/* 5. Account Status */}
          <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-slate-800 block">
                Floor Account Status
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsActive(!isActive)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                isActive
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-300"
                  : "bg-slate-200 text-slate-600 border border-slate-300"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${isActive ? "bg-emerald-500" : "bg-slate-400"}`} />
              <span>{isActive ? "Active Account" : "Suspended"}</span>
            </button>
          </div>

          {/* 6. Danger Zone: Delete Staff Account (Non-owner only) */}
          {!isOwner && (
            <div className="p-3.5 rounded-xl bg-rose-50/60 border border-rose-200 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-rose-900 block flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                  Terminate Account
                </span>
                <span className="text-[11px] text-rose-700 font-medium">
                  Permanently remove {user.realFullName} from the agency roster
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onDeleteRequest) onDeleteRequest(user);
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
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
              disabled={isSaving}
              className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving Changes...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Save Changes</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
