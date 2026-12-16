import { readFile } from "node:fs/promises";
import postgres from "postgres";

const connectionString = process.env["LOVABLE_DB_MIGRATION_URL"];
if (!connectionString) throw new Error("LOVABLE_DB_MIGRATION_URL is required; migration was not applied.");
const migrationUrl = new URL(connectionString);
if (!["postgres:", "postgresql:"].includes(migrationUrl.protocol)) {
  throw new Error("LOVABLE_DB_MIGRATION_URL must be a PostgreSQL URL.");
}

const sql = postgres(connectionString, {
  max: 1, connect_timeout: 10, idle_timeout: 5, prepare: false,
  ssl: migrationUrl.hostname.includes("localhost") ? false : "require",
});

try {
  const migration = await readFile(
    new URL("../../drizzle/migrations/0024_bersa_ai_extracted_document_quarantine.sql", import.meta.url),
    "utf8",
  );
  await sql.begin(async (transaction) => {
    await transaction.unsafe(migration);
    const [check] = await transaction`
      select to_regclass('public.bersa_ai_extracted_documents')::text as table_name,
        to_regprocedure('public.bersa_record_extracted_document(text,text,text,text,text,text,text,bigint,integer,timestamp with time zone)')::text as function_name
    `;
    if (!check?.["table_name"] || !check?.["function_name"]) {
      throw new Error("Migration 0024 verification failed; transaction rolled back.");
    }
    console.log(JSON.stringify({ table: check["table_name"], function: check["function_name"] }));
  });
  console.log("BERSA migration 0024 applied and verified.");
} finally {
  await sql.end({ timeout: 5 });
}
