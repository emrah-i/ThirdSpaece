create table public.event_attendance_settings (
  event_id text primary key references public.events on delete cascade,
  luma_event jsonb not null check (
    jsonb_typeof(luma_event) = 'object' and coalesce(luma_event->>'id', '') ~ '^evt-[A-Za-z0-9_-]+$'
  ),
  guests_synced_at timestamptz,
  check_ins_synced_at timestamptz
);

create table public.event_attendees (
  id uuid primary key,
  event_id text not null references public.events on delete cascade,
  luma_guest_id text,
  luma_status text,
  luma_checked_in_at timestamptz,
  manual_checked_in_at timestamptz,
  manual_added boolean not null default false,
  imported jsonb not null default '{}' check (jsonb_typeof(imported) = 'object'),
  edits jsonb not null default '{}' check (jsonb_typeof(edits) = 'object'),
  unique (event_id, luma_guest_id)
);

do $$
declare t text;
begin
  foreach t in array array['event_attendance_settings', 'event_attendees'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy "Attendance administrators" on public.%I for all to authenticated using (exists (select from public.event_admins)) with check (exists (select from public.event_admins))', t);
  end loop;
end
$$;

create function public.link_luma_event(p_event text, p_link jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || p_event, 0));
  insert into public.event_attendance_settings as s(event_id, luma_event) values(p_event, p_link)
    on conflict(event_id) do update set luma_event=excluded.luma_event
    where s.luma_event->>'id'=excluded.luma_event->>'id'
       or (s.guests_synced_at is null and s.check_ins_synced_at is null);
  if not found then
    raise sqlstate 'PT409' using message='This event already has a synced Luma roster.';
  end if;
end
$$;

create function public.save_event_attendee(
  p_event text, p_id uuid, p_new boolean, p_edits jsonb, p_attended boolean
) returns void language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || p_event, 0));
  if p_new then
    insert into public.event_attendees(id, event_id, manual_added, manual_checked_in_at, edits)
      select p_id, id, true, case when "end" <= now() then now() end, p_edits
      from public.events where id=p_event
      on conflict(id) do nothing;
    if not found and not exists(select from public.event_attendees where event_id=p_event and id=p_id) then
      raise sqlstate 'PT404' using message='Event no longer exists.';
    end if;
  else
    update public.event_attendees
      set edits=edits || p_edits,
          manual_checked_in_at=case
            when p_attended is true then coalesce(manual_checked_in_at, now())
            when p_attended is false then null
            else manual_checked_in_at
          end
      where event_id=p_event and id=p_id;
    if not found then raise sqlstate 'PT404' using message='Attendee not found.'; end if;
  end if;
end
$$;

create function public.sync_event_attendance(
  p_event text, p_luma text, p_started timestamptz, p_check_ins_only boolean, p_guests jsonb
) returns void language plpgsql set search_path = '' as $$
declare
  settings public.event_attendance_settings;
  guest record;
  target uuid;
  email text;
begin
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || p_event, 0));
  select * into settings from public.event_attendance_settings where event_id=p_event;
  if settings.luma_event->>'id' is distinct from p_luma
    or p_started < greatest(settings.guests_synced_at, settings.check_ins_synced_at) then
    raise sqlstate 'PT409' using message='The Luma roster changed. Refresh before syncing again.';
  end if;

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

revoke execute on function public.link_luma_event(text, jsonb),
  public.save_event_attendee(text, uuid, boolean, jsonb, boolean),
  public.sync_event_attendance(text, text, timestamptz, boolean, jsonb) from public, anon;
grant execute on function public.link_luma_event(text, jsonb),
  public.save_event_attendee(text, uuid, boolean, jsonb, boolean),
  public.sync_event_attendance(text, text, timestamptz, boolean, jsonb) to authenticated;
