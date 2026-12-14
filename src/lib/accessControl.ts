import { prisma } from "@/lib/prisma";

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeParseStringArray(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === "string" && x.length > 0);
  const parsed = safeJsonParse<unknown>(raw, []);
  return Array.isArray(parsed)
    ? parsed.filter((x): x is string => typeof x === "string" && x.length > 0)
    : [];
}

export interface AccessSessionUser {
  id: string;
  role: string;
  canChat?: boolean;
  assignedBrandId?: string | null;
  assignedBrandIds?: string | string[] | null;
  leadAssignedBrandIds?: string | string[] | null;
}

/**
 * Returns `null` when unrestricted (`owner`), or an array of permitted Brand IDs.
 */
export async function getAllowedBrandIds(sessionUser: AccessSessionUser): Promise<string[] | null> {
  if (sessionUser.role === "owner") return null;

  const ids = new Set<string>();
  const addIds = (val?: string | string[] | null) => {
    for (const id of safeParseStringArray(val)) ids.add(id);
  };

  if (sessionUser.role === "sales_lead") {
    addIds(sessionUser.leadAssignedBrandIds);
  }
  addIds(sessionUser.assignedBrandIds);
  if (sessionUser.assignedBrandId) ids.add(sessionUser.assignedBrandId);

  if (ids.size === 0) {
    const dbUser = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: { assignedBrandId: true, assignedBrandIds: true, leadAssignedBrandIds: true },
    }).catch(() => null);
    if (dbUser) {
      if (sessionUser.role === "sales_lead") addIds(dbUser.leadAssignedBrandIds);
      addIds(dbUser.assignedBrandIds);
      if (dbUser.assignedBrandId) ids.add(dbUser.assignedBrandId);
    }
  }

  return Array.from(ids);
}

export async function canAccessBrand(
  sessionUser: AccessSessionUser,
  brandId: string | null | undefined,
  allowUnbranded = false
): Promise<boolean> {
  if (sessionUser.role === "owner") return true;
  if (!brandId) return allowUnbranded || sessionUser.role === "sales_lead";
  const allowed = await getAllowedBrandIds(sessionUser);
  if (allowed === null) return true;
  return allowed.includes(brandId);
}

export async function canAccessVisitor(
  sessionUser: AccessSessionUser,
  visitor: {
    brandId?: string | null;
    assignedRepId?: string | null;
    joinedRepsJson?: string | null;
  }
): Promise<boolean> {
  if (sessionUser.role === "owner") return true;
  if (sessionUser.role === "marketer" && sessionUser.canChat === false) return false;
  if (!visitor.brandId) return false;
  const allowed = await getAllowedBrandIds(sessionUser);
  if (allowed !== null && !allowed.includes(visitor.brandId)) return false;
  if (sessionUser.role === "sales_lead") return true;
  if (!visitor.assignedRepId || visitor.assignedRepId === sessionUser.id) return true;

  const joined = safeJsonParse<any[]>(visitor.joinedRepsJson, []);
  if (joined.some((r) => r?.userId === sessionUser.id)) return true;

  // Floor coverage: allow reading/assisting if the assigned rep is offline or inactive
  const assignedOwner = await prisma.user
    .findUnique({
      where: { id: visitor.assignedRepId },
      select: { isActive: true, floorAvailability: true },
    })
    .catch(() => null);

  return Boolean(
    !assignedOwner ||
      !assignedOwner.isActive ||
      assignedOwner.floorAvailability === "offline"
  );
}

export async function canAccessLead(
  sessionUser: AccessSessionUser,
  lead: { brandId?: string | null; closerId?: string | null; pipelineStage?: string | null }
): Promise<boolean> {
  if (sessionUser.role === "owner") return true;
  const allowed = await getAllowedBrandIds(sessionUser);

  if (lead.brandId) {
    if (allowed !== null && !allowed.includes(lead.brandId)) return false;
  } else if (
    sessionUser.role !== "sales_lead" &&
    lead.closerId !== sessionUser.id &&
    !(!lead.closerId && lead.pipelineStage === "Cold Lead Pool")
  ) {
    return false;
  }

  if (sessionUser.role === "sales_lead") return true;

  if (sessionUser.role === "marketer") {
    return (
      lead.closerId === sessionUser.id ||
      (!lead.closerId &&
        (lead.pipelineStage === "Cold Lead Pool" || lead.pipelineStage === "Campaigns"))
    );
  }

  return (
    lead.closerId === sessionUser.id ||
    (!lead.closerId && lead.pipelineStage === "Cold Lead Pool")
  );
}

