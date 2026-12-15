import crypto from "crypto";
import path from "path";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { prisma } from "@/lib/prisma";
import { getCurrentTenantId } from "@/lib/tenantContext";
import { ingestInboundEmail, type InboundAttachmentMeta } from "@/lib/emailInbound";
import { saveUploadedObject } from "@/lib/objectStorage";

export interface ImapTarget {
  email: string;
  imapHost: string;
  imapPort: number;
  imapEncryption: "ssl" | "starttls" | "none";
  username: string;
  password: string;
  label: string;
}

export interface ImapSyncSummary {
  success: boolean;
  mailboxesChecked: number;
  imported: number;
  skipped: number;
  errors: Array<{ mailbox: string; error: string }>;
}

const SEND_ONLY_RELAY_PATTERNS = [
  /\.amazonaws\.com$/i,
  /sendgrid\.net$/i,
  /mailgun\.org$/i,
  /postmarkapp\.com$/i,
  /mailersend\.net$/i,
  /sendinblue\.com$/i,
  /brevo\.com$/i,
  /sparkpostmail\.com$/i,
  /mandrillapp\.com$/i,
  /smtp2go\.com$/i,
];

export function resolveImapHost(smtpHost?: string | null): string | null {
  const host = String(smtpHost || "").trim().toLowerCase();
  if (!host) return null;

  if (SEND_ONLY_RELAY_PATTERNS.some((rx) => rx.test(host))) {
    return null;
  }

  if (host === "smtp.hostinger.com") return "imap.hostinger.com";
  if (host === "smtp.gmail.com" || host === "smtp-relay.gmail.com") return "imap.gmail.com";
  if (host === "smtp.office365.com" || host === "smtp-mail.outlook.com") {
    return "outlook.office365.com";
  }
  if (host === "smtp.titan.email") return "imap.titan.email";
  if (host === "smtp.fastmail.com") return "imap.fastmail.com";
  if (host === "smtp.migadu.com") return "imap.migadu.com";
  if (host === "smtp.mail.yahoo.com") return "imap.mail.yahoo.com";

  const zohoMatch = host.match(/^(?:smtp|smtppro)\.zoho\.([a-z.]+)$/);
  if (zohoMatch) {
    return `imap.zoho.${zohoMatch[1]}`;
  }

  if (host.startsWith("smtp.")) {
    return `imap.${host.slice(5)}`;
  }

  return host;
}

function formatByteSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "File";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildImapClient(config: {
  host: string;
  port?: number;
  encryption?: string | null;
  username: string;
  password: string;
}): ImapFlow {
  const port = Number(config.port) || 993;
  const enc = (config.encryption || (port === 993 ? "ssl" : "starttls")).toLowerCase();
  const secure = enc === "ssl" || port === 993;
  const client = new ImapFlow({
    host: config.host,
    port,
    secure,
    ...(enc === "none" ? { doSTARTTLS: false } : {}),
    auth: {
      user: config.username,
      pass: config.password,
    },
    logger: false,
    connectionTimeout: 10000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    tls: {
      rejectUnauthorized: false,
    },
  });
  client.on("error", () => {});
  return client;
}

export async function verifyImapConfiguration(params: {
  imapHost?: string | null;
  imapPort?: number | null;
  imapEncryption?: string | null;
  smtpHost?: string | null;
  username?: string | null;
  password?: string | null;
}): Promise<{
  success: boolean;
  host?: string;
  port?: number;
  messageCount?: number;
  error?: string;
  skippedReason?: string;
}> {
  const host = String(params.imapHost || "").trim() || resolveImapHost(params.smtpHost);
  if (!host) {
    return {
      success: true,
      skippedReason: "SMTP-only relay provider does not expose an IMAP inbox.",
    };
  }
  const username = String(params.username || "").trim();
  const password = String(params.password || "").trim();
  if (!username || !password) {
    return { success: false, error: "IMAP username and password are required." };
  }

  const port = Number(params.imapPort) || 993;
  const client = buildImapClient({
    host,
    port,
    encryption: params.imapEncryption,
    username,
    password,
  });

  try {
    await client.connect();
    const status = await client.status("INBOX", { messages: true });
    return {
      success: true,
      host,
      port,
      messageCount: status && typeof status === "object" ? status.messages ?? 0 : 0,
    };
  } catch (err: any) {
    return {
      success: false,
      host,
      port,
      error: err?.message || `Failed to connect to IMAP ${host}:${port}`,
    };
  } finally {
    await client.logout().catch(() => {});
  }
}

