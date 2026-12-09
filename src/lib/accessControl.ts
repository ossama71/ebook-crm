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

/**
 * Returns `null` when unrestricted (`owner`), or an array of permitted Brand IDs.
 */
export async function getAllowedBrandIds(sessionUser: {
  id: string;
  role: string;
  assignedBrandId?: string | null;
  assignedBrandIds?: string | string[] | null;
  leadAssignedBrandIds?: string | string[] | null;
}): Promise<string[] | null> {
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
  sessionUser: {
    id: string;
    role: string;
    assignedBrandId?: string | null;
    assignedBrandIds?: string | string[] | null;
    leadAssignedBrandIds?: string | string[] | null;
  },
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
  sessionUser: {
    id: string;
    role: string;
    assignedBrandId?: string | null;
    assignedBrandIds?: string | string[] | null;
    leadAssignedBrandIds?: string | string[] | null;
  },
  visitor: { brandId?: string | null; assignedRepId?: string | null }
): Promise<boolean> {
  if (sessionUser.role === "owner") return true;
  if (!visitor.brandId) return false;
  const allowed = await getAllowedBrandIds(sessionUser);
  if (allowed !== null && !allowed.includes(visitor.brandId)) return false;
  if (sessionUser.role === "sales_lead") return true;
  return !visitor.assignedRepId || visitor.assignedRepId === sessionUser.id;
}

export async function canAccessLead(
  sessionUser: {
    id: string;
    role: string;
    assignedBrandId?: string | null;
    assignedBrandIds?: string | string[] | null;
    leadAssignedBrandIds?: string | string[] | null;
  },
  lead: { brandId?: string | null; closerId?: string | null; pipelineStage?: string | null }
): Promise<boolean> {
  if (sessionUser.role === "owner") return true;
  const allowed = await getAllowedBrandIds(sessionUser);
  const brandOk = !lead.brandId || allowed === null || allowed.includes(lead.brandId);
  if (!brandOk) return false;
  if (sessionUser.role === "sales_lead") return true;
  return lead.closerId === sessionUser.id || (!lead.closerId && lead.pipelineStage === "Cold Lead Pool");
}