export async function canAccessEmailThread(
  sessionUser: AccessSessionUser,
  thread: {
    id?: string;
    brandId?: string | null;
    brandName?: string | null;
    leadId?: string | null;
    closerPersona?: string | null;
  }
): Promise<boolean> {
  if (sessionUser.role === "owner") return true;
  if (sessionUser.role === "marketer") return false;

  const allowed = await getAllowedBrandIds(sessionUser);
  if (allowed !== null) {
    let brandOk = false;
    if (thread.brandId) {
      brandOk = allowed.includes(thread.brandId);
    } else if (thread.brandName && allowed.length > 0) {
      const matchedBrands = await prisma.brand
        .findMany({
          where: { id: { in: allowed } },
          select: { name: true },
        })
        .catch(() => []);
      brandOk = matchedBrands.some(
        (b) => b.name.toLowerCase().trim() === thread.brandName!.toLowerCase().trim()
      );
    } else if (sessionUser.role === "sales_lead" && !thread.brandId && !thread.brandName) {
      brandOk = true;
    }

    if (!brandOk && thread.leadId) {
      const linkedLead = await prisma.lead
        .findUnique({
          where: { id: thread.leadId },
          select: { brandId: true, closerId: true, pipelineStage: true },
        })
        .catch(() => null);
      if (linkedLead && (await canAccessLead(sessionUser, linkedLead))) {
        brandOk = true;
      }
    }
    if (!brandOk) return false;
  }

  if (sessionUser.role === "sales_lead") return true;

  if (thread.leadId) {
    const linkedLead = await prisma.lead
      .findUnique({
        where: { id: thread.leadId },
        select: { brandId: true, closerId: true, pipelineStage: true },
      })
      .catch(() => null);
    if (linkedLead) {
      return canAccessLead(sessionUser, linkedLead);
    }
  }

  // Unlinked thread (leadId is null): sales_rep can only access unlinked threads belonging to their own persona/email
  const repPersonas = await prisma.brandPersona
    .findMany({
      where: { userId: sessionUser.id },
      select: { pseudonymName: true, brandEmail: true },
    })
    .catch(() => []);
  const repUser = await prisma.user
    .findUnique({
      where: { id: sessionUser.id },
      select: { westernPersonaName: true, realFullName: true, brandEmail: true },
    })
    .catch(() => null);

  const allowedNames = new Set<string>();
  const allowedEmails = new Set<string>();
  if (repUser?.realFullName) allowedNames.add(repUser.realFullName.trim().toLowerCase());
  if (repUser?.westernPersonaName && repUser.westernPersonaName !== "Pending Assignment") {
    allowedNames.add(repUser.westernPersonaName.trim().toLowerCase());
  }
  if (repUser?.brandEmail) allowedEmails.add(repUser.brandEmail.trim().toLowerCase());
  for (const bp of repPersonas) {
    if (bp.pseudonymName) allowedNames.add(bp.pseudonymName.trim().toLowerCase());
    if (bp.brandEmail) allowedEmails.add(bp.brandEmail.trim().toLowerCase());
  }

  if (thread.closerPersona && allowedNames.has(thread.closerPersona.trim().toLowerCase())) {
    return true;
  }
  if (thread.id && (allowedEmails.size > 0 || allowedNames.size > 0)) {
    const closerMsgs = await prisma.emailMessage
      .findMany({
        where: {
          threadId: thread.id,
          senderType: "closer",
        },
        select: { senderEmail: true, senderName: true },
      })
      .catch(() => []);
    const ownMsg = closerMsgs.some(
      (m) =>
        (m.senderEmail && allowedEmails.has(m.senderEmail.trim().toLowerCase())) ||
        (m.senderName && allowedNames.has(m.senderName.trim().toLowerCase()))
    );
    if (ownMsg) return true;
  }

  return false;
}
