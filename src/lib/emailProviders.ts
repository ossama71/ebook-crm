export interface EmailProviderPreset {
  id: string;
  name: string;
  host: string;
  port: number;
  encryption: "starttls" | "ssl" | "none";
  hint: string;
}

export const EMAIL_PROVIDER_PRESETS: EmailProviderPreset[] = [
  {
    id: "google_workspace",
    name: "Google Workspace / Gmail (Recommended)",
    host: "smtp.gmail.com",
    port: 587,
    encryption: "starttls",
    hint: "Use your Google Workspace or Gmail email with a 16-character App Password.",
  },
  {
    id: "office365",
    name: "Microsoft 365 / Outlook",
    host: "smtp.office365.com",
    port: 587,
    encryption: "starttls",
    hint: "Ensure Authenticated SMTP (SMTP AUTH) is enabled for the mailbox in Microsoft 365.",
  },
  {
    id: "brevo",
    name: "Brevo (Dedicated CRM / Multi-Brand SMTP)",
    host: "smtp-relay.brevo.com",
    port: 587,
    encryption: "starttls",
    hint: "Verify your brand domains in Brevo and paste your Brevo SMTP key as password.",
  },
  {
    id: "amazon_ses",
    name: "Amazon SES (High Volume)",
    host: "email-smtp.us-east-1.amazonaws.com",
    port: 587,
    encryption: "starttls",
    hint: "Use your IAM SMTP credentials and verify each brand domain in AWS SES.",
  },
  {
    id: "mailgun",
    name: "Mailgun SMTP",
    host: "smtp.mailgun.org",
    port: 587,
    encryption: "starttls",
    hint: "Use your Mailgun domain SMTP login and password.",
  },
  {
    id: "postmark",
    name: "Postmark SMTP",
    host: "smtp.postmarkapp.com",
    port: 587,
    encryption: "starttls",
    hint: "Use your Postmark Server API Token as both username and password.",
  },
  {
    id: "zoho",
    name: "Zoho Mail (Business Domain)",
    host: "smtp.zoho.com",
    port: 465,
    encryption: "ssl",
    hint: "For EU/IN Zoho accounts, update host to smtp.zoho.eu or smtp.zoho.in.",
  },
  {
    id: "hostinger",
    name: "Hostinger Email (Business Domain)",
    host: "smtp.hostinger.com",
    port: 465,
    encryption: "ssl",
    hint: "Hostinger Email uses smtp.hostinger.com (465 SSL) and imap.hostinger.com (993 SSL) with your full email and mailbox password.",
  },
  {
    id: "custom_smtp",
    name: "Custom SMTP Server (cPanel / Private / Titan)",
    host: "mail.yourbrand.com",
    port: 587,
    encryption: "starttls",
    hint: "Enter the outgoing mail host, port, and mailbox credentials from your hosting panel.",
  },
];

export function getEmailProviderPreset(id?: string | null): EmailProviderPreset {
  return (
    EMAIL_PROVIDER_PRESETS.find((p) => p.id === id) ||
    EMAIL_PROVIDER_PRESETS[EMAIL_PROVIDER_PRESETS.length - 1]
  );
}
