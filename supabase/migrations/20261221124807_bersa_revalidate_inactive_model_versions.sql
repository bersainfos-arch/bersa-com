-- Permit a new independent quality assessment for an inactive validated version.
-- This never changes the active-model pointer and never accepts active/archived versions.
create or replace function public.bersa_validate_model_version(
  p_model_name text,
  p_version_id text,
  p_validation jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_record jsonb;
begin
  if p_model_name is null or length(p_model_name) not between 1 and 120
     or p_version_id is null or p_version_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$'
     or jsonb_typeof(p_validation) is distinct from 'object'
     or p_validation->>'passed' is distinct from 'true'
     or jsonb_typeof(p_validation->'promotionEligible') is distinct from 'boolean'
     or jsonb_typeof(p_validation->'languageCoverage') is distinct from 'array'
     or jsonb_typeof(p_validation->'dossierCoverage') is distinct from 'array'
     or (case when jsonb_typeof(p_validation->'languageCoverage') = 'array'
          then jsonb_array_length(p_validation->'languageCoverage') else 0 end) < 1
     or (case when jsonb_typeof(p_validation->'dossierCoverage') = 'array'
          then jsonb_array_length(p_validation->'dossierCoverage') else 0 end) < 1
     or coalesce((p_validation->>'validationExamples')::bigint, 0) < 1
     or coalesce((p_validation->>'validationLoss')::numeric, -1) < 0
     or coalesce((p_validation->>'validationPerplexity')::numeric, 0) < 1
     or nullif(btrim(p_validation->>'evaluatedAt'), '') is null then
    raise exception 'A valid BERSA integrity validation report is required';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_validation->'languageCoverage') as coverage(value)
    where jsonb_typeof(value) is distinct from 'string' or btrim(value #>> '{}') = ''
  ) or exists (
    select 1 from jsonb_array_elements(p_validation->'dossierCoverage') as coverage(value)
    where jsonb_typeof(value) is distinct from 'string' or btrim(value #>> '{}') = ''
  ) then
    raise exception 'BERSA validation coverage entries must be non-empty strings';
  end if;

  begin
    perform (p_validation->>'evaluatedAt')::timestamptz;
  exception when others then
    raise exception 'Validation report timestamp must be valid';
  end;

  update public.bersa_ai_model_versions
  set status = 'validated',
      record = record || jsonb_build_object('status', 'validated', 'validation', p_validation),
      updated_at = now()
  where model_name = p_model_name
    and version_id = p_version_id
    and status in ('candidate', 'validated')
  returning record into v_record;

  if v_record is null then
    raise exception 'Only an inactive candidate or validated BERSA version can be validated';
  end if;

  return v_record;
end;
$function$;
