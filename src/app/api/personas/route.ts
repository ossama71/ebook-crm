import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, invalidateSessionUserCache } from "@/lib/auth";
import { safeParseStringArray } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";
import { verifySmtpCredentialsOnSave } from "@/lib/email";

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const requestedUserId = req.nextUrl.searchParams.get("userId");
    const targetUserId =
      requestedUserId && requestedUserId !== sessionUser.id
        ? sessionUser.role === "owner"
          ? requestedUserId
          : null
        : sessionUser.id;

    if (!targetUserId) {
      return NextResponse.json(
        { success: false, error: "Only owners can view other team members' brand personas." },
        { status: 403 }
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        brandPersonas: {
          include: {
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
      },
    });

    if (!dbUser) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    let allowedBrands: Array<{ id: string; name: string; primaryColor: string | null; defaultDomain: string | null }> = [];
    if (dbUser.role === "owner") {
      allowedBrands = await prisma.brand.findMany({
        select: { id: true, name: true, primaryColor: true, defaultDomain: true },
        orderBy: { name: "asc" },
      });
    } else {
      const assignedIds = safeParseStringArray(dbUser.assignedBrandIds);
      if (dbUser.assignedBrandId && !assignedIds.includes(dbUser.assignedBrandId)) {
        assignedIds.push(dbUser.assignedBrandId);
      }
      if (assignedIds.length > 0) {
        allowedBrands = await prisma.brand.findMany({
          where: { id: { in: assignedIds } },
          select: { id: true, name: true, primaryColor: true, defaultDomain: true },
          orderBy: { name: "asc" },
        });
      }
    }

    const brandMailboxes =
      sessionUser.role === "owner" && allowedBrands.length > 0
        ? await prisma.brandMailbox
            .findMany({
              where: { brandId: { in: allowedBrands.map((b) => b.id) } },
              orderBy: [{ brandName: "asc" }, { createdAt: "asc" }],
            })
            .catch(() => [])
        : [];

    return NextResponse.json({
      success: true,
      allowedBrands,
      brandMailboxes: brandMailboxes.map((mb) => ({
        ...mb,
        smtpPassword: mb.smtpPassword ? "••••••••" : null,
        hasSmtpPassword: Boolean(mb.smtpPassword),
      })),
      personas: dbUser.brandPersonas.map((p) => ({
        ...p,
        smtpPassword: p.smtpPassword ? "••••••••" : null,
        hasSmtpPassword: Boolean(p.smtpPassword),
      })),
    });
  } catch (error) {
    return apiErrorResponse(error, "API personas/route.ts", "Failed to load personas");
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const {
      targetUserId,
      brandId,
      pseudonymName,
      pseudonymTitle,
      virtualPhoneDid,
      brandEmail,
      mailboxId,
      removeBrandEmail,
      useCustomSmtp,
      smtpHost,
      smtpPort,
      smtpEncryption,
      smtpUsername,
      smtpPassword,
      isDefault,
      skipSmtpVerify = false,
      sendVerificationEmail = false,
    } = body;

    const effectiveUserId =
      targetUserId && targetUserId !== sessionUser.id ? targetUserId : sessionUser.id;
    const isOwnerActor = sessionUser.role === "owner";

    if (effectiveUserId !== sessionUser.id && !isOwnerActor) {
      return NextResponse.json(
        { success: false, error: "Only agency owners can assign personas/emails for other reps." },
        { status: 403 }
      );
    }

    if (!brandId || (!removeBrandEmail && (!pseudonymName?.trim() || !pseudonymTitle?.trim()))) {
      return NextResponse.json(
        { success: false, error: "Brand, pseudonym name, and corporate title are required." },
        { status: 400 }
      );
    }

    const dbUser = await prisma.user.findUnique({ where: { id: effectiveUserId } });
    if (!dbUser) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    const targetBrand = await prisma.brand.findUnique({
      where: { id: String(brandId) },
      select: { id: true, name: true },
    });
    if (!targetBrand) {
      return NextResponse.json({ success: false, error: "Brand not found" }, { status: 404 });
    }

    if (dbUser.role !== "owner") {
      const assignedIds = safeParseStringArray(dbUser.assignedBrandIds);
      if (dbUser.assignedBrandId && !assignedIds.includes(dbUser.assignedBrandId)) {
        assignedIds.push(dbUser.assignedBrandId);
      }
      if (!assignedIds.includes(brandId)) {
        return NextResponse.json(
          { success: false, error: "Rep is not assigned to this brand." },
          { status: 403 }
        );
      }
    }

    const existingPersona = await prisma.brandPersona.findUnique({
      where: { userId_brandId: { userId: dbUser.id, brandId } },
    });

    const tenantId = sessionUser.tenantId || "omni-tenant-01";

    // Only Company Owners may assign, change, or remove Brand Emails & SMTP credentials
    const nextIsDefault =
      typeof isDefault === "boolean" ? isDefault : existingPersona?.isDefault ?? false;

    if (!isOwnerActor) {
      const safePseudonym = pseudonymName.trim();
      const safeTitle = pseudonymTitle.trim();
      if (nextIsDefault) {
        await prisma.brandPersona
          .updateMany({
            where: { userId: dbUser.id, brandId: { not: brandId } },
            data: { isDefault: false },
          })
          .catch(() => {});
      }
      const persona = await prisma.brandPersona.upsert({
        where: { userId_brandId: { userId: dbUser.id, brandId } },
        update: {
          pseudonymName: safePseudonym,
          pseudonymTitle: safeTitle,
          virtualPhoneDid: virtualPhoneDid?.trim() || null,
          isDefault: nextIsDefault,
        },
        create: {
          userId: dbUser.id,
          brandId,
          pseudonymName: safePseudonym,
          pseudonymTitle: safeTitle,
          virtualPhoneDid: virtualPhoneDid?.trim() || null,
          brandEmail: existingPersona?.brandEmail || null,
          isDefault: nextIsDefault,
        },
        include: {
          brand: { select: { id: true, name: true, primaryColor: true, defaultDomain: true } },
        },
      });
      invalidateSessionUserCache(tenantId, dbUser.id);
      return NextResponse.json({
        success: true,
        persona: {
          ...persona,
          smtpPassword: persona.smtpPassword ? "••••••••" : null,
          hasSmtpPassword: Boolean(persona.smtpPassword),
        },
      });
    }

    // Owner Action: Remove/Unassign brand email from this rep
    if (removeBrandEmail) {
      await prisma.brandMailbox
        .updateMany({
          where: { brandId, assignedUserId: dbUser.id },
          data: { assignedUserId: null },
        })
        .catch(() => {});

      const cleared = existingPersona
        ? await prisma.brandPersona.update({
            where: { id: existingPersona.id },
            data: {
              brandEmail: null,
              useCustomSmtp: false,
              smtpHost: null,
              smtpPort: null,
              smtpEncryption: "starttls",
              smtpUsername: null,
              smtpPassword: null,
            },
            include: {
              brand: { select: { id: true, name: true, primaryColor: true, defaultDomain: true } },
            },
          })
        : null;

      invalidateSessionUserCache(tenantId, dbUser.id);
      return NextResponse.json({
        success: true,
        removedEmail: true,
        persona: cleared
          ? { ...cleared, smtpPassword: null, hasSmtpPassword: false }
          : null,
      });
    }

    // Owner Action: Resolve email & SMTP from selected BrandMailbox OR inline fields (auto-saved to BrandMailbox pool)
    let resolvedEmail: string | null = brandEmail?.trim().toLowerCase() || null;
    let resolvedSmtp = {
      useCustomSmtp: typeof useCustomSmtp === "boolean" ? useCustomSmtp : existingPersona?.useCustomSmtp || false,
      smtpHost: existingPersona?.smtpHost || null,
      smtpPort: existingPersona?.smtpPort || null,
      smtpEncryption: existingPersona?.smtpEncryption || "starttls",
      smtpUsername: existingPersona?.smtpUsername || null,
      smtpPassword: existingPersona?.smtpPassword || null,
    };

    if (mailboxId) {
      const selectedMailbox = await prisma.brandMailbox.findUnique({
        where: { id: String(mailboxId) },
      });
      if (!selectedMailbox || selectedMailbox.brandId !== brandId) {
        return NextResponse.json(
          { success: false, error: "Selected brand email does not belong to this brand." },
          { status: 400 }
        );
      }
      const previousOwnerId = selectedMailbox.assignedUserId;
      await prisma.brandMailbox.updateMany({
        where: { brandId, assignedUserId: dbUser.id, id: { not: selectedMailbox.id } },
        data: { assignedUserId: null },
      });
      await prisma.brandMailbox.update({
        where: { id: selectedMailbox.id },
        data: { assignedUserId: dbUser.id },
      });
      if (previousOwnerId && previousOwnerId !== dbUser.id) {
        await prisma.brandPersona
          .updateMany({
            where: { userId: previousOwnerId, brandId },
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
        invalidateSessionUserCache(tenantId, previousOwnerId);
      }
      resolvedEmail = selectedMailbox.email;
      const hasInlineSmtpOverrides = typeof useCustomSmtp === "boolean";
      if (hasInlineSmtpOverrides) {
        const nextCustom = Boolean(useCustomSmtp);
        const nextHost = nextCustom ? smtpHost?.trim() || selectedMailbox.smtpHost || null : null;
        const nextPort = nextCustom ? (smtpPort ? Number(smtpPort) : selectedMailbox.smtpPort || 587) : null;
        const nextEnc = nextCustom ? smtpEncryption || selectedMailbox.smtpEncryption || "starttls" : "starttls";
        const nextUser = nextCustom ? smtpUsername?.trim() || selectedMailbox.smtpUsername || resolvedEmail : null;
        const nextPass = !nextCustom
          ? null
          : smtpPassword && !/^•+$/.test(String(smtpPassword))
          ? String(smtpPassword).trim()
          : selectedMailbox.smtpPassword || null;

        await prisma.brandMailbox.update({
          where: { id: selectedMailbox.id },
          data: {
            useCustomSmtp: nextCustom,
            smtpHost: nextHost,
            smtpPort: nextPort,
            smtpEncryption: nextEnc,
            smtpUsername: nextUser,
            smtpPassword: nextPass,
          },
        });
        resolvedSmtp = {
          useCustomSmtp: nextCustom,
          smtpHost: nextHost,
          smtpPort: nextPort,
          smtpEncryption: nextEnc,
          smtpUsername: nextUser,
          smtpPassword: nextPass,
        };
      } else {
        resolvedSmtp = {
          useCustomSmtp: selectedMailbox.useCustomSmtp,
          smtpHost: selectedMailbox.useCustomSmtp ? selectedMailbox.smtpHost : null,
          smtpPort: selectedMailbox.useCustomSmtp ? selectedMailbox.smtpPort : null,
          smtpEncryption: selectedMailbox.useCustomSmtp ? selectedMailbox.smtpEncryption || "starttls" : "starttls",
          smtpUsername: selectedMailbox.useCustomSmtp ? selectedMailbox.smtpUsername : null,
          smtpPassword: selectedMailbox.useCustomSmtp ? selectedMailbox.smtpPassword : null,
        };
      }
    } else if (resolvedEmail) {
      if (typeof useCustomSmtp === "boolean") {
        resolvedSmtp.useCustomSmtp = useCustomSmtp;
        resolvedSmtp.smtpHost = useCustomSmtp ? smtpHost?.trim() || null : null;
        resolvedSmtp.smtpPort = useCustomSmtp && smtpPort ? Number(smtpPort) : null;
        resolvedSmtp.smtpEncryption = useCustomSmtp ? smtpEncryption || "starttls" : "starttls";
        resolvedSmtp.smtpUsername = useCustomSmtp ? smtpUsername?.trim() || resolvedEmail : null;
        if (useCustomSmtp && smtpPassword && !/^•+$/.test(String(smtpPassword))) {
          resolvedSmtp.smtpPassword = String(smtpPassword).trim();
        } else if (!useCustomSmtp) {
          resolvedSmtp.smtpPassword = null;
        }
      }

      if (resolvedSmtp.useCustomSmtp && !skipSmtpVerify) {
        const verification = await verifySmtpCredentialsOnSave({
          host: resolvedSmtp.smtpHost,
          port: resolvedSmtp.smtpPort || 587,
          encryption: resolvedSmtp.smtpEncryption,
          username: resolvedSmtp.smtpUsername || resolvedEmail,
          password: resolvedSmtp.smtpPassword,
          fromEmail: resolvedEmail,
          fromName: pseudonymName.trim(),
          brandName: targetBrand.name,
          sendVerificationEmail: Boolean(sendVerificationEmail),
        });
        if (!verification.success) {
          return NextResponse.json(
            {
              success: false,
              smtpVerificationFailed: true,
              error: verification.error || "SMTP verification failed.",
              latencyMs: verification.latencyMs,
            },
            { status: 400 }
          );
        }
      }

      const existingMailboxForEmail = await prisma.brandMailbox
        .findUnique({
          where: { brandId_email: { brandId, email: resolvedEmail } },
          select: { assignedUserId: true },
        })
        .catch(() => null);
      const previousOwnerId = existingMailboxForEmail?.assignedUserId;

      const mb = await prisma.brandMailbox.upsert({
        where: { brandId_email: { brandId, email: resolvedEmail } },
        update: {
          fromName: pseudonymName.trim(),
          assignedUserId: dbUser.id,
          useCustomSmtp: resolvedSmtp.useCustomSmtp,
          smtpHost: resolvedSmtp.smtpHost,
          smtpPort: resolvedSmtp.smtpPort,
          smtpEncryption: resolvedSmtp.smtpEncryption,
          smtpUsername: resolvedSmtp.smtpUsername,
          ...(resolvedSmtp.smtpPassword ? { smtpPassword: resolvedSmtp.smtpPassword } : {}),
        },
        create: {
          brandId,
          brandName: targetBrand.name,
          email: resolvedEmail,
          fromName: pseudonymName.trim(),
          replyToEmail: resolvedEmail,
          assignedUserId: dbUser.id,
          useCustomSmtp: resolvedSmtp.useCustomSmtp,
          smtpHost: resolvedSmtp.smtpHost,
          smtpPort: resolvedSmtp.smtpPort,
          smtpEncryption: resolvedSmtp.smtpEncryption,
          smtpUsername: resolvedSmtp.smtpUsername,
          smtpPassword: resolvedSmtp.smtpPassword,
        },
      });
      await prisma.brandMailbox.updateMany({
        where: { brandId, assignedUserId: dbUser.id, id: { not: mb.id } },
        data: { assignedUserId: null },
      });
      if (previousOwnerId && previousOwnerId !== dbUser.id) {
        await prisma.brandPersona
          .updateMany({
            where: { userId: previousOwnerId, brandId },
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
        invalidateSessionUserCache(tenantId, previousOwnerId);
      }
    } else {
      await prisma.brandMailbox
        .updateMany({
          where: { brandId, assignedUserId: dbUser.id },
          data: { assignedUserId: null },
        })
        .catch(() => {});
      resolvedSmtp.useCustomSmtp = false;
      resolvedSmtp.smtpHost = null;
      resolvedSmtp.smtpPort = null;
      resolvedSmtp.smtpUsername = null;
      resolvedSmtp.smtpPassword = null;
    }

    if (nextIsDefault) {
      await prisma.brandPersona
        .updateMany({
          where: { userId: dbUser.id, brandId: { not: brandId } },
          data: { isDefault: false },
        })
        .catch(() => {});
    }

    const persona = await prisma.brandPersona.upsert({
      where: {
        userId_brandId: {
          userId: dbUser.id,
          brandId,
        },
      },
      update: {
        pseudonymName: pseudonymName.trim(),
        pseudonymTitle: pseudonymTitle.trim(),
        virtualPhoneDid: virtualPhoneDid?.trim() || null,
        brandEmail: resolvedEmail,
        isDefault: nextIsDefault,
        useCustomSmtp: resolvedSmtp.useCustomSmtp,
        smtpHost: resolvedSmtp.smtpHost,
        smtpPort: resolvedSmtp.smtpPort,
        smtpEncryption: resolvedSmtp.smtpEncryption,
        smtpUsername: resolvedSmtp.smtpUsername,
        smtpPassword: resolvedSmtp.smtpPassword,
      },
      create: {
        userId: dbUser.id,
        brandId,
        pseudonymName: pseudonymName.trim(),
        pseudonymTitle: pseudonymTitle.trim(),
        virtualPhoneDid: virtualPhoneDid?.trim() || null,
        brandEmail: resolvedEmail,
        isDefault: nextIsDefault,
        useCustomSmtp: resolvedSmtp.useCustomSmtp,
        smtpHost: resolvedSmtp.smtpHost,
        smtpPort: resolvedSmtp.smtpPort,
        smtpEncryption: resolvedSmtp.smtpEncryption,
        smtpUsername: resolvedSmtp.smtpUsername,
        smtpPassword: resolvedSmtp.smtpPassword,
      },
      include: {
        brand: {
          select: { id: true, name: true, primaryColor: true, defaultDomain: true },
        },
      },
    });

    invalidateSessionUserCache(tenantId, dbUser.id);

    return NextResponse.json({
      success: true,
      persona: {
        ...persona,
        smtpPassword: persona.smtpPassword ? "••••••••" : null,
        hasSmtpPassword: Boolean(persona.smtpPassword),
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API personas/route.ts", "Failed to save persona");
  }
}
