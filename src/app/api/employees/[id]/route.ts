import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, invalidateSessionUserCache } from "@/lib/auth";
import { linkUserEmailToTenant, unlinkUserFromTenant } from "@/lib/masterDb";
import { apiErrorResponse } from "@/lib/apiError";
import { wsHub } from "@/lib/realtime/wsHub";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();
    const action = body.action;

    // Action 1: Approve Employee
    if (action === "approve") {
      if (sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Only the Agency Owner can approve staff." },
          { status: 403 }
        );
      }

      const updated = await prisma.user.update({
        where: { id },
        data: {
          role: body.role || "sales_rep",
          approvalStatus: "approved",
          isActive: true,
          assignedBrandId: body.assignedBrandId || null,
          assignedBrandName: body.assignedBrandName || null,
          assignedBrandIds: body.assignedBrandIds ? JSON.stringify(body.assignedBrandIds) : null,
          leadAssignedBrandIds: body.leadAssignedBrandIds ? JSON.stringify(body.leadAssignedBrandIds) : null,
          monthlyDepositTarget:
            body.monthlyDepositTarget !== undefined &&
            body.monthlyDepositTarget !== null &&
            body.monthlyDepositTarget !== "" &&
            Number(body.monthlyDepositTarget) > 0
              ? Number(body.monthlyDepositTarget)
              : null,
          monthlyLeadTarget:
            body.monthlyLeadTarget !== undefined &&
            body.monthlyLeadTarget !== null &&
            body.monthlyLeadTarget !== "" &&
            Number(body.monthlyLeadTarget) > 0
              ? Number(body.monthlyLeadTarget)
              : null,
          maxConcurrentChats: body.maxConcurrentChats !== undefined ? Number(body.maxConcurrentChats) : 3,
        },
      });

      // If initial persona was provided on approval, create brand persona
      if (body.assignedBrandId && body.pseudonymName) {
        await prisma.brandPersona.upsert({
          where: {
            userId_brandId: {
              userId: id,
              brandId: body.assignedBrandId,
            },
          },
          update: {
            pseudonymName: body.pseudonymName,
            pseudonymTitle: body.pseudonymTitle || "Senior Publishing Specialist",
            virtualPhoneDid: body.virtualPhoneDid || null,
            brandEmail: body.brandEmail || null,
            isDefault: true,
          },
          create: {
            userId: id,
            brandId: body.assignedBrandId,
            pseudonymName: body.pseudonymName,
            pseudonymTitle: body.pseudonymTitle || "Senior Publishing Specialist",
            virtualPhoneDid: body.virtualPhoneDid || null,
            brandEmail: body.brandEmail || null,
            isDefault: true,
          },
        });
      }

      await linkUserEmailToTenant(updated.loginEmail, sessionUser.tenantId || "omni-tenant-01", updated.username || undefined);
      invalidateSessionUserCache(sessionUser.tenantId || "omni-tenant-01", id);
      try {
        wsHub.broadcastToRoom("reps_floor", "team:pending_updated", { userId: id, status: "approved" }, sessionUser.tenantId || "omni-tenant-01");
      } catch {}
      return NextResponse.json({ success: true, user: updated });
    }

    // Action 2: Reject Employee
    if (action === "reject") {
      if (sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Only the Agency Owner can reject staff." },
          { status: 403 }
        );
      }

      const updated = await prisma.user.update({
        where: { id },
        data: {
          approvalStatus: "rejected",
          isActive: false,
        },
      });

      invalidateSessionUserCache(sessionUser.tenantId || "omni-tenant-01", id);
      try {
        wsHub.broadcastToRoom("reps_floor", "team:pending_updated", { userId: id, status: "rejected" }, sessionUser.tenantId || "omni-tenant-01");
      } catch {}
      return NextResponse.json({ success: true, user: updated });
    }

    // Action 3: Toggle Active / Inactive (Deactivate or Fire)
    if (action === "toggle_status") {
      if (sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Only the Agency Owner can change staff active status." },
          { status: 403 }
        );
      }

      const target = await prisma.user.findUnique({ where: { id } });
      if (!target) {
        return NextResponse.json({ success: false, error: "User not found." }, { status: 404 });
      }

      const updated = await prisma.user.update({
        where: { id },
        data: { isActive: !target.isActive },
      });

      invalidateSessionUserCache(sessionUser.tenantId || "omni-tenant-01", id);
      return NextResponse.json({ success: true, user: updated });
    }

    // Action 4: Assign Brands to Staff
    if (action === "update_brands") {
      if (sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Only the Agency Owner can assign brands." },
          { status: 403 }
        );
      }

      const brandIds: string[] = Array.isArray(body.assignedBrandIds) ? body.assignedBrandIds : [];
      // Verify valid brands from DB
      const existingBrands = await prisma.brand.findMany({
        where: { id: { in: brandIds } },
        select: { id: true, name: true },
      });
      const validBrandIds = existingBrands.map(b => b.id);
      
      let primaryId: string | null = null;
      let primaryName: string | null = null;
      if (body.assignedBrandId && validBrandIds.includes(body.assignedBrandId)) {
        primaryId = body.assignedBrandId;
        primaryName = existingBrands.find(b => b.id === primaryId)?.name || null;
      } else if (validBrandIds.length > 0) {
        primaryId = validBrandIds[0];
        primaryName = existingBrands[0]?.name || null;
      }

      const updated = await prisma.user.update({
        where: { id },
        data: {
          assignedBrandIds: JSON.stringify(validBrandIds),
          assignedBrandId: primaryId,
          assignedBrandName: primaryName,
          leadAssignedBrandIds: body.leadAssignedBrandIds ? JSON.stringify(body.leadAssignedBrandIds) : null,
        },
      });

      invalidateSessionUserCache(sessionUser.tenantId || "omni-tenant-01", id);
      return NextResponse.json({ success: true, user: updated });
    }

    // Action 5: Update Permissions (canReassignLeads, canDeleteLeads, canChat)
    if (action === "update_permissions") {
      if (sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Only the Agency Owner can configure permissions." },
          { status: 403 }
        );
      }

      const updated = await prisma.user.update({
        where: { id },
        data: {
          canReassignLeads: body.canReassignLeads !== undefined ? Boolean(body.canReassignLeads) : undefined,
          canDeleteLeads: body.canDeleteLeads !== undefined ? Boolean(body.canDeleteLeads) : undefined,
          canChat: body.canChat !== undefined ? Boolean(body.canChat) : undefined,
          role: body.role || undefined,
        },
      });

      invalidateSessionUserCache(sessionUser.tenantId || "omni-tenant-01", id);
      return NextResponse.json({ success: true, user: updated });
    }

    // Action 6: Release All Leads to Cold Pool (For fired or transitioning staff)
    if (action === "release_leads") {
      if (sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Only the Agency Owner can release staff leads to cold pool." },
          { status: 403 }
        );
      }

      const target = await prisma.user.findUnique({ where: { id } });
      if (!target) {
        return NextResponse.json({ success: false, error: "Staff member not found." }, { status: 404 });
      }

      const updateResult = await prisma.lead.updateMany({
        where: { closerId: id },
        data: {
          closerId: null,
          closerPersona: "Unassigned Cold Pool",
          pipelineStage: "Cold Lead Pool",
          releasedToPoolAt: new Date(),
          releasedByPersona: "Agency Owner",
          releaseReason: `Released from ${target.realFullName} by Agency Owner`,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Released ${updateResult.count} leads to the Cold Pool.`,
        releasedCount: updateResult.count,
      });
    }

    // Action 7: Reassign All Leads to Another Rep
    if (action === "reassign_leads") {
      if (sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Only the Agency Owner can bulk-reassign staff leads." },
          { status: 403 }
        );
      }

      const targetUserId = body.targetUserId;
      if (!targetUserId) {
        return NextResponse.json(
          { success: false, error: "Target recipient staff ID is required." },
          { status: 400 }
        );
      }

      const targetUser = await prisma.user.findUnique({
        where: { id: targetUserId },
        include: { brandPersonas: true },
      });

      if (!targetUser) {
        return NextResponse.json(
          { success: false, error: "Destination staff member not found." },
          { status: 404 }
        );
      }

      const heldLeads = await prisma.lead.findMany({
        where: { closerId: id },
      });

      let reassignedCount = 0;
      for (const lead of heldLeads) {
        const matchingPersona = targetUser.brandPersonas.find(p => p.brandId === lead.brandId);
        const personaToUse = matchingPersona?.pseudonymName || targetUser.westernPersonaName || targetUser.realFullName;

        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            closerId: targetUser.id,
            closerPersona: personaToUse,
          },
        });
        reassignedCount++;
      }

      return NextResponse.json({
        success: true,
        message: `Successfully reassigned ${reassignedCount} leads to ${targetUser.realFullName}.`,
        reassignedCount,
      });
    }

    // Action 8: General Info / Targets Edit (Owner only)
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can modify staff roles, targets, or status." },
        { status: 403 }
      );
    }

    let validPrimaryBrandId: string | null | undefined = undefined;
    let validBrandIds: string[] | undefined = undefined;

    if (body.role === "owner") {
      validPrimaryBrandId = null;
      validBrandIds = [];
    } else {
      if (body.assignedBrandIds !== undefined) {
        const rawIds: string[] = Array.isArray(body.assignedBrandIds) ? body.assignedBrandIds : [];
        const existingBrands = await prisma.brand.findMany({
          where: { id: { in: rawIds } },
          select: { id: true },
        });
        validBrandIds = existingBrands.map(b => b.id);
      }

      if (body.primaryBrandId !== undefined) {
        if (body.primaryBrandId) {
          const brandExists = await prisma.brand.findUnique({ where: { id: body.primaryBrandId } });
          validPrimaryBrandId = brandExists ? brandExists.id : null;
        } else {
          validPrimaryBrandId = null;
        }
      }
    }

    let depositTarget: number | null | undefined = undefined;
    if (body.monthlyDepositTarget !== undefined) {
      if (body.monthlyDepositTarget === null || body.monthlyDepositTarget === "" || Number(body.monthlyDepositTarget) <= 0) {
        depositTarget = null;
      } else {
        depositTarget = Number(body.monthlyDepositTarget);
      }
    }

    let leadTarget: number | null | undefined = undefined;
    if (body.monthlyLeadTarget !== undefined) {
      if (body.monthlyLeadTarget === null || body.monthlyLeadTarget === "" || Number(body.monthlyLeadTarget) <= 0) {
        leadTarget = null;
      } else {
        leadTarget = Number(body.monthlyLeadTarget);
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        realFullName: body.realFullName ? String(body.realFullName).trim() : undefined,
        loginEmail: body.loginEmail ? String(body.loginEmail).trim().toLowerCase() : undefined,
        brandEmail:
          body.brandEmail !== undefined
            ? body.brandEmail
              ? String(body.brandEmail).trim().toLowerCase()
              : null
            : undefined,
        role: body.role || undefined,
        assignedBrandIds: validBrandIds !== undefined ? JSON.stringify(validBrandIds) : undefined,
        assignedBrandId: validPrimaryBrandId,
        leadAssignedBrandIds: body.leadAssignedBrandIds ? JSON.stringify(body.leadAssignedBrandIds) : undefined,
        monthlyDepositTarget: depositTarget,
        monthlyLeadTarget: leadTarget,
        maxConcurrentChats: body.maxConcurrentChats !== undefined ? Number(body.maxConcurrentChats) : undefined,
        canReassignLeads: body.canReassignLeads !== undefined ? Boolean(body.canReassignLeads) : undefined,
        canDeleteLeads: body.canDeleteLeads !== undefined ? Boolean(body.canDeleteLeads) : undefined,
        canChat: body.canChat !== undefined ? Boolean(body.canChat) : undefined,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : undefined,
      },
    });

    await linkUserEmailToTenant(updated.loginEmail, sessionUser.tenantId || "omni-tenant-01", updated.username || undefined);
    invalidateSessionUserCache(sessionUser.tenantId || "omni-tenant-01", id);
    return NextResponse.json({ success: true, user: updated });
  } catch (error) {
    return apiErrorResponse(error, "API employees/[id]/route.ts", "Update failed");
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can remove team members." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const tenantId = sessionUser.tenantId || "omni-tenant-01";
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, loginEmail: true, username: true },
    });

    await prisma.user.delete({ where: { id } });
    if (target) {
      await unlinkUserFromTenant(tenantId, {
        email: target.loginEmail,
        username: target.username,
      }).catch(() => {});
    }
    invalidateSessionUserCache(tenantId, id);
    try {
      wsHub.broadcastToRoom("reps_floor", "team:pending_updated", { userId: id, status: "deleted" }, tenantId);
    } catch {}

    return NextResponse.json({ success: true, message: "Staff member deleted successfully." });
  } catch (error) {
    return apiErrorResponse(error, "API employees/[id]/route.ts", "Deletion failed");
  }
}
