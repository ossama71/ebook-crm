"use client";

import React, { useState } from "react";
import { StaffUser } from "@/types/auth";
import { useAuth } from "@/context/AuthContext";
import { getFriendlyErrorMessage } from "@/lib/clientError";
import {
  X,
  AlertTriangle,
  ArrowRightLeft,
  Snowflake,
  UserCheck,
  CheckCircle2,
} from "lucide-react";

interface ReassignStaffLeadsModalProps {
  user: StaffUser | null;
  isOpen: boolean;
  onClose: () => void;
  mode: "release" | "reassign";
  onComplete?: () => void;
}

export function ReassignStaffLeadsModal({
  user,
  isOpen,
  onClose,
  mode,
  onComplete,
}: ReassignStaffLeadsModalProps) {
  const { users, releaseEmployeeLeads, reassignEmployeeLeads } = useAuth();
  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  if (!isOpen || !user) return null;

  const activeReps = users.filter(
    u => u.isActive && u.approvalStatus === "approved" && u.id !== user.id
  );

  const handleAction = async () => {
    setIsLoading(true);
    setStatusMsg(null);

    try {
      if (mode === "release") {
        const res = await releaseEmployeeLeads(user.id);
        setIsLoading(false);
        if (res.success) {
          setStatusMsg({
            type: "success",
            text: res.message || ("Successfully released " + (res.count || 0) + " leads to Cold Pool."),
          });
          setTimeout(() => {
            onComplete?.();
            onClose();
          }, 1200);
        } else {
          setStatusMsg({ type: "error", text: getFriendlyErrorMessage(res.message, "Failed to release leads.") });
        }
      } else {
        if (!selectedTargetId) {
          setIsLoading(false);
          setStatusMsg({ type: "error", text: "Please select an active closer to inherit the leads." });
          return;
        }

        const res = await reassignEmployeeLeads(user.id, selectedTargetId);
        setIsLoading(false);
        if (res.success) {
          setStatusMsg({
            type: "success",
            text: res.message || ("Successfully reassigned " + (res.count || 0) + " leads."),
          });
          setTimeout(() => {
            onComplete?.();
            onClose();
          }, 1200);
        } else {
          setStatusMsg({ type: "error", text: getFriendlyErrorMessage(res.message, "Failed to reassign leads.") });
        }
      }
    } catch (err) {
      setIsLoading(false);
      setStatusMsg({ type: "error", text: getFriendlyErrorMessage(err, "Unexpected network error.") });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 text-slate-900 relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-lg"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
              mode === "release"
                ? "bg-sky-50 text-sky-600 border border-sky-100"
                : "bg-indigo-50 text-indigo-600 border border-indigo-100"
            }`}
          >
            {mode === "release" ? (
              <Snowflake className="w-5 h-5" />
            ) : (
              <ArrowRightLeft className="w-5 h-5" />
            )}
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {mode === "release" ? "Release Leads to Cold Pool" : "Reassign Pipeline Leads"}
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              Staff Member: <strong className="text-slate-800">{user.realFullName}</strong> ({user.role.replace("_", " ")})
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 mb-4 flex items-center justify-between text-xs">
          <span className="text-slate-600 font-medium">Active Leads Currently Held:</span>
          <span className="px-2.5 py-0.5 rounded-full font-bold bg-amber-100 text-amber-900 text-xs">
            {user.activeLeadsCount || 0} Leads
          </span>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed mb-4">
          {mode === "release"
            ? "Unassigns all active leads from this staff account and moves them into the agency Cold Lead Pool. Other active closers can then review and claim these leads."
            : "Transfers all active pipeline leads from this account directly to another active closer. The system will automatically map the recipient's assigned brand pseudonym for each lead."}
        </p>

        {mode === "reassign" && (
          <div className="mb-4">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Select Destination Closer
            </label>
            <select
              value={selectedTargetId}
              onChange={e => setSelectedTargetId(e.target.value)}
              className="w-full py-2.5 px-3 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
            >
              <option value="">-- Choose active team member --</option>
              {activeReps.map(rep => (
                <option key={rep.id} value={rep.id}>
                  {rep.realFullName} ({rep.role.replace("_", " ")}) &bull; Alias: {rep.westernPersonaName || "Global"}
                </option>
              ))}
            </select>
          </div>
        )}

        {statusMsg && (
          <div
            className={`mb-4 p-3 rounded-xl flex items-center gap-2 text-xs font-medium ${
              statusMsg.type === "success"
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                : "bg-rose-50 text-rose-800 border border-rose-200"
            }`}
          >
            {statusMsg.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        <div className="flex items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="flex-1 py-2.5 px-3 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleAction}
            disabled={isLoading}
            className={`flex-1 py-2.5 px-3 rounded-xl font-bold text-xs text-white shadow-sm transition flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === "release"
                ? "bg-sky-600 hover:bg-sky-700"
                : "bg-indigo-600 hover:bg-indigo-700"
            } disabled:opacity-50`}
          >
            {isLoading ? (
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : mode === "release" ? (
              <>
                <Snowflake className="w-3.5 h-3.5" />
                <span>Confirm Release</span>
              </>
            ) : (
              <>
                <UserCheck className="w-3.5 h-3.5" />
                <span>Transfer Leads</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}