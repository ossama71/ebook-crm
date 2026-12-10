"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import { StaffUser, UserRole, BrandInfo, BrandPersona } from "@/types/auth";
import { useToast } from "@/context/ToastContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { clearStoredNegotiationLeads, setLeadStorageTenant } from "@/utils/leadStorage";

interface AuthContextType {
  currentUser: StaffUser | null;
  users: StaffUser[];
  brands: BrandInfo[];
  agencyName: string;
  updateAgencyName: (name: string) => void;
  updateBrands: (brands: BrandInfo[]) => void;
  createBrand: (data: Partial<BrandInfo>) => Promise<{ success: boolean; error?: string; brand?: BrandInfo }>;
  login: (
    username: string,
    pass: string
  ) => Promise<{
    success: boolean;
    error?: string;
    isPending?: boolean;
  }>;
  requestAccount: (payload: {
    name: string;
    username: string;
    email?: string;
    password: string;
    companyName?: string;
  }) => Promise<{ success: boolean; error?: string; message?: string }>;
  createAgency: (payload: {
    companyName: string;
    name: string;
    username: string;
    email?: string;
    password: string;
  }) => Promise<{ success: boolean; error?: string; pendingApproval?: boolean; message?: string }>;
  logout: () => Promise<void>;
  refreshEmployees: () => Promise<StaffUser[] | null>;
  refreshBrands: () => Promise<BrandInfo[] | null>;
  refreshCurrentUser: () => Promise<void>;
  approveEmployee: (
    userId: string,
    data: {
      role: UserRole;
      assignedBrandId?: string;
      assignedBrandIds?: string[];
      leadAssignedBrandIds?: string[];
      monthlyDepositTarget?: number | null;
      monthlyLeadTarget?: number | null;
      maxConcurrentChats?: number;
      initialPersona?: Partial<BrandPersona>;
    }
  ) => Promise<void>;
  assignBrandsToMember: (
    userId: string,
    brandIds: string[],
    primaryBrandId?: string,
    leadAssignedBrandIds?: string[]
  ) => Promise<{ success: boolean; error?: string }>;
  rejectEmployee: (userId: string) => Promise<void>;
  deleteEmployee: (userId: string) => Promise<void>;
  toggleUserStatus: (userId: string) => Promise<void>;
  updateEmployeePermissions: (
    userId: string,
    perms: { canReassignLeads?: boolean; canDeleteLeads?: boolean; canChat?: boolean; role?: UserRole }
  ) => Promise<void>;
  releaseEmployeeLeads: (userId: string) => Promise<{ success: boolean; count?: number; message?: string }>;
  reassignEmployeeLeads: (userId: string, targetUserId: string) => Promise<{ success: boolean; count?: number; message?: string }>;
  getPersonaForBrand: (brandId: string) => BrandPersona | null;
  saveBrandPersona: (brandId: string, data: Partial<BrandPersona>) => Promise<{ success: boolean; error?: string }>;
  canAccessTab: (tabPath: string) => boolean;
  updateSellerPersonaSettings: (
    userId: string,
    data: {
      westernPersonaName: string;
      westernPersonaTitle: string;
      virtualPhoneDid: string;
    }
  ) => Promise<void>;
  editStaffMember: (
    userId: string,
    data: Partial<StaffUser> & { primaryBrandId?: string }
  ) => Promise<{ success: boolean; error?: string; user?: StaffUser }>;
  isMainSidebarCollapsed: boolean;
  setIsMainSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  isAuthLoaded: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<StaffUser[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("omni_staff_users");
        if (saved) return JSON.parse(saved);
      } catch {
        // ignore
      }
    }
    return [];
  });

  const [currentUser, setCurrentUser] = useState<StaffUser | null>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("omni_current_user");
        if (saved) return JSON.parse(saved);
      } catch {
        // ignore
      }
    }
    return null;
  });

  const [isAuthLoaded, setIsAuthLoaded] = useState(false);
  const [brands, setBrands] = useState<BrandInfo[]>([]);
  const [agencyName, setAgencyName] = useState<string>("PublishFlow Workspace");
  const [isMainSidebarCollapsed, setIsMainSidebarCollapsedState] = useState(false);
  const toast = useToast();

  const setIsMainSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>> = (valOrFn) => {
    setIsMainSidebarCollapsedState(prev => {
      const nextVal = typeof valOrFn === "function" ? valOrFn(prev) : valOrFn;
      try {
        localStorage.setItem("omni_sidebar_collapsed", String(nextVal));
      } catch {
        // ignore
      }
      return nextVal;
    });
  };

  // Helper: Refresh live brands from PostgreSQL
  const refreshBrands = useCallback(async () => {
    try {
      const res = await fetch("/api/brands");
      if (res.ok) {
        const data = await safeParseResponseJson(res);
        if (data?.success && Array.isArray(data.brands)) {
          setBrands(data.brands);
          return data.brands;
        }
      }
    } catch {
      // fallback
    }
    return null;
  }, []);

  // Helper: Refresh live employees from PostgreSQL
  const refreshEmployees = useCallback(async () => {
    try {
      const res = await fetch("/api/employees", { cache: "no-store" });
      if (res.ok) {
        const data = await safeParseResponseJson(res);
        if (data?.success && Array.isArray(data.users)) {
          setUsers(data.users);
          try {
            localStorage.setItem("omni_staff_users", JSON.stringify(data.users));
          } catch {
            // ignore
          }
          return data.users;
        }
      }
    } catch {
      // fallback
    }
    return null;
  }, []);

  // Helper: Refresh currently authenticated user
  const refreshCurrentUser = useCallback(async () => {
    try {
      const meRes = await fetch("/api/auth/me", { cache: "no-store" });
      if (meRes.ok) {
        const meData = await safeParseResponseJson(meRes);
        if (meData?.success && meData.user) {
          // Also fetch full personas for this user
          let personas: BrandPersona[] = [];
          try {
            const pRes = await fetch("/api/personas");
            if (pRes.ok) {
              const pData = await safeParseResponseJson(pRes);
              if (pData?.success && Array.isArray(pData.personas)) {
                personas = pData.personas;
              }
            }
          } catch {
            // ignore optional persona load failure
          }
          const fullUser = { ...meData.user, brandPersonas: personas };
          setLeadStorageTenant(fullUser.tenantId);
          setCurrentUser(fullUser);
          if (meData.user.agencyName) {
            setAgencyName(meData.user.agencyName);
            try {
              localStorage.setItem(`publishflow_agency_${fullUser.tenantId || "default"}`, meData.user.agencyName);
            } catch {}
          }
          try {
            localStorage.setItem("omni_current_user", JSON.stringify(fullUser));
          } catch {
            // ignore
          }
          return;
        }
      }
      setCurrentUser(null);
      clearStoredNegotiationLeads();
      try {
        localStorage.removeItem("omni_current_user");
      } catch {
        // ignore
      }
    } catch {
      // Keep cached user if transient network failure
    } finally {
      setIsAuthLoaded(true);
    }
  }, []);

  // On mount: restore session, brands, and employees from DB
  useEffect(() => {
    try {
      const savedUser = localStorage.getItem("omni_current_user");
      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        if (parsed?.tenantId) setLeadStorageTenant(parsed.tenantId);
        if (parsed?.agencyName) setAgencyName(parsed.agencyName);
      }
      const savedSidebar = localStorage.getItem("omni_sidebar_collapsed");
      if (savedSidebar !== null) {
        setIsMainSidebarCollapsedState(savedSidebar === "true");
      }
    } catch {
      // ignore
    }

    async function init() {
      const path = typeof window !== "undefined" ? window.location.pathname : "";
      const isPublicOrAuthPath =
        path === "/" ||
        path === "/login" ||
        path === "/signup" ||
        path.startsWith("/control-panel-apq684") ||
        path.startsWith("/pay/") ||
        path.startsWith("/chat-demo");

      if (isPublicOrAuthPath) {
        // Lightweight auth check only if cached session hint exists; never hammer /api/brands or /api/employees when unauthenticated
        let hasCached = false;
        try {
          hasCached = Boolean(localStorage.getItem("omni_current_user"));
        } catch {}
        if (hasCached) {
          await refreshCurrentUser();
        } else {
          setIsAuthLoaded(true);
        }
        return;
      }

      await refreshCurrentUser();
      await refreshBrands();
      await refreshEmployees();
    }
    init();
  }, [refreshBrands, refreshCurrentUser, refreshEmployees]);

  // Login handler (Username + Password)
  const login = async (username: string, pass: string) => {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password: pass,
        }),
      });

      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        const msg = await extractApiErrorMessage(res, "Invalid username or password.", data);
        return {
          success: false,
          error: msg,
          isPending: Boolean(data?.isPending),
        };
      }

      await refreshCurrentUser();
      await refreshBrands();
      await refreshEmployees();
      return { success: true };
    } catch (err) {
      return {
        success: false,
        error: getFriendlyErrorMessage(err, "Unable to reach the authentication server. Please try again."),
      };
    }
  };

  // Staff register request handler
  const requestAccount = async (payload: {
    name: string;
    username: string;
    email?: string;
    password: string;
    companyName?: string;
  }) => {
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "staff",
          ...payload,
        }),
      });

      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        const msg = await extractApiErrorMessage(res, "Failed to submit account registration.", data);
        return { success: false, error: msg };
      }

      return { success: true, message: data.message };
    } catch (err) {
      return {
        success: false,
        error: getFriendlyErrorMessage(err, "Unable to reach the registration server. Please try again."),
      };
    }
  };

  // Company account application handler (Pending super-admin approval)
  const createAgency = async (payload: {
    companyName: string;
    name: string;
    username: string;
    email?: string;
    password: string;
  }) => {
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "create_agency",
          ...payload,
        }),
      });

      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        const msg = await extractApiErrorMessage(res, "Failed to submit company application.", data);
        return { success: false, error: msg };
      }

      return {
        success: true,
        pendingApproval: Boolean(data?.pendingApproval),
        message: data?.message,
      };
    } catch (err) {
      return {
        success: false,
        error: getFriendlyErrorMessage(err, "Unable to reach the application server. Please try again."),
      };
    }
  };

  // Logout handler
  const logout = async () => {
    setCurrentUser(null);
    setUsers([]);
    setBrands([]);
    setAgencyName("PublishFlow Workspace");
    clearStoredNegotiationLeads();
    try {
      localStorage.removeItem("omni_current_user");
      localStorage.removeItem("omni_staff_users");
    } catch {
      // ignore
    }
    try {
      await fetch("/api/auth/logout", { method: "POST", cache: "no-store" });
    } catch {
      // ignore
    }
  };

  // Approve employee
  const approveEmployee = async (
    userId: string,
    data: {
      role: UserRole;
      assignedBrandId?: string;
      assignedBrandIds?: string[];
      leadAssignedBrandIds?: string[];
      monthlyDepositTarget?: number | null;
      monthlyLeadTarget?: number | null;
      maxConcurrentChats?: number;
      initialPersona?: Partial<BrandPersona>;
    }
  ) => {
    try {
      const chosenBrand = brands.find(b => b.id === data.assignedBrandId) || brands[0];
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          role: data.role,
          assignedBrandId: data.assignedBrandId || chosenBrand?.id,
          assignedBrandName: chosenBrand?.name,
          assignedBrandIds: data.assignedBrandIds || (chosenBrand ? [chosenBrand.id] : []),
          leadAssignedBrandIds: data.leadAssignedBrandIds || [],
          monthlyDepositTarget: data.monthlyDepositTarget,
          monthlyLeadTarget: data.monthlyLeadTarget,
          maxConcurrentChats: data.maxConcurrentChats,
          pseudonymName: data.initialPersona?.pseudonymName,
          pseudonymTitle: data.initialPersona?.pseudonymTitle,
          virtualPhoneDid: data.initialPersona?.virtualPhoneDid,
          brandEmail: data.initialPersona?.brandEmail,
        }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to approve staff member."));
        return;
      }
      await refreshEmployees();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to approve staff member."));
    }
  };

  // Assign brands to member
  const assignBrandsToMember = async (
    userId: string,
    brandIds: string[],
    primaryBrandId?: string,
    leadAssignedBrandIds?: string[]
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const primary = primaryBrandId || brandIds[0];
      const matchBrand = brands.find(b => b.id === primary);
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_brands",
          assignedBrandIds: brandIds,
          assignedBrandId: primary,
          assignedBrandName: matchBrand ? matchBrand.name : undefined,
          leadAssignedBrandIds: leadAssignedBrandIds || undefined,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        return { success: false, error: await extractApiErrorMessage(res, "Failed to assign brands.", data) };
      }
      await refreshEmployees();
      if (currentUser?.id === userId) {
        await refreshCurrentUser();
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: getFriendlyErrorMessage(err, "Network error assigning brands.") };
    }
  };

  // Update permissions
  const updateEmployeePermissions = async (
    userId: string,
    perms: { canReassignLeads?: boolean; canDeleteLeads?: boolean; canChat?: boolean; role?: UserRole }
  ) => {
    try {
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_permissions", ...perms }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to update staff permissions."));
        return;
      }
      await refreshEmployees();
      if (currentUser?.id === userId) {
        await refreshCurrentUser();
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to update staff permissions."));
    }
  };

  // Release employee leads to Cold Pool
  const releaseEmployeeLeads = async (userId: string) => {
    try {
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "release_leads" }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        return { success: false, message: await extractApiErrorMessage(res, "Failed to release leads.", data) };
      }
      await refreshEmployees();
      return { success: true, count: data.releasedCount, message: data.message };
    } catch (err) {
      return { success: false, message: getFriendlyErrorMessage(err, "Network error releasing leads.") };
    }
  };

  // Reassign employee leads to another rep
  const reassignEmployeeLeads = async (userId: string, targetUserId: string) => {
    try {
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reassign_leads", targetUserId }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        return { success: false, message: await extractApiErrorMessage(res, "Failed to reassign leads.", data) };
      }
      await refreshEmployees();
      return { success: true, count: data.reassignedCount, message: data.message };
    } catch (err) {
      return { success: false, message: getFriendlyErrorMessage(err, "Network error reassigning leads.") };
    }
  };

  // Get active pseudonym for a specific brand
  const getPersonaForBrand = (brandId: string): BrandPersona | null => {
    if (!currentUser) return null;
    const personas = currentUser.brandPersonas || [];
    const match = personas.find(p => p.brandId === brandId);
    if (match) return match;

    // Fallback to default persona or primary persona
    const defaultP = personas.find(p => p.isDefault) || personas[0];
    if (defaultP) return defaultP;

    // Fallback constructed from user's persona settings
    return {
      id: "fallback-persona",
      userId: currentUser.id,
      brandId,
      pseudonymName: currentUser.westernPersonaName || currentUser.realFullName,
      pseudonymTitle: currentUser.westernPersonaTitle || "Publishing Specialist",
      virtualPhoneDid: currentUser.virtualPhoneDid,
      brandEmail: currentUser.brandEmail,
      isDefault: true,
    };
  };

  // Save/Update brand pseudonym in Settings
  const saveBrandPersona = async (brandId: string, data: Partial<BrandPersona>) => {
    try {
      const res = await fetch("/api/personas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brandId, ...data }),
      });
      const resData = await safeParseResponseJson(res);
      if (!res.ok || !resData?.success) {
        return { success: false, error: await extractApiErrorMessage(res, "Failed to save pseudonym.", resData) };
      }
      await refreshCurrentUser();
      await refreshEmployees();
      return { success: true };
    } catch (err) {
      return { success: false, error: getFriendlyErrorMessage(err, "Network error saving pseudonym.") };
    }
  };

  // Create new brand (Owner only)
  const createBrand = async (brandData: Partial<BrandInfo>) => {
    try {
      const res = await fetch("/api/brands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(brandData),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        return { success: false, error: await extractApiErrorMessage(res, "Failed to create brand.", data) };
      }
      await refreshBrands();
      return { success: true, brand: data.brand };
    } catch (err) {
      return { success: false, error: getFriendlyErrorMessage(err, "Network connection error.") };
    }
  };

  // Role-Based Access Control tab visibility check
  const canAccessTab = (tabPath: string): boolean => {
    if (!currentUser) {
      return false;
    }
    const role = currentUser.role;

    if (role === "owner") return true;

    if (role === "sales_lead") {
      // Sales Lead can access all operational tabs + Teams (filtered to their brands), but not full legal settings
      return tabPath !== "/dashboard/settings";
    }

    if (role === "sales_rep") {
      // Sales Rep accesses chats, notifications, followups, cold pool, campaigns, emails, QA, and Settings (for their own persona)
      const allowed = [
        "/dashboard/radar",
        "/dashboard/notifications",
        "/dashboard/followups",
        "/dashboard/lead-pool",
        "/dashboard/campaigns",
        "/dashboard/emails",
        "/dashboard/contracts",
        "/dashboard/payments",
        "/dashboard/qa",
        "/dashboard/settings",
      ];
      return allowed.some(p => tabPath.startsWith(p));
    }

    if (role === "marketer") {
      // Marketer accesses notifications, radar (traffic attribution, and chats if permitted), cold pool (to enter leads), campaigns, analytics, QA
      const allowed = [
        "/dashboard/notifications",
        "/dashboard/lead-pool",
        "/dashboard/campaigns",
        "/dashboard/analytics",
        "/dashboard/qa",
      ];
      if (currentUser.canChat) {
        allowed.push("/dashboard/radar");
      }
      return allowed.some(p => tabPath.startsWith(p));
    }

    return false;
  };

  // Reject employee
  const rejectEmployee = async (userId: string) => {
    try {
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject" }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to decline staff application."));
        return;
      }
      await refreshEmployees();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to decline staff application."));
    }
  };

  // Delete employee
  const deleteEmployee = async (userId: string) => {
    const res = await fetch(`/api/employees/${userId}`, { method: "DELETE" });
    if (!res.ok) {
      throw new Error(await extractApiErrorMessage(res, "Failed to delete staff member."));
    }
    await refreshEmployees();
  };

  // Toggle user active / inactive status
  const toggleUserStatus = async (userId: string) => {
    try {
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_status" }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to update account status."));
        return;
      }
      await refreshEmployees();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to update account status."));
    }
  };

  // Update seller Western persona settings
  const updateSellerPersonaSettings = async (
    userId: string,
    data: {
      westernPersonaName: string;
      westernPersonaTitle: string;
      virtualPhoneDid: string;
    }
  ) => {
    try {
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_persona", ...data }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to update persona settings."));
        return;
      }
      await refreshEmployees();
      if (currentUser?.id === userId) {
        await refreshCurrentUser();
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to update persona settings."));
    }
  };

  // Edit employee general info
  const editStaffMember = async (
    userId: string,
    data: Partial<StaffUser> & { primaryBrandId?: string }
  ): Promise<{ success: boolean; error?: string; user?: StaffUser }> => {
    try {
      const res = await fetch(`/api/employees/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const resData = await safeParseResponseJson(res);
      if (!res.ok || !resData?.success) {
        return {
          success: false,
          error: await extractApiErrorMessage(res, "Failed to update staff member.", resData),
        };
      }
      // Realtime in-memory state update
      setUsers(prev =>
        prev.map(u => (u.id === userId ? { ...u, ...data, ...(resData.user || {}) } : u))
      );
      if (currentUser?.id === userId) {
        setCurrentUser(prev => (prev ? { ...prev, ...data, ...(resData.user || {}) } : prev));
      }
      await refreshEmployees();
      if (currentUser?.id === userId) {
        await refreshCurrentUser();
      }
      return { success: true, user: resData.user };
    } catch (err) {
      return {
        success: false,
        error: getFriendlyErrorMessage(err, "Network connection error while updating staff member."),
      };
    }
  };

  const updateAgencyName = (name: string) => {
    setAgencyName(name);
    try {
      localStorage.setItem("omni_agency_name", name);
    } catch {
      // ignore
    }
  };

  const updateBrands = (newBrands: BrandInfo[]) => {
    setBrands(newBrands);
    try {
      localStorage.setItem("omni_brands_config", JSON.stringify(newBrands));
    } catch {
      // ignore
    }
    // Also persist to PostgreSQL / SQLite and re-sync server state
    fetch("/api/brands", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brands: newBrands }),
    })
      .then(async res => {
        if (res.ok) {
          refreshBrands();
        } else {
          toast.error(await extractApiErrorMessage(res, "Failed to save brand configuration."));
        }
      })
      .catch(err => {
        toast.error(getFriendlyErrorMessage(err, "Unable to save brand changes."));
      });
  };


  return (
    <AuthContext.Provider
      value={{
        currentUser,
        users,
        brands,
        agencyName,
        updateAgencyName,
        updateBrands,
        createBrand,
        login,
        requestAccount,
        createAgency,
        logout,
        refreshEmployees,
        refreshBrands,
        refreshCurrentUser,
        approveEmployee,
        assignBrandsToMember,
        rejectEmployee,
        deleteEmployee,
        toggleUserStatus,
        updateEmployeePermissions,
        releaseEmployeeLeads,
        reassignEmployeeLeads,
        getPersonaForBrand,
        saveBrandPersona,
        canAccessTab,
        updateSellerPersonaSettings,
        editStaffMember,
        isMainSidebarCollapsed,
        setIsMainSidebarCollapsed,
        isAuthLoaded,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
