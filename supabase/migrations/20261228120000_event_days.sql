-- Multi-day events list each day as {"start","end"} instants. "start" and "end" stay the first start and last end.
-- Unfinished drafts keep the typed {"date","start","end"} fields instead. Finished single-day events leave this empty.
alter table public.events add column days jsonb
  constraint event_days_list check (jsonb_typeof(days) = 'array' and jsonb_array_length(days) between 1 and 31);

create or replace view public.admin_events with (security_invoker=true) as
  select e.id,e.seed_key,e.title,e.url,e."start",e."end",e."timeZone",e."allDay",e.description,e.summary,e.photo,
    e.agenda,e."registrationClosed",e.recap,e.published,e."locationHidden",e.reminders,e.updated_at,
    p.venue_id,p.address,p.label,
    array(select host_id from public.event_people where event_id=e.id and host_id is not null order by position) hosts,
    array(select vendor_id from public.event_people where event_id=e.id and vendor_id is not null order by position) vendors,
    array(select speaker_id from public.event_people where event_id=e.id and speaker_id is not null order by position) speakers, e.archived_at, e.was_published, e.publish_at, e."whatToExpect", e.slug, e.area, e.crop,
    coalesce((select photos from public.event_galleries where event_id=e.id),'[]') as gallery,
    array(select collaborator_id from public.event_people where event_id=e.id and collaborator_id is not null order by position) collaborators,
    coalesce((select jsonb_object_agg(collaborator_id,collaborator_role) from public.event_people
      where event_id=e.id and collaborator_role is not null),'{}') as "collaboratorRoles",
    e.created_by, e.location,
    jsonb_build_object('hosts',e.hosts,'vendors',e.vendors,'collaborators',e.collaborators,'speakers',e.speakers) as credits, e.days
  from public.events e join public.event_places p on e.id=p.event_id;

create or replace function public.save_event(item jsonb) returns text language plpgsql set search_path = '' as $$
declare e public.events; target text; kind text; prior timestamptz;
begin
  -- Row level security decides which rows may change. These checks turn a silent miss into a clear refusal.
  if not (admin_private.can('events.create') or admin_private.can('events.update')) then raise insufficient_privilege; end if;
  e:=jsonb_populate_record(null::public.events,item - 'hosts' - 'vendors' - 'speakers' - 'collaborators');
  target:=coalesce(e.id,replace(gen_random_uuid()::text,'-',''));
  if exists(select from public.events where id=target) and not admin_private.can_edit_event(target) then
    raise insufficient_privilege;
  end if;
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
  if not (item ? 'area') and exists(select from public.events where id=target and area) then
    raise sqlstate 'PT409' using message='Reload to edit this event.';
  end if;
  if not (item ? 'days') and exists(select from public.events where id=target and days is not null) then
    raise sqlstate 'PT409' using message='Reload to edit this event.';
  end if;
  if item ? 'gallery' then
    insert into public.event_galleries(event_id,photos) values(target,item->'gallery')
      on conflict(event_id) do update set photos=excluded.photos;
  end if;
  update public.events set area=coalesce(e.area,false),crop=case when item ? 'crop' then e.crop else crop end,
    publish_at=e.publish_at,title=e.title,url=e.url,"start"=e."start","end"=e."end","timeZone"=e."timeZone",
    "allDay"=e."allDay",description=e.description,summary=e.summary,photo=e.photo,agenda=e.agenda,
    "registrationClosed"=e."registrationClosed",recap=e.recap,published=false,"locationHidden"=e."locationHidden" or coalesce(e.area,false),
    "whatToExpect"=case when item ? 'whatToExpect' then nullif(btrim(e."whatToExpect"),'') else "whatToExpect" end,
    reminders=e.reminders,days=case when jsonb_typeof(e.days)='array' then e.days end where id=target;
  insert into public.event_places(event_id,venue_id,address,label)
    values(target,(item->>'venue_id')::uuid,item->'address',item->>'label')
    on conflict(event_id) do update set venue_id=excluded.venue_id,address=excluded.address,label=excluded.label;
  -- Older editors omit the credits. Only an explicit list can replace them.
  delete from public.event_people where event_id=target and (collaborator_id is null or item ? 'collaborators');
  insert into public.event_people(event_id,position,collaborator_id,collaborator_role)
    select target,ordinality,value::uuid,nullif(btrim(item->'collaboratorRoles'->>value),'')
    from jsonb_array_elements_text(item->'collaborators') with ordinality;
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
