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
  const migration35 = await readFile(
    new URL("../../drizzle/migrations/0035_bersa_extraction_character_ceiling.sql", import.meta.url),
    "utf8",
  );
  const migration36 = await readFile(
    new URL("../../drizzle/migrations/0036_bersa_storage_path_regex.sql", import.meta.url),
    "utf8",
  );
  const migration37 = await readFile(
    new URL("../../drizzle/migrations/0037_bersa_quarantine_acquisition_method.sql", import.meta.url),
    "utf8",
  );
  const migration38 = await readFile(
    new URL("../../drizzle/migrations/0038_bersa_quarantine_acquisition_rpc.sql", import.meta.url),
    "utf8",
  );
  const migration39 = await readFile(
    new URL("../../drizzle/migrations/0039_bersa_training_rights_gate.sql", import.meta.url),
    "utf8",
  );
  const migration40 = await readFile(
    new URL("../../drizzle/migrations/0040_bersa_quarantine_idempotent_original_refresh.sql", import.meta.url),
    "utf8",
  );
  const migration41 = await readFile(
    new URL("../../drizzle/migrations/0041_bersa_durable_background_ocr_state.sql", import.meta.url),
    "utf8",
  );
  await sql.begin(async (transaction) => {
    await transaction.unsafe(migration24);
    await transaction.unsafe(migration25);
    await transaction.unsafe(migration26);
    await transaction.unsafe(migration27);
    await transaction.unsafe(migration33);
    await transaction.unsafe(migration34);
    await transaction.unsafe(migration35);
    await transaction.unsafe(migration36);
    await transaction.unsafe(migration37);
    await transaction.unsafe(migration38);
    await transaction.unsafe(migration39);
    await transaction.unsafe(migration40);
    await transaction.unsafe(migration41);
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
        exists (
          select 1 from information_schema.columns
          where table_schema='public' and table_name='bersa_ai_extracted_documents'
            and column_name='acquisition_method'
        ) as acquisition_method_column,
        exists (
          select 1 from information_schema.columns
          where table_schema='public' and table_name='bersa_ai_extracted_documents'
            and column_name='extraction_pending'
        ) as extraction_pending_column,
        to_regprocedure('public.bersa_set_extracted_document_acquisition_method(uuid,text)')::text as acquisition_rpc,
        to_regprocedure('public.bersa_set_extracted_document_extraction_pending(uuid,boolean)')::text as pending_ocr_rpc,
        to_regprocedure('public.bersa_mark_extracted_document_validated(uuid)')::text as training_validation_rpc,
        position('application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          in pg_get_functiondef(to_regprocedure('public.bersa_record_extracted_document_v2(text,text,text,text,text,text,text,text,bigint,integer,timestamp with time zone,text,integer,boolean)'))) > 0
          as function_media_types_aligned
    `;
    if (!check?.["table_name"] || !check?.["function_name"] ||
        check?.["original_path_column"] !== true || check?.["ocr_metadata_column"] !== true ||
        check?.["large_source_constraint"] !== true || check?.["large_text_constraint"] !== true ||
        check?.["large_ocr_constraint"] !== true || check?.["extended_media_types"] !== true ||
        check?.["function_media_types_aligned"] !== true ||
        check?.["acquisition_method_column"] !== true || check?.["extraction_pending_column"] !== true ||
        !check?.["acquisition_rpc"] || !check?.["pending_ocr_rpc"] || !check?.["training_validation_rpc"]) {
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
      acquisitionMethodColumn: check["acquisition_method_column"],
      extractionPendingColumn: check["extraction_pending_column"],
      acquisitionRpc: check["acquisition_rpc"],
      pendingOcrRpc: check["pending_ocr_rpc"],
      trainingValidationRpc: check["training_validation_rpc"],
    }));
  });
  console.log("BERSA migrations 0024-0041 applied and verified (including acquisition, rights-gated training, and durable OCR).");
} finally {
  await sql.end({ timeout: 5 });
}