async function collectImapTargetsForTenant(): Promise<ImapTarget[]> {
  const [globalSettings, brandAccounts, mailboxes, personas] = await Promise.all([
    prisma.emailSettings
      .findUnique({ where: { id: "global-email-settings" } })
      .catch(() => null),
    prisma.brandEmailAccount.findMany().catch(() => []),
    prisma.brandMailbox.findMany({ where: { isActive: true } }).catch(() => []),
    prisma.brandPersona.findMany().catch(() => []),
  ]);

  const targetsByKey = new Map<string, ImapTarget>();
  const addTarget = (candidate: {
    email?: string | null;
    imapHost?: string | null;
    imapPort?: number | null;
    imapEncryption?: string | null;
    smtpHost?: string | null;
    username?: string | null;
    password?: string | null;
    label: string;
  }) => {
    const imapHost =
      String(candidate.imapHost || "").trim().toLowerCase() ||
      resolveImapHost(candidate.smtpHost);
    const username = String(candidate.username || candidate.email || "").trim();
    const password = String(candidate.password || "").trim();
    const email = String(candidate.email || username).trim().toLowerCase();

    if (!imapHost || !username || !password || !email.includes("@")) return;
    const dedupKey = `${imapHost}:${username.toLowerCase()}`;
    if (!targetsByKey.has(dedupKey)) {
      const port = Number(candidate.imapPort) || 993;
      const encRaw = (candidate.imapEncryption || (port === 993 ? "ssl" : "starttls")).toLowerCase();
      const imapEncryption =
        encRaw === "none" ? "none" : encRaw === "starttls" ? "starttls" : "ssl";
      targetsByKey.set(dedupKey, {
        email,
        imapHost,
        imapPort: port,
        imapEncryption,
        username,
        password,
        label: candidate.label,
      });
    }
  };

  for (const mb of mailboxes) {
    const mbAny = mb as any;
    if (mb.useCustomSmtp && mb.smtpHost && mb.smtpPassword) {
      addTarget({
        email: mb.email,
        imapHost: mbAny.imapHost,
        imapPort: mbAny.imapPort,
        imapEncryption: mbAny.imapEncryption,
        smtpHost: mb.smtpHost,
        username: mb.smtpUsername || mb.email,
        password: mb.smtpPassword,
        label: `${mb.brandName} (${mb.email})`,
      });
      continue;
    }

    if (mbAny.imapHost && mb.smtpPassword) {
      addTarget({
        email: mb.email,
        imapHost: mbAny.imapHost,
        imapPort: mbAny.imapPort,
        imapEncryption: mbAny.imapEncryption,
        smtpHost: mb.smtpHost,
        username: mb.smtpUsername || mb.email,
        password: mb.smtpPassword,
        label: `${mb.brandName} (${mb.email})`,
      });
      continue;
    }

    const brandAcc = brandAccounts.find((b) => b.brandId === mb.brandId) as any;
    if (brandAcc?.useCustomSmtp && brandAcc.smtpHost && brandAcc.smtpPassword) {
      addTarget({
        email: mb.email,
        imapHost: brandAcc.imapHost,
        imapPort: brandAcc.imapPort,
        imapEncryption: brandAcc.imapEncryption,
        smtpHost: brandAcc.smtpHost,
        username: brandAcc.smtpUsername || mb.email,
        password: brandAcc.smtpPassword,
        label: `${mb.brandName} (${mb.email})`,
      });
      continue;
    }

    const gAny = globalSettings as any;
    if (gAny?.smtpHost && gAny?.smtpUsername && gAny?.smtpPassword) {
      addTarget({
        email: mb.email,
        imapHost: gAny.imapHost,
        imapPort: gAny.imapPort,
        imapEncryption: gAny.imapEncryption,
        smtpHost: gAny.smtpHost,
        username: gAny.smtpUsername,
        password: gAny.smtpPassword,
        label: `${mb.brandName} (${mb.email})`,
      });
    }
  }

  for (const acc of brandAccounts as any[]) {
    if ((acc.useCustomSmtp || acc.imapHost) && (acc.smtpHost || acc.imapHost) && acc.smtpPassword) {
      addTarget({
        email: acc.fromEmail,
        imapHost: acc.imapHost,
        imapPort: acc.imapPort,
        imapEncryption: acc.imapEncryption,
        smtpHost: acc.smtpHost,
        username: acc.smtpUsername || acc.fromEmail,
        password: acc.smtpPassword,
        label: `${acc.brandName} (${acc.fromEmail})`,
      });
    }
  }

  for (const p of personas as any[]) {
    if ((p.useCustomSmtp || p.imapHost) && (p.smtpHost || p.imapHost) && p.smtpPassword && p.brandEmail) {
      addTarget({
        email: p.brandEmail,
        imapHost: p.imapHost,
        imapPort: p.imapPort,
        imapEncryption: p.imapEncryption,
        smtpHost: p.smtpHost,
        username: p.smtpUsername || p.brandEmail,
        password: p.smtpPassword,
        label: `${p.pseudonymName} (${p.brandEmail})`,
      });
    }
  }

  if (globalSettings?.smtpHost && globalSettings.smtpUsername && globalSettings.smtpPassword) {
    const gAny = globalSettings as any;
    addTarget({
      email: globalSettings.defaultFromEmail || globalSettings.smtpUsername,
      imapHost: gAny.imapHost,
      imapPort: gAny.imapPort,
      imapEncryption: gAny.imapEncryption,
      smtpHost: globalSettings.smtpHost,
      username: globalSettings.smtpUsername,
      password: globalSettings.smtpPassword,
      label: `Global Mailbox (${globalSettings.smtpUsername})`,
    });
  }

  return Array.from(targetsByKey.values());
}

