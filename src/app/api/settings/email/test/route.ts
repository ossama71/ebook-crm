import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { testSmtpConfiguration } from "@/lib/email";
import { verifyImapConfiguration } from "@/lib/imapSync";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { sanitizeErrorText } from "@/lib/errorMessages";

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can test SMTP configuration." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const {
      host,
      port,
      encryption,
      username,
      password,
      fromEmail,
      fromName,
      testRecipient,
      brandName,
      mailboxId,
      brandId,
    } = body;

    if (!host) {
      return NextResponse.json({ success: false, error: "SMTP Host is required" }, { status: 400 });
    }

    const cleanHost = String(host).trim().toLowerCase();
    const isPrivateOrLocal =
      cleanHost === "localhost" ||
      cleanHost === "127.0.0.1" ||
      cleanHost === "::1" ||
      cleanHost === "0.0.0.0" ||
      cleanHost.startsWith("169.254.") ||
      cleanHost.startsWith("10.") ||
      cleanHost.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(cleanHost);
    if (isPrivateOrLocal && process.env.ALLOW_PRIVATE_SMTP !== "true") {
      return NextResponse.json(
        { success: false, error: "Private or loopback SMTP hosts are not permitted." },
        { status: 400 }
      );
    }

    let resolvedPassword = typeof password === "string" ? password : "";
    if (!resolvedPassword || /^•+$/.test(resolvedPassword)) {
      if (mailboxId) {
        const mb = await prisma.brandMailbox
          .findUnique({ where: { id: String(mailboxId) }, select: { smtpPassword: true } })
          .catch(() => null);
        resolvedPassword = mb?.smtpPassword || "";
      } else if (brandId) {
        const ba = await prisma.brandEmailAccount
          .findUnique({ where: { brandId: String(brandId) }, select: { smtpPassword: true } })
          .catch(() => null);
        resolvedPassword = ba?.smtpPassword || "";
      } else {
        const gs = await prisma.emailSettings
          .findUnique({ where: { id: "global-email-settings" }, select: { smtpPassword: true } })
          .catch(() => null);
        resolvedPassword = gs?.smtpPassword || "";
      }
    }

    const result = await testSmtpConfiguration({
      host,
      port: Number(port) || 587,
      encryption: encryption || "starttls",
      username: username || undefined,
      password: resolvedPassword || undefined,
      fromEmail: fromEmail || username || "noreply@publishflow.local",
      fromName: fromName || "Acquisitions Desk",
      testRecipient: testRecipient || undefined,
      brandName: brandName || "Publishing Desk",
    });

    const imapResult = await verifyImapConfiguration({
      smtpHost: host,
      username: username || fromEmail || undefined,
      password: resolvedPassword || undefined,
    });
    const combinedDiagnostics = [
      ...result.diagnostics,
      imapResult.skippedReason
        ? {
            step: "Inbound IMAP Sync",
            status: "info" as const,
            message: imapResult.skippedReason,
            timestamp: new Date().toLocaleTimeString(),
          }
        : imapResult.success
        ? {
            step: "Inbound IMAP Sync",
            status: "success" as const,
            message: `Connected to ${imapResult.host}:${imapResult.port} (${imapResult.messageCount ?? 0} messages in INBOX). 2-way inbox sync is active.`,
            timestamp: new Date().toLocaleTimeString(),
          }
        : {
            step: "Inbound IMAP Sync",
            status: "warning" as const,
            message: `IMAP check warning: ${sanitizeErrorText(
              imapResult.error || "Unable to connect to IMAP.",
              "IMAP check could not connect (outbound SMTP may still work)."
            )}`,
            timestamp: new Date().toLocaleTimeString(),
          },
    ];

    return NextResponse.json({
      success: result.success,
      diagnostics: combinedDiagnostics,
      imapVerified: imapResult.success && !imapResult.skippedReason,
      error: result.error ? sanitizeErrorText(result.error, "SMTP connection test failed. Please check host, port, and credentials.") : undefined,
      latencyMs: result.latencyMs,
      messageId: result.messageId,
    });
  } catch (error: any) {
    return apiErrorResponse(error, "POST /api/settings/email/test", "Failed to execute SMTP connection test.");
  }
}
