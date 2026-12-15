import { readFile } from "node:fs/promises";
import postgres from "postgres";

const connectionString = process.env.LOVABLE_DB_MIGRATION_URL;
if (!connectionString) {
  console.warn("LOVABLE_DB_MIGRATION_URL absent : migration mémoire non exécutée. Les souvenirs locaux restent disponibles.");
  process.exit(0);
}

const migrationUrl = new URL(connectionString);
if (!["postgres:", "postgresql:"].includes(migrationUrl.protocol)) {
  throw new Error("LOVABLE_DB_MIGRATION_URL doit être une URL PostgreSQL.");
}

const sql = postgres(connectionString, {
  max: 1,
  connect_timeout: 10,
  idle_timeout: 5,
  prepare: false,
  ssl: migrationUrl.hostname.includes("localhost") ? false : "require",
});

try {
  const migration = await readFile(
    new URL("../drizzle/migrations/0019_private_ai_memory_sync.sql", import.meta.url),
    "utf8",
  );
  await sql.begin(async (transaction) => {
    await transaction.unsafe(migration);
  });
  console.log("Migration 0019 appliquée : stockage privé des mémoires BERSA.");
} finally {
  await sql.end({ timeout: 5 });
}
