import { StaffUser } from "@/types/auth";

export function isSyntheticLoginEmail(email?: string | null): boolean {
  const clean = (email || "").trim().toLowerCase();
  if (!clean) return true;
  return (
    clean.endsWith("@team.publishflow.local") ||
    clean.endsWith("@pending.publishflow") ||
    clean.endsWith(".local")
  );
}

export function getRealDisplayEmail(user?: {
  brandEmail?: string | null;
  loginEmail?: string | null;
} | null): string {
  if (!user) return "";
  if (user.brandEmail && !isSyntheticLoginEmail(user.brandEmail)) {
    return user.brandEmail.trim();
  }
  if (user.loginEmail && !isSyntheticLoginEmail(user.loginEmail)) {
    return user.loginEmail.trim();
  }
  return "";
}

export function formatStaffSubtitle(user?: {
  username?: string | null;
  brandEmail?: string | null;
  loginEmail?: string | null;
} | null): string {
  if (!user) return "";
  const parts: string[] = [];
  if (user.username) parts.push(`@${user.username}`);
  const realEmail = getRealDisplayEmail(user);
  if (realEmail && realEmail.toLowerCase() !== (user.username || "").toLowerCase()) {
    parts.push(realEmail);
  }
  return parts.join(" · ");
}

/**
 * Formats a rep label as "Pseudonym(Real Name)" e.g. "Mark Harry(Hamza Abbas)".
 * Avoids double-wrapping if already formatted or if pseudonym equals real name.
 */
export function formatRepWithRealName(
  pseudonym?: string | null,
  realName?: string | null
): string {
  const rawP = (pseudonym || "").trim();
  const rawR = (realName || "").trim();
  const isPlaceholder =
    !rawP ||
    rawP === "Pending Assignment" ||
    rawP === "Agency Owner" ||
    rawP === "Floor Closer" ||
    rawP === "Closer" ||
    rawP === "Rep";

  const p = isPlaceholder ? "" : rawP;
  const r = rawR;

  if (p && r) {
    if (p.toLowerCase().includes(`(${r.toLowerCase()})`)) return p;
    if (p.toLowerCase() === r.toLowerCase()) return p;
    return `${p}(${r})`;
  }
  return p || r || rawP || "Agency Representative";
}

/**
 * Client-side resolver that converts a stored persona or real name into "Pseudonym(Real Name)"
 * using the loaded StaffUser list from AuthContext.
 */
export function formatRepFromStaffList(
  label?: string | null,
  users: StaffUser[] = [],
  brandNameOrId?: string | null,
  userId?: string | null
): string {
  const cleanLabel = (label || "").trim();
  if (!users || users.length === 0) {
    return cleanLabel || "Agency Representative";
  }

  // Already in "Pseudonym(Real Name)" format
  if (/^[^()]+\([^()]+\)$/.test(cleanLabel)) {
    return cleanLabel;
  }

  let matchedUser: StaffUser | undefined;

  if (userId) {
    matchedUser = users.find((u) => u.id === userId);
  }

  const lowerLabel = cleanLabel.toLowerCase();
  if (!matchedUser && cleanLabel) {
    matchedUser = users.find((u) => {
      if (u.westernPersonaName && u.westernPersonaName.toLowerCase() === lowerLabel) return true;
      if (u.realFullName && u.realFullName.toLowerCase() === lowerLabel) return true;
      if (
        Array.isArray(u.brandPersonas) &&
        u.brandPersonas.some((bp) => bp.pseudonymName?.toLowerCase() === lowerLabel)
      ) {
        return true;
      }
      return false;
    });
  }

  if (!matchedUser) {
    return cleanLabel || "Agency Representative";
  }

  // Determine the best pseudonym for this user (brand-specific first if available)
  let resolvedPseudonym: string | undefined;
  if (brandNameOrId && Array.isArray(matchedUser.brandPersonas)) {
    const bp = matchedUser.brandPersonas.find(
      (item) =>
        item.brandId === brandNameOrId ||
        item.brand?.name?.toLowerCase() === brandNameOrId.toLowerCase()
    );
    if (bp?.pseudonymName) resolvedPseudonym = bp.pseudonymName;
  }

  if (
    !resolvedPseudonym &&
    cleanLabel &&
    cleanLabel.toLowerCase() !== matchedUser.realFullName?.toLowerCase() &&
    cleanLabel !== "Pending Assignment" &&
    cleanLabel !== "Agency Owner"
  ) {
    resolvedPseudonym = cleanLabel;
  }

  if (!resolvedPseudonym && matchedUser.westernPersonaName && matchedUser.westernPersonaName !== "Pending Assignment") {
    resolvedPseudonym = matchedUser.westernPersonaName;
  }

  return formatRepWithRealName(resolvedPseudonym, matchedUser.realFullName);
}
