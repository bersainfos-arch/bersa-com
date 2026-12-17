import { readFile } from "node:fs/promises";
import postgres from "postgres";

const connectionString = process.env["LOVABLE_DB_MIGRATION_URL"];
if (!connectionString) throw new Error("LOVABLE_DB_MIGRATION_URL is required; migrations were not applied.");
const migrationUrl = new URL(connectionString);
if (!["postgres:", "postgresql:"].includes(migrationUrl.protocol)) {
  throw new Error("LOVABLE_DB_MIGRATION_URL must be a PostgreSQL URL.");
}

const sql = postgres(connectionString, {
  max: 1, connect_timeout: 10, idle_timeout: 5, prepare: false,
  ssl: migrationUrl.hostname.includes("localhost") ? false : "require",
});

try {
  const migration24 = await readFile(
    new URL("../../drizzle/migrations/0024_bersa_ai_extracted_document_quarantine.sql", import.meta.url),
    "utf8",
  );
  const migration26 = await readFile(
    new URL("../../drizzle/migrations/0026_bersa_original_document_and_ocr.sql", import.meta.url),
    "utf8",
  );
  await sql.begin(async (transaction) => {
    await transaction.unsafe(migration24);
    await transaction.unsafe(migration26);
    const [check] = await transaction`
      select
        to_regclass('public.bersa_ai_extracted_documents')::text as table_name,
        to_regprocedure('public.bersa_record_extracted_document_v2(text,text,text,text,text,text,text,text,bigint,integer,timestamp with time zone,text,integer,boolean)')::text as function_name,
        exists (
          select 1 from information_schema.columns
          where table_schema='public'
            and table_name='bersa_ai_extracted_documents'
            and column_name='original_storage_path'
        ) as original_path_column,
        exists (
          select 1 from information_schema.columns
          where table_schema='public'
            and table_name='bersa_ai_extracted_documents'
            and column_name='ocr_partial'
        ) as ocr_metadata_column
    `;
    if (!check?.["table_name"] || !check?.["function_name"] ||
        check?.["original_path_column"] !== true || check?.["ocr_metadata_column"] !== true) {
      throw new Error("BERSA migrations 0024/0026 verification failed; transaction rolled back.");
    }
    console.log(JSON.stringify({
      table: check["table_name"],
      function: check["function_name"],
      originalPathColumn: check["original_path_column"],
      ocrMetadataColumn: check["ocr_metadata_column"],
    }));
  });
  console.log("BERSA migrations 0024 and 0026 applied and verified.");
} finally {
  await sql.end({ timeout: 5 });
}
