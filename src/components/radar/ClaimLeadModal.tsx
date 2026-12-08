"use client";

import React, { useState, useEffect } from "react";
import { Portal } from "@/components/common/Portal";
import { NegotiationLead, CampaignCategoryItem } from "@/types/radar";
import {
  UserCheck,
  Calendar,
  Megaphone,
  FolderPlus,
  Check,
  X,
  Loader2,
  Folder,
} from "lucide-react";

export interface ClaimDestinationPayload {
  destination: "followups" | "campaigns";
  categoryId: string | null;
  newCategoryName?: string;
}

interface ClaimLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  leads: NegotiationLead[];
  repDisplayName: string;
  isSubmitting?: boolean;
  onConfirmClaim: (payload: ClaimDestinationPayload) => Promise<void> | void;
}

export function ClaimLeadModal({
  isOpen,
  onClose,
  leads,
  repDisplayName,
  isSubmitting = false,
  onConfirmClaim,
}: ClaimLeadModalProps) {
  const [destination, setDestination] = useState<"followups" | "campaigns">("campaigns");
  const [categories, setCategories] = useState<CampaignCategoryItem[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("unassigned");
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [loadingCategories, setLoadingCategories] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setDestination("campaigns");
    setSelectedCategoryId("unassigned");
    setIsCreatingCategory(false);
    setNewCategoryName("");
    setLoadingCategories(true);

    fetch("/api/campaigns/categories")
      .then((res) => (res.ok ? res.json().catch(() => null) : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.categories)) {
          setCategories(data.categories);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingCategories(false));
  }, [isOpen]);

  if (!isOpen || leads.length === 0) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (destination === "campaigns" && isCreatingCategory && !newCategoryName.trim()) {
      return;
    }

    await onConfirmClaim({
      destination,
      categoryId:
        destination === "campaigns"
          ? isCreatingCategory
            ? null
            : selectedCategoryId === "unassigned"
            ? null
            : selectedCategoryId
          : null,
      newCategoryName:
        destination === "campaigns" && isCreatingCategory
          ? newCategoryName.trim()
          : undefined,
    });
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full flex flex-col text-left animate-in zoom-in-95 max-h-[90vh] overflow-hidden">
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-white shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Claim {leads.length === 1 ? leads[0].authorName : `${leads.length} Selected Leads`}
                </h3>
                <p className="text-[11px] text-slate-600 truncate">
                  Assigned Rep: <strong className="text-slate-900">{repDisplayName}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {/* Selected Leads Summary Pill Strip */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                {leads.length === 1 ? "Lead Summary" : `${leads.length} Leads Selected`}
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {leads.map((l) => (
                  <span
                    key={l.id}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-800"
                  >
                    <span>{l.authorName}</span>
                    <span className="text-slate-300">&bull;</span>
                    <span className="text-slate-500 font-normal">{l.brandName}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* Destination Selection: Follow-ups vs Campaigns */}
            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-800 block">
                Select Destination Pipeline *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setDestination("campaigns")}
                  className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                    destination === "campaigns"
                      ? "bg-indigo-50/70 border-indigo-500 ring-2 ring-indigo-500/15"
                      : "bg-white border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      destination === "campaigns"
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <Megaphone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block">Campaigns Tab</span>
                    <span className="text-[10px] text-slate-600 block mt-0.5">
                      Group into a category &amp; run Call, Text or Email campaigns
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDestination("followups")}
                  className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                    destination === "followups"
                      ? "bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500/15"
                      : "bg-white border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      destination === "followups"
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block">Follow-ups Tab</span>
                    <span className="text-[10px] text-slate-600 block mt-0.5">
                      Route directly to active Follow-ups &amp; negotiations pipeline
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* Campaign Category Picker / Inline Creator when Campaigns is chosen */}
            {destination === "campaigns" && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3 animate-in fade-in">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                    <Folder className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Campaign Category</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingCategory((prev) => !prev);
                      setNewCategoryName("");
                    }}
                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>{isCreatingCategory ? "Choose Existing" : "+ Create New Category"}</span>
                  </button>
                </div>

                {isCreatingCategory ? (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      required
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="Enter new category name (e.g. Price Objection Revival, Manuscript Follow-up)..."
                      className="w-full px-3 py-2 rounded-lg border border-indigo-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      autoFocus
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <select
                      value={selectedCategoryId}
                      onChange={(e) => setSelectedCategoryId(e.target.value)}
                      disabled={loadingCategories}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/10 cursor-pointer"
                    >
                      <option value="unassigned">Unassigned (Default Campaign Queue)</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name} ({cat.leadCount ?? 0} leads)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Footer Actions */}
            <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  isSubmitting ||
                  (destination === "campaigns" && isCreatingCategory && !newCategoryName.trim())
                }
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs shadow-2xs transition flex items-center gap-1.5 cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>
                  {isSubmitting
                    ? "Claiming..."
                    : destination === "followups"
                    ? "Claim to Follow-ups"
                    : "Claim to Campaigns"}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </Portal>
  );
}
