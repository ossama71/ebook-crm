-- Add multi-mailbox pool per Brand with optional Rep assignment
CREATE TABLE IF NOT EXISTS "BrandMailbox" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "brandName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "fromName" TEXT NOT NULL,
    "replyToEmail" TEXT,
    "providerType" TEXT NOT NULL DEFAULT 'custom_smtp',
    "useCustomSmtp" BOOLEAN NOT NULL DEFAULT false,
    "smtpHost" TEXT,
    "smtpPort" INTEGER,
    "smtpEncryption" TEXT DEFAULT 'starttls',
    "smtpUsername" TEXT,
    "smtpPassword" TEXT,
    "assignedUserId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrandMailbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BrandMailbox_brandId_email_key" ON "BrandMailbox"("brandId", "email");
CREATE INDEX IF NOT EXISTS "BrandMailbox_brandId_idx" ON "BrandMailbox"("brandId");
CREATE INDEX IF NOT EXISTS "BrandMailbox_assignedUserId_idx" ON "BrandMailbox"("assignedUserId");

DO $$ BEGIN
  ALTER TABLE "BrandMailbox"
    ADD CONSTRAINT "BrandMailbox_brandId_fkey"
    FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
