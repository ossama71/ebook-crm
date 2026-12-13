import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { enterTenantStore } from "@/lib/tenantContext";
import { getPrismaForTenant } from "@/lib/tenantDb";
import { getTenantById } from "@/lib/masterDb";

export const SESSION_COOKIE_NAME = "omni_session_token";
export const CONTROL_COOKIE_NAME = "omni_control_token";

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || "super-secret-jwt-key-replace-in-production-omnipublish-2026"
);

export interface SessionPayload {
  userId: string;
  tenantId?: string;
  username?: string;
  email: string;
  role: string;
  approvalStatus: string;
  westernPersonaName?: string;
  [key: string]: unknown;
}

// 1. Password Hashing & Verification
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// 2. JWT Session Token Management
export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d") // 7-day session
    .sign(JWT_SECRET);
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

// 2b. Super-Admin Control Panel Token Management (/control-panel-apq684)
export async function signControlToken(adminEmail: string): Promise<string> {
  return new SignJWT({ controlAdmin: true, email: adminEmail })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(JWT_SECRET);
}

export async function verifyControlToken(
  token: string
): Promise<{ controlAdmin: boolean; email: string } | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    if (!payload?.controlAdmin || typeof payload?.email !== "string") return null;
    return { controlAdmin: true, email: payload.email };
  } catch {
    return null;
  }
}

export async function isControlAdminAuthenticated(): Promise<{ ok: boolean; email?: string }> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(CONTROL_COOKIE_NAME)?.value;
    if (!token) return { ok: false };
    const verified = await verifyControlToken(token);
    if (!verified?.controlAdmin) return { ok: false };
    return { ok: true, email: verified.email };
  } catch {
    return { ok: false };
  }
}

// 3. Helper to get active user from session in Route Handlers & Server Components
// Also binds AsyncLocalStorage tenant DB context for the rest of the request.
const sessionUserCache = new Map<string, { user: any; expiry: number }>();

export function invalidateSessionUserCache(tenantId?: string, userId?: string) {
  if (tenantId && userId) {
    sessionUserCache.delete(`${tenantId}:${userId}`);
  } else {
    sessionUserCache.clear();
  }
}

export async function getSessionUser() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;

    const payload = await verifySessionToken(token);
    if (!payload?.userId) return null;

    const tenantId = payload.tenantId || "omni-tenant-01";
    const cacheKey = `${tenantId}:${payload.userId}`;

    // Always bind the tenant's Prisma client on EVERY request, even on cache hits
    const client = await getPrismaForTenant(tenantId);
    enterTenantStore({ tenantId, prismaClient: client });

    const now = Date.now();
    const cached = sessionUserCache.get(cacheKey);
    if (cached && cached.expiry > now) {
      if (tenantId !== "omni-tenant-01") {
        const masterTenant = await getTenantById(tenantId).catch(() => null);
        if (masterTenant && (masterTenant.status === "suspended" || masterTenant.status === "pending_setup")) {
          sessionUserCache.delete(cacheKey);
          return null;
        }
      }
      return cached.user;
    }

    const user = await client.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        tenantId: true,
        realFullName: true,
        username: true,
        loginEmail: true,
        role: true,
        approvalStatus: true,
        isActive: true,
        assignedBrandId: true,
        assignedBrandName: true,
        assignedBrandIds: true,
        leadAssignedBrandIds: true,
        westernPersonaName: true,
        westernPersonaTitle: true,
        virtualPhoneDid: true,
        brandEmail: true,
        canReassignLeads: true,
        canDeleteLeads: true,
        canChat: true,
        floorAvailability: true,
        maxConcurrentChats: true,
        monthlyDepositTarget: true,
        monthlyLeadTarget: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user || !user.isActive || user.approvalStatus !== "approved") {
      sessionUserCache.delete(cacheKey);
      return null;
    }

    const normalizedUser = { ...user, tenantId };
    sessionUserCache.set(cacheKey, { user: normalizedUser, expiry: now + 5000 });
    return normalizedUser;
  } catch {
    return null;
  }
}
