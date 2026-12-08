"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { StaffUser } from "@/types/auth";
import { getFriendlyErrorMessage } from "@/lib/clientError";
import {
  X,
  User,
  Phone,
  Briefcase,
  Check,
  CheckCircle2,
  Sparkles,
  ShieldCheck,
  Mail,
  Building2,
  Loader2,
} from "lucide-react";

interface SellerPersonaModalProps {
  user: StaffUser | null;
  isOpen: boolean;
  onClose: () => void;
}

export function SellerPersonaModal({ user, isOpen, onClose }: SellerPersonaModalProps) {
  const { brands, updateSellerPersonaSettings } = useAuth();
  const toast = useToast();

  const [westernPersonaName, setWesternPersonaName] = useState("");
  const [westernPersonaTitle, setWesternPersonaTitle] = useState("");
  const [virtualPhoneDid, setVirtualPhoneDid] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (user) {
      setWesternPersonaName(
        user.westernPersonaName && user.westernPersonaName !== "Pending Assignment"
          ? user.westernPersonaName
          : ""
      );
      setWesternPersonaTitle(
        user.westernPersonaTitle ||
          (user.role === "marketer"
            ? "Director of Digital Acquisition"
            : user.role === "sales_lead"
            ? "Senior Editorial Consultant & Floor Lead"
            : "Manuscript Acquisition Specialist")
      );
      setVirtualPhoneDid(user.virtualPhoneDid || "");
      setErrorMsg("");
    }
  }, [user]);

  if (!isOpen || !user) return null;

  const currentBrand =
    brands.find(b => b.id === user.assignedBrandId) ||
    brands.find(b => user.assignedBrandIds?.includes(b.id)) ||
    brands[0];

  const defaultDomain = currentBrand?.defaultDomain || "agency.com";

  const previewEmail = westernPersonaName.trim()
    ? `${westernPersonaName.trim().toLowerCase().replace(/\s+/g, ".")}@${defaultDomain}`
    : `${user.loginEmail.split("@")[0]}@${defaultDomain}`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!westernPersonaName.trim()) {
      setErrorMsg("Please enter your Western persona name / alias.");
      return;
    }

    setIsSaving(true);
    try {
      await updateSellerPersonaSettings(user.id, {
        westernPersonaName: westernPersonaName.trim(),
        westernPersonaTitle: westernPersonaTitle.trim() || "Manuscript Acquisition Specialist",
        virtualPhoneDid: virtualPhoneDid.trim() || "+1 (302) 555-0100",
      });

      toast.success("Persona identity & virtual DID updated successfully.");
      onClose();
    } catch (err: any) {
      toast.error(getFriendlyErrorMessage(err, "Failed to update persona settings."));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-indigo-50/70 via-sky-50/50 to-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                My Client-Facing Western Persona & DID
              </h3>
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
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {/* Privacy Standard Notice */}
          <div className="p-3.5 rounded-2xl bg-indigo-50/60 border border-indigo-100 text-[11px] text-indigo-900 leading-relaxed flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <strong className="font-bold block mb-0.5">Floor Identity Governance</strong>
              Your real name (<strong>{user.realFullName}</strong>) is strictly confidential and internal to agency management. Authors and leads only see your Western sales alias and virtual US phone line.
            </div>
          </div>

          {/* Western Persona Name */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-indigo-600" />
              Western Sales Alias / Pseudonym
            </label>
            <input
              type="text"
              required
              value={westernPersonaName}
              onChange={e => setWesternPersonaName(e.target.value)}
              placeholder="e.g. Mark Davis, David Ross, Alexander Vance"
              className="w-full py-2.5 px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
            />
          </div>

          {/* Persona Professional Title */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-sky-600" />
              Professional Title
            </label>
            <input
              type="text"
              required
              value={westernPersonaTitle}
              onChange={e => setWesternPersonaTitle(e.target.value)}
              placeholder="e.g. Manuscript Acquisition Specialist, Senior Publishing Consultant"
              className="w-full py-2.5 px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
            />
          </div>

          {/* Virtual Phone Line (DID) */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-emerald-600" />
              Virtual US / UK Phone Number (DID Line)
            </label>
            <input
              type="text"
              required
              value={virtualPhoneDid}
              onChange={e => setVirtualPhoneDid(e.target.value)}
              placeholder="e.g. +1 (302) 555-0194 or +44 20 7946 0912"
              className="w-full py-2.5 px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
            />
          </div>

          {/* Client-Facing Signature Preview */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Live Author-Facing Signature Preview
            </span>
            <div className="p-3 rounded-xl bg-white border border-slate-200/90 shadow-2xs space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-slate-900 text-xs">
                  {westernPersonaName.trim() || "[Your Western Name]"}
                </span>
                <span className="text-[10px] text-indigo-600 font-bold">
                  &bull; {westernPersonaTitle.trim() || "[Your Title]"}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 flex items-center gap-1.5 font-medium">
                <Building2 className="w-3 h-3 text-slate-400" />
                <span>{currentBrand?.name || "Apex Publishing Hub"}</span>
              </p>
              <div className="flex items-center gap-3 text-[10px] text-slate-500 pt-1 font-mono">
                <span className="flex items-center gap-1">
                  <Phone className="w-3 h-3 text-slate-400" />
                  {virtualPhoneDid.trim() || "+1 (302) 555-0100"}
                </span>
                <span>&bull;</span>
                <span className="flex items-center gap-1">
                  <Mail className="w-3 h-3 text-slate-400" />
                  {previewEmail}
                </span>
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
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
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Save My Persona & DID</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
