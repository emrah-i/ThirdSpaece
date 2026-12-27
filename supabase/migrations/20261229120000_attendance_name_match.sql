-- The name shown for a guest, ready to compare. It follows `profileOf` in src/shared/attendance.ts:
-- Luma's full name stands in when it sends no parts, and edits replace either part.
create function admin_private.attendee_name(imported jsonb, edits jsonb) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim(lower(regexp_replace(
    coalesce(edits->>'firstName', case when has_parts then imported->>'firstName' else split_part(display,' ',1) end, '') || ' ' ||
    coalesce(edits->>'lastName', case when has_parts then imported->>'lastName' else substr(display,length(split_part(display,' ',1))+2) end, ''),
    '\s+',' ','g'))),'')
  from (select
    coalesce(imported->>'firstName','') <> '' or coalesce(imported->>'lastName','') <> '' as has_parts,
    btrim(regexp_replace(coalesce(imported->>'displayName',''),'\s+',' ','g')) as display) as source
$$;
revoke all on function admin_private.attendee_name(jsonb, jsonb) from public, anon;
grant execute on function admin_private.attendee_name(jsonb, jsonb) to authenticated;

-- Same inputs as before, so the previous release keeps working. Edits are never written here, so they always survive a sync.
create or replace function public.sync_event_attendance(
  p_event text, p_luma text, p_started timestamptz, p_check_ins_only boolean, p_guests jsonb
) returns void language plpgsql set search_path = '' as $$
declare
  settings public.event_attendance_settings;
  guest record;
  target uuid;
  email text;
  namesakes jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || p_event, 0));
  select * into settings from public.event_attendance_settings where event_id=p_event;
  if settings.luma_event->>'id' is distinct from p_luma
    or p_started < greatest(settings.guests_synced_at, settings.check_ins_synced_at) then
    raise sqlstate 'PT409' using message='The Luma roster changed. Refresh before syncing again.';
  end if;

  -- Manual entries with a first and last name but no email, when one person on each list has that name.
  select coalesce(jsonb_object_agg(roster.name, roster.id), '{}') into namesakes
    from (
      select name, (array_agg(id))[1] as id from (
        select id, admin_private.attendee_name(imported, edits) as name,
          luma_guest_id is null
            and coalesce(btrim(coalesce(edits->>'firstName', imported->>'firstName')),'') <> ''
            and coalesce(btrim(coalesce(edits->>'lastName', imported->>'lastName')),'') <> ''
            and coalesce(btrim(coalesce(edits->>'email', imported->>'email')),'') = '' as eligible
        from public.event_attendees where event_id=p_event
      ) as named
      where name is not null group by name having count(*)=1 and bool_and(eligible)
    ) as roster
    join (
      select admin_private.attendee_name(g->'profile', '{}') as name
      from jsonb_array_elements(p_guests) g group by 1 having count(*)=1
    ) as luma using (name);

  for guest in select * from jsonb_to_recordset(p_guests)
    as g(id text, status text, checked_in_at timestamptz, profile jsonb)
  loop
    update public.event_attendees
       set imported=case when p_check_ins_only then imported else guest.profile end,
           luma_status=case when p_check_ins_only then luma_status else guest.status end,
           luma_checked_in_at=guest.checked_in_at
     where event_id=p_event and luma_guest_id=guest.id;
    if found or (p_check_ins_only and guest.checked_in_at is null) then continue; end if;

    -- Link manual entries only when the email identifies one person on each list.
    email := lower(nullif(guest.profile->>'email', ''));
    select case when count(*)=1 and count(luma_guest_id)=0 then (array_agg(id))[1] end into target
      from public.event_attendees
      where event_id=p_event and lower(coalesce(edits->>'email', imported->>'email'))=email
        and (select count(*) from jsonb_array_elements(p_guests) g
          where lower(g->'profile'->>'email')=email)=1;
    -- Without a match by email, the full name can identify them.
    target := coalesce(target, (namesakes->>admin_private.attendee_name(guest.profile, '{}'))::uuid);

    if target is not null then
      update public.event_attendees set luma_guest_id=guest.id, luma_status=guest.status,
        luma_checked_in_at=guest.checked_in_at, imported=guest.profile where id=target;
    else
      insert into public.event_attendees(id, event_id, luma_guest_id, luma_status, luma_checked_in_at, imported)
        values(gen_random_uuid(), p_event, guest.id, guest.status, guest.checked_in_at, guest.profile);
    end if;
  end loop;

  -- An omitted guest is no longer on the current roster. Keep the row and local history.
  update public.event_attendees as attendee
    set luma_status=case when p_check_ins_only then luma_status else 'not_listed' end,
        luma_checked_in_at=null
    where event_id=p_event and luma_guest_id is not null
      and not exists (select from jsonb_array_elements(p_guests) g where g->>'id'=attendee.luma_guest_id);
  update public.event_attendance_settings
    set guests_synced_at=case when p_check_ins_only then guests_synced_at else p_started end,
        check_ins_synced_at=p_started
    where event_id=p_event;
end
$$;
