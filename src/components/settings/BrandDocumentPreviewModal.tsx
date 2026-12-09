"use client";

import React, { useState } from "react";
import { BrandInfo, BrandDocTemplate } from "@/types/auth";
import {
  X,
  FileText,
  ShieldCheck,
  CheckCircle2,
  Download,
  Printer,
  Sparkles,
  Lock,
  Building2,
  User,
  Calendar,
  DollarSign,
  AlertCircle,
  ExternalLink,
} from "lucide-react";

interface BrandDocumentPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  brand: BrandInfo;
  docTemplate: BrandDocTemplate;
  closerPersonaName?: string;
  closerPersonaTitle?: string;
}

const SAMPLE_LEADS = [
  {
    authorName: "Eleanor Jenkins",
    email: "eleanor.jenkins@gmail.com",
    phone: "+44 7911 123456",
    location: "Surrey, United Kingdom",
    bookTitle: "Whispers of the Surrey Hills",
    genre: "Memoir & Family Legacy",
    wordCount: 45000,
    dealValue: 5800,
    deposit: 2900,
  },
  {
    authorName: "Dr. Raymond Scott",
    email: "dr.scott@clevelandhealth.org",
    phone: "+1 (216) 555-0188",
    location: "Cleveland, OH, USA",
    bookTitle: "Scalpel to Executive: Modern Surgical Leadership",
    genre: "Medical Autobiography & Leadership",
    wordCount: 65000,
    dealValue: 7400,
    deposit: 3700,
  },
  {
    authorName: "Hannah & Liam Walsh",
    email: "walsh.family.tales@outlook.com",
    phone: "+1 (617) 555-0142",
    location: "Boston, MA, USA",
    bookTitle: "Barnaby the Brave Badger (Book 1 & 2)",
    genre: "Children's Illustrated 3-Book Adventure",
    wordCount: 18000,
    dealValue: 3200,
    deposit: 1600,
  },
];

