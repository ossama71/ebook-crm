-- Store shared agency profile, SLA, masking & notification preferences in PostgreSQL
ALTER TABLE "ChatSettings" ADD COLUMN IF NOT EXISTS "crmSettingsJson" TEXT;
