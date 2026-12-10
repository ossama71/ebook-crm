"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { getFriendlyErrorMessage } from "@/lib/clientError";
import { SAAS_NAME, SAAS_SLOGAN, SAAS_SUBTITLE } from "@/lib/branding";
import { PublishFlowLogo } from "@/components/common/PublishFlowLogo";
import {
  Building2,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Clock,
  User,
  KeyRound,
  X,
  LogOut,
  Sparkles,
  TrendingUp,
  Target,
  ArrowLeft,
  AtSign,
  Loader2,
} from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const { login, requestAccount, createAgency, currentUser, logout } = useAuth();

  const [activeTab, setActiveTab] = useState<"signin" | "signup" | "create_agency">("signin");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const tab = sp.get("tab");
    const companyParam = sp.get("company") || sp.get("workspace") || "";
    if (companyParam.trim()) {
      setSignupCompanyName(companyParam.trim());
    }
    if (tab === "create_agency" || tab === "signup" || tab === "signin") {
      setActiveTab(tab);
    } else if (companyParam.trim()) {
      setActiveTab("signup");
    }
  }, []);

  // Sign In state (Username + Password only)
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberTerminal, setRememberTerminal] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Join Team (Staff Sign Up) state
  const [signupCompanyName, setSignupCompanyName] = useState("");
  const [signupName, setSignupName] = useState("");
  const [signupUsername, setSignupUsername] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [showSignupConfirmPassword, setShowSignupConfirmPassword] = useState(false);

  // Company Application (Create Company Account - Pending Admin Approval)
  const [companyNameInput, setCompanyNameInput] = useState("");
  const [companyOwnerName, setCompanyOwnerName] = useState("");
  const [companyOwnerUsername, setCompanyOwnerUsername] = useState("");
  const [companyOwnerEmail, setCompanyOwnerEmail] = useState("");
  const [companyPassword, setCompanyPassword] = useState("");
  const [companyConfirmPassword, setCompanyConfirmPassword] = useState("");
  const [showCompanyPassword, setShowCompanyPassword] = useState(false);

  // Forgot Password modal state
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  const [forgotUsername, setForgotUsername] = useState("");
  const [forgotSubmitted, setForgotSubmitted] = useState(false);

  // Status
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPendingAlert, setIsPendingAlert] = useState(false);
  const [pendingAlertText, setPendingAlertText] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const switchTab = (next: "signin" | "signup" | "create_agency") => {
    setActiveTab(next);
    setErrorMsg(null);
    setIsPendingAlert(false);
    setPendingAlertText(null);
    setSuccessMsg(null);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsPendingAlert(false);
    setPendingAlertText(null);
    setSuccessMsg(null);
    setIsLoading(true);

    try {
      const res = await login(username.trim(), password);
      setIsLoading(false);
      if (!res.success) {
        if (res.isPending) {
          setIsPendingAlert(true);
          setPendingAlertText(res.error || null);
        }
        setErrorMsg(getFriendlyErrorMessage(res.error, "Invalid username or password."));
      } else {
        setSuccessMsg("Credentials verified. Launching your revenue cockpit...");
        setTimeout(() => {
          router.push("/dashboard/radar");
        }, 300);
      }
    } catch (err) {
      setIsLoading(false);
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to reach the authentication server. Please try again."));
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsPendingAlert(false);
    setPendingAlertText(null);
    setSuccessMsg(null);

    const cleanUser = signupUsername.trim().toLowerCase();
    if (!signupCompanyName.trim()) {
      setErrorMsg("Company Name is required so your request goes to the right company owner.");
      return;
    }
    if (!signupName.trim() || !cleanUser || !signupPassword) {
      setErrorMsg("Company name, full name, unique username, and password are required.");
      return;
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUser)) {
      setErrorMsg("Username must be 3–32 characters using only letters, numbers, dots, hyphens, or underscores.");
      return;
    }
    if (signupPassword !== signupConfirmPassword) {
      setErrorMsg("Passwords do not match. Please verify both fields.");
      return;
    }
    if (signupPassword.length < 5) {
      setErrorMsg("Password must be at least 5 characters long.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await requestAccount({
        name: signupName.trim(),
        username: cleanUser,
        email: signupEmail.trim() || undefined,
        password: signupPassword,
        companyName: signupCompanyName.trim() || undefined,
      });
      setIsLoading(false);

      if (!res.success) {
        setErrorMsg(res.error || "Failed to submit account application.");
      } else {
        setSuccessMsg(
          res.message ||
            `Team application submitted for @${cleanUser}. Your Company Owner will review and approve your access shortly.`
        );
        setUsername(cleanUser);
        setPassword("");
        setSignupCompanyName("");
        setSignupName("");
        setSignupUsername("");
        setSignupEmail("");
        setSignupPassword("");
        setSignupConfirmPassword("");
        setActiveTab("signin");
      }
    } catch {
      setIsLoading(false);
      setErrorMsg("Failed to submit account application due to a network error.");
    }
  };

  const handleCreateAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsPendingAlert(false);
    setPendingAlertText(null);
    setSuccessMsg(null);

    const cleanUser = companyOwnerUsername.trim().toLowerCase();
    if (!companyNameInput.trim() || !companyOwnerName.trim() || !cleanUser || !companyPassword) {
      setErrorMsg("Company name, full name, unique username, and password are required.");
      return;
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUser)) {
      setErrorMsg("Username must be 3–32 characters using only letters, numbers, dots, hyphens, or underscores.");
      return;
    }
    if (companyPassword !== companyConfirmPassword) {
      setErrorMsg("Passwords do not match. Please verify both password fields.");
      return;
    }
    if (companyPassword.length < 5) {
      setErrorMsg("Password must be at least 5 characters long.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await createAgency({
        companyName: companyNameInput.trim(),
        name: companyOwnerName.trim(),
        username: cleanUser,
        email: companyOwnerEmail.trim() || undefined,
        password: companyPassword,
      });
      setIsLoading(false);

      if (!res.success) {
        setErrorMsg(res.error || "Failed to submit company application.");
      } else {
        setSuccessMsg(
          res.message ||
            `Application submitted for "${companyNameInput.trim()}" (@${cleanUser}). Once our team approves your account, sign in with your username to configure your database and workspace.`
        );
        setUsername(cleanUser);
        setPassword("");
        setCompanyNameInput("");
        setCompanyOwnerName("");
        setCompanyOwnerUsername("");
        setCompanyOwnerEmail("");
        setCompanyPassword("");
        setCompanyConfirmPassword("");
        setActiveTab("signin");
      }
    } catch (err) {
      setIsLoading(false);
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to reach the application server. Please try again."));
    }
  };

  const handleForgotPasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotUsername.trim()) return;
    setForgotSubmitted(true);
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-slate-950 text-slate-100 selection:bg-indigo-500 selection:text-white">
      {/* LEFT COLUMN: Outcome-Driven SaaS Value Showcase (Desktop) */}
      <div className="relative hidden lg:flex lg:w-[48%] xl:w-[52%] flex-col justify-between p-10 xl:p-14 overflow-hidden border-r border-slate-800/80 bg-gradient-to-br from-slate-950 via-[#0a0f1d] to-[#0c1427]">
        {/* Ambient Glows */}
        <div className="absolute top-0 -left-20 w-96 h-96 bg-indigo-600/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-10 right-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Top: Brand Header */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <Link href="/" className="group">
            <PublishFlowLogo size={40} dark subtitle={SAAS_SLOGAN} />
          </Link>

          <Link
            href="/"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-[11px] font-semibold text-slate-300 transition shrink-0"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>Overview</span>
          </Link>
        </div>

        {/* Middle: Outcome-Focused Investment Pitch */}
        <div className="relative z-10 my-auto py-8 max-w-xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-semibold mb-4">
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            <span>{SAAS_SLOGAN}</span>
          </div>

          <h1 className="text-3xl xl:text-4xl font-extrabold text-white tracking-tight leading-snug">
            Turn more manuscript leads into signed contracts and higher company revenue.
          </h1>

          <p className="mt-3 text-sm text-slate-400 leading-relaxed font-normal">
            Purpose-built to lift sales team productivity, accelerate first-response conversion, and recover stalled follow-ups—all inside one AI-assisted revenue cockpit.
          </p>

          {/* 3 ROI Pillars */}
          <div className="mt-7 space-y-3">
            <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm">
              <div className="w-8 h-8 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400 shrink-0 mt-0.5">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-200">Higher Sales Rep Productivity &amp; Output</h3>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">
                  AI conversation summaries, live visitor radar, and automated follow-ups let every rep handle more deals per day.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shrink-0 mt-0.5">
                <Target className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-200">Better Conversion Rates From Inquiry to Deposit</h3>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">
                  Move authors seamlessly from live chat to branded contracts and 1-click payment links before buyer momentum cools off.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-200">Verified Onboarding &amp; Full Data Ownership</h3>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">
                  Once your company account is approved, connect your own PostgreSQL database &amp; S3/R2 storage inside Settings so you own 100% of your pipeline data.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom: ROI & Security */}
        <div className="relative z-10 pt-5 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>{SAAS_SUBTITLE} • Zero-Trust Ready</span>
          </div>
          <span>One Closed Deal Covers Months of ROI</span>
        </div>
      </div>

      {/* RIGHT COLUMN: Scroll-Safe Authentication & Application Canvas */}
      <div className="flex-1 flex flex-col items-center p-6 sm:p-10 lg:p-12 bg-white text-slate-900 min-h-screen lg:h-screen lg:overflow-y-auto">
        <div className="w-full max-w-md my-auto py-4">
          {/* Mobile Brand Banner */}
          <div className="lg:hidden flex items-center justify-between mb-6">
            <Link href="/">
              <PublishFlowLogo size={36} subtitle={SAAS_SLOGAN} />
            </Link>
            <Link href="/" className="text-xs font-bold text-indigo-600 hover:underline">
              Overview
            </Link>
          </div>

          {/* ACTIVE SESSION CARD */}
          {currentUser ? (
            <div className="space-y-6 animate-in fade-in">
              <div className="p-6 rounded-3xl bg-slate-50 border border-slate-200 shadow-sm text-center">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-indigo-600 to-sky-500 text-white font-extrabold text-lg flex items-center justify-center mx-auto mb-3 shadow-md shadow-indigo-500/20">
                  {currentUser.realFullName
                    .split(" ")
                    .map(n => n[0])
                    .join("")
                    .slice(0, 2)}
                </div>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold mb-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Active Session Detected
                </div>

                <h2 className="text-lg font-bold text-slate-900">{currentUser.realFullName}</h2>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  {currentUser.username ? `@${currentUser.username}` : currentUser.loginEmail} &bull;{" "}
                  <span className="font-bold text-indigo-700 uppercase">
                    {currentUser.role.replace("_", " ")}
                  </span>
                </p>

                <div className="mt-6 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => router.push("/dashboard/radar")}
                    className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-600/20 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Launch Sales Cockpit</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    disabled={isSigningOut}
                    onClick={async () => {
                      setIsSigningOut(true);
                      await logout();
                      setIsSigningOut(false);
                      setUsername("");
                      setPassword("");
                    }}
                    className="w-full py-2 px-4 rounded-xl border border-slate-200 text-slate-600 hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200 font-medium text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isSigningOut ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LogOut className="w-3.5 h-3.5" />
                    )}
                    <span>{isSigningOut ? "Signing out..." : "Sign Out & Switch Account"}</span>
                  </button>
                </div>
              </div>

              <p className="text-center text-[11px] text-slate-400">
                Logged in on secure sales terminal &bull; Session protected
              </p>
            </div>
          ) : (
            /* AUTHENTICATION & APPLICATION INTERFACE */
            <div>
              {/* Form Header */}
              <div className="mb-5">
                <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                  {activeTab === "signin"
                    ? "Sign In to Cockpit"
                    : activeTab === "signup"
                    ? "Join Your Company Team"
                    : "Apply for Company Account"}
                </h2>
                <p className="text-xs text-slate-500 font-medium mt-1">
                  {activeTab === "signin"
                    ? "Enter your unique username and password to access your workspace."
                    : activeTab === "signup"
                    ? "Apply for a team account under your approved company."
                    : "Submit your company details for administrator approval."}
                </p>
              </div>

              {/* Tab Switcher */}
              <div className="flex p-1 bg-slate-100 rounded-xl mb-5 gap-1">
                <button
                  type="button"
                  onClick={() => switchTab("signin")}
                  className={`flex-1 py-2 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                    activeTab === "signin"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchTab("signup")}
                  className={`flex-1 py-2 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                    activeTab === "signup"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Join Team
                </button>
                <button
                  type="button"
                  onClick={() => switchTab("create_agency")}
                  className={`flex-1 py-2 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                    activeTab === "create_agency"
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Company Sign Up
                </button>
              </div>

              {/* Status & Error Alerts */}
              {isPendingAlert && (
                <div className="mb-5 p-4 rounded-2xl bg-amber-50 border border-amber-200/80 flex items-start gap-3 text-xs text-amber-900">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold mb-0.5">Application Pending Approval</p>
                    <p className="text-amber-800 leading-relaxed font-normal">
                      {pendingAlertText ||
                        "Your account is currently awaiting review. Once approved, you can sign in with your username and configure your workspace."}
                    </p>
                  </div>
                </div>
              )}

              {errorMsg && !isPendingAlert && (
                <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="font-medium">{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="mb-5 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed font-medium">{successMsg}</span>
                </div>
              )}

              {/* TAB 1: SIGN IN (Username & Password only) */}
              {activeTab === "signin" ? (
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Username
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <AtSign className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        name="login_username"
                        autoComplete="username"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="e.g. john_publishing"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs font-normal text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-slate-700">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotUsername(username);
                          setForgotSubmitted(false);
                          setIsForgotModalOpen(true);
                        }}
                        className="text-[11px] text-indigo-600 font-semibold hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type={showPassword ? "text" : "password"}
                        name="login_password"
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs font-normal text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-600 select-none">
                      <input
                        type="checkbox"
                        checked={rememberTerminal}
                        onChange={(e) => setRememberTerminal(e.target.checked)}
                        className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                      />
                      <span>Keep me signed in</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full mt-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 text-white font-bold text-xs shadow-md shadow-indigo-600/20 transition flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Signing In...</span>
                      </>
                    ) : (
                      <>
                        <span>Sign In &amp; Enter Cockpit</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              ) : activeTab === "signup" ? (
                /* TAB 2: JOIN TEAM (Staff Sign Up with Unique Username) */
                <form onSubmit={handleSignUp} className="space-y-3" autoComplete="off">
                  <div className="p-3 rounded-2xl bg-indigo-50/60 border border-indigo-100 text-xs text-slate-700">
                    <div className="flex items-center gap-1.5 font-bold text-indigo-900 mb-0.5">
                      <ShieldCheck className="w-4 h-4 text-indigo-600" />
                      <span>Team Access Approval</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Create a unique username below. Your Company Owner will review and approve your role before cockpit access unlocks.
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Company Name <span className="text-rose-500">*</span>{" "}
                      <span className="font-normal text-slate-400">(exact name or invite slug from your owner)</span>
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Building2 className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="text"
                        name="staff_company_name"
                        autoComplete="organization"
                        required
                        value={signupCompanyName}
                        onChange={(e) => setSignupCompanyName(e.target.value)}
                        placeholder="e.g. Summit Publishing LLC"
                        className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Full Name
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                          <User className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="text"
                          name="staff_full_name"
                          autoComplete="name"
                          required
                          value={signupName}
                          onChange={(e) => setSignupName(e.target.value)}
                          placeholder="e.g. Tariq Mehmood"
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Unique Username
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                          <AtSign className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="text"
                          name="staff_username"
                          autoComplete="off"
                          required
                          minLength={3}
                          value={signupUsername}
                          onChange={(e) => setSignupUsername(e.target.value.toLowerCase().replace(/\s+/g, ""))}
                          placeholder="tariq_closer"
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Contact Email <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Mail className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="email"
                        name="staff_contact_email"
                        autoComplete="off"
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        placeholder="e.g. tariq@company.com"
                        className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={showSignupPassword ? "text" : "password"}
                          name="staff_new_password"
                          autoComplete="new-password"
                          required
                          minLength={5}
                          value={signupPassword}
                          onChange={(e) => setSignupPassword(e.target.value)}
                          placeholder="Min 5 characters"
                          className="w-full px-3 pr-9 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupPassword(!showSignupPassword)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showSignupPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Confirm Password
                      </label>
                      <div className="relative">
                        <input
                          type={showSignupConfirmPassword ? "text" : "password"}
                          name="staff_confirm_password"
                          autoComplete="new-password"
                          required
                          minLength={5}
                          value={signupConfirmPassword}
                          onChange={(e) => setSignupConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full px-3 pr-9 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupConfirmPassword(!showSignupConfirmPassword)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showSignupConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full mt-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 text-white font-bold text-xs shadow-md shadow-indigo-600/20 transition flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Submitting Application...</span>
                      </>
                    ) : (
                      <>
                        <span>Submit Team Application</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                /* TAB 3: COMPANY SIGN UP / APPLICATION (Company Name + Unique Username + Approval Gate) */
                <form onSubmit={handleCreateAgency} className="space-y-3" autoComplete="off">
                  <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950">
                    <div className="flex items-center gap-1.5 font-bold mb-0.5">
                      <Clock className="w-3.5 h-3.5 text-indigo-600" />
                      <span>2-Step Verified Onboarding</span>
                    </div>
                    <p className="text-[11px] text-indigo-900/80 leading-relaxed">
                      Submit your company application below. Once approved, sign in with your unique username to connect your database, configure publishing brands, and invite your team.
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Company Name
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Building2 className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="text"
                        name="company_name"
                        autoComplete="off"
                        required
                        value={companyNameInput}
                        onChange={(e) => setCompanyNameInput(e.target.value)}
                        placeholder="e.g. Summit Literary Group LLC"
                        className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Your Full Name
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                          <User className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="text"
                          name="company_owner_name"
                          autoComplete="off"
                          required
                          value={companyOwnerName}
                          onChange={(e) => setCompanyOwnerName(e.target.value)}
                          placeholder="e.g. Jordan Hayes"
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Unique Username
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                          <AtSign className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="text"
                          name="company_owner_username"
                          autoComplete="off"
                          required
                          minLength={3}
                          value={companyOwnerUsername}
                          onChange={(e) =>
                            setCompanyOwnerUsername(e.target.value.toLowerCase().replace(/\s+/g, ""))
                          }
                          placeholder="jordan_summit"
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Contact Email <span className="font-normal text-slate-400">(optional — login uses username)</span>
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Mail className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="email"
                        name="company_contact_email"
                        autoComplete="off"
                        value={companyOwnerEmail}
                        onChange={(e) => setCompanyOwnerEmail(e.target.value)}
                        placeholder="owner@company.com"
                        className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={showCompanyPassword ? "text" : "password"}
                          name="company_new_password"
                          autoComplete="new-password"
                          required
                          minLength={5}
                          value={companyPassword}
                          onChange={(e) => setCompanyPassword(e.target.value)}
                          placeholder="Min 5 characters"
                          className="w-full px-3 pr-9 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCompanyPassword(!showCompanyPassword)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showCompanyPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Confirm Password
                      </label>
                      <input
                        type="password"
                        name="company_confirm_password"
                        autoComplete="new-password"
                        required
                        minLength={5}
                        value={companyConfirmPassword}
                        onChange={(e) => setCompanyConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full mt-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-700 hover:to-emerald-700 text-white font-bold text-xs shadow-md shadow-indigo-600/20 transition flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Submitting Application...</span>
                      </>
                    ) : (
                      <>
                        <span>Apply for Company Account</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* Bottom Legal */}
              <div className="mt-7 pt-4 border-t border-slate-100 text-center">
                <p className="text-[11px] text-slate-500 font-medium">
                  {SAAS_NAME} &bull; {SAAS_SLOGAN}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Authorized personnel only. Activity is logged for workspace security.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FORGOT PASSWORD MODAL */}
      {isForgotModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 text-slate-900 relative">
            <button
              type="button"
              onClick={() => setIsForgotModalOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center mb-3">
              <KeyRound className="w-5 h-5" />
            </div>

            <h3 className="text-base font-bold text-slate-900">Account Password Reset</h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Workspace security requires password resets to be authorized by your Company Owner or Platform Support.
            </p>

            {forgotSubmitted ? (
              <div className="mt-5 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                <p className="font-bold mb-1">Reset Request Logged</p>
                <p className="leading-relaxed">
                  Please contact your Company Owner (or platform support) to reset credentials for{" "}
                  <strong>@{forgotUsername}</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setIsForgotModalOpen(false)}
                  className="mt-3 w-full py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 transition cursor-pointer"
                >
                  Return to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotPasswordSubmit} className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Your Username
                  </label>
                  <input
                    type="text"
                    required
                    value={forgotUsername}
                    onChange={(e) => setForgotUsername(e.target.value)}
                    placeholder="e.g. john_publishing"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 text-xs font-normal text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                  />
                </div>

                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsForgotModalOpen(false)}
                    className="flex-1 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold text-xs hover:bg-slate-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm transition cursor-pointer"
                  >
                    Request Reset
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