async function syncSingleMailbox(
  target: ImapTarget,
  tenantId: string
): Promise<{
  imported: number;
  skipped: number;
}> {
  let imported = 0;
  let skipped = 0;

  const client = buildImapClient({
    host: target.imapHost,
    port: target.imapPort,
    encryption: target.imapEncryption,
    username: target.username,
    password: target.password,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");

    try {
      const sinceDate = new Date(Date.now() - 7 * 24 * 3600 * 1000);
      const uidsRaw = await client.search({ since: sinceDate }, { uid: true });
      const uids = Array.isArray(uidsRaw) ? uidsRaw.slice(-40) : [];
      if (uids.length === 0) {
        return { imported: 0, skipped: 0 };
      }

      // 1. Fetch lightweight envelopes first to skip already-ingested Message-IDs before downloading bodies
      const envelopes = await client.fetchAll(uids, { envelope: true, uid: true }, { uid: true });
      const candidateMsgIds = envelopes
        .map((m) => String(m.envelope?.messageId || "").trim())
        .filter(Boolean);

      const expandedMsgIds = Array.from(
        new Set(
          candidateMsgIds.flatMap((id) => {
            const bare = id.replace(/^<|>$/g, "");
            return [id, bare, `<${bare}>`];
          })
        )
      );

      const existingMessages =
        expandedMsgIds.length > 0
          ? await prisma.emailMessage.findMany({
              where: { messageId: { in: expandedMsgIds } },
              select: { messageId: true },
            })
          : [];
      const existingSet = new Set(
        existingMessages
          .map((m) => String(m.messageId || "").trim().replace(/^<|>$/g, ""))
          .filter(Boolean)
      );

      const unseenUids: number[] = [];
      for (const item of envelopes) {
        const msgIdBare = String(item.envelope?.messageId || "")
          .trim()
          .replace(/^<|>$/g, "");
        if (msgIdBare && existingSet.has(msgIdBare)) {
          skipped++;
          continue;
        }
        unseenUids.push(item.uid);
      }

      if (unseenUids.length === 0) {
        return { imported, skipped };
      }

      // 2. Download full MIME source only for new unseen messages (bounded chunks to keep memory safe)
      for (let i = 0; i < unseenUids.length; i += 10) {
        const batchUids = unseenUids.slice(i, i + 10);
        const fullMessages = await client.fetchAll(batchUids, { source: true, uid: true }, { uid: true });

        for (const rawMsg of fullMessages) {
          if (!rawMsg.source) continue;
          try {
            const parsed = await simpleParser(rawMsg.source);
            const fromFirst = parsed.from?.value?.[0];
            const fromEmail = String(fromFirst?.address || "").trim().toLowerCase();
            if (!fromEmail || !fromEmail.includes("@")) {
              skipped++;
              continue;
            }

            const toField = parsed.to
              ? Array.isArray(parsed.to)
                ? parsed.to.flatMap((grp) => grp.value || [])
                : parsed.to.value || []
              : [];
            const ccField = parsed.cc
              ? Array.isArray(parsed.cc)
                ? parsed.cc.flatMap((grp) => grp.value || [])
                : parsed.cc.value || []
              : [];

            // Persist real attachments & inline cid images into tenant objectStorage (up to 10MB per attachment)
            const cidToUrl = new Map<string, string>();
            const parsedAttachments: InboundAttachmentMeta[] = [];

            for (const att of parsed.attachments || []) {
              const rawName = (att.filename || "attachment").replace(/[^a-zA-Z0-9._-]/g, "_");
              const safeExt = path.extname(rawName) || "";
              const storedName = `email_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${safeExt}`;
              let fileUrl: string | undefined;

              if (att.content && Buffer.isBuffer(att.content) && att.content.length <= 10 * 1024 * 1024) {
                try {
                  const saved = await saveUploadedObject({
                    tenantId,
                    fileName: storedName,
                    buffer: att.content,
                    contentType: att.contentType || "application/octet-stream",
                  });
                  fileUrl = saved.url;
                } catch {}
              }

              const cleanCid = att.cid ? att.cid.replace(/^<|>$/g, "").trim() : "";
              if (cleanCid && fileUrl) {
                cidToUrl.set(cleanCid, fileUrl);
              }

              if (!cleanCid || att.contentDisposition === "attachment") {
                parsedAttachments.push({
                  name: att.filename || rawName,
                  size: formatByteSize(att.size),
                  type: att.contentType || undefined,
                  fileUrl,
                });
              }
            }

            let htmlBody =
              typeof parsed.html === "string" && parsed.html.trim()
                ? parsed.html
                : typeof parsed.textAsHtml === "string" && parsed.textAsHtml.trim()
                ? parsed.textAsHtml
                : undefined;

            if (htmlBody && cidToUrl.size > 0) {
              htmlBody = htmlBody.replace(/src=(["'])cid:([^"']+)\1/gi, (full, q, cidVal) => {
                const bareCid = String(cidVal || "").replace(/^<|>$/g, "").trim();
                const resolvedUrl = cidToUrl.get(bareCid);
                return resolvedUrl ? `src=${q}${resolvedUrl}${q}` : full;
              });
            }

            const res = await ingestInboundEmail({
              from: {
                name: fromFirst?.name || "",
                email: fromEmail,
              },
              to: toField,
              cc: ccField,
              deliveredTo: target.email,
              subject: parsed.subject || "(No Subject)",
              html: htmlBody,
              text: parsed.text || "",
              messageId: parsed.messageId || null,
              inReplyTo: parsed.inReplyTo || null,
              references: parsed.references || null,
              receivedAt: parsed.date || new Date(),
              attachments: parsedAttachments,
            });

            if (res.skipped) {
              skipped++;
            } else if (res.success) {
              imported++;
            }
          } catch (parseErr) {
            console.warn(`[ImapSync] Message parse error (${target.label}):`, parseErr);
          }
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }

  return { imported, skipped };
}

const lastSyncAtByTenant = new Map<string, number>();
const inFlightSyncByTenant = new Map<string, Promise<ImapSyncSummary>>();

export async function syncAllConnectedMailboxes(options?: {
  force?: boolean;
  minIntervalMs?: number;
}): Promise<ImapSyncSummary> {
  const tenantId = getCurrentTenantId() || "omni-tenant-01";
  const minIntervalMs = options?.minIntervalMs ?? 12000;
  const now = Date.now();

  const existingInFlight = inFlightSyncByTenant.get(tenantId);
  if (existingInFlight) {
    return existingInFlight;
  }

  if (!options?.force) {
    const lastSync = lastSyncAtByTenant.get(tenantId) || 0;
    if (now - lastSync < minIntervalMs) {
      return {
        success: true,
        mailboxesChecked: 0,
        imported: 0,
        skipped: 0,
        errors: [],
      };
    }
  }

  const runPromise = (async (): Promise<ImapSyncSummary> => {
    lastSyncAtByTenant.set(tenantId, Date.now());
    const targets = await collectImapTargetsForTenant();
    if (targets.length === 0) {
      return {
        success: true,
        mailboxesChecked: 0,
        imported: 0,
        skipped: 0,
        errors: [],
      };
    }

    let imported = 0;
    let skipped = 0;
    const errors: Array<{ mailbox: string; error: string }> = [];

    for (const target of targets) {
      try {
        const res = await syncSingleMailbox(target, tenantId);
        imported += res.imported;
        skipped += res.skipped;
      } catch (err: any) {
        errors.push({
          mailbox: target.email,
          error: err?.message || "IMAP connection failed",
        });
      }
    }

    return {
      success: errors.length === 0 || imported > 0,
      mailboxesChecked: targets.length,
      imported,
      skipped,
      errors,
    };
  })().finally(() => {
    inFlightSyncByTenant.delete(tenantId);
  });

  inFlightSyncByTenant.set(tenantId, runPromise);
  return runPromise;
}
