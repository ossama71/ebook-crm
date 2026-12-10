"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { formatStaffSubtitle } from "@/utils/repDisplay";
import { UserRole } from "@/types/auth";
import {
  Building2,
  ChevronDown,
  UserCheck,
  Crown,
  Shield,
  Zap,
  Megaphone,
  LogOut,
  Phone,
  Layers,
  Sparkles,
  Plus,
} from "lucide-react";

export function Navbar() {
  const router = useRouter();
  const { currentUser, brands, agencyName, logout } = useAuth();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [brandDropdownOpen, setBrandDropdownOpen] = useState(false);
  const [selectedBrandId, setSelectedBrandId] = useState(brands[0]?.id || "");

  const selectedBrand = brands.find(b => b.id === selectedBrandId) || brands[0];

  const getRoleBadge = (role: UserRole | "unassigned") => {
    switch (role) {
      case "owner":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <Crown className="w-3 h-3 text-amber-600" />
            Agency Owner
          </span>
        );
      case "sales_lead":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
            <Shield className="w-3 h-3 text-sky-600" />
            Sales Team Lead
          </span>
        );
      case "sales_rep":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
            <Zap className="w-3 h-3 text-indigo-600" />
            Sales Rep
          </span>
        );
      case "marketer":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-800 border border-purple-200">
            <Megaphone className="w-3 h-3 text-purple-600" />
            Marketer
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
            Pending Role
          </span>
        );
    }
  };

  return (
    <header className="h-14 border-b border-slate-200 bg-white/95 backdrop-blur-md px-4 flex items-center justify-between sticky top-0 z-40 select-none shadow-xs">
      {/* Left: Agency Title & Multi-Brand Switcher */}
      <div className="flex items-center gap-3">
        <Link href="/dashboard/employees" className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 to-sky-500 flex items-center justify-center shadow-md shadow-indigo-500/20 text-white font-bold text-xs">
            PF
          </div>
          <div>
            <span className="font-extrabold text-sm tracking-tight text-slate-900 block leading-none">
              PublishFlow
            </span>
            <span className="text-[10px] text-slate-500 font-medium">{agencyName}</span>
          </div>
        </Link>

        <span className="text-slate-300">|</span>

        {/* Active Brand Selector */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setBrandDropdownOpen(!brandDropdownOpen)}
            className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-xs font-semibold text-slate-800 transition cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-indigo-600" />
            <span>{selectedBrand ? selectedBrand.name : "No Brands Configured"}</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {brandDropdownOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setBrandDropdownOpen(false)}
              />
              <div className="absolute left-0 mt-1.5 w-60 rounded-xl bg-white border border-slate-200 shadow-xl p-1.5 z-50 text-xs">
                <p className="px-2.5 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Publishing Brands
                </p>
                {brands.length === 0 ? (
                  <div className="p-3 text-center space-y-2">
                    <p className="text-[11px] text-slate-500 font-medium">No brands created yet.</p>
                    <Link
                      href="/dashboard/settings?tab=brands"
                      onClick={() => setBrandDropdownOpen(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs shadow-xs transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Create Brand</span>
                    </Link>
                  </div>
                ) : (
                  brands.map(b => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setSelectedBrandId(b.id);
                        setBrandDropdownOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-lg flex flex-col transition cursor-pointer ${
                        b.id === selectedBrandId
                          ? "bg-indigo-50 text-indigo-900 font-bold"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span>{b.name}</span>
                      <span className="text-[10px] text-slate-400 font-normal">{b.tagline}</span>
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Center: Front-Facing Persona Disguise Pill */}
      {currentUser && (
        <div className="hidden lg:flex items-center gap-2 px-3 py-1 rounded-xl bg-slate-50 border border-slate-200/90 text-xs">
          {currentUser.role === "marketer" ? (
            <div className="flex items-center gap-2 text-purple-800 font-semibold">
              <Megaphone className="w-3.5 h-3.5 text-purple-600" />
              <span>Inbound Marketing Ops</span>
              <span className="text-slate-400">&bull;</span>
              <span className="text-[11px] font-mono text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                Target: {currentUser.monthlyLeadTarget || 300} Leads/Mo
              </span>
            </div>
          ) : (
            <Link
              href="/dashboard/settings"
              className="flex items-center gap-2 hover:bg-slate-200/60 px-2 py-0.5 rounded-lg transition cursor-pointer text-left"
              title="Click to customize your brand personas & DID lines in Settings"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="text-slate-500 font-medium">Brand Personas:</span>
              <strong className="text-slate-900 font-bold">
                {currentUser.brandPersonas && currentUser.brandPersonas.length > 0
                  ? currentUser.brandPersonas[0].pseudonymName
                  : currentUser.westernPersonaName || "Configure"}
              </strong>
              {currentUser.brandPersonas && currentUser.brandPersonas.length > 1 && (
                <span className="text-[10px] bg-indigo-50 text-indigo-700 px-1.5 py-0.2 rounded-full font-extrabold border border-indigo-200">
                  +{currentUser.brandPersonas.length - 1} brands
                </span>
              )}
              <span className="text-[10px] text-indigo-600 font-bold ml-1 underline">Settings</span>
            </Link>
          )}
        </div>
      )}

      {/* Right: Current User & Menu */}
      <div className="flex items-center gap-3">
        {currentUser ? (
          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen(!userMenuOpen)}
              className="flex items-center gap-2 p-1 rounded-xl hover:bg-slate-100 transition cursor-pointer"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo-600 to-sky-500 text-white flex items-center justify-center text-xs font-bold shadow-xs">
                {currentUser.realFullName
                  .split(" ")
                  .map(n => n[0])
                  .join("")
                  .slice(0, 2)}
              </div>
              <div className="hidden md:block text-left text-xs leading-none">
                <span className="font-bold text-slate-900 block flex items-center gap-1">
                  {currentUser.realFullName}
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </span>
                <span className="text-[10px] text-indigo-600 uppercase font-bold tracking-wider">
                  {currentUser.role.replace("_", " ")}
                </span>
              </div>
            </button>

            {userMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setUserMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-slate-200 shadow-xl p-2.5 z-50 animate-in fade-in slide-in-from-top-1 text-xs">
                  <div className="p-2 border-b border-slate-100">
                    <p className="font-bold text-slate-900">{currentUser.realFullName}</p>
                    {formatStaffSubtitle(currentUser) && (
                      <p className="text-[11px] text-slate-500 font-mono">{formatStaffSubtitle(currentUser)}</p>
                    )}
                    <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                      {getRoleBadge(currentUser.role)}
                      {currentUser.role !== "marketer" && currentUser.maxConcurrentChats !== undefined && (
                        <span className="text-[10px] text-slate-400 font-medium">
                          {currentUser.maxConcurrentChats} max chats
                        </span>
                      )}
                      {currentUser.role === "marketer" && (
                        <span className="text-[10px] text-purple-700 font-semibold bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                          Target: {currentUser.monthlyLeadTarget || 300} leads/mo
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Self-service brand personas link */}
                  <div className="pt-2 px-1">
                    <Link
                      href="/dashboard/settings"
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full text-left px-2.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold transition flex items-center gap-2 cursor-pointer border border-indigo-100 text-xs"
                    >
                      <UserCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="truncate">
                        <span>Brand Personas &amp; Settings</span>
                        <span className="block text-[10px] text-indigo-500 font-normal truncate">
                          Manage aliases &amp; phone DIDs per brand
                        </span>
                      </div>
                    </Link>
                  </div>

                  <div className="pt-2 mt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        logout();
                        setUserMenuOpen(false);
                        router.push("/login");
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-xl text-rose-600 hover:bg-rose-50 font-bold transition flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        ) : (
          <Link
            href="/login"
            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold text-xs hover:bg-indigo-700 transition"
          >
            Sign In
          </Link>
        )}
      </div>
    </header>
  );
}
