import { AsyncLocalStorage } from "async_hooks";

export interface TenantAsyncStore {
  tenantId: string;
  prismaClient: any;
}

const globalForStore = globalThis as unknown as {
  __omniTenantAls?: AsyncLocalStorage<TenantAsyncStore>;
  __omniGetCurrentTenantId?: () => string | undefined;
};

export const tenantAls: AsyncLocalStorage<TenantAsyncStore> =
  globalForStore.__omniTenantAls || new AsyncLocalStorage<TenantAsyncStore>();

if (!globalForStore.__omniTenantAls) {
  globalForStore.__omniTenantAls = tenantAls;
}
globalForStore.__omniGetCurrentTenantId = () => tenantAls.getStore()?.tenantId || undefined;

export function getTenantStore(): TenantAsyncStore | undefined {
  return tenantAls.getStore();
}

export function getCurrentTenantId(): string | undefined {
  return tenantAls.getStore()?.tenantId || undefined;
}

export function enterTenantStore(store: TenantAsyncStore): void {
  const existing = tenantAls.getStore();
  if (existing) {
    existing.tenantId = store.tenantId;
    existing.prismaClient = store.prismaClient;
  } else {
    tenantAls.enterWith(store);
  }
}

export async function runWithTenantStore<T>(
  store: TenantAsyncStore,
  fn: () => Promise<T>
): Promise<T> {
  return tenantAls.run(store, fn);
}
