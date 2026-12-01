-- Routo: phase 3, driver KYC.
--
-- * KYC files live in a private Storage bucket, one folder per driver (D52).
-- * Submitting KYC needs the three driver documents uploaded (D53).
-- * Every change of a driver's, vehicle's or document's review status is
--   written to audit_log, whoever makes it (D54).
--
-- Messages raised with SQLSTATE RT001 are written for people: the apps show
-- them as they are (D56). Every other error is turned into a plain sentence by
-- the app.

-- ---------------------------------------------------------------------------
-- Files
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'kyc-documents',
  'kyc-documents',
  false,
  10 * 1024 * 1024,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- A document row can only point at a file in its own driver's folder, and only
-- one row can point at a given file.
alter table public.driver_documents
  add constraint driver_documents_path_in_own_folder
    check (
      split_part(storage_path, '/', 1) = driver_id::text
      and storage_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp|pdf)$'
    ),
  add constraint driver_documents_storage_path_key unique (storage_path);

-- Whether a KYC document row points at this file. Lets a driver delete an
-- upload that never became a document, and nothing else.
create function private.kyc_file_in_use(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.driver_documents d where d.storage_path = p_path);
$$;

create policy "kyc-documents: drivers upload to their own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'kyc-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.has_role('driver'::public.user_role))
  );

create policy "kyc-documents: drivers read their own, admins read all" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'kyc-documents'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

-- No update policy: an uploaded file is never overwritten. A new photo is a new file.
create policy "kyc-documents: drivers delete their own unused uploads" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'kyc-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not private.kyc_file_in_use(name)
  );

-- ---------------------------------------------------------------------------
-- What a driver may upload
-- ---------------------------------------------------------------------------

create function private.kyc_doc_label(p_type public.kyc_doc_type)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'driving_licence' then 'Driving licence'
    when 'police_verification' then 'Police verification'
    when 'photo' then 'Your photo'
    when 'vehicle_rc' then 'Registration certificate (RC)'
    when 'permit' then 'Permit'
    when 'insurance' then 'Insurance'
  end;
$$;

-- Documents that lapse must say when (the trip check compares the date with
-- the travel date), and nobody uploads one that has already lapsed.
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

  -- Clients upload documents; only an admin reviews them.
  new.status := 'pending';
  new.review_note := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Submitting KYC
-- ---------------------------------------------------------------------------

-- Which of the driver's own documents have no upload that is waiting for
-- review or approved, and still valid today.
create function private.unsubmitted_driver_docs(p_driver_id uuid)
returns public.kyc_doc_type[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(t.doc_type order by t.doc_type), '{}')
  from unnest(array['driving_licence', 'police_verification', 'photo']::public.kyc_doc_type[]) as t (doc_type)
  where not exists (
    select 1
    from public.driver_documents d
    where d.driver_id = p_driver_id
      and d.vehicle_id is null
      and d.doc_type = t.doc_type
      and d.status in ('pending', 'approved')
      and (d.expires_on is null or d.expires_on >= (now() at time zone 'Asia/Kolkata')::date)
  );
$$;

create or replace function private.drivers_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing public.kyc_doc_type[];
begin
  if tg_op = 'INSERT' and new.kyc_status = 'draft' then
    return new;
  end if;

  if tg_op = 'UPDATE' and new.kyc_status is not distinct from old.kyc_status then
    return new;
  end if;

  if new.kyc_status = 'submitted' then
    v_missing := private.unsubmitted_driver_docs(new.user_id);
    if cardinality(v_missing) > 0 then
      raise exception 'Upload these before sending for review: %.',
        (select string_agg(private.kyc_doc_label(m), ', ') from unnest(v_missing) as m)
        using errcode = 'RT001';
    end if;
  end if;

  if new.kyc_status = 'approved' then
    v_missing := private.missing_kyc_docs(new.user_id, null, current_date);
    if cardinality(v_missing) > 0 then
      raise exception 'Driver cannot be approved; documents missing, unapproved or expired: %', v_missing
        using errcode = 'check_violation';
    end if;
  end if;

  if new.kyc_status in ('approved', 'rejected', 'suspended') then
    new.kyc_reviewed_at := now();
    new.kyc_reviewed_by := coalesce((select auth.uid()), new.kyc_reviewed_by);
  end if;

  if new.kyc_status <> 'rejected' then
    new.kyc_rejection_reason := null;
  end if;

  return new;
end;
$$;

-- A rejected vehicle goes back to review when the driver uploads a new
-- document for it: vehicles have no "submit" step of their own.
create function private.driver_documents_reopen_vehicle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.vehicle_id is not null then
    update public.vehicles
    set status = 'pending', review_note = null, reviewed_by = null, reviewed_at = null
    where id = new.vehicle_id
      and status = 'rejected';
  end if;
  return new;
end;
$$;

create trigger driver_documents_30_reopen_vehicle
  after insert on public.driver_documents
  for each row execute function private.driver_documents_reopen_vehicle();

-- ---------------------------------------------------------------------------
-- Audit trail of reviews
-- ---------------------------------------------------------------------------

create function private.audit_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entity text;
  v_id text;
  v_old text;
  v_new text;
  v_note text;
begin
  case tg_table_name
    when 'drivers' then
      v_entity := 'driver';
      v_id := new.user_id::text;
      v_old := old.kyc_status::text;
      v_new := new.kyc_status::text;
      v_note := new.kyc_rejection_reason;
    when 'vehicles' then
      v_entity := 'vehicle';
      v_id := new.id::text;
      v_old := old.status::text;
      v_new := new.status::text;
      v_note := new.review_note;
    when 'driver_documents' then
      v_entity := 'document';
      v_id := new.id::text;
      v_old := old.status::text;
      v_new := new.status::text;
      v_note := new.review_note;
  end case;

  if v_old is not distinct from v_new then
    return new;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, before, after)
  values (
    (select auth.uid()),
    format('kyc.%s.%s', v_entity, v_new),
    tg_table_name,
    v_id,
    jsonb_build_object('status', v_old),
    jsonb_strip_nulls(jsonb_build_object('status', v_new, 'note', v_note))
  );
  return new;
end;
$$;

create trigger drivers_40_audit_review
  after update of kyc_status on public.drivers
  for each row execute function private.audit_review();

create trigger vehicles_40_audit_review
  after update of status on public.vehicles
  for each row execute function private.audit_review();

create trigger driver_documents_40_audit_review
  after update of status on public.driver_documents
  for each row execute function private.audit_review();
