"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { BrandInfo } from "@/types/auth";
import {
  X,
  Building2,
  Check,
  CheckCircle2,
  AlertCircle,
  Plus,
  ExternalLink,
  Copy,
  Code,
  Globe,
  Sparkles,
  ArrowRight,
} from "lucide-react";

interface CreateBrandModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CreateBrandModal({ isOpen, onClose }: CreateBrandModalProps) {
  const { createBrand, currentUser } = useAuth();

  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#4f46e5");
  const [defaultDomain, setDefaultDomain] = useState("");
  const [legalEntityName, setLegalEntityName] = useState("");
  const [officialPhoneDid, setOfficialPhoneDid] = useState("");
  const [officialSupportEmail, setOfficialSupportEmail] = useState("");
  const [officialContractsEmail, setOfficialContractsEmail] = useState("");

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdBrand, setCreatedBrand] = useState<BrandInfo | null>(null);
  const [copiedType, setCopiedType] = useState<"link" | "script" | "iframe" | null>(null);
  const [origin, setOrigin] = useState("http://localhost:3000");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  if (!isOpen) return null;

  const handleReset = () => {
    setName("");
    setTagline("");
    setPrimaryColor("#4f46e5");
    setDefaultDomain("");
    setLegalEntityName("");
    setOfficialPhoneDid("");
    setOfficialSupportEmail("");
    setOfficialContractsEmail("");
    setErrorMsg(null);
    setCreatedBrand(null);
    setCopiedType(null);
  };

  const handleClose = () => {
    handleReset();
    onClose();
  };

  const handleCopy = (type: "link" | "script" | "iframe", text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2500);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !defaultDomain.trim()) {
      setErrorMsg("Brand Name and Default Domain are required.");
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    const cleanDomain = defaultDomain.trim().toLowerCase();
    const cleanName = name.trim();

    const res = await createBrand({
      name: cleanName,
      tagline: tagline.trim() || "Full-Service Book Publishing & Distribution",
      primaryColor,
      defaultDomain: cleanDomain,
      legalEntityName: legalEntityName.trim() || `${cleanName} LLC`,
      officialPhoneDid: officialPhoneDid.trim() || "+1 (302) 555-0100",
      officialSupportEmail: officialSupportEmail.trim() || `support@${cleanDomain}`,
      officialContractsEmail: officialContractsEmail.trim() || `contracts@${cleanDomain}`,
    });

    setIsLoading(false);
    if (res.success && res.brand) {
      setCreatedBrand(res.brand);
    } else if (res.success) {
      // Fallback constructed brand if backend didn't return full object
      setCreatedBrand({
        id: `brand-${cleanName.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
        name: cleanName,
        tagline: tagline.trim() || "Full-Service Book Publishing & Distribution",
        primaryColor,
        defaultDomain: cleanDomain,
        legalEntityName: legalEntityName.trim() || `${cleanName} LLC`,
        registeredAddress: "1209 Orange Street, Suite 400",
        registeredCity: "Wilmington",
        registeredState: "DE",
        registeredZip: "19801",
        registeredCountry: "United States",
        officialPhoneDid: officialPhoneDid.trim() || "+1 (302) 555-0100",
        officialSupportEmail: officialSupportEmail.trim() || `support@${cleanDomain}`,
        officialContractsEmail: officialContractsEmail.trim() || `contracts@${cleanDomain}`,
        governingState: "State of Delaware",
        strictAutomatedMode: true,
        requireCryptographicAuditSeal: true,
        defaultSignerTitle: "Managing Director & Authorized Legal Signatory",
        ndaTemplate: {} as any,
        contractTemplate: {} as any,
      });
    } else {
      setErrorMsg(res.error || "Failed to create brand.");
    }
  };

  const tenantAttr =
    currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01"
      ? currentUser.tenantId
      : "";
  const tenantQuery = tenantAttr ? `&tenant=${encodeURIComponent(tenantAttr)}` : "";

  const testChatUrl = createdBrand ? `${origin}/chat-demo?brandId=${encodeURIComponent(createdBrand.id)}${tenantQuery}` : "";

  const scriptEmbedCode = createdBrand
    ? `<!-- PublishFlow Live Chat Widget for ${createdBrand.name} -->\n<script \n  src="${origin}/embed/chat-widget.js" \n  data-brand-id="${createdBrand.id}" \n  ${tenantAttr ? `data-tenant="${tenantAttr}" \n  ` : ""}data-color="${createdBrand.primaryColor}" \n  defer>\n</script>`
    : "";

  const iframeEmbedCode = createdBrand
    ? `<!-- PublishFlow Embedded Live Chat for ${createdBrand.name} -->\n<iframe \n  src="${origin}/chat-demo?brandId=${encodeURIComponent(createdBrand.id)}&embedded=true${tenantQuery}" \n  width="100%" \n  height="640" \n  style="border: none; border-radius: 16px; box-shadow: 0 10px 25px rgba(0,0,0,0.15);" \n  allow="microphone; autoplay; clipboard-write">\n</iframe>`
    : "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-xl bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 text-slate-900 relative max-h-[92vh] overflow-y-auto">
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-lg"
        >
          <X className="w-4 h-4" />
        </button>

        {/* POST-CREATION SUCCESS & LIVE TESTING VIEW */}
        {createdBrand ? (
          <div className="space-y-5 animate-in fade-in duration-200">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <span>Brand Created Successfully</span>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  <strong>{createdBrand.name}</strong> is live and connected to your CRM floor.
                </p>
              </div>
            </div>

            {/* Brand Meta Summary Card */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className="w-4 h-4 rounded-full ring-2 ring-white shadow-xs shrink-0"
                  style={{ backgroundColor: createdBrand.primaryColor }}
                />
                <div>
                  <p className="text-xs font-bold text-slate-900">{createdBrand.name}</p>
                  <p className="text-[11px] font-mono text-slate-500">{createdBrand.defaultDomain}</p>
                </div>
              </div>
              <span className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700">
                {createdBrand.legalEntityName || `${createdBrand.name} LLC`}
              </span>
            </div>

            {/* 1. AUTO-GENERATED TEST CHAT BANNER */}
            <div className="p-4 rounded-xl bg-slate-900 text-white shadow-xs space-y-3 border border-slate-800">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Live Chat Test Sandbox</span>
                  </h4>
                  <p className="text-[11px] text-slate-300">
                    Open a standalone session to simulate incoming traffic for {createdBrand.name}.
                  </p>
                </div>

                <a
                  href={testChatUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 rounded-xl text-white font-bold text-xs shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  style={{ backgroundColor: createdBrand.primaryColor }}
                >
                  <span>Open Test Chat</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-indigo-200 truncate select-all">
                  {testChatUrl}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy("link", testChatUrl)}
                  className="px-2.5 py-1 rounded-md bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/30 text-xs font-bold transition flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedType === "link" ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* 2. READY-TO-COPY WEBSITE EMBED SNIPPETS */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Code className="w-3.5 h-3.5 text-indigo-600" />
                <span>Website Embed Snippets</span>
              </h4>

              {/* Script tag embed */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700">
                    Floating Chat Bubble (&lt;script&gt;)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy("script", scriptEmbedCode)}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                  >
                    {copiedType === "script" ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-600 font-bold">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Script</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-2.5 rounded-lg bg-slate-900 text-slate-200 font-mono text-[10px] overflow-x-auto leading-relaxed border border-slate-800 select-all">
{scriptEmbedCode}
                </pre>
              </div>

              {/* iframe embed */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700">
                    Inline Frame (&lt;iframe&gt;)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy("iframe", iframeEmbedCode)}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                  >
                    {copiedType === "iframe" ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-600 font-bold">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy iframe</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-2.5 rounded-lg bg-slate-900 text-slate-200 font-mono text-[10px] overflow-x-auto leading-relaxed border border-slate-800 select-all">
{iframeEmbedCode}
                </pre>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <span>Done / View in Brands Tab</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          /* BRAND CREATION FORM */
          <>
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Add Publishing Brand</h3>
              </div>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Brand Commercial Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => {
                    setName(e.target.value);
                    if (!legalEntityName) setLegalEntityName(`${e.target.value} LLC`);
                  }}
                  placeholder="e.g. Horizon Literary Press"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Brand Tagline
                </label>
                <input
                  type="text"
                  value={tagline}
                  onChange={e => setTagline(e.target.value)}
                  placeholder="e.g. Premium Memoirs & Non-Fiction Distribution"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Primary Brand Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={e => setPrimaryColor(e.target.value)}
                      className="w-8 h-8 rounded-lg border border-slate-200 cursor-pointer p-0.5"
                    />
                    <input
                      type="text"
                      value={primaryColor}
                      onChange={e => setPrimaryColor(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-mono uppercase"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Default Web Domain *
                  </label>
                  <input
                    type="text"
                    required
                    value={defaultDomain}
                    onChange={e => setDefaultDomain(e.target.value)}
                    placeholder="e.g. horizonliterary.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Registered Legal Entity Name
                </label>
                <input
                  type="text"
                  value={legalEntityName}
                  onChange={e => setLegalEntityName(e.target.value)}
                  placeholder="e.g. Horizon Literary Press LLC"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Official Virtual Phone DID
                  </label>
                  <input
                    type="text"
                    value={officialPhoneDid}
                    onChange={e => setOfficialPhoneDid(e.target.value)}
                    placeholder="+1 (302) 555-0188"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Official Support Email
                  </label>
                  <input
                    type="email"
                    value={officialSupportEmail}
                    onChange={e => setOfficialSupportEmail(e.target.value)}
                    placeholder="support@domain.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/60 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isLoading}
                  className="flex-1 py-2 px-3 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? (
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Create Brand</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
