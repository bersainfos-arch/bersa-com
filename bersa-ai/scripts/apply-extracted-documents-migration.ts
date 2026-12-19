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
  const migration25 = await readFile(
    new URL("../../drizzle/migrations/0025_bersa_ai_quarantine_review_reads.sql", import.meta.url),
    "utf8",
  );
  const migration26 = await readFile(
    new URL("../../drizzle/migrations/0026_bersa_original_document_and_ocr.sql", import.meta.url),
    "utf8",
  );
  const migration27 = await readFile(
    new URL("../../drizzle/migrations/0027_bersa_image_source_ocr.sql", import.meta.url),
    "utf8",
  );
  const migration33 = await readFile(
    new URL("../../drizzle/migrations/0033_bersa_large_document_quarantine_limits.sql", import.meta.url),
    "utf8",
  );
  const migration34 = await readFile(
    new URL("../../drizzle/migrations/0034_bersa_document_media_type_alignment.sql", import.meta.url),
    "utf8",
  );
  await sql.begin(async (transaction) => {
    await transaction.unsafe(migration24);
    await transaction.unsafe(migration25);
    await transaction.unsafe(migration26);
    await transaction.unsafe(migration27);
    await transaction.unsafe(migration33);
    await transaction.unsafe(migration34);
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
        ) as ocr_metadata_column,
        exists (
          select 1 from pg_constraint
          where conrelid='public.bersa_ai_extracted_documents'::regclass
            and conname='bersa_ai_extracted_documents_media_type_check'
        ) as image_media_constraint,
        exists (
          select 1 from pg_constraint
          where conrelid='public.bersa_ai_extracted_documents'::regclass
            and conname='bersa_ai_extracted_documents_source_byte_length_check'
        ) as large_source_constraint,
        exists (
          select 1 from pg_constraint
          where conrelid='public.bersa_ai_extracted_documents'::regclass
            and conname='bersa_ai_extracted_documents_extracted_characters_check'
        ) as large_text_constraint,
        exists (
          select 1 from pg_constraint
          where conrelid='public.bersa_ai_extracted_documents'::regclass
            and conname='bersa_ai_extracted_documents_ocr_pages_check'
        ) as large_ocr_constraint,
        exists (
          select 1 from pg_constraint
          where conrelid='public.bersa_ai_extracted_documents'::regclass
            and conname='bersa_ai_extracted_documents_media_type_check'
            and pg_get_constraintdef(oid) like '%application/vnd.openxmlformats-officedocument.wordprocessingml.document%'
            and pg_get_constraintdef(oid) like '%application/json%'
        ) as extended_media_types,
        position('application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          in pg_get_functiondef(to_regprocedure('public.bersa_record_extracted_document_v2(text,text,text,text,text,text,text,text,bigint,integer,timestamp with time zone,text,integer,boolean)'))) > 0
          as function_media_types_aligned
    `;
    if (!check?.["table_name"] || !check?.["function_name"] ||
        check?.["original_path_column"] !== true || check?.["ocr_metadata_column"] !== true ||
        check?.["large_source_constraint"] !== true || check?.["large_text_constraint"] !== true ||
        check?.["large_ocr_constraint"] !== true || check?.["extended_media_types"] !== true ||
        check?.["function_media_types_aligned"] !== true) {
      throw new Error("BERSA migrations 0024/0026 verification failed; transaction rolled back.");
    }
    console.log(JSON.stringify({
      table: check["table_name"],
      function: check["function_name"],
      originalPathColumn: check["original_path_column"],
      ocrMetadataColumn: check["ocr_metadata_column"],
      imageMediaConstraint: check["image_media_constraint"],
      largeSourceConstraint: check["large_source_constraint"],
      largeTextConstraint: check["large_text_constraint"],
      largeOcrConstraint: check["large_ocr_constraint"],
      extendedMediaTypes: check["extended_media_types"],
      functionMediaTypesAligned: check["function_media_types_aligned"],
    }));
  });
  console.log("BERSA migrations 0024, 0025, 0026, 0027, 0033 and 0034 applied and verified.");
} finally {
  await sql.end({ timeout: 5 });
}
