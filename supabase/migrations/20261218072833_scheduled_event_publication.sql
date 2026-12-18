-- Publication is determined at read time, even when no worker is running.
alter table public.events add column publish_at timestamptz,
  add constraint publication_before_start check (publish_at is null or ("start" is not null and publish_at < "start"));

alter policy "Published listings" on public.events
  using (published and (publish_at is null or publish_at <= now()));
alter policy "Read events" on public.events
  using ((published and (publish_at is null or publish_at <= now())) or exists (select 1 from public.event_admins));
alter policy "Published event media" on storage.objects
  using (bucket_id='event-media' and exists (
    select from public.events e where e.published and (e.publish_at is null or e.publish_at <= now()) and
      (e.photo='/api/media/'||objects.name or exists (
        select from jsonb_array_elements(coalesce(e.hosts,'[]') || coalesce(e.vendors,'[]') || coalesce(e.speakers,'[]')) person
        where '/api/media/'||objects.name in (person->>'logo', person->>'portrait')
      ))
  ));

create or replace view public.admin_events with (security_invoker=true) as
  select e.id,e.seed_key,e.title,e.url,e."start",e."end",e."timeZone",e."allDay",e.description,e.summary,e.photo,
    e.agenda,e."registrationClosed",e.recap,e.published,e."locationHidden",e.reminders,e.updated_at,
    p.venue_id,p.address,p.label,
    array(select host_id from public.event_people where event_id=e.id and host_id is not null order by position) hosts,
    array(select vendor_id from public.event_people where event_id=e.id and vendor_id is not null order by position) vendors,
    array(select speaker_id from public.event_people where event_id=e.id and speaker_id is not null order by position) speakers, e.archived_at, e.was_published, e.publish_at
  from public.events e join public.event_places p on e.id=p.event_id;

create or replace function public.save_event(item jsonb) returns text language plpgsql set search_path = '' as $$
declare e public.events; target text; kind text; prior timestamptz;
begin
  if not exists(select from public.event_admins) then raise insufficient_privilege; end if;
  e:=jsonb_populate_record(null::public.events,item - 'hosts' - 'vendors' - 'speakers');
  target:=coalesce(e.id,replace(gen_random_uuid()::text,'-',''));
  if e.id is null then
    insert into public.events(id,title,location,description) values(target,e.title,'','');
  else
    select publish_at into prior from public.events where id=target and updated_at=e.updated_at for update;
    if not found then raise sqlstate 'PT409' using message='Event changed. Reload before saving.'; end if;
  end if;
  -- An older editor must never clear a schedule it cannot display.
  if prior is not null and not (item ? 'publish_at') then
    raise sqlstate 'PT409' using message='Reload to edit this event.';
  end if;
  update public.events set publish_at=e.publish_at,title=e.title,url=e.url,"start"=e."start","end"=e."end","timeZone"=e."timeZone",
    "allDay"=e."allDay",description=e.description,summary=e.summary,photo=e.photo,agenda=e.agenda,
    "registrationClosed"=e."registrationClosed",recap=e.recap,published=false,"locationHidden"=e."locationHidden",
    reminders=e.reminders where id=target;
  insert into public.event_places(event_id,venue_id,address,label)
    values(target,(item->>'venue_id')::uuid,item->'address',item->>'label')
    on conflict(event_id) do update set venue_id=excluded.venue_id,address=excluded.address,label=excluded.label;
  delete from public.event_people where event_id=target;
  foreach kind in array array['host','vendor','speaker'] loop
    execute format('insert into public.event_people(event_id,position,%I)
      select $1,ordinality,value::uuid from jsonb_array_elements_text($2) with ordinality',kind||'_id')
      using target,item->(kind||'s');
  end loop;
  perform public.sync_listing(target);
  update public.events set published=e.published where id=target;
  -- Recheck after syncing linked records, including writes queued behind another transaction.
  if (e.publish_at is not null and (not e.published or e.publish_at <= clock_timestamp()))
     or ((e.publish_at is not null or item->>'from_schedule' = 'true') and prior <= clock_timestamp()) then
    raise sqlstate 'PT409' using message='Publication time passed. Reload before saving.';
  end if;
  return target;
end $$;
