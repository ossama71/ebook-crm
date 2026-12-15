import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { verifySmtpCredentialsOnSave } from "@/lib/email";
import { getTenantById } from "@/lib/masterDb";

function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(20).toString("hex")}`;
}

function maskEmailSettings(s: any) {
  if (!s) return s;
  return {
    ...s,
    smtpPassword: s.smtpPassword ? "••••••••" : "",
    hasSmtpPassword: Boolean(s.smtpPassword),
    inboundWebhookSecret: s.inboundWebhookSecret || "",
    hasInboundWebhookSecret: Boolean(s.inboundWebhookSecret),
  };
}

function maskBrandEmailAccount(acc: any) {
  if (!acc) return acc;
  return {
    ...acc,
    smtpPassword: acc.smtpPassword ? "••••••••" : "",
    hasSmtpPassword: Boolean(acc.smtpPassword),
  };
}

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can view email infrastructure settings." },
        { status: 403 }
      );
    }

    let settings = await prisma.emailSettings.findUnique({
      where: { id: "global-email-settings" },
    });

    if (!settings) {
      settings = await prisma.emailSettings.create({
        data: {
          id: "global-email-settings",
          providerType: "google_workspace",
          smtpHost: "smtp.gmail.com",
          smtpPort: 587,
          smtpEncryption: "starttls",
          defaultFromName: "Acquisitions Desk",
          defaultFromEmail: "",
          defaultReplyToEmail: "",
          inboundWebhookSecret: generateWebhookSecret(),
        },
      });
    } else if (!settings.inboundWebhookSecret || settings.inboundWebhookSecret === "sec_inbound_omnicrm_2026") {
      settings = await prisma.emailSettings.update({
        where: { id: "global-email-settings" },
        data: { inboundWebhookSecret: generateWebhookSecret() },
      });
    }

    const brands = await prisma.brand.findMany({
      select: {
        id: true,
        name: true,
        primaryColor: true,
        defaultDomain: true,
        officialSupportEmail: true,
        officialPhoneDid: true,
        legalEntityName: true,
      },
      orderBy: { name: "asc" },
    });

    const existingAccounts = await prisma.brandEmailAccount.findMany();
    const accountMap: Record<string, any> = {};
    for (const acc of existingAccounts) {
      accountMap[acc.brandId] = maskBrandEmailAccount(acc);
    }

    // Ensure all brands have a BrandEmailAccount
    for (const b of brands) {
      if (!accountMap[b.id]) {
        const domain = b.defaultDomain || `${b.name.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`;
        const newAcc = await prisma.brandEmailAccount.create({
          data: {
            brandId: b.id,
            brandName: b.name,
            fromEmail: b.officialSupportEmail || `publishing@${domain}`,
            fromName: `${b.name} Acquisitions`,
            replyToEmail: b.officialSupportEmail || `ops@${domain}`,
            spfRecord: "v=spf1 include:_spf.google.com ~all",
            dkimRecord: "",
            isSpfVerified: false,
            isDkimVerified: false,
          },
        });
        accountMap[b.id] = maskBrandEmailAccount(newAcc);
      }
    }

    const [existingMailboxes, approvedStaff, tenantInfo] = await Promise.all([
      prisma.brandMailbox
        .findMany({
          orderBy: [{ brandName: "asc" }, { createdAt: "asc" }],
        })
        .catch(() => []),
      prisma.user
        .findMany({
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
        })
        .catch(() => []),
      sessionUser.tenantId ? getTenantById(sessionUser.tenantId).catch(() => null) : Promise.resolve(null),
    ]);

    return NextResponse.json({
      success: true,
      tenantSlug: tenantInfo?.slug || sessionUser.tenantId || "omni-tenant-01",
      settings: maskEmailSettings(settings),
      brands,
      brandAccounts: accountMap,
      mailboxes: existingMailboxes.map(maskBrandEmailAccount),
      staff: approvedStaff.map((s) => ({
        ...s,
        assignedBrandIds: (() => {
          try {
            const p = s.assignedBrandIds ? JSON.parse(s.assignedBrandIds) : [];
            return Array.isArray(p) ? p : [];
          } catch {
            return [];
          }
        })(),
      })),
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/email/route.ts", "Failed to load email settings");
  }
}

export async function PUT(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only agency owners can modify email infrastructure settings." },
        { status: 403 }
      );
    }

    const body = await request.json();

    // 1. BRAND-SPECIFIC EMAIL ACCOUNT UPDATE
    if (body.scope === "brand" || body.brandId) {
      const brandId = body.brandId;
      if (!brandId) {
        return NextResponse.json({ success: false, error: "brandId is required" }, { status: 400 });
      }

      const existingBrandAcc = await prisma.brandEmailAccount.findUnique({ where: { brandId } });
      const resolvedBrandPassword =
        body.smtpPassword === "••••••••" || body.smtpPassword === undefined
          ? existingBrandAcc?.smtpPassword || null
          : body.smtpPassword || null;

      let smtpVerified = false;
      let verificationLatencyMs: number | undefined;
      if (Boolean(body.useCustomSmtp) && !body.skipSmtpVerify) {
        const verification = await verifySmtpCredentialsOnSave({
          host: body.smtpHost,
          port: body.smtpPort ? Number(body.smtpPort) : 587,
          encryption: body.smtpEncryption || "starttls",
          username: body.smtpUsername || body.fromEmail,
          password: resolvedBrandPassword,
          fromEmail: body.fromEmail || body.smtpUsername || "",
          fromName: body.fromName || body.brandName || "Brand Relay",
          brandName: body.brandName || "Brand Relay",
          sendVerificationEmail: Boolean(body.sendVerificationEmail),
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
        smtpVerified = true;
        verificationLatencyMs = verification.latencyMs;
      }

      const cleanFromEmail = String(body.fromEmail || "").trim().toLowerCase();
      if (!cleanFromEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanFromEmail)) {
        return NextResponse.json(
          { success: false, error: "A valid Brand From Email address is required." },
          { status: 400 }
        );
      }
      const cleanReplyTo = String(body.replyToEmail || cleanFromEmail).trim().toLowerCase();
      const resolvedBrandPasswordFixed =
        !body.useCustomSmtp
          ? null
          : body.smtpPassword === "••••••••" || body.smtpPassword === undefined || body.smtpPassword === ""
          ? existingBrandAcc?.smtpPassword || null
          : body.smtpPassword;
      const updatedAccount = await prisma.brandEmailAccount.upsert({
        where: { brandId },
        update: {
          fromEmail: cleanFromEmail,
          fromName: String(body.fromName || "").trim(),
          replyToEmail: cleanReplyTo,
          useCustomSmtp: Boolean(body.useCustomSmtp),
          smtpHost: body.smtpHost ? String(body.smtpHost).trim() : null,
          smtpPort: body.smtpPort ? Number(body.smtpPort) : null,
          smtpEncryption: body.smtpEncryption || "starttls",
          smtpUsername: body.smtpUsername ? String(body.smtpUsername).trim() : null,
          smtpPassword: resolvedBrandPasswordFixed,
        },
        create: {
          brandId,
          brandName: body.brandName || "Brand",
          fromEmail: cleanFromEmail,
          fromName: String(body.fromName || "").trim(),
          replyToEmail: cleanReplyTo,
          useCustomSmtp: Boolean(body.useCustomSmtp),
          smtpHost: body.smtpHost ? String(body.smtpHost).trim() : null,
          smtpPort: body.smtpPort ? Number(body.smtpPort) : null,
          smtpEncryption: body.smtpEncryption || "starttls",
          smtpUsername: body.smtpUsername ? String(body.smtpUsername).trim() : null,
          smtpPassword:
            body.smtpPassword === "••••••••" || body.smtpPassword === "" ? null : body.smtpPassword || null,
        },
      });

      return NextResponse.json({
        success: true,
        scope: "brand",
        smtpVerified,
        verificationLatencyMs,
        brandAccount: maskBrandEmailAccount(updatedAccount),
        message: smtpVerified
          ? `Brand relay verified (${verificationLatencyMs ?? 0}ms) and saved.`
          : "Brand email account saved successfully",
      });
    }

    // 2. UNIVERSAL SMTP & DELIVERABILITY SETTINGS UPDATE
    const existingGlobal = await prisma.emailSettings.findUnique({
      where: { id: "global-email-settings" },
    });
    const resolvedGlobalPassword =
      body.smtpPassword === "••••••••" || body.smtpPassword === undefined || body.smtpPassword === ""
        ? existingGlobal?.smtpPassword || null
        : body.smtpPassword || null;
    const nextWebhookSecret = body.rotateWebhookSecret
      ? generateWebhookSecret()
      : existingGlobal?.inboundWebhookSecret &&
        existingGlobal.inboundWebhookSecret !== "sec_inbound_omnicrm_2026"
      ? existingGlobal.inboundWebhookSecret
      : generateWebhookSecret();

    const parsedMaxEmailsPerHour =
      body.maxEmailsPerHour !== undefined && body.maxEmailsPerHour !== "" && !Number.isNaN(Number(body.maxEmailsPerHour))
        ? Math.max(0, Math.floor(Number(body.maxEmailsPerHour)))
        : existingGlobal?.maxEmailsPerHour ?? 50;

    const updated = await prisma.emailSettings.upsert({
      where: { id: "global-email-settings" },
      update: {
        providerType: body.providerType ?? existingGlobal?.providerType,
        smtpHost: body.smtpHost ?? existingGlobal?.smtpHost,
        smtpPort: body.smtpPort ? Number(body.smtpPort) : existingGlobal?.smtpPort ?? 587,
        smtpEncryption: body.smtpEncryption ?? existingGlobal?.smtpEncryption,
        smtpUsername: body.smtpUsername ?? existingGlobal?.smtpUsername,
        smtpPassword: resolvedGlobalPassword,
        defaultFromName: body.defaultFromName ?? existingGlobal?.defaultFromName,
        defaultFromEmail: body.defaultFromEmail ?? existingGlobal?.defaultFromEmail,
        defaultReplyToEmail: body.defaultReplyToEmail ?? existingGlobal?.defaultReplyToEmail,
        enableOpenTracking: body.enableOpenTracking !== undefined ? Boolean(body.enableOpenTracking) : true,
        enableClickTracking: body.enableClickTracking !== undefined ? Boolean(body.enableClickTracking) : true,
        enableUnsubscribeFooter: body.enableUnsubscribeFooter !== undefined ? Boolean(body.enableUnsubscribeFooter) : true,
        maxEmailsPerHour: parsedMaxEmailsPerHour,
        signatureHtml: body.signatureHtml ?? existingGlobal?.signatureHtml,
        inboundWebhookSecret: nextWebhookSecret,
      },
      create: {
        id: "global-email-settings",
        providerType: body.providerType || "google_workspace",
        smtpHost: body.smtpHost || "smtp.gmail.com",
        smtpPort: body.smtpPort ? Number(body.smtpPort) : 587,
        smtpEncryption: body.smtpEncryption || "starttls",
        smtpUsername: body.smtpUsername || null,
        smtpPassword: body.smtpPassword === "••••••••" ? null : body.smtpPassword || null,
        defaultFromName: body.defaultFromName || "Acquisitions Desk",
        defaultFromEmail: body.defaultFromEmail || "",
        defaultReplyToEmail: body.defaultReplyToEmail || "",
        signatureHtml: body.signatureHtml || null,
        inboundWebhookSecret: nextWebhookSecret,
      },
    });

    return NextResponse.json({
      success: true,
      settings: maskEmailSettings(updated),
      message: body.rotateWebhookSecret
        ? "Inbound webhook secret rotated successfully."
        : "Email settings saved successfully",
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/email/route.ts", "Failed to update email settings");
  }
}
