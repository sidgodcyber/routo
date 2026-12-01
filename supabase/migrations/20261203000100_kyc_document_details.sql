-- Routo: details asked for with KYC documents, from the first phone test (D68).
--
-- * A driving licence must carry its number.
-- * A police verification certificate must carry the date it was issued, and
--   the review page flags certificates older than a set number of months.
--
-- Messages raised with SQLSTATE RT001 are shown to drivers as they are (D56).

alter table public.platform_settings
  add column police_verification_max_age_months integer not null default 6,
  add constraint platform_settings_police_age_range check (police_verification_max_age_months between 1 and 36);

alter table public.driver_documents
  add column issued_on date,
  add constraint driver_documents_issued_before_expiry
    check (issued_on is null or expires_on is null or issued_on <= expires_on);

create or replace function private.driver_documents_client_guard()
returns trigger
language plpgsql
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not private.is_client() or private.is_admin() then
    return new;
  end if;

  if new.doc_type in ('driving_licence', 'permit', 'insurance') and new.expires_on is null then
    raise exception '% needs its expiry date.', private.kyc_doc_label(new.doc_type)
      using errcode = 'RT001';
  end if;

  if new.expires_on is not null and new.expires_on < v_today then
    raise exception '% has already expired. Upload the current one.', private.kyc_doc_label(new.doc_type)
      using errcode = 'RT001';
  end if;

  if new.doc_type = 'driving_licence' and nullif(btrim(new.doc_number), '') is null then
    raise exception 'Enter the licence number printed on your driving licence.'
      using errcode = 'RT001';
  end if;

  if new.doc_type = 'police_verification' and new.issued_on is null then
    raise exception 'Police verification needs the date it was issued.'
      using errcode = 'RT001';
  end if;

  if new.issued_on is not null and new.issued_on > v_today then
    raise exception 'The issue date of the % cannot be in the future.', lower(private.kyc_doc_label(new.doc_type))
      using errcode = 'RT001';
  end if;

  -- Clients upload documents; only an admin reviews them.
  new.status := 'pending';
  new.review_note := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end;
$$;
