import { prisma } from "@/lib/prisma";
import { getCurrentTenantId } from "@/lib/tenantContext";
import { formatRepWithRealName } from "@/utils/repDisplay";

interface CachedUserEntry {
  id: string;
  realFullName: string;
  westernPersonaName: string | null;
  role: string;
  brandPersonas: {
    brandId: string;
    pseudonymName: string;
  }[];
}

const cachedUsersByTenant = new Map<string, { users: CachedUserEntry[]; expiry: number }>();

async function getStaffLookup(): Promise<CachedUserEntry[]> {
  const tenantKey = getCurrentTenantId() || "omni-tenant-01";
  const now = Date.now();
  const cached = cachedUsersByTenant.get(tenantKey);
  if (cached && now < cached.expiry) {
    return cached.users;
  }
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        realFullName: true,
        westernPersonaName: true,
        role: true,
        brandPersonas: {
          select: {
            brandId: true,
            pseudonymName: true,
          },
        },
      },
    });
    cachedUsersByTenant.set(tenantKey, { users, expiry: now + 5000 });
    return users;
  } catch {
    return cached?.users || [];
  }
}

function pickUserPseudonym(
  user: CachedUserEntry,
  brandId?: string | null,
  preferredLabel?: string | null
): string {
  if (brandId) {
    const bp = user.brandPersonas.find((p) => p.brandId === brandId);
    if (bp?.pseudonymName) return bp.pseudonymName;
  }
  const cleanPref = (preferredLabel || "").trim();
  if (
    cleanPref &&
    cleanPref.toLowerCase() !== user.realFullName.toLowerCase() &&
    cleanPref !== "Pending Assignment" &&
    cleanPref !== "Agency Owner"
  ) {
    return cleanPref;
  }
  if (user.westernPersonaName && user.westernPersonaName !== "Pending Assignment") {
    return user.westernPersonaName;
  }
  return user.brandPersonas[0]?.pseudonymName || "";
}

/**
 * Formats an action actor for the currently authenticated sessionUser as "Pseudonym(Real Name)".
 */
export async function resolveSessionActorLabel(
  sessionUser: { id?: string; realFullName?: string | null; westernPersonaName?: string | null } | null | undefined,
  brandId?: string | null,
  explicitPersona?: string | null
): Promise<string> {
  if (!sessionUser) {
    return explicitPersona?.trim() || "Agency Representative";
  }

  let brandPersonaName: string | undefined;
  if (brandId && sessionUser.id) {
    const bp = await prisma.brandPersona
      .findUnique({
        where: { userId_brandId: { userId: sessionUser.id, brandId } },
        select: { pseudonymName: true },
      })
      .catch(() => null);
    if (bp?.pseudonymName) brandPersonaName = bp.pseudonymName;
  }

  const pseudo =
    brandPersonaName ||
    (explicitPersona && explicitPersona !== "Pending Assignment" ? explicitPersona : null) ||
    (sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment"
      ? sessionUser.westernPersonaName
      : null);

  return formatRepWithRealName(pseudo, sessionUser.realFullName);
}

/**
 * Enriches any stored label (pseudonym, real name, or "Agency Owner") into "Pseudonym(Real Name)"
 * when it corresponds to an internal staff user. Leaves customer/lead names untouched.
 */
export async function resolveRepDisplayFromLabel(
  label?: string | null,
  brandId?: string | null,
  userId?: string | null
): Promise<string> {
  const cleanLabel = (label || "").trim();
  if (/^[^()]+\([^()]+\)$/.test(cleanLabel)) {
    return cleanLabel;
  }

  const users = await getStaffLookup();
  let matched: CachedUserEntry | undefined;

  if (userId) {
    matched = users.find((u) => u.id === userId);
  }

  const lower = cleanLabel.toLowerCase();
  if (!matched && cleanLabel) {
    matched = users.find((u) => {
      if (u.westernPersonaName && u.westernPersonaName.toLowerCase() === lower) return true;
      if (u.realFullName && u.realFullName.toLowerCase() === lower) return true;
      if (u.brandPersonas.some((bp) => bp.pseudonymName.toLowerCase() === lower)) return true;
      return false;
    });
  }

  if (!matched && lower === "agency owner") {
    matched = users.find((u) => u.role === "owner");
  }

  if (!matched) {
    return cleanLabel || "Agency Representative";
  }

  const pseudo = pickUserPseudonym(matched, brandId, cleanLabel);
  return formatRepWithRealName(pseudo, matched.realFullName);
}
