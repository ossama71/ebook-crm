"use client";

import React, { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { safeFetchJson, getFriendlyErrorMessage } from "@/lib/clientError";
import {
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  ShieldCheck,
  Loader2,
  User,
} from "lucide-react";

const ROLE_LABELS: Record<string, string> = {
  owner: "Company Owner",
  sales_lead: "Sales Team Lead",
  sales_rep: "Sales Rep",
  marketer: "Marketer",
  unassigned: "Unassigned",
};

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
  visible: boolean;
  onToggleVisible: () => void;
  disabled?: boolean;
  hint?: string;
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  visible,
  onToggleVisible,
  disabled,
  hint,
}: PasswordFieldProps) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-bold text-slate-700">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          disabled={disabled}
          className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition disabled:opacity-60"
        />
        <button
          type="button"
          onClick={onToggleVisible}
          tabIndex={-1}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

export function ChangePasswordTab() {
  const { currentUser } = useAuth();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!currentPassword) {
      setFeedback({ type: "error", text: "Please enter your current password." });
      return;
    }
    if (!newPassword || !newPassword.trim()) {
      setFeedback({ type: "error", text: "Please enter a new password." });
      return;
    }
    if (newPassword.length < 6) {
      setFeedback({
        type: "error",
        text: "New password must be at least 6 characters long.",
      });
      return;
    }
    if (newPassword.length > 128) {
      setFeedback({
        type: "error",
        text: "New password cannot exceed 128 characters.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({
        type: "error",
        text: "New password and confirmation do not match.",
      });
      return;
    }
    if (newPassword === currentPassword) {
      setFeedback({
        type: "error",
        text: "New password must be different from your current password.",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await safeFetchJson<{ success: boolean; message?: string }>(
        "/api/auth/change-password",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            currentPassword,
            newPassword,
            confirmPassword,
          }),
        },
        "Unable to update password right now. Please try again."
      );

      if (!result.ok) {
        setFeedback({
          type: "error",
          text: result.error || "Unable to update password right now. Please try again.",
        });
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      setFeedback({
        type: "success",
        text:
          result.data?.message ||
          "Your password has been updated. Use your new password the next time you sign in.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: getFriendlyErrorMessage(
          err,
          "Unable to update password right now. Please try again."
        ),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const roleLabel =
    ROLE_LABELS[currentUser?.role || ""] || currentUser?.role || "Team Member";

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-5">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5 text-indigo-600" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Change Account Password
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Update the login password for your personal PublishFlow account.
              </p>
            </div>
          </div>

          {currentUser && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-bold text-slate-800 truncate max-w-[150px]">
                {currentUser.realFullName}
              </span>
              {currentUser.username && (
                <span className="text-slate-500 font-mono text-[11px]">
                  @{currentUser.username}
                </span>
              )}
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold text-[10px]">
                {roleLabel}
              </span>
            </div>
          )}
        </div>

        {/* Status Banner */}
        {feedback && (
          <div
            role="alert"
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start gap-2.5 ${
              feedback.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-800"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Password Form */}
        <form onSubmit={handleSubmit} className="space-y-4 max-w-lg">
          <PasswordField
            id="current-password"
            label="Current Password"
            value={currentPassword}
            onChange={(val) => {
              setCurrentPassword(val);
              if (feedback) setFeedback(null);
            }}
            placeholder="Enter your current password"
            autoComplete="current-password"
            visible={showCurrent}
            onToggleVisible={() => setShowCurrent((prev) => !prev)}
            disabled={isSubmitting}
          />

          <PasswordField
            id="new-password"
            label="New Password"
            value={newPassword}
            onChange={(val) => {
              setNewPassword(val);
              if (feedback) setFeedback(null);
            }}
            placeholder="Enter a new password"
            autoComplete="new-password"
            visible={showNew}
            onToggleVisible={() => setShowNew((prev) => !prev)}
            disabled={isSubmitting}
            hint="Minimum 6 characters required. Choose a strong password you do not use elsewhere."
          />

          <PasswordField
            id="confirm-password"
            label="Confirm New Password"
            value={confirmPassword}
            onChange={(val) => {
              setConfirmPassword(val);
              if (feedback) setFeedback(null);
            }}
            placeholder="Re-enter your new password"
            autoComplete="new-password"
            visible={showConfirm}
            onToggleVisible={() => setShowConfirm((prev) => !prev)}
            disabled={isSubmitting}
          />

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-extrabold shadow-xs transition flex items-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Update Password</span>
                </>
              )}
            </button>
          </div>
        </form>

        <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            Passwords are encrypted with bcrypt before saving to your company workspace database.
          </span>
        </div>
      </div>
    </div>
  );
}
