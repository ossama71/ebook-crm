const fs = require("fs");
const path = require("path");
const { Client } = require("pg");

async function main() {
  const dbUrl = (process.env.DATABASE_URL || "").trim();
  if (!dbUrl.startsWith("postgres://") && !dbUrl.startsWith("postgresql://")) {
    console.log("[BootMigrate] Local SQLite/default DATABASE_URL detected; skipping Postgres boot migration.");
    return;
  }

  const migrationsDir = path.join(process.cwd(), "prisma", "migrations_pg");
  if (!fs.existsSync(migrationsDir)) {
    console.log("[BootMigrate] No prisma/migrations_pg directory found.");
    return;
  }

  const isLocal =
    dbUrl.includes("localhost") ||
    dbUrl.includes("127.0.0.1") ||
    dbUrl.includes("sslmode=disable");

  const client = new Client({
    connectionString: dbUrl,
    connectionTimeoutMillis: 15000,
    statement_timeout: 60000,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });

  try {
    await client.connect();
    await client.query("SELECT pg_advisory_lock(8842108)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS "_crm_migrations" (
        "version" TEXT PRIMARY KEY,
        "applied_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await client.query(`SELECT "version" FROM "_crm_migrations"`);
    const applied = new Set(appliedRes.rows.map((r) => String(r.version)));

    const versions = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(migrationsDir, e.name, "migration.sql")))
      .map((e) => e.name)
      .sort();

    for (const ver of versions) {
      if (applied.has(ver)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, ver, "migration.sql"), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO "_crm_migrations" ("version") VALUES ($1) ON CONFLICT ("version") DO NOTHING`,
          [ver]
        );
        await client.query("COMMIT");
        console.log(`[BootMigrate] Applied default DB migration: ${ver}`);
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      }
    }

    console.log(`[BootMigrate] Default PostgreSQL schema synchronized (${versions.length} versions checked).`);
  } catch (err) {
    console.error("[BootMigrate] Non-fatal migration warning:", err.message || err);
  } finally {
    await client.query("SELECT pg_advisory_unlock(8842108)").catch(() => {});
    await client.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[BootMigrate] Warning:", err);
});
