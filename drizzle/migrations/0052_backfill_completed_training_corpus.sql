-- The current BERSA-LM laboratory has used this durable corpus identifier
-- since its first persistent imports. Associate legacy completed rows so the
-- post-training cleanup can remove their quarantine originals as well.
UPDATE public.bersa_ai_extracted_documents
SET workflow_corpus_id = 'bersa-general-20261216'
WHERE workflow_completed IS TRUE
  AND workflow_corpus_id IS NULL;
