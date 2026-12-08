import { PrismaClient } from "@prisma/client";
import { getTenantStore } from "./tenantContext";
import { getDefaultPrismaClient } from "./tenantDb";

export function getActivePrisma(): PrismaClient {
  return (getTenantStore()?.prismaClient as PrismaClient) || getDefaultPrismaClient();
}

const dummyTarget = {} as PrismaClient;

export const prisma: PrismaClient = new Proxy(dummyTarget, {
  get(_target, prop) {
    const active = getActivePrisma() as any;
    const value = Reflect.get(active, prop);
    if (typeof value === "function") {
      return value.bind(active);
    }
    return value;
  },
});
