-- Routo: keep personal data out of the audit log (D62).
--
-- audit_log is append-only, so nothing written to it can ever be erased. It
-- therefore holds only IDs, statuses and roles: never a name, phone number,
-- email or document detail. A reviewer's free-text reason can mention any of
-- those, so it is kept in review_notes, linked to its audit entry and to the
-- person it is about, where a deletion request can remove it.

-- ---------------------------------------------------------------------------
-- Review reasons
-- ---------------------------------------------------------------------------

create table public.review_notes (
  audit_id bigint primary key references public.audit_log (id) on delete restrict,
  -- The driver the reason is about: what an erasure deletes by.
  subject_id uuid not null references public.profiles (id) on delete restrict,
  note text not null,
  created_at timestamptz not null default now()
);

create index review_notes_subject_idx on public.review_notes (subject_id);

alter table public.review_notes enable row level security;

-- Written only by the review trigger below; removed only by the service role
-- when someone's data is erased. Admins read them.
revoke all on public.review_notes from anon, authenticated;
grant select on public.review_notes to authenticated;

create policy "review_notes: admin reads" on public.review_notes
  for select to authenticated
  using ((select private.is_admin()));

create or replace function private.audit_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entity text;
  v_id text;
  v_subject uuid;
  v_old text;
  v_new text;
  v_note text;
  v_audit_id bigint;
begin
  case tg_table_name
    when 'drivers' then
      v_entity := 'driver';
      v_id := new.user_id::text;
      v_subject := new.user_id;
      v_old := old.kyc_status::text;
      v_new := new.kyc_status::text;
      v_note := new.kyc_rejection_reason;
    when 'vehicles' then
      v_entity := 'vehicle';
      v_id := new.id::text;
      v_subject := new.driver_id;
      v_old := old.status::text;
      v_new := new.status::text;
      v_note := new.review_note;
    when 'driver_documents' then
      v_entity := 'document';
      v_id := new.id::text;
      v_subject := new.driver_id;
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
    jsonb_build_object('status', v_new)
  )
  returning id into v_audit_id;

  if nullif(btrim(v_note), '') is not null then
    insert into public.review_notes (audit_id, subject_id, note)
    values (v_audit_id, v_subject, v_note);
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- What an audit entry may contain
-- ---------------------------------------------------------------------------

-- The keys an entry's before and after may use. Adding one is a deliberate
-- change here, so personal data cannot slip into the log by accident.
create function private.audit_keys_allowed(p_value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value is null
    or (
      jsonb_typeof(p_value) = 'object'
      and not exists (
        select 1
        from jsonb_object_keys(p_value) as k
        where k not in ('status', 'role', 'created_user', 'source')
      )
    );
$$;

-- NOT VALID: entries written before this migration stay as they are (the log
-- is append-only); every new entry is checked.
alter table public.audit_log
  add constraint audit_log_no_personal_data
    check (private.audit_keys_allowed(before) and private.audit_keys_allowed(after))
    not valid;
