import { NextRequest, NextResponse } from "next/server";
import { verifyPassword, signSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import {
  getTenantById,
  getTenantBySlug,
  linkUserEmailToTenant,
  lookupTenantsForEmail,
  normalizeUsername,
} from "@/lib/masterDb";
import { getDefaultPrismaClient, getPrismaForTenant } from "@/lib/tenantDb";
import { runWithTenantStore } from "@/lib/tenantContext";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawIdentifier = String(body?.username || body?.identifier || body?.email || "").trim();
    const password = String(body?.password || "");
    const cleanSlug = typeof body?.workspaceSlug === "string" ? body.workspaceSlug.trim().toLowerCase() : "";

    if (!rawIdentifier || !password) {
      return NextResponse.json(
        { success: false, error: "Please enter both your username and password." },
        { status: 400 }
      );
    }

    const cleanRaw = rawIdentifier.toLowerCase();
    const cleanUsername = normalizeUsername(cleanRaw);

    let targetTenantId = "omni-tenant-01";
    let targetClient: any = null;

    if (cleanSlug) {
      const tenant = await getTenantBySlug(cleanSlug);
      if (!tenant) {
        return NextResponse.json(
          { success: false, error: `Workspace "${cleanSlug}" was not found.` },
          { status: 404 }
        );
      }
      if (tenant.status === "pending_setup") {
        return NextResponse.json(
          {
            success: false,
            isPending: true,
            error: "Your company application is currently pending administrator approval. Once approved, you can sign in to set up your workspace.",
          },
          { status: 403 }
        );
      }
      if (tenant.status === "suspended") {
        return NextResponse.json(
          {
            success: false,
            error: "This company workspace is currently suspended. Please contact platform support.",
          },
          { status: 403 }
        );
      }
      targetTenantId = tenant.id;
      targetClient = await getPrismaForTenant(tenant.id);
    } else {
      const matchedTenants = await lookupTenantsForEmail(cleanRaw);
      if (matchedTenants.length > 0) {
        // Check if matched tenant is pending approval or suspended BEFORE connecting
        const exactPending = matchedTenants.find((t) => t.status === "pending_setup");
        const activeMatch = matchedTenants.find((t) => t.status === "active");
        const suspendedMatch = matchedTenants.find((t) => t.status === "suspended");

        if (!activeMatch && exactPending) {
          return NextResponse.json(
            {
              success: false,
              isPending: true,
              error: "Your company application is pending administrator approval. Once approved, you can sign in and configure your workspace.",
            },
            { status: 403 }
          );
        }
        if (!activeMatch && suspendedMatch) {
          return NextResponse.json(
            {
              success: false,
              error: "This company workspace is currently suspended. Please contact platform support.",
            },
            { status: 403 }
          );
        }

        const chosen = activeMatch || matchedTenants[0];
        targetTenantId = chosen.id;
        targetClient = await getPrismaForTenant(chosen.id);
      } else {
        targetClient = getDefaultPrismaClient();
      }
    }

    return await runWithTenantStore(
      { tenantId: targetTenantId, prismaClient: targetClient },
      async () => {
        const lookupFilters: any[] = [{ loginEmail: cleanRaw }];
        if (cleanUsername) {
          lookupFilters.unshift({ username: cleanUsername });
        }

        const user = await targetClient.user.findFirst({
          where: { OR: lookupFilters },
        });

        if (!user) {
          return NextResponse.json(
            { success: false, error: "Invalid username or password." },
            { status: 401 }
          );
        }

        // Extra check if default DB user belongs to a pending or suspended tenant
        const userTenantId = user.tenantId || targetTenantId;
        if (userTenantId !== "omni-tenant-01") {
          const tRecord = await getTenantById(userTenantId);
          if (tRecord?.status === "pending_setup") {
            return NextResponse.json(
              {
                success: false,
                isPending: true,
                error: "Your company application is pending administrator approval. Once approved, you can sign in to set up your workspace.",
              },
              { status: 403 }
            );
          }
          if (tRecord?.status === "suspended") {
            return NextResponse.json(
              {
                success: false,
                error: "This company workspace is currently suspended. Please contact platform support.",
              },
              { status: 403 }
            );
          }
        }

        const isPasswordValid = await verifyPassword(password, user.passwordHash);
        if (!isPasswordValid) {
          return NextResponse.json(
            { success: false, error: "Invalid username or password." },
            { status: 401 }
          );
        }

        if (user.approvalStatus === "pending") {
          return NextResponse.json(
            {
              success: false,
              isPending: true,
              error: "Your account application is currently pending owner approval.",
            },
            { status: 403 }
          );
        }

        if (user.approvalStatus === "rejected") {
          return NextResponse.json(
            {
              success: false,
              error: "Your account application has been declined by workspace management.",
            },
            { status: 403 }
          );
        }

        if (!user.isActive) {
          return NextResponse.json(
            {
              success: false,
              error: "This account has been deactivated. Please contact your company owner.",
            },
            { status: 403 }
          );
        }

        const effectiveTenantId =
          targetTenantId !== "omni-tenant-01" ? targetTenantId : user.tenantId || "omni-tenant-01";

        if (effectiveTenantId !== "omni-tenant-01") {
          await linkUserEmailToTenant(user.loginEmail, effectiveTenantId, user.username || cleanUsername).catch(() => {});
        }

        // Generate JWT Session Token scoped to tenantId
        const token = await signSessionToken({
          userId: user.id,
          tenantId: effectiveTenantId,
          username: user.username || undefined,
          email: user.loginEmail,
          role: user.role,
          approvalStatus: user.approvalStatus,
          westernPersonaName: user.westernPersonaName || user.realFullName,
        });

        let parsedBrandIds: string[] = [];
        try {
          parsedBrandIds = user.assignedBrandIds ? JSON.parse(user.assignedBrandIds) : [];
        } catch {
          parsedBrandIds = [];
        }

        const response = NextResponse.json({
          success: true,
          user: {
            id: user.id,
            tenantId: effectiveTenantId,
            realFullName: user.realFullName,
            username: user.username,
            loginEmail: user.loginEmail,
            role: user.role,
            approvalStatus: user.approvalStatus,
            isActive: user.isActive,
            assignedBrandId: user.assignedBrandId,
            assignedBrandName: user.assignedBrandName,
            assignedBrandIds: parsedBrandIds,
            westernPersonaName: user.westernPersonaName,
            westernPersonaTitle: user.westernPersonaTitle,
            virtualPhoneDid: user.virtualPhoneDid,
            brandEmail: user.brandEmail,
            maxConcurrentChats: user.maxConcurrentChats,
            monthlyDepositTarget: user.monthlyDepositTarget,
            monthlyLeadTarget: user.monthlyLeadTarget,
          },
        });

        response.cookies.set({
          name: SESSION_COOKIE_NAME,
          value: token,
          httpOnly: true,
          path: "/",
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          maxAge: 60 * 60 * 24 * 7,
        });

        return response;
      }
    );
  } catch (error) {
    return apiErrorResponse(error, "API auth/login/route.ts", "Authentication error");
  }
}
