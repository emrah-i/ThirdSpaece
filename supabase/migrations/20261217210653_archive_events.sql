alter table public.events add column archived_at timestamptz, add column was_published boolean,
  add constraint archive_visibility check (
    (archived_at is null and was_published is null) or
    (archived_at is not null and was_published is not null and not published)
  );

-- Enforce the same transitions for the API and direct authenticated PostgREST writes.
create function public.guard_event_archive() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- The service-role seed RPC still replaces its samples and supports explicit resets.
    if current_user = 'authenticated' and old.archived_at is null and old."end" <= now() then
      raise sqlstate 'PT409' using message = 'Archive this past event before deleting it.';
    end if;
    return old;
  end if;
  if new.archived_at is distinct from old.archived_at then
    if (to_jsonb(new) - 'archived_at') <> (to_jsonb(old) - 'archived_at') then
      raise sqlstate 'PT409' using message = 'Archive or restore separately from editing.';
    end if;
    if new.archived_at is null then
      new.published := old.was_published;
      new.was_published := null;
    else
      if old.archived_at is not null or old."end" is null or old."end" > now() then
        raise sqlstate 'PT409' using message = 'Only ended events may be archived.';
      end if;
      new.archived_at := clock_timestamp();
      new.was_published := old.published;
      new.published := false;
    end if;
    new.updated_at := clock_timestamp();
  elsif old.archived_at is not null and pg_trigger_depth() = 1 then
    -- Shared directory triggers can still refresh the derived public listing.
    raise sqlstate 'PT409' using message = 'Restore this event before editing it.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_event_archive from public, anon, authenticated;
create trigger guard_event_archive before update or delete on public.events
  for each row execute function public.guard_event_archive();

create or replace view public.admin_events with (security_invoker=true) as
  select e.id,e.seed_key,e.title,e.url,e."start",e."end",e."timeZone",e."allDay",e.description,e.summary,e.photo,
    e.agenda,e."registrationClosed",e.recap,e.published,e."locationHidden",e.reminders,e.updated_at,
    p.venue_id,p.address,p.label,
    array(select host_id from public.event_people where event_id=e.id and host_id is not null order by position) hosts,
    array(select vendor_id from public.event_people where event_id=e.id and vendor_id is not null order by position) vendors,
    array(select speaker_id from public.event_people where event_id=e.id and speaker_id is not null order by position) speakers, e.archived_at, e.was_published
  from public.events e join public.event_places p on e.id=p.event_id;
