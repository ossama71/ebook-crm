"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { StaffUser, UserRole } from "@/types/auth";
import { formatStaffSubtitle, getRealDisplayEmail } from "@/utils/repDisplay";
import { ApproveStaffModal } from "@/components/employees/ApproveStaffModal";
import { ManageMemberBrandsModal } from "@/components/employees/ManageMemberBrandsModal";
import { EditEmployeeModal } from "@/components/employees/EditEmployeeModal";
import { SellerPersonaModal } from "@/components/employees/SellerPersonaModal";
import { ReassignStaffLeadsModal } from "@/components/employees/ReassignStaffLeadsModal";
import { ManageUserBrandEmailsModal } from "@/components/employees/ManageUserBrandEmailsModal";
import {
  Users,
  Shield,
  Crown,
  Zap,
  Megaphone,
  Search,
  Building2,
  Lock,
  ArrowRightLeft,
  AlertTriangle,
  UserCheck,
  Snowflake,
  Clock,
  Layers,
  Edit3,
  Trash2,
  UserX,
  RefreshCw,
  CheckCircle2,
  Loader2,
  Link2,
  Check,
} from "lucide-react";

export default function EmployeesPage() {
  const {
    users,
    currentUser,
    agencyName,
    toggleUserStatus,
    rejectEmployee,
    brands,
    deleteEmployee,
    refreshEmployees,
    isAuthLoaded,
  } = useAuth();
  const toast = useToast();

  const [copiedInvite, setCopiedInvite] = useState(false);

  useEffect(() => {
    refreshEmployees();
    const interval = setInterval(() => {
      refreshEmployees();
    }, 20000);
    return () => clearInterval(interval);
  }, [refreshEmployees]);

  const [activeTab, setActiveTab] = useState<"active" | "pending" | "deactivated">("active");

  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [selectedApplicant, setSelectedApplicant] = useState<StaffUser | null>(null);

  const [isBrandModalOpen, setIsBrandModalOpen] = useState(false);
  const [selectedMemberForBrands, setSelectedMemberForBrands] = useState<StaffUser | null>(null);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedMemberToEdit, setSelectedMemberToEdit] = useState<StaffUser | null>(null);

  const [isPersonaModalOpen, setIsPersonaModalOpen] = useState(false);
  const [selectedMemberForPersona, setSelectedMemberForPersona] = useState<StaffUser | null>(null);

  const [isBrandEmailsModalOpen, setIsBrandEmailsModalOpen] = useState(false);
  const [selectedMemberForBrandEmails, setSelectedMemberForBrandEmails] = useState<StaffUser | null>(null);

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedMemberToDelete, setSelectedMemberToDelete] = useState<StaffUser | null>(null);
  const [isDeletingMember, setIsDeletingMember] = useState(false);

  // Lead Reassign / Release modal state
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false);
  const [selectedStaffForLeads, setSelectedStaffForLeads] = useState<StaffUser | null>(null);
  const [reassignModalMode, setReassignModalMode] = useState<"release" | "reassign">("release");

  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [brandFilter, setBrandFilter] = useState<string>("all");

  const isOwner = currentUser?.role === "owner";
  const isSalesLead = currentUser?.role === "sales_lead";

  // Filter groups
  const activeUsers = users.filter(u => u.isActive && u.approvalStatus === "approved");
  const pendingUsers = users.filter(u => u.approvalStatus === "pending");
  const deactivatedUsers = users.filter(u => !u.isActive && u.approvalStatus === "approved");

  // Determine current list based on active tab
  const currentList =
    activeTab === "active"
      ? activeUsers
      : activeTab === "pending"
      ? pendingUsers
      : deactivatedUsers;

  // Filter current list
  const filteredUsers = currentList.filter(user => {
    const query = searchQuery.toLowerCase();
    const realEmail = getRealDisplayEmail(user).toLowerCase();
    const matchesSearch =
      user.realFullName.toLowerCase().includes(query) ||
      (user.username && user.username.toLowerCase().includes(query)) ||
      (realEmail && realEmail.includes(query)) ||
      (user.westernPersonaName && user.westernPersonaName.toLowerCase().includes(query)) ||
      (user.brandPersonas && user.brandPersonas.some(p => p.pseudonymName.toLowerCase().includes(query)));

    const matchesRole = roleFilter === "all" || user.role === roleFilter;
    const matchesBrand =
      brandFilter === "all" ||
      (user.assignedBrandIds && user.assignedBrandIds.includes(brandFilter)) ||
      user.assignedBrandId === brandFilter;

    return matchesSearch && matchesRole && matchesBrand;
  });

  const openApproveModal = (applicant: StaffUser) => {
    setSelectedApplicant(applicant);
    setIsApproveModalOpen(true);
  };

  const openBrandModal = (member: StaffUser) => {
    setSelectedMemberForBrands(member);
    setIsBrandModalOpen(true);
  };

  const openEditModal = (member: StaffUser) => {
    setSelectedMemberToEdit(member);
    setIsEditModalOpen(true);
  };

  const openPersonaModal = (member: StaffUser) => {
    setSelectedMemberForPersona(member);
    setIsPersonaModalOpen(true);
  };

  const openDeleteModal = (member: StaffUser) => {
    setSelectedMemberToDelete(member);
    setIsDeleteModalOpen(true);
  };

  const openLeadManagement = (member: StaffUser, mode: "release" | "reassign") => {
    setSelectedStaffForLeads(member);
    setReassignModalMode(mode);
    setIsReassignModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!selectedMemberToDelete || isDeletingMember) return;
    setIsDeletingMember(true);
    try {
      await deleteEmployee(selectedMemberToDelete.id);
      toast.success(`Removed ${selectedMemberToDelete.realFullName} from the roster.`);
      setIsDeleteModalOpen(false);
      setSelectedMemberToDelete(null);
    } catch {
      toast.error("Failed to remove staff member.");
    } finally {
      setIsDeletingMember(false);
    }
  };

  const getRoleBadge = (role: UserRole | "unassigned") => {
    switch (role) {
      case "owner":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <Crown className="w-3.5 h-3.5 text-amber-600" />
            Agency Owner
          </span>
        );
      case "sales_lead":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-sky-50 text-sky-800 border border-sky-200">
            <Shield className="w-3.5 h-3.5 text-sky-600" />
            Sales Team Lead
          </span>
        );
      case "sales_rep":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
            <Zap className="w-3.5 h-3.5 text-indigo-600" />
            Sales Rep
          </span>
        );
      case "marketer":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-50 text-purple-800 border border-purple-200">
            <Megaphone className="w-3.5 h-3.5 text-purple-600" />
            Marketer
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
            Unassigned
          </span>
        );
    }
  };

  return (
    <div className="space-y-3 max-w-7xl mx-auto pb-8">
      {/* 1. Header Bar */}
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              Sales Floor Staff &amp; Team Management
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                const companyIdentifier = currentUser?.tenantSlug || agencyName || "";
                const url = `${window.location.origin}/login?tab=signup&company=${encodeURIComponent(
                  companyIdentifier
                )}`;
                navigator.clipboard?.writeText(url);
                setCopiedInvite(true);
                toast.success(`Team Join Link copied! Share it or tell staff to enter Company Name: "${agencyName}"`);
                setTimeout(() => setCopiedInvite(false), 2500);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              title={`Copy Join Team Link for ${agencyName}`}
            >
              {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{copiedInvite ? "Join Link Copied" : "Copy Team Join Link"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              await refreshEmployees();
              toast.info("Staff roster synchronized.");
            }}
            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition cursor-pointer"
            title="Refresh Staff Roster"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {isOwner && pendingUsers.length > 0 && activeTab !== "pending" && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{pendingUsers.length}</strong> team application{pendingUsers.length === 1 ? "" : "s"} awaiting your approval.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("pending")}
            className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition cursor-pointer shrink-0"
          >
            Review Pending
          </button>
        </div>
      )}

      {/* 2. Operational View Tabs */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab("active")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === "active"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Active Staff ({activeUsers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("pending")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === "pending"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            <span>Pending Approvals ({pendingUsers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("deactivated")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === "deactivated"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <UserX className="w-3.5 h-3.5 text-rose-500" />
            <span>Deactivated / Former ({deactivatedUsers.length})</span>
          </button>
        </div>

        {/* Filter Controls */}
        <div className="flex items-center gap-2">
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search staff, email, persona..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition"
            />
          </div>

          <select
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value)}
            className="py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition cursor-pointer"
          >
            <option value="all">All Roles</option>
            <option value="owner">Owner</option>
            <option value="sales_lead">Team Lead</option>
            <option value="sales_rep">Sales Rep</option>
            <option value="marketer">Marketer</option>
          </select>

          {brands.length > 0 && (
            <select
              value={brandFilter}
              onChange={e => setBrandFilter(e.target.value)}
              className="py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 transition cursor-pointer"
            >
              <option value="all">All Brands</option>
              {brands.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* 3. Main Roster Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {!isAuthLoaded && users.length === 0 ? (
          <div className="p-10 text-center space-y-3 animate-in fade-in">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 mx-auto flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-slate-800 text-xs">Loading organization roster...</p>
              <p className="text-slate-400 text-[11px]">Synchronizing staff profiles and permissions</p>
            </div>
            <div className="space-y-2 max-w-xl mx-auto pt-2">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-10 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center text-slate-500 text-xs">
            <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="font-bold text-slate-700">No staff members found</p>
            <p className="text-slate-400 mt-0.5">
              {activeTab === "pending"
                ? "No applicants currently awaiting owner review."
                : activeTab === "deactivated"
                ? "No deactivated or former employees in records."
                : "Try adjusting your search query or filters."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px] font-bold">
                <tr>
                  <th className="py-2.5 px-3.5">Real Staff Member</th>
                  <th className="py-2.5 px-3.5">Role</th>
                  <th className="py-2.5 px-3.5">Assigned Brands</th>
                  <th className="py-2.5 px-3.5">Customer Personas (Pseudonyms)</th>
                  <th className="py-2.5 px-3.5 text-center">Active Leads</th>
                  <th className="py-2.5 px-3.5">Targets</th>
                  {isOwner && <th className="py-2.5 px-3.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map(user => {
                  const userBrands = brands.filter(
                    b => user.assignedBrandIds && user.assignedBrandIds.includes(b.id)
                  );
                  const userPersonas = user.brandPersonas || [];
                  const heldLeads = user.activeLeadsCount || 0;

                  return (
                    <tr key={user.id} className="hover:bg-slate-50/60 transition">
                      {/* 1. Real Staff Name & Internal Email */}
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo-600 to-sky-500 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs">
                            {user.realFullName
                              .split(" ")
                              .map(n => n[0])
                              .join("")
                              .slice(0, 2)}
                          </div>
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 block truncate">
                              {user.realFullName}
                            </span>
                            {formatStaffSubtitle(user) && (
                              <span className="text-[11px] text-slate-400 font-mono block truncate">
                                {formatStaffSubtitle(user)}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 2. Role */}
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        {getRoleBadge(user.role)}
                      </td>

                      {/* 3. Assigned Brands */}
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center gap-1 flex-wrap max-w-xs">
                          {user.role === "owner" ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                              <Crown className="w-3.5 h-3.5 text-amber-600" />
                              All Brands (Universal Access)
                            </span>
                          ) : userBrands.length > 0 ? (
                            userBrands.map(b => (
                              <span
                                key={b.id}
                                style={{ borderColor: b.primaryColor + "40", color: b.primaryColor }}
                                className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-50 border truncate"
                              >
                                {b.name}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400 text-[11px] italic">No brands assigned</span>
                          )}
                        </div>
                      </td>

                      {/* 4. Customer Personas / Pseudonyms */}
                      <td className="py-2.5 px-3.5">
                        <div className="space-y-1 max-w-xs">
                          {userPersonas.length > 0 ? (
                            userPersonas.map(p => (
                              <div
                                key={p.id}
                                className="flex items-center gap-1.5 text-[11px] bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200/60"
                              >
                                <span className="font-bold text-slate-800">{p.pseudonymName}</span>
                                <span className="text-[10px] text-slate-400">({p.brand?.name || "Brand"})</span>
                                {p.virtualPhoneDid && (
                                   <span className="text-[9px] text-slate-400 font-mono ml-auto">
                                    {p.virtualPhoneDid}
                                  </span>
                                )}
                              </div>
                            ))
                          ) : (
                            <span className="text-slate-400 text-[11px] font-mono">
                              {user.westernPersonaName || "Global Alias"}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 5. Active Leads Held */}
                      <td className="py-2.5 px-3.5 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${
                            heldLeads > 0
                              ? "bg-amber-50 text-amber-800 border border-amber-200"
                              : "bg-slate-50 text-slate-400 border border-slate-200"
                          }`}
                        >
                          {heldLeads}
                        </span>
                      </td>

                      {/* 6. Targets */}
                      <td className="py-2.5 px-3.5 whitespace-nowrap text-[11px] text-slate-600">
                        {user.role === "marketer" && user.monthlyLeadTarget && user.monthlyLeadTarget > 0 ? (
                          <span>
                            Target: <strong className="text-slate-900">{user.monthlyLeadTarget.toLocaleString()} leads/mo</strong>
                          </span>
                        ) : user.monthlyDepositTarget && user.monthlyDepositTarget > 0 ? (
                          <span>
                            Target: <strong className="text-slate-900">${user.monthlyDepositTarget.toLocaleString()}</strong>
                          </span>
                        ) : user.approvalStatus === "pending" ? (
                          <span className="text-slate-400">Set on approval</span>
                        ) : (
                          <span className="text-slate-400">No target</span>
                        )}
                      </td>

                      {/* 7. Owner Actions */}
                      {isOwner && (
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                          {activeTab === "pending" ? (
                            /* PENDING APPLICANT ACTIONS */
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openApproveModal(user)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition cursor-pointer"
                              >
                                Review &amp; Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => rejectEmployee(user.id)}
                                className="px-2 py-1 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50 text-xs font-medium transition cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          ) : activeTab === "deactivated" ? (
                            /* DEACTIVATED / FORMER STAFF ACTIONS */
                            <div className="flex items-center justify-end gap-1.5">
                              {heldLeads > 0 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openLeadManagement(user, "release")}
                                    className="px-2 py-1 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 text-xs font-bold transition cursor-pointer flex items-center gap-1"
                                    title="Release all held leads to Cold Pool"
                                  >
                                    <Snowflake className="w-3 h-3" />
                                    <span>Release to Pool</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => openLeadManagement(user, "reassign")}
                                    className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 text-xs font-bold transition cursor-pointer flex items-center gap-1"
                                    title="Reassign all leads to an active rep"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    <span>Reassign</span>
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => toggleUserStatus(user.id)}
                                className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 text-xs font-bold transition cursor-pointer"
                              >
                                Reactivate
                              </button>

                              <button
                                type="button"
                                onClick={() => openDeleteModal(user)}
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Delete Record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            /* ACTIVE STAFF ACTIONS */
                            <div className="flex items-center justify-end gap-1.5">
                              {user.role !== "owner" && (
                                <button
                                  type="button"
                                  onClick={() => openBrandModal(user)}
                                  className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                                  title="Assign Brands"
                                >
                                  <Building2 className="w-3 h-3 text-indigo-600" />
                                  <span>Brands</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedMemberForBrandEmails(user);
                                  setIsBrandEmailsModalOpen(true);
                                }}
                                className="px-2 py-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                                title="Assign Pseudonym, Brand Email & Mailbox SMTP per brand"
                              >
                                <UserCheck className="w-3 h-3 text-indigo-600" />
                                <span>Brand Emails</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => openEditModal(user)}
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                                title="Edit Role & Permissions"
                              >
                                <Edit3 className="w-3 h-3 text-slate-600" />
                                <span>Edit</span>
                              </button>

                              {user.id !== currentUser?.id && (
                                <button
                                  type="button"
                                  onClick={() => toggleUserStatus(user.id)}
                                  className="px-2 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold transition cursor-pointer"
                                  title="Deactivate staff account"
                                >
                                  Deactivate
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODALS */}
      {selectedApplicant && (
        <ApproveStaffModal
          applicant={selectedApplicant}
          isOpen={isApproveModalOpen}
          onClose={() => {
            setIsApproveModalOpen(false);
            setSelectedApplicant(null);
          }}
        />
      )}

      {selectedMemberForBrands && (
        <ManageMemberBrandsModal
          user={selectedMemberForBrands}
          isOpen={isBrandModalOpen}
          onClose={() => {
            setIsBrandModalOpen(false);
            setSelectedMemberForBrands(null);
          }}
        />
      )}

      {selectedMemberToEdit && (
        <EditEmployeeModal
          user={selectedMemberToEdit}
          isOpen={isEditModalOpen}
          onClose={() => {
            setIsEditModalOpen(false);
            setSelectedMemberToEdit(null);
          }}
          onDeleteRequest={u => {
            setIsEditModalOpen(false);
            openDeleteModal(u);
          }}
        />
      )}

      {selectedMemberForPersona && (
        <SellerPersonaModal
          user={selectedMemberForPersona}
          isOpen={isPersonaModalOpen}
          onClose={() => {
            setIsPersonaModalOpen(false);
            setSelectedMemberForPersona(null);
          }}
        />
      )}

      {selectedMemberForBrandEmails && (
        <ManageUserBrandEmailsModal
          user={selectedMemberForBrandEmails}
          isOpen={isBrandEmailsModalOpen}
          onClose={() => {
            setIsBrandEmailsModalOpen(false);
            setSelectedMemberForBrandEmails(null);
          }}
        />
      )}

      {selectedStaffForLeads && (
        <ReassignStaffLeadsModal
          user={selectedStaffForLeads}
          isOpen={isReassignModalOpen}
          onClose={() => {
            setIsReassignModalOpen(false);
            setSelectedStaffForLeads(null);
          }}
          mode={reassignModalMode}
          onComplete={() => refreshEmployees()}
        />
      )}

      {/* Delete Confirmation Modal */}
      {isDeleteModalOpen && selectedMemberToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-sm w-full p-6 text-slate-900">
            <div className="w-10 h-10 rounded-2xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center mb-3">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Delete Staff Member?</h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Are you sure you want to permanently delete <strong>{selectedMemberToDelete.realFullName}</strong>? This action cannot be undone.
            </p>
            <div className="mt-5 flex items-center gap-2">
              <button
                type="button"
                disabled={isDeletingMember}
                onClick={() => setIsDeleteModalOpen(false)}
                className="flex-1 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingMember}
                onClick={handleConfirmDelete}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-sm transition cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-75 disabled:cursor-wait"
              >
                {isDeletingMember && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isDeletingMember ? "Deleting..." : "Delete"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
