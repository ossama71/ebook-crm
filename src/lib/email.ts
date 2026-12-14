import nodemailer from "nodemailer";
import { prisma } from "@/lib/prisma";
import { getCurrentTenantId } from "@/lib/tenantContext";

export interface SmtpDiagnosticStep {
  step: string;
  status: "success" | "warning" | "error" | "info";
  message: string;
  timestamp: string;
}

export interface SmtpTestResult {
  success: boolean;
  diagnostics: SmtpDiagnosticStep[];
  error?: string;
  latencyMs?: number;
  messageId?: string;
}

export interface SendEmailOptions {
  to: string;
  cc?: string;
  bcc?: string;
  recipientName?: string;
  subject: string;
  html: string;
  text?: string;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  brandId?: string;
  brandName?: string;
  senderUserId?: string;
  inReplyTo?: string;
  trackingMessageId?: string;
  appBaseUrl?: string;
  attachments?: Array<{
    filename: string;
    content?: string | Buffer;
    path?: string;
    contentType?: string;
  }>;
}

export async function getActiveEmailSettings(brandId?: string, senderUserId?: string) {
  let settings = await prisma.emailSettings.findUnique({
    where: { id: "global-email-settings" },
  });

  if (!settings) {
    settings = await prisma.emailSettings.create({
      data: {
        id: "global-email-settings",
        defaultFromName: "Acquisitions Desk",
        defaultFromEmail: "",
        defaultReplyToEmail: "",
      },
    });
  }

  let brandAccount = null;
  if (brandId) {
    brandAccount = await prisma.brandEmailAccount.findUnique({
      where: { brandId },
    });
  }

  let personaAccount: any = null;
  if (senderUserId && brandId) {
    personaAccount = await prisma.brandPersona.findUnique({
      where: { userId_brandId: { userId: senderUserId, brandId } },
    });
    const assignedMailbox = await prisma.brandMailbox
      .findFirst({
        where: { brandId, assignedUserId: senderUserId, isActive: true },
      })
      .catch(() => null);
    if (assignedMailbox) {
      personaAccount = {
        ...(personaAccount || {}),
        brandEmail: assignedMailbox.email || personaAccount?.brandEmail,
        replyToEmail: assignedMailbox.replyToEmail || personaAccount?.replyToEmail || assignedMailbox.email,
        pseudonymName: personaAccount?.pseudonymName || assignedMailbox.fromName,
        ...(assignedMailbox.useCustomSmtp
          ? {
              useCustomSmtp: true,
              smtpHost: assignedMailbox.smtpHost,
              smtpPort: assignedMailbox.smtpPort,
              smtpEncryption: assignedMailbox.smtpEncryption,
              smtpUsername: assignedMailbox.smtpUsername,
              smtpPassword: assignedMailbox.smtpPassword,
            }
          : {
              // Explicitly clear stale BrandPersona SMTP when mailbox inherits Brand Relay / Global SMTP
              useCustomSmtp: false,
              smtpHost: null,
              smtpPort: null,
              smtpEncryption: "starttls",
              smtpUsername: null,
              smtpPassword: null,
            }),
      };
    }
  }

  return { settings, brandAccount, personaAccount };
}

export function createSmtpTransporter(config: {
  host: string;
  port: number;
  encryption: string;
  username?: string;
  password?: string;
}) {
  const isSecure = config.encryption === "ssl" || config.port === 465;

  return nodemailer.createTransport({
    host: config.host || "smtp.gmail.com",
    port: config.port || 587,
    secure: isSecure,
    auth:
      config.username && config.password
        ? {
            user: config.username,
            pass: config.password,
          }
        : undefined,
    tls: {
      rejectUnauthorized: false,
    },
    connectionTimeout: 10000,
    greetingTimeout: 8000,
  });
}

