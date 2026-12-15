import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, invalidateSessionUserCache } from "@/lib/auth";
import { safeParseStringArray } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";
import { verifySmtpCredentialsOnSave } from "@/lib/email";

function maskMailbox(mb: any) {
  if (!mb) return mb;
  return {
    ...mb,
    smtpPassword: mb.smtpPassword ? "••••••••" : "",
    hasSmtpPassword: Boolean(mb.smtpPassword),
  };
}

function userHasBrandAccess(
  user: { role: string; assignedBrandId?: string | null; assignedBrandIds?: string | null },
  brandId: string
): boolean {
  if (user.role === "owner") return true;
  if (user.assignedBrandId === brandId) return true;
  return safeParseStringArray(user.assignedBrandIds).includes(brandId);
}

async function clearPersonaEmailForUserBrand(
  tenantId: string,
  userId: string,
  brandId: string
) {
  await prisma.brandPersona
    .updateMany({
      where: { userId, brandId },
      data: {
        brandEmail: null,
        useCustomSmtp: false,
        smtpHost: null,
        smtpPort: null,
        smtpEncryption: "starttls",
        smtpUsername: null,
        smtpPassword: null,
      },
    })
    .catch(() => {});
  const remainingPersona = await prisma.brandPersona
    .findFirst({ where: { userId, brandEmail: { not: null } }, select: { brandEmail: true } })
    .catch(() => null);
  await prisma.user
    .update({
      where: { id: userId },
      data: { brandEmail: remainingPersona?.brandEmail || null },
    })
    .catch(() => {});
  invalidateSessionUserCache(tenantId, userId);
}

