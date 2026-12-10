export type UserRole = "owner" | "sales_lead" | "sales_rep" | "marketer";

export type ApprovalStatus = "pending" | "approved" | "rejected";

export interface BrandDocTemplate {
  id: string;
  docType: "nda" | "contract" | "sow";
  title: string;
  version: string;
  isEnabled: boolean;
  fileFormat: "pdf" | "html";
  governingState: string;
  standardTurnaroundDays: number;
  fileName: string;
  fileSize: string;
  lastUpdated: string;
  customTerms?: string;
  arbitrationCity?: string;
  paymentMilestones?: string;
}

export interface BrandInfo {
  id: string;
  name: string;
  tagline: string;
  primaryColor: string;
  defaultDomain: string;

  // Registered Business & Legal Entity Details
  legalEntityName: string;
  registeredAddress: string;
  registeredCity: string;
  registeredState: string;
  registeredZip: string;
  registeredCountry: string;
  officialPhoneDid: string;
  officialSupportEmail: string;
  officialContractsEmail: string;
  governingState: string;

  // Anti-Mistake Automation Controls
  strictAutomatedMode: boolean; // Locks rep from manual typing of persona, company name, date, client name
  requireCryptographicAuditSeal: boolean; // Unique verification seal & hash
  defaultSignerTitle: string;

  // Per-Brand Notification Voices & Sound Alerts
  visitorAlertSound?: string;
  messageAlertSound?: string;

  // Document Templates for this brand
  ndaTemplate: BrandDocTemplate;
  contractTemplate: BrandDocTemplate;
}

export interface BrandPersona {
  id: string;
  userId: string;
  brandId: string;
  pseudonymName: string;
  pseudonymTitle: string;
  virtualPhoneDid?: string | null;
  brandEmail?: string | null;
  useCustomSmtp?: boolean;
  smtpHost?: string | null;
  smtpPort?: number | null;
  smtpEncryption?: string | null;
  smtpUsername?: string | null;
  smtpPassword?: string | null;
  avatarUrl?: string | null;
  isDefault?: boolean;
  brand?: {
    id: string;
    name: string;
    primaryColor?: string | null;
    defaultDomain?: string | null;
  };
}

export interface StaffUser {
  id: string;
  tenantId: string;
  tenantSlug?: string | null;
  agencyName?: string | null;
  realFullName: string;
  username?: string | null;
  loginEmail: string;
  password?: string;
  role: UserRole | "unassigned";
  approvalStatus: ApprovalStatus;
  assignedBrandId: string;
  assignedBrandName: string;
  assignedBrandIds: string[];
  assignedBrandNames: string[];
  leadAssignedBrandIds?: string[];
  westernPersonaName: string;
  westernPersonaTitle: string;
  virtualPhoneDid: string;
  brandEmail?: string;
  brandPersonas?: BrandPersona[];
  canReassignLeads?: boolean;
  canDeleteLeads?: boolean;
  canChat?: boolean;
  activeLeadsCount?: number;
  maxConcurrentChats?: number;
  monthlyDepositTarget?: number | null;
  monthlyLeadTarget?: number | null;
  isActive: boolean;
  createdAt: string;
}