export async function testSmtpConfiguration(params: {
  host: string;
  port: number;
  encryption: string;
  username?: string;
  password?: string;
  fromEmail: string;
  fromName?: string;
  testRecipient?: string;
  brandName?: string;
}): Promise<SmtpTestResult> {
  const startTime = Date.now();
  const diagnostics: SmtpDiagnosticStep[] = [];

  const addLog = (
    step: string,
    status: "success" | "warning" | "error" | "info",
    message: string
  ) => {
    diagnostics.push({
      step,
      status,
      message,
      timestamp: new Date().toLocaleTimeString(),
    });
  };

  addLog(
    "Initialization",
    "info",
    `Configuring SMTP transport target: ${params.host}:${params.port} (Encryption: ${params.encryption.toUpperCase()})`
  );

  if (!params.host) {
    addLog("Host Validation", "error", "SMTP Hostname is missing. Please provide a valid mail server.");
    return { success: false, diagnostics, error: "Missing SMTP Hostname" };
  }

  const transporter = createSmtpTransporter({
    host: params.host,
    port: params.port,
    encryption: params.encryption,
    username: params.username,
    password: params.password,
  });

  try {
    addLog("Socket & TLS Handshake", "info", `Attempting TCP socket handshake to ${params.host}:${params.port}...`);
    await transporter.verify();
    addLog(
      "Socket & TLS Handshake",
      "success",
      `TCP Handshake & SMTP Greeting OK. Server acknowledged connection in ${Date.now() - startTime}ms.`
    );
  } catch (err: any) {
    const errorMsg = err?.message || "Failed to establish SMTP connection";
    addLog("Socket & TLS Handshake", "error", `Connection Failed: ${errorMsg}`);
    return {
      success: false,
      diagnostics,
      error: errorMsg,
      latencyMs: Date.now() - startTime,
    };
  }

  if (params.username && params.password) {
    addLog(
      "Authentication",
      "success",
      `Authenticated successfully as '${params.username}' via SASL PLAIN / LOGIN.`
    );
  } else {
    addLog(
      "Authentication",
      "warning",
      "No username/password provided. Server accepted unauthenticated connection (Open Relay or IP whitelisted)."
    );
  }

  let messageId: string | undefined;
  if (params.testRecipient) {
    try {
      addLog(
        "Mail Transaction",
        "info",
        `Dispatching test verification email to '${params.testRecipient}'...`
      );

      const brand = params.brandName || "OmniPublishing CRM";
      const fromSender = `"${params.fromName || brand}" <${params.fromEmail}>`;

      const info = await transporter.sendMail({
        from: fromSender,
        to: params.testRecipient,
        subject: `[SMTP Test OK] Verified delivery from ${brand}`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
            <div style="border-bottom: 2px solid #4f46e5; padding-bottom: 12px; margin-bottom: 16px;">
              <h2 style="color: #0f172a; margin: 0; font-size: 18px;">OmniPublishing CRM — SMTP Verification</h2>
              <p style="color: #64748b; margin: 4px 0 0 0; font-size: 13px;">Outbound Email Infrastructure Diagnostics</p>
            </div>
            <p style="color: #334155; font-size: 14px; line-height: 1.6;">
              Congratulations! Your outbound SMTP mail server configuration for <strong>${brand}</strong> has been successfully verified.
            </p>
            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin: 16px 0; font-family: monospace; font-size: 12px; color: #1e293b;">
              <div><strong>Host:</strong> ${params.host}:${params.port}</div>
              <div><strong>Encryption:</strong> ${params.encryption.toUpperCase()}</div>
              <div><strong>Sender Identity:</strong> ${fromSender}</div>
              <div><strong>Dispatched At:</strong> ${new Date().toISOString()}</div>
            </div>
            <p style="color: #64748b; font-size: 11px; margin-top: 20px; border-top: 1px solid #f1f5f9; padding-top: 12px;">
              CONFIDENTIALITY &amp; LEGAL NOTICE: This automated diagnostic message was triggered from your Agency CRM Settings panel.
            </p>
          </div>
        `,
        text: `OmniPublishing CRM — SMTP Verification\n\nYour outbound SMTP mail server configuration for ${brand} (${params.host}:${params.port}) is active and operational.\nDispatched: ${new Date().toISOString()}`,
      });

      messageId = info.messageId;
      addLog(
        "Mail Transaction",
        "success",
        `Test message accepted by server. Message-ID: ${info.messageId || "delivered"}`
      );
    } catch (err: any) {
      const dispatchErr = err?.message || "Failed to dispatch test email";
      addLog("Mail Transaction", "error", `Dispatch Error: ${dispatchErr}`);
      return {
        success: false,
        diagnostics,
        error: dispatchErr,
        latencyMs: Date.now() - startTime,
      };
    }
  }

  const totalTime = Date.now() - startTime;
  addLog(
    "Verification Summary",
    "success",
    `All SMTP health checks passed in ${totalTime}ms. Ready for production sales pitches and cadences.`
  );

  return {
    success: true,
    diagnostics,
    messageId,
    latencyMs: totalTime,
  };
}

/**
 * Verifies SMTP credentials before saving a mailbox or brand relay configuration.
 * Reuses testSmtpConfiguration so handshake, TLS, auth, and optional test dispatch share one path.
 */
export async function verifySmtpCredentialsOnSave(params: {
  host?: string | null;
  port?: number | null;
  encryption?: string | null;
  username?: string | null;
  password?: string | null;
  fromEmail: string;
  fromName?: string | null;
  brandName?: string | null;
  sendVerificationEmail?: boolean;
}): Promise<{
  success: boolean;
  error?: string;
  latencyMs?: number;
  messageId?: string;
}> {
  const host = String(params.host || "").trim();
  const port = Number(params.port) || 587;
  const encryption = String(params.encryption || "starttls").trim() || "starttls";
  const username = String(params.username || "").trim();
  const password = String(params.password || "").trim();
  const isUnauthenticatedRelay = encryption === "none" && !username && !password;

  if (!host) {
    return { success: false, error: "SMTP Host is required when SMTP credentials are enabled." };
  }
  if (!isUnauthenticatedRelay && !username) {
    return { success: false, error: "SMTP Username / Account Email is required." };
  }
  if (!isUnauthenticatedRelay && !password) {
    return { success: false, error: "SMTP / App Password is required." };
  }

  const result = await testSmtpConfiguration({
    host,
    port,
    encryption,
    username,
    password,
    fromEmail: params.fromEmail || username,
    fromName: params.fromName || undefined,
    brandName: params.brandName || undefined,
    testRecipient: params.sendVerificationEmail ? params.fromEmail || username : undefined,
  });

  if (!result.success) {
    const rawError = result.error || "SMTP connection check failed.";
    let friendlyHint = "";
    const lower = rawError.toLowerCase();
    if (lower.includes("535") || lower.includes("username and password not accepted") || lower.includes("invalid login")) {
      friendlyHint = host.includes("gmail")
        ? " (For Gmail / Google Workspace, enable 2-Step Verification and use a 16-character App Password instead of your normal Gmail password.)"
        : " (Double-check your SMTP Username and Password/App Password.)";
    } else if (
      lower.includes("etimedout") ||
      lower.includes("timeout") ||
      lower.includes("econnrefused") ||
      lower.includes("enotfound")
    ) {
      friendlyHint =
        " (Check Host/Port/Encryption — Hostinger recommends Port 465 SSL or 587 STARTTLS. Note: Railway Free/Trial/Hobby plans block outbound SMTP ports 25, 465, and 587; Railway Pro or an HTTPS email API is required for live outbound mail.)";
    }
    return {
      success: false,
      error: `SMTP Verification Failed: ${rawError}${friendlyHint}`,
      latencyMs: result.latencyMs,
    };
  }

  return {
    success: true,
    latencyMs: result.latencyMs,
    messageId: result.messageId,
  };
}

export async function sendEmail(options: SendEmailOptions): Promise<{
  success: boolean;
  messageId: string;
  mode: "smtp" | "failed";
  resolvedFromEmail: string;
  resolvedFromName: string;
  error?: string;
}> {
  const { settings, brandAccount, personaAccount } = await getActiveEmailSettings(
    options.brandId,
    options.senderUserId
  );

  // SMTP priority: 1) Rep's Per-Brand Persona Mailbox -> 2) Brand SMTP Override -> 3) Global Agency SMTP
  const usePersonaSmtp = Boolean(
    personaAccount?.useCustomSmtp &&
      personaAccount.smtpHost &&
      personaAccount.smtpUsername &&
      personaAccount.smtpPassword
  );
  const useBrandSmtp = Boolean(
    !usePersonaSmtp &&
      brandAccount?.useCustomSmtp &&
      brandAccount.smtpHost &&
      brandAccount.smtpUsername &&
      brandAccount.smtpPassword
  );

  const host = usePersonaSmtp
    ? personaAccount!.smtpHost!
    : useBrandSmtp
    ? brandAccount!.smtpHost!
    : settings.smtpHost;
  const port = Number(
    usePersonaSmtp
      ? personaAccount!.smtpPort || 587
      : useBrandSmtp
      ? brandAccount!.smtpPort || 587
      : settings.smtpPort || 587
  );
  const encryption =
    (usePersonaSmtp
      ? personaAccount!.smtpEncryption
      : useBrandSmtp
      ? brandAccount!.smtpEncryption
      : settings.smtpEncryption) || "starttls";
  const username = usePersonaSmtp
    ? personaAccount!.smtpUsername!
    : useBrandSmtp
    ? brandAccount!.smtpUsername!
    : settings.smtpUsername;
  const password = usePersonaSmtp
    ? personaAccount!.smtpPassword!
    : useBrandSmtp
    ? brandAccount!.smtpPassword!
    : settings.smtpPassword;

  const sanitizeHeader = (v: string) => v.replace(/[\r\n]+/g, " ").trim();
  const rawFromName =
    options.fromName ||
    personaAccount?.pseudonymName ||
    brandAccount?.fromName ||
    settings.defaultFromName ||
    "Sales Representative";
  const fromName = sanitizeHeader(rawFromName).replace(/"/g, "'");
  const fromEmail = sanitizeHeader(
    options.fromEmail ||
      personaAccount?.brandEmail ||
      brandAccount?.fromEmail ||
      settings.defaultFromEmail ||
      ""
  );
  const replyTo = sanitizeHeader(
    options.replyTo ||
      personaAccount?.replyToEmail ||
      personaAccount?.brandEmail ||
      brandAccount?.replyToEmail ||
      fromEmail ||
      settings.defaultReplyToEmail ||
      ""
  );

  let finalHtml = options.html;
  if (settings.enableOpenTracking && options.trackingMessageId) {
    const activeTenant = getCurrentTenantId() || "omni-tenant-01";
    const appBase = (
      options.appBaseUrl ||
      process.env.NEXT_PUBLIC_APP_URL ||
      ""
    ).replace(/\/+$/, "");
    if (appBase) {
      const trackingPixel = `<img src="${appBase}/api/emails/track?mid=${encodeURIComponent(options.trackingMessageId)}&tenant=${encodeURIComponent(activeTenant)}&cb=${Date.now()}" width="1" height="1" style="display:none;" alt="" />`;
      finalHtml = finalHtml + trackingPixel;
    }
  }

  if (!fromEmail || !fromEmail.includes("@")) {
    return {
      success: false,
      messageId: "",
      mode: "failed",
      resolvedFromEmail: fromEmail,
      resolvedFromName: fromName,
      error: "Sender email address is not configured. Assign a brand email or set a Brand Relay email in Settings.",
    };
  }

  if (!host || ((!username || !password) && encryption !== "none")) {
    return {
      success: false,
      messageId: "",
      mode: "failed",
      resolvedFromEmail: fromEmail,
      resolvedFromName: fromName,
      error:
        "SMTP credentials are not configured yet. Add dedicated mailbox SMTP or Brand Relay SMTP in Settings.",
    };
  }

  if (settings.maxEmailsPerHour && settings.maxEmailsPerHour > 0) {
    const oneHourAgo = new Date(Date.now() - 3600 * 1000);
    const sentLastHour = await prisma.emailMessage
      .count({
        where: {
          senderType: "closer",
          status: { in: ["delivered", "opened", "clicked"] },
          sentAt: { gte: oneHourAgo },
        },
      })
      .catch(() => 0);
    if (sentLastHour >= settings.maxEmailsPerHour) {
      return {
        success: false,
        messageId: "",
        mode: "failed",
        resolvedFromEmail: fromEmail,
        resolvedFromName: fromName,
        error: `Hourly sending limit reached (${sentLastHour}/${settings.maxEmailsPerHour} emails in the last hour). Adjust Hourly Rate Limiter in Settings if needed.`,
      };
    }
  }

  try {
    const transporter = createSmtpTransporter({
      host,
      port,
      encryption,
      username,
      password,
    });

    const mailPayload: any = {
      from: `"${fromName}" <${fromEmail}>`,
      to: options.to,
      cc: options.cc || undefined,
      bcc: options.bcc || undefined,
      replyTo,
      subject: options.subject,
      html: finalHtml,
      text: options.text || options.subject,
      attachments: options.attachments,
    };

    if (options.inReplyTo) {
      mailPayload.inReplyTo = options.inReplyTo;
      mailPayload.references = options.inReplyTo;
    }

    const info = await transporter.sendMail(mailPayload);

    return {
      success: true,
      messageId: info.messageId,
      mode: "smtp",
      resolvedFromEmail: fromEmail,
      resolvedFromName: fromName,
    };
  } catch (err: any) {
    const errMsg = err?.message || "SMTP send error";
    console.error("[SMTP Dispatch Failed]:", errMsg);
    return {
      success: false,
      messageId: "",
      mode: "failed",
      resolvedFromEmail: fromEmail,
      resolvedFromName: fromName,
      error: errMsg,
    };
  }
}

export function generateEmailSignature(params: {
  personaName: string;
  personaTitle?: string;
  brandName: string;
  phoneDid?: string;
  brandWebsite?: string;
  legalEntity?: string;
}): string {
  const persona = params.personaName || "Senior Specialist";
  const title = params.personaTitle || "Senior Acquisitions Specialist";
  const brand = params.brandName || "Sales Desk";
  const phone = (params.phoneDid || "").trim();
  const rawDomain = (params.brandWebsite || `${brand.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`)
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  const displayDomain = rawDomain.startsWith("www.") ? rawDomain : `www.${rawDomain}`;
  const legal = params.legalEntity || brand;

  return `
<div style="margin-top: 24px; padding-top: 16px; border-top: 2px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 13px; color: #334155; line-height: 1.5;">
  <p style="margin: 0; font-size: 15px; font-weight: 800; color: #0f172a; letter-spacing: -0.2px;">${persona}</p>
  <p style="margin: 2px 0 6px 0; font-size: 12px; font-weight: 600; color: #64748b;">${title}</p>
  <p style="margin: 0; font-weight: 700; color: #4338ca;">${brand}</p>
  ${phone ? `<p style="margin: 3px 0; font-size: 12px; color: #059669; font-family: monospace;"><strong>Direct Phone:</strong> <a href="tel:${phone}" style="color: #059669; text-decoration: none; font-weight: bold;">${phone}</a></p>` : ""}
  <p style="margin: 2px 0; font-size: 12px; color: #64748b;">
    <strong>Website:</strong> <a href="https://${rawDomain}" target="_blank" style="color: #4338ca; text-decoration: underline;">${displayDomain}</a>
  </p>
  <p style="margin-top: 12px; font-size: 10px; color: #94a3b8; font-style: italic; line-height: 1.4;">
    CONFIDENTIALITY NOTICE: This communication from ${legal} is intended solely for the named recipient and may contain confidential information.
  </p>
</div>`.trim();
}
