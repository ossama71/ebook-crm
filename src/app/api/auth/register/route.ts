import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { hashPassword } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import {
  createTenant,
  deleteTenant,
  findTenantByCompanyOrSlug,
  getTenantBySlug,
  isUsernameAvailable,
  linkUserEmailToTenant,
  logControlActivity,
  normalizeUsername,
  sanitizeSlug,
} from "@/lib/masterDb";
import {
  getDefaultPrismaClient,
  getPrismaForTenant,
  getProvisioningPrismaForTenant,
} from "@/lib/tenantDb";
import { runWithTenantStore } from "@/lib/tenantContext";
import { wsHub } from "@/lib/realtime/wsHub";
import { createOrUpdateNotification } from "@/lib/notifications";

function isValidUsernameFormat(raw: string): boolean {
  return /^[a-z0-9_.-]{3,32}$/.test(raw);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      mode = "staff",
      name,
      username: rawUsername,
      email,
      password,
      companyName,
      agencyName,
      workspaceSlug,
    } = body;

    const trimmedName = String(name || "").trim();
    const cleanUsername = normalizeUsername(rawUsername || "");
    const trimmedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!trimmedName || !rawUsername || !password) {
      return NextResponse.json(
        { success: false, error: "Full name, username, and password are required." },
        { status: 400 }
      );
    }

    if (!isValidUsernameFormat(cleanUsername) || cleanUsername !== String(rawUsername).trim().toLowerCase()) {
      return NextResponse.json(
        {
          success: false,
          error: "Username must be 3–32 characters using only letters, numbers, underscores, dots, or hyphens (no spaces or @).",
        },
        { status: 400 }
      );
    }

    if (String(password).length < 5) {
      return NextResponse.json(
        { success: false, error: "Password must be at least 5 characters long." },
        { status: 400 }
      );
    }

    // Check global username availability across Master Control Directory
    const masterAvailable = await isUsernameAvailable(cleanUsername);
    if (!masterAvailable) {
      return NextResponse.json(
        { success: false, error: `Username "@${cleanUsername}" is already taken. Please choose a unique username.` },
        { status: 409 }
      );
    }

    const defaultClient = getDefaultPrismaClient();
    const defaultUserCollision = await defaultClient.user
      .findFirst({
        where: { OR: [{ username: cleanUsername }, { loginEmail: cleanUsername }] },
        select: { id: true },
      })
      .catch(() => null);
    if (defaultUserCollision) {
      return NextResponse.json(
        { success: false, error: `Username "@${cleanUsername}" is already in use. Please choose another username.` },
        { status: 409 }
      );
    }

    // Mode A: Company Account Application (Always requires Super-Admin approval first, NO DB URL at signup)
    if (mode === "create_agency") {
      const cleanCompanyName = String(companyName || agencyName || "").trim();
      if (!cleanCompanyName) {
        return NextResponse.json(
          { success: false, error: "Company Name is required." },
          { status: 400 }
        );
      }

      const baseSlug = sanitizeSlug(cleanCompanyName) || `company-${crypto.randomBytes(3).toString("hex")}`;
      const existingSlug = await getTenantBySlug(baseSlug);
      const uniqueSlug = existingSlug
        ? `${baseSlug.slice(0, 38)}-${crypto.randomBytes(2).toString("hex")}`
        : baseSlug;

      const tenant = await createTenant({
        slug: uniqueSlug,
        name: cleanCompanyName,
        ownerName: trimmedName,
        ownerUsername: cleanUsername,
        ownerEmail: trimmedEmail || `${cleanUsername}@pending.publishflow`,
        status: "pending_setup",
        plan: "trial_pending",
        dbMode: "managed",
      });

      try {
        const tenantClient = await getProvisioningPrismaForTenant(tenant.id);
        return await runWithTenantStore({ tenantId: tenant.id, prismaClient: tenantClient }, async () => {
          // Ensure loginEmail stays collision-free inside tenant DB
          let safeLoginEmail = trimmedEmail || `${cleanUsername}@${tenant.id}.local`;
          const emailTaken = await tenantClient.user.findUnique({
            where: { loginEmail: safeLoginEmail },
            select: { id: true },
          });
          if (emailTaken) {
            safeLoginEmail = `${cleanUsername}@${tenant.id}.local`;
          }

          const passwordHash = await hashPassword(String(password));
          await tenantClient.user.create({
            data: {
              tenantId: tenant.id,
              realFullName: trimmedName,
              username: cleanUsername,
              loginEmail: safeLoginEmail,
              passwordHash,
              role: "owner",
              approvalStatus: "approved",
              isActive: true,
              westernPersonaName: trimmedName,
              westernPersonaTitle: "Managing Director",
              virtualPhoneDid: "",
              brandEmail: trimmedEmail || null,
              canReassignLeads: true,
              canDeleteLeads: true,
              canChat: true,
              maxConcurrentChats: 8,
            },
          });

          await linkUserEmailToTenant(safeLoginEmail, tenant.id, cleanUsername);
          await logControlActivity({
            tenantId: tenant.id,
            tenantName: tenant.name,
            action: "agency_application",
            status: "warning",
            details: `New company application from "${cleanCompanyName}" (@${cleanUsername}) — awaiting admin approval`,
          });

          return NextResponse.json(
            {
              success: true,
              pendingApproval: true,
              message: `Application submitted for "${cleanCompanyName}" (@${cleanUsername}). Your account is pending administrator approval. Once approved, sign in with your username to set up your database and workspace.`,
              application: {
                companyName: tenant.name,
                username: cleanUsername,
              },
            },
            { status: 201 }
          );
        });
      } catch (setupErr) {
        await deleteTenant(tenant.id).catch(() => {});
        throw setupErr;
      }
    }

    // Mode B: Team Member Requesting Access to an Approved Company Workspace
    const companyLookup = String(companyName || workspaceSlug || "").trim();
    if (!companyLookup) {
      return NextResponse.json(
        { success: false, error: "Company Name is required to submit a Join Team application." },
        { status: 400 }
      );
    }

    const tenant = await findTenantByCompanyOrSlug(companyLookup);
    if (!tenant) {
      return NextResponse.json(
        {
          success: false,
          error: `Company "${companyLookup}" was not found. Ask your company owner for the exact Company Name or Join Link.`,
        },
        { status: 404 }
      );
    }
    if (tenant.status === "pending_setup") {
      return NextResponse.json(
        { success: false, error: `Company "${tenant.name}" is still awaiting administrator approval.` },
        { status: 403 }
      );
    }
    if (tenant.status === "suspended") {
      return NextResponse.json(
        { success: false, error: `Company "${tenant.name}" is currently suspended.` },
        { status: 403 }
      );
    }

    const targetTenantId = tenant.id;
    const targetClient = await getPrismaForTenant(tenant.id);

    return await runWithTenantStore({ tenantId: targetTenantId, prismaClient: targetClient }, async () => {
      const existingInTarget = await targetClient.user.findFirst({
        where: { OR: [{ username: cleanUsername }, { loginEmail: cleanUsername }] },
        select: { id: true },
      });

      if (existingInTarget) {
        return NextResponse.json(
          { success: false, error: `Username "@${cleanUsername}" is already taken. Please choose another username.` },
          { status: 409 }
        );
      }

      let safeLoginEmail = trimmedEmail || `${cleanUsername}@team.publishflow.local`;
      const emailTaken = await targetClient.user.findUnique({
        where: { loginEmail: safeLoginEmail },
        select: { id: true },
      });
      if (emailTaken) {
        safeLoginEmail = `${cleanUsername}@${targetTenantId}.local`;
      }

      const passwordHash = await hashPassword(String(password));
      const newUser = await targetClient.user.create({
        data: {
          tenantId: targetTenantId,
          realFullName: trimmedName,
          username: cleanUsername,
          loginEmail: safeLoginEmail,
          passwordHash,
          role: "unassigned",
          approvalStatus: "pending",
          isActive: false,
          westernPersonaName: "Pending Assignment",
          westernPersonaTitle: "Sales Representative",
          virtualPhoneDid: "Unallocated",
          brandEmail: trimmedEmail || null,
          maxConcurrentChats: 3,
          monthlyDepositTarget: null,
          monthlyLeadTarget: null,
        },
        select: {
          id: true,
          realFullName: true,
          username: true,
          loginEmail: true,
          role: true,
          approvalStatus: true,
          createdAt: true,
        },
      });

      await linkUserEmailToTenant(safeLoginEmail, targetTenantId, cleanUsername).catch(() => {});

      await createOrUpdateNotification({
        dedupKey: `staff-pending-${newUser.id}`,
        roleScope: "owner",
        category: "staff_approval",
        severity: "info",
        title: `New Team Signup Pending: ${newUser.realFullName}`,
        message: `${newUser.realFullName} (@${newUser.username || cleanUsername}) requested access to ${tenant.name}. Review & approve in Team.`,
        actionStatus: "pending",
        metadata: { userId: newUser.id, username: newUser.username || cleanUsername },
      });

      try {
        wsHub.broadcastToRoom(
          "reps_floor",
          "team:pending_updated",
          {
            userId: newUser.id,
            realFullName: newUser.realFullName,
            username: newUser.username || cleanUsername,
          },
          targetTenantId
        );
      } catch {
        // non-fatal if no connected owner websocket yet
      }

      return NextResponse.json(
        {
          success: true,
          pendingApproval: true,
          message: `Application submitted to "${tenant.name}" for @${cleanUsername}! Please wait for your company owner to approve your account.`,
          user: newUser,
        },
        { status: 201 }
      );
    });
  } catch (error) {
    return apiErrorResponse(error, "API auth/register/route.ts", "Registration failed");
  }
}