async function syncPersonaWithMailbox(
  tenantId: string,
  userId: string,
  mailbox: {
    id: string;
    brandId: string;
    email: string;
    fromName: string;
    useCustomSmtp: boolean;
    smtpHost: string | null;
    smtpPort: number | null;
    smtpEncryption: string | null;
    smtpUsername: string | null;
    smtpPassword: string | null;
  }
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      realFullName: true,
      westernPersonaName: true,
      westernPersonaTitle: true,
      virtualPhoneDid: true,
    },
  });
  if (!user) return;

  // Unassign any other mailbox for the same user + brand so one primary mailbox reflects cleanly
  await prisma.brandMailbox.updateMany({
    where: {
      brandId: mailbox.brandId,
      assignedUserId: userId,
      id: { not: mailbox.id },
    },
    data: { assignedUserId: null },
  });

  const fallbackPseudonym =
    (user.westernPersonaName && user.westernPersonaName !== "Pending Assignment"
      ? user.westernPersonaName
      : null) ||
    user.realFullName ||
    mailbox.fromName?.trim() ||
    "Representative";

  await prisma.brandPersona.upsert({
    where: {
      userId_brandId: {
        userId,
        brandId: mailbox.brandId,
      },
    },
    update: {
      brandEmail: mailbox.email,
      useCustomSmtp: mailbox.useCustomSmtp,
      smtpHost: mailbox.useCustomSmtp ? mailbox.smtpHost : null,
      smtpPort: mailbox.useCustomSmtp ? mailbox.smtpPort : null,
      smtpEncryption: mailbox.useCustomSmtp ? mailbox.smtpEncryption || "starttls" : "starttls",
      smtpUsername: mailbox.useCustomSmtp ? mailbox.smtpUsername : null,
      smtpPassword: mailbox.useCustomSmtp ? mailbox.smtpPassword : null,
    },
    create: {
      userId,
      brandId: mailbox.brandId,
      pseudonymName: fallbackPseudonym,
      pseudonymTitle: user.westernPersonaTitle || "Senior Acquisitions Specialist",
      virtualPhoneDid: user.virtualPhoneDid || null,
      brandEmail: mailbox.email,
      useCustomSmtp: mailbox.useCustomSmtp,
      smtpHost: mailbox.useCustomSmtp ? mailbox.smtpHost : null,
      smtpPort: mailbox.useCustomSmtp ? mailbox.smtpPort : null,
      smtpEncryption: mailbox.useCustomSmtp ? mailbox.smtpEncryption || "starttls" : "starttls",
      smtpUsername: mailbox.useCustomSmtp ? mailbox.smtpUsername : null,
      smtpPassword: mailbox.useCustomSmtp ? mailbox.smtpPassword : null,
    },
  });

  invalidateSessionUserCache(tenantId, userId);
}

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can manage brand mailboxes." },
        { status: 403 }
      );
    }

    const [mailboxes, staff] = await Promise.all([
      prisma.brandMailbox.findMany({
        orderBy: [{ brandName: "asc" }, { createdAt: "asc" }],
      }),
      prisma.user.findMany({
        where: { isActive: true, approvalStatus: "approved", role: { not: "marketer" } },
        select: {
          id: true,
          realFullName: true,
          role: true,
          assignedBrandId: true,
          assignedBrandIds: true,
          westernPersonaName: true,
        },
        orderBy: { realFullName: "asc" },
      }),
    ]);

    return NextResponse.json({
      success: true,
      mailboxes: mailboxes.map(maskMailbox),
      staff: staff.map((s) => ({
        ...s,
        assignedBrandIds: safeParseStringArray(s.assignedBrandIds),
      })),
    });
  } catch (error) {
    return apiErrorResponse(error, "GET /api/settings/email/mailboxes", "Failed to load brand mailboxes");
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can create or edit brand emails." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      id,
      brandId,
      email,
      fromName,
      replyToEmail,
      providerType = "custom_smtp",
      useCustomSmtp = false,
      smtpHost,
      smtpPort,
      smtpEncryption = "starttls",
      smtpUsername,
      smtpPassword,
      assignedUserId,
      skipSmtpVerify = false,
      sendVerificationEmail = false,
    } = body;

    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!brandId || !cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return NextResponse.json(
        { success: false, error: "Valid Brand ID and Email Address are required." },
        { status: 400 }
      );
    }

    const brand = await prisma.brand.findUnique({
      where: { id: String(brandId) },
      select: { id: true, name: true },
    });
    if (!brand) {
      return NextResponse.json({ success: false, error: "Brand not found." }, { status: 404 });
    }

    let nextAssignedUserId: string | null =
      typeof assignedUserId === "string" && assignedUserId.trim()
        ? assignedUserId.trim()
        : null;

    if (nextAssignedUserId) {
      const targetUser = await prisma.user.findUnique({
        where: { id: nextAssignedUserId },
        select: {
          id: true,
          role: true,
          isActive: true,
          approvalStatus: true,
          assignedBrandId: true,
          assignedBrandIds: true,
        },
      });
      if (!targetUser || !targetUser.isActive || targetUser.approvalStatus !== "approved") {
        return NextResponse.json(
          { success: false, error: "Selected representative is not an active approved user." },
          { status: 400 }
        );
      }
      if (targetUser.role === "marketer") {
        return NextResponse.json(
          { success: false, error: "Marketers cannot be assigned outbound brand email addresses." },
          { status: 400 }
        );
      }
      if (!userHasBrandAccess(targetUser, brand.id)) {
        return NextResponse.json(
          { success: false, error: "Selected representative is not assigned to this brand." },
          { status: 400 }
        );
      }
    }

    const existing = id
      ? await prisma.brandMailbox.findUnique({ where: { id: String(id) } })
      : await prisma.brandMailbox.findUnique({
          where: { brandId_email: { brandId: brand.id, email: cleanEmail } },
        });

    const isCustom = Boolean(useCustomSmtp);
    const resolvedPassword = !isCustom
      ? null
      : smtpPassword === "••••••••" || smtpPassword === undefined || smtpPassword === ""
      ? existing?.smtpPassword || null
      : String(smtpPassword || "").trim() || null;

    const cleanFromName =
      String(fromName || "").trim() || `${brand.name} Representative`;
    const cleanReplyTo = String(replyToEmail || "").trim().toLowerCase() || cleanEmail;
    const cleanHost = isCustom ? String(smtpHost || "").trim() || null : null;
    const cleanPort = isCustom && smtpPort ? Number(smtpPort) : null;
    const cleanEncryption = isCustom ? String(smtpEncryption || "starttls") : "starttls";
    const cleanUsername = isCustom ? String(smtpUsername || "").trim() || cleanEmail : null;

    let smtpVerified = false;
    let verificationLatencyMs: number | undefined;
    if (isCustom && !skipSmtpVerify) {
      const verification = await verifySmtpCredentialsOnSave({
        host: cleanHost,
        port: cleanPort || 587,
        encryption: cleanEncryption,
        username: cleanUsername,
        password: resolvedPassword,
        fromEmail: cleanEmail,
        fromName: cleanFromName,
        brandName: brand.name,
        sendVerificationEmail: Boolean(sendVerificationEmail),
      });
      if (!verification.success) {
        return NextResponse.json(
          {
            success: false,
            smtpVerificationFailed: true,
            error: verification.error || "SMTP connection check failed.",
            latencyMs: verification.latencyMs,
          },
          { status: 400 }
        );
      }
      smtpVerified = true;
      verificationLatencyMs = verification.latencyMs;
    }

    const previousAssignedUserId = existing?.assignedUserId || null;

    const saved = existing
      ? await prisma.brandMailbox.update({
          where: { id: existing.id },
          data: {
            email: cleanEmail,
            fromName: cleanFromName,
            replyToEmail: cleanReplyTo,
            providerType: String(providerType || "custom_smtp"),
            useCustomSmtp: isCustom,
            smtpHost: cleanHost,
            smtpPort: cleanPort,
            smtpEncryption: cleanEncryption,
            smtpUsername: cleanUsername,
            smtpPassword: resolvedPassword,
            assignedUserId: nextAssignedUserId,
          },
        })
      : await prisma.brandMailbox.create({
          data: {
            brandId: brand.id,
            brandName: brand.name,
            email: cleanEmail,
            fromName: cleanFromName,
            replyToEmail: cleanReplyTo,
            providerType: String(providerType || "custom_smtp"),
            useCustomSmtp: isCustom,
            smtpHost: cleanHost,
            smtpPort: cleanPort,
            smtpEncryption: cleanEncryption,
            smtpUsername: cleanUsername,
            smtpPassword: resolvedPassword,
            assignedUserId: nextAssignedUserId,
          },
        });

    const tenantId = sessionUser.tenantId || "omni-tenant-01";
    if (previousAssignedUserId && previousAssignedUserId !== nextAssignedUserId) {
      await clearPersonaEmailForUserBrand(tenantId, previousAssignedUserId, brand.id);
    }
    if (nextAssignedUserId) {
      await syncPersonaWithMailbox(tenantId, nextAssignedUserId, saved);
    }

    const verifiedSuffix = smtpVerified
      ? ` (SMTP verified${verificationLatencyMs !== undefined ? ` in ${verificationLatencyMs}ms` : ""})`
      : "";

    return NextResponse.json({
      success: true,
      smtpVerified,
      verificationLatencyMs,
      mailbox: maskMailbox(saved),
      message: nextAssignedUserId
        ? `Saved ${cleanEmail} and assigned to representative${verifiedSuffix}.`
        : `Saved ${cleanEmail} under ${brand.name}${verifiedSuffix}.`,
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return NextResponse.json(
        { success: false, error: "This email address already exists under this brand." },
        { status: 409 }
      );
    }
    return apiErrorResponse(error, "POST /api/settings/email/mailboxes", "Failed to save brand email");
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can assign or unassign brand emails." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { mailboxId, assignedUserId } = body;
    if (!mailboxId) {
      return NextResponse.json({ success: false, error: "mailboxId is required" }, { status: 400 });
    }

    const existing = await prisma.brandMailbox.findUnique({
      where: { id: String(mailboxId) },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Brand email not found" }, { status: 404 });
    }

    const nextUserId =
      typeof assignedUserId === "string" && assignedUserId.trim()
        ? assignedUserId.trim()
        : null;

    if (nextUserId) {
      const targetUser = await prisma.user.findUnique({
        where: { id: nextUserId },
        select: {
          id: true,
          role: true,
          isActive: true,
          approvalStatus: true,
          assignedBrandId: true,
          assignedBrandIds: true,
        },
      });
      if (!targetUser || !targetUser.isActive || targetUser.approvalStatus !== "approved") {
        return NextResponse.json(
          { success: false, error: "Selected representative is not active." },
          { status: 400 }
        );
      }
      if (targetUser.role === "marketer") {
        return NextResponse.json(
          { success: false, error: "Marketers cannot be assigned outbound brand email addresses." },
          { status: 400 }
        );
      }
      if (!userHasBrandAccess(targetUser, existing.brandId)) {
        return NextResponse.json(
          { success: false, error: "Representative is not assigned to this brand." },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.brandMailbox.update({
      where: { id: existing.id },
      data: { assignedUserId: nextUserId },
    });

    const tenantId = sessionUser.tenantId || "omni-tenant-01";
    if (existing.assignedUserId && existing.assignedUserId !== nextUserId) {
      await clearPersonaEmailForUserBrand(tenantId, existing.assignedUserId, existing.brandId);
    }
    if (nextUserId) {
      await syncPersonaWithMailbox(tenantId, nextUserId, updated);
    }

    return NextResponse.json({
      success: true,
      mailbox: maskMailbox(updated),
      message: nextUserId
        ? `Assigned ${updated.email} to representative.`
        : `Unassigned ${updated.email}.`,
    });
  } catch (error) {
    return apiErrorResponse(error, "PATCH /api/settings/email/mailboxes", "Failed to update mailbox assignment");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can delete brand emails." },
        { status: 403 }
      );
    }

    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Mailbox ID is required" }, { status: 400 });
    }

    const existing = await prisma.brandMailbox.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Brand email not found" }, { status: 404 });
    }

    await prisma.brandMailbox.delete({ where: { id: existing.id } });

    const tenantId = sessionUser.tenantId || "omni-tenant-01";
    if (existing.assignedUserId) {
      await clearPersonaEmailForUserBrand(tenantId, existing.assignedUserId, existing.brandId);
    }

    // Also clear any persona using that same email on this brand
    const matchingPersonas = await prisma.brandPersona.findMany({
      where: { brandId: existing.brandId, brandEmail: existing.email },
      select: { userId: true },
    });
    for (const p of matchingPersonas) {
      await clearPersonaEmailForUserBrand(tenantId, p.userId, existing.brandId);
    }

    return NextResponse.json({ success: true, message: `Deleted ${existing.email}.` });
  } catch (error) {
    return apiErrorResponse(error, "DELETE /api/settings/email/mailboxes", "Failed to delete brand email");
  }
}
