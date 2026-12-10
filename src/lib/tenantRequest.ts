import { NextRequest } from "next/server";
import { getTenantById, getTenantBySlug, listTenants, type ControlTenant } from "@/lib/masterDb";
import { getPrismaForTenant } from "@/lib/tenantDb";
import { getCurrentTenantId, getTenantStore, runWithTenantStore } from "@/lib/tenantContext";

export const DEFAULT_TENANT_ID = "omni-tenant-01";

/**
 * Extracts a tenant identifier/slug from request query parameters or headers.
 */
export function extractTenantIdentifier(req?: NextRequest | null): string | null {
  if (!req) return null;
  const sp = req.nextUrl?.searchParams;
  const raw =
    sp?.get("tenant") ||
    sp?.get("t") ||
    sp?.get("workspace") ||
    sp?.get("tenantId") ||
    req.headers.get("x-tenant-id") ||
    req.headers.get("x-workspace-slug");
  return raw ? raw.trim() : null;
}

/**
 * Resolves a tenant record by explicit slug/ID or falls back to the default workspace.
 */
export async function resolveTenantRecord(identifier?: string | null): Promise<ControlTenant | null> {
  const clean = identifier?.trim();
  if (clean) {
    const byId = await getTenantById(clean);
    if (byId) return byId;
    const bySlug = await getTenantBySlug(clean);
    if (bySlug) return bySlug;
  }
  return await getTenantById(DEFAULT_TENANT_ID);
}

const globalForResolve = globalThis as unknown as {
  __omniResolveTenantId?: (identifier?: string | null) => Promise<string>;
};
globalForResolve.__omniResolveTenantId = async (identifier?: string | null) => {
  const rec = await resolveTenantRecord(identifier).catch(() => null);
  return rec?.id || DEFAULT_TENANT_ID;
};

/**
 * Runs a public or webhook handler inside the resolved tenant's AsyncLocalStorage DB context.
 */
export async function withResolvedTenant<T>(
  identifierOrReq: NextRequest | string | null | undefined,
  fn: (tenantId: string) => Promise<T>
): Promise<T> {
  const existingStore = getTenantStore();
  const explicitId =
    typeof identifierOrReq === "string"
      ? identifierOrReq.trim()
      : extractTenantIdentifier(identifierOrReq);

  if (existingStore?.prismaClient && (!explicitId || existingStore.tenantId === explicitId)) {
    return fn(existingStore.tenantId);
  }

  const tenant = await resolveTenantRecord(explicitId);
  const tenantId = tenant?.id || getCurrentTenantId() || DEFAULT_TENANT_ID;
  const prismaClient = await getPrismaForTenant(tenantId);

  return runWithTenantStore({ tenantId, prismaClient }, () => fn(tenantId));
}

/**
 * Lists all active tenant IDs for background/cron sweeps across workspaces.
 */
export async function listActiveTenantIds(): Promise<string[]> {
  const tenants = await listTenants();
  const active = tenants.filter((t) => t.status === "active").map((t) => t.id);
  return active.length > 0 ? active : [DEFAULT_TENANT_ID];
}
