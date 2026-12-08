import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get("status") || "all";

    // Build Prisma where clause
    const whereClause: any = {};

    if (statusFilter === "active") {
      whereClause.isActive = true;
      whereClause.approvalStatus = "approved";
    } else if (statusFilter === "deactivated") {
      whereClause.isActive = false;
      whereClause.approvalStatus = "approved";
    } else if (statusFilter === "pending") {
      whereClause.approvalStatus = "pending";
    }

    // Role-based visibility:
    // If sales_lead, only view reps operating in the brands this team lead is assigned to lead
    if (sessionUser.role === "sales_lead") {
      const dbLead = await prisma.user.findUnique({ where: { id: sessionUser.id } });
      const ledBrandIds: string[] = dbLead?.leadAssignedBrandIds
        ? JSON.parse(dbLead.leadAssignedBrandIds)
        : (dbLead?.assignedBrandIds ? JSON.parse(dbLead.assignedBrandIds) : []);

      // If lead manages specific brands, match users who have any overlapping brand or their primary brand
      if (ledBrandIds.length > 0) {
        whereClause.OR = [
          { id: sessionUser.id },
          { assignedBrandId: { in: ledBrandIds } },
          ...ledBrandIds.map(bId => ({ assignedBrandIds: { contains: bId } })),
        ];
      }
    }

    const users = await prisma.user.findMany({
      where: whereClause,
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
        maxConcurrentChats: true,
        monthlyDepositTarget: true,
        monthlyLeadTarget: true,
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
            smtpHost: true,
            smtpPort: true,
            smtpEncryption: true,
            smtpUsername: true,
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
      assignedBrandIds: u.assignedBrandIds ? JSON.parse(u.assignedBrandIds) : [],
      leadAssignedBrandIds: u.leadAssignedBrandIds ? JSON.parse(u.leadAssignedBrandIds) : [],
      activeLeadsCount: u._count.assignedLeads,
    }));

    return NextResponse.json({
      success: true,
      count: parsedUsers.length,
      users: parsedUsers,
    });
  } catch (error) {
    return apiErrorResponse(error, "API employees/route.ts", "Failed to load staff");
  }
}
