import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

function safeParseStringArray(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get("status") || "all";

    // Build Prisma where clause (explicit tenantId filter as defense-in-depth)
    const whereClause: any = {
      tenantId: sessionUser.tenantId || "omni-tenant-01",
    };

    if (statusFilter === "active") {
      whereClause.isActive = true;
      whereClause.approvalStatus = "approved";
    } else if (statusFilter === "deactivated") {
      whereClause.isActive = false;
      whereClause.approvalStatus = "approved";
    } else if (statusFilter === "pending") {
      whereClause.approvalStatus = "pending";
    }

    const isOwner = sessionUser.role === "owner";
    const isSalesLead = sessionUser.role === "sales_lead";

    // Role-based visibility:
    // sales_lead sees staff in their led brands; junior reps/marketers see only approved active teammates in their shared brands (or self)
    if (isSalesLead || !isOwner) {
      const dbMe = await prisma.user.findUnique({ where: { id: sessionUser.id } });
      const scopedBrandIds = isSalesLead
        ? (safeParseStringArray(dbMe?.leadAssignedBrandIds).length > 0
            ? safeParseStringArray(dbMe?.leadAssignedBrandIds)
            : safeParseStringArray(dbMe?.assignedBrandIds))
        : Array.from(
            new Set([
              ...(dbMe?.assignedBrandId ? [dbMe.assignedBrandId] : []),
              ...safeParseStringArray(dbMe?.assignedBrandIds),
            ])
          );

      if (!isOwner && !isSalesLead) {
        whereClause.isActive = true;
        whereClause.approvalStatus = "approved";
      }

      if (scopedBrandIds.length > 0) {
        whereClause.OR = [
          { id: sessionUser.id },
          { assignedBrandId: { in: scopedBrandIds } },
          ...scopedBrandIds.map((bId) => ({ assignedBrandIds: { contains: bId } })),
        ];
      } else if (!isSalesLead) {
        whereClause.id = sessionUser.id;
      }
    }

    const users = await prisma.user.findMany({
      where: whereClause,
      select: {
        id: true,
        tenantId: true,
        realFullName: true,
        username: true,
        loginEmail: isOwner || isSalesLead,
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
        maxConcurrentChats: true,
        monthlyDepositTarget: isOwner || isSalesLead,
        monthlyLeadTarget: isOwner || isSalesLead,
        createdAt: true,
        brandPersonas: {
          select: {
            id: true,
            userId: true,
            brandId: true,
            pseudonymName: true,
            pseudonymTitle: true,
            virtualPhoneDid: true,
            brandEmail: true,
            useCustomSmtp: true,
            smtpHost: isOwner,
            smtpPort: isOwner,
            smtpEncryption: isOwner,
            smtpUsername: isOwner,
            isDefault: true,
            brand: {
              select: {
                id: true,
                name: true,
                primaryColor: true,
                defaultDomain: true,
              },
            },
          },
        },
        _count: {
          select: {
            assignedLeads: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    const parsedUsers = users.map(u => ({
      ...u,
      assignedBrandIds: safeParseStringArray(u.assignedBrandIds),
      leadAssignedBrandIds: safeParseStringArray(u.leadAssignedBrandIds),
      activeLeadsCount: u._count.assignedLeads,
    }));

    return NextResponse.json(
      {
        success: true,
        count: parsedUsers.length,
        users: parsedUsers,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error) {
    return apiErrorResponse(error, "API employees/route.ts", "Failed to load staff");
  }
}