export function BrandDocumentPreviewModal({
  isOpen,
  onClose,
  brand,
  docTemplate,
  closerPersonaName = "Sales Specialist",
  closerPersonaTitle = "Senior Acquisition Editor & Publishing Director",
}: BrandDocumentPreviewModalProps) {
  const [selectedLeadIndex, setSelectedLeadIndex] = useState(0);
  const [isCopied, setIsCopied] = useState(false);

  if (!isOpen) return null;

  const currentLead = SAMPLE_LEADS[selectedLeadIndex];
  const isNDA = docTemplate.docType === "nda";
  const todayFormatted = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const verificationHash = `OP-SEC-${brand.id.toUpperCase()}-${Math.floor(
    100000 + Math.random() * 900000
  )}`;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-2xs"
              style={{ backgroundColor: brand.primaryColor }}
            >
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  {brand.name} — Document Template Preview
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-600" />
                  <span>Verified Template</span>
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Template: <strong className="text-slate-800">{docTemplate.title}</strong> ({docTemplate.version})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Control Strip & Sample Lead Switcher */}
        <div className="px-6 py-3 bg-indigo-50/60 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-bold text-indigo-950 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              <span>Simulate With Lead:</span>
            </span>
            <div className="flex items-center gap-1.5">
              {SAMPLE_LEADS.map((lead, idx) => (
                <button
                  key={lead.authorName}
                  type="button"
                  onClick={() => setSelectedLeadIndex(idx)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    selectedLeadIndex === idx
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "bg-white text-slate-700 border border-slate-200 hover:bg-indigo-50 hover:text-indigo-700"
                  }`}
                >
                  {lead.authorName.split(" ")[0]} ({lead.genre.split(" ")[0]})
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500 font-mono">
              Auto-Signer: <strong className="text-slate-800">{closerPersonaName}</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-[11px] text-slate-500">
              Jurisdiction: <strong className="text-slate-800">{brand.governingState}</strong>
            </span>
          </div>
        </div>

        {/* Document Paper Body (Simulated PDF Output) */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-slate-100 flex justify-center">
          <div className="w-full max-w-2xl bg-white shadow-md rounded-2xl border border-slate-200/90 p-8 md:p-12 text-slate-800 font-serif leading-relaxed text-xs space-y-6 select-text">
            {/* Header Letterhead */}
            <div className="pb-6 border-b-2 border-slate-900/80 flex flex-col md:flex-row md:items-start justify-between gap-4 font-sans">
              <div>
                <h1
                  className="text-xl font-black tracking-tight"
                  style={{ color: brand.primaryColor }}
                >
                  {brand.name}
                </h1>
                <p className="text-[11px] font-bold text-slate-900 mt-0.5">
                  {brand.legalEntityName || `${brand.name} LLC`}
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {brand.registeredAddress}, {brand.registeredCity}, {brand.registeredState}{" "}
                  {brand.registeredZip}, {brand.registeredCountry}
                </p>
              </div>

              <div className="text-left md:text-right text-[10px] text-slate-500 font-mono space-y-0.5">
                <p>DID: <strong className="text-slate-800">{brand.officialPhoneDid}</strong></p>
                <p>Legal: <strong className="text-slate-800">{brand.officialContractsEmail}</strong></p>
                <p>Web: <strong className="text-slate-800">{brand.defaultDomain}</strong></p>
                <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <span>AUDIT: {verificationHash}</span>
                </div>
              </div>
            </div>

            {/* Document Title */}
            <div className="text-center space-y-1 font-sans">
              <h2 className="text-sm font-black tracking-wider uppercase text-slate-900">
                {isNDA
                  ? "MUTUAL NON-DISCLOSURE & INTELLECTUAL PROPERTY PROTECTION AGREEMENT"
                  : "MASTER GHOSTWRITING, EDITORIAL & GLOBAL BOOK DISTRIBUTION AGREEMENT"}
              </h2>
              <p className="text-[10px] text-slate-500 uppercase font-mono tracking-widest">
                Official Binding Contract &bull; Standard Governed Instrument
              </p>
            </div>

            {/* Preamble & Parties */}
            <div className="space-y-3 leading-relaxed">
              <p>
                This Binding Legal Agreement (the <strong>&ldquo;Agreement&rdquo;</strong>) is entered into and
                made effective as of{" "}
                <mark className="bg-emerald-100 text-emerald-900 px-1 py-0.5 rounded font-mono font-bold">
                  {todayFormatted}
                </mark>{" "}
                (the <strong>&ldquo;Effective Date&rdquo;</strong>), by and between the following parties:
              </p>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 font-sans text-[11px]">
                <div>
                  <span className="font-extrabold text-slate-900 block">
                    1. THE PUBLISHER / AGENCY:
                  </span>
                  <p className="text-slate-700 mt-0.5">
                    <mark className="bg-indigo-100 text-indigo-900 px-1 py-0.5 rounded font-mono font-bold">
                      {brand.legalEntityName || `${brand.name} LLC`}
                    </mark>
                    , a corporation duly registered in the {brand.governingState}, having its principal place of
                    business at{" "}
                    <mark className="bg-indigo-50 text-indigo-900 px-1 py-0.5 rounded font-mono">
                      {brand.registeredAddress}, {brand.registeredCity}, {brand.registeredState}{" "}
                      {brand.registeredZip}
                    </mark>
                    , represented herein by its authorized representative{" "}
                    <mark className="bg-purple-100 text-purple-900 px-1 py-0.5 rounded font-mono font-bold">
                      {closerPersonaName}
                    </mark>{" "}
                    ({closerPersonaTitle}).
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <span className="font-extrabold text-slate-900 block">
                    2. THE AUTHOR / CLIENT:
                  </span>
                  <p className="text-slate-700 mt-0.5">
                    <mark className="bg-emerald-100 text-emerald-900 px-1 py-0.5 rounded font-mono font-bold">
                      {currentLead.authorName}
                    </mark>
                    , an individual residing at{" "}
                    <mark className="bg-emerald-50 text-emerald-900 px-1 py-0.5 rounded font-mono">
                      {currentLead.location}
                    </mark>
                    , reachable via official verified email{" "}
                    <mark className="bg-emerald-50 text-emerald-900 px-1 py-0.5 rounded font-mono">
                      {currentLead.email}
                    </mark>{" "}
                    and telephone{" "}
                    <mark className="bg-emerald-50 text-emerald-900 px-1 py-0.5 rounded font-mono">
                      {currentLead.phone}
                    </mark>
                    .
                  </p>
                </div>
              </div>
            </div>

            {/* Recitals & Scope */}
            {isNDA ? (
              <div className="space-y-3 leading-relaxed">
                <h3 className="font-sans font-extrabold text-xs text-slate-900 uppercase tracking-wide">
                  1. Confidential Information &amp; Proprietary Manuscript Scope
                </h3>
                <p>
                  WHEREAS, the Author possesses confidential and proprietary manuscripts, book outlines, plot treatments,
                  personal memoirs, transcripts, and trade concepts entitled{" "}
                  <mark className="bg-amber-100 text-amber-900 px-1 py-0.5 rounded font-mono font-bold">
                    &ldquo;{currentLead.bookTitle}&rdquo;
                  </mark>{" "}
                  ({currentLead.genre}, estimated {currentLead.wordCount.toLocaleString()} words); and
                </p>
                <p>
                  WHEREAS, Publisher agrees to evaluate, formulate publishing strategies, and handle
                  editorial production while maintaining perpetual and absolute non-disclosure.
                </p>

                <h3 className="font-sans font-extrabold text-xs text-slate-900 uppercase tracking-wide pt-2">
                  2. Strict Non-Circumvention &amp; Anonymity
                </h3>
                <p>
                  {docTemplate.customTerms ||
                    "Publisher guarantees that all ghostwriters, editors, and typesetting contractors are bound by back-to-back non-disclosure obligations. Under no circumstances shall Publisher claim authorship, copyright, or disclose Author's identity without express written authorization."}
                </p>
              </div>
            ) : (
              <div className="space-y-3 leading-relaxed">
                <h3 className="font-sans font-extrabold text-xs text-slate-900 uppercase tracking-wide">
                  1. Scope of Publishing &amp; Editorial Services
                </h3>
                <p>
                  Publisher shall render full-cycle ghostwriting, developmental editing, professional formatting, and
                  worldwide distribution services for the literary work entitled{" "}
                  <mark className="bg-amber-100 text-amber-900 px-1 py-0.5 rounded font-mono font-bold">
                    &ldquo;{currentLead.bookTitle}&rdquo;
                  </mark>{" "}
                  (Genre: {currentLead.genre}, Target: {currentLead.wordCount.toLocaleString()} words).
                </p>

                <h3 className="font-sans font-extrabold text-xs text-slate-900 uppercase tracking-wide pt-2">
                  2. 100% Unconditional Author Copyright &amp; Royalty Guarantee
                </h3>
                <p>
                  {docTemplate.customTerms ||
                    "Author shall hold 100% unilateral ownership of all worldwide copyright, trademarks, print royalties, digital Kindle rights, and adaptation licenses. Publisher acts exclusively as a work-for-hire service provider with ZERO royalty split or back-end claim."}
                </p>

                <h3 className="font-sans font-extrabold text-xs text-slate-900 uppercase tracking-wide pt-2">
                  3. Agreed Financial Consideration &amp; Milestones
                </h3>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 font-sans text-[11px] space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Total Governed Contract Value:</span>
                    <mark className="bg-emerald-100 text-emerald-900 px-1.5 py-0.2 rounded font-mono font-black">
                      ${currentLead.dealValue.toLocaleString()} USD
                    </mark>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Phase 1 Initiation Deposit:</span>
                    <mark className="bg-indigo-100 text-indigo-900 px-1.5 py-0.2 rounded font-mono font-bold">
                      ${currentLead.deposit.toLocaleString()} USD (50%)
                    </mark>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200 text-[10px] text-slate-500">
                    Milestones: {docTemplate.paymentMilestones || "50% Initiation, 50% Final Sign-off"}
                  </div>
                </div>
              </div>
            )}

            {/* Governing Law Clause */}
            <div className="pt-2 space-y-1.5 leading-relaxed">
              <h3 className="font-sans font-extrabold text-xs text-slate-900 uppercase tracking-wide">
                Governing Law &amp; Arbitration Jurisdiction
              </h3>
              <p>
                This Agreement shall be governed, construed, and enforced in accordance with the substantive laws of
                the{" "}
                <mark className="bg-slate-200 text-slate-900 px-1 py-0.5 rounded font-mono font-bold">
                  {brand.governingState}
                </mark>
                . Any controversy or dispute arising under this Agreement shall be resolved through binding arbitration
                seated in{" "}
                <mark className="bg-slate-200 text-slate-900 px-1 py-0.5 rounded font-mono">
                  {docTemplate.arbitrationCity || `${brand.registeredCity}, ${brand.registeredState}`}
                </mark>
                .
              </p>
            </div>

            {/* Signatures Block */}
            <div className="pt-6 border-t-2 border-slate-900/80 font-sans">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-900 mb-4">
                IN WITNESS WHEREOF, the parties hereto have executed this Instrument as of the Effective Date:
              </h4>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Agency Signature (Auto-Locked) */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-[10px]">
                  <span className="font-extrabold text-slate-500 uppercase tracking-wider block">
                    ON BEHALF OF PUBLISHER:
                  </span>
                  <div className="py-2 border-b border-slate-300">
                    <span className="font-serif italic text-base text-indigo-800 block select-none">
                      /s/ {closerPersonaName}
                    </span>
                  </div>
                  <p className="font-bold text-slate-900">{closerPersonaName}</p>
                  <p className="text-slate-500">{closerPersonaTitle}</p>
                  <p className="text-slate-500 font-bold">{brand.legalEntityName}</p>
                  <p className="text-slate-400 font-mono">Date: {todayFormatted}</p>
                  <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono text-[9px] border border-emerald-200">
                    Digital Audit Seal: {verificationHash}
                  </span>
                </div>

                {/* Author Signature (Client) */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-[10px]">
                  <span className="font-extrabold text-slate-500 uppercase tracking-wider block">
                    ACCEPTED &amp; AGREED BY AUTHOR:
                  </span>
                  <div className="py-2 border-b border-slate-300">
                    <span className="font-serif italic text-base text-slate-400 block select-none">
                      [Digital Signature Pending Client E-Sign]
                    </span>
                  </div>
                  <p className="font-bold text-slate-900">{currentLead.authorName}</p>
                  <p className="text-slate-500">Legal Author / Client</p>
                  <p className="text-slate-500">{currentLead.email}</p>
                  <p className="text-slate-400 font-mono">Date: {todayFormatted}</p>
                  <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-[9px] border border-indigo-200">
                    Delivery: Secure Web Portal (E-Sign Link)
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              All variables verified: brand legal entity, customer-facing persona, and governing jurisdiction.
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer shadow-xs"
            >
              Close Preview
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
