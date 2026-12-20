-- Correct legacy rows that were previously marked trainable despite a
-- pending or partial OCR state. Preserve their originals for manual resumption.
UPDATE public.bersa_ai_extracted_documents
SET extraction_incomplete = true,
    training_eligible = false
WHERE ocr_partial IS TRUE
   OR extraction_pending IS TRUE
   OR extraction_incomplete IS TRUE;
