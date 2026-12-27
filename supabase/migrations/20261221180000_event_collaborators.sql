create table public.collaborators (like public.hosts including all);
alter table public.collaborators enable row level security;
revoke all on public.collaborators from public, anon, authenticated;
grant select, insert, update, delete on public.collaborators to authenticated, service_role;
create policy "Administrator only" on public.collaborators for all to authenticated
  using (exists (select 1 from public.event_admins))
  with check (exists (select 1 from public.event_admins));

alter table public.events add column collaborators jsonb check (jsonb_typeof(collaborators) = 'array');
alter table public.event_people
  add column collaborator_id uuid references public.collaborators,
  add column collaborator_role text,
  drop constraint event_people_check,
  add constraint one_person check (num_nonnulls(host_id,vendor_id,speaker_id,collaborator_id) = 1),
  add constraint collaborator_role_valid check (
    collaborator_role is null or (collaborator_id is not null and length(collaborator_role) <= 250)),
  add unique(event_id,collaborator_id);
create index people_collaborator on public.event_people(collaborator_id);

alter policy "Published event media" on storage.objects
  using (bucket_id='event-media' and exists (
    select from public.events e where e.published and (e.publish_at is null or e.publish_at <= now()) and
      (e.photo='/api/media/'||objects.name or exists (
        select from jsonb_array_elements(coalesce(e.hosts,'[]') || coalesce(e.vendors,'[]') || coalesce(e.speakers,'[]') || coalesce(e.collaborators,'[]')) person
        where '/api/media/'||objects.name in (person->>'logo', person->>'portrait')
      ))
  ));

create or replace function public.sync_listing(target text) returns void language sql set search_path = '' as $$
  update public.events e set
    location = case when e.area then coalesce(public.event_area(coalesce(v.data,p.address)), 'Location hidden')
      when e."locationHidden"  then coalesce(nullif(p.label,''),'Location hidden')
      else public.event_address(coalesce(v.data,p.address)) end,
    hosts = (select jsonb_agg(h.data order by l.position) from public.event_people l join public.hosts h on h.id=l.host_id where l.event_id=e.id),
    vendors = (select jsonb_agg(d.data order by l.position) from public.event_people l join public.vendors d on d.id=l.vendor_id where l.event_id=e.id),
    collaborators = (select jsonb_agg(c.data || jsonb_build_object('role',l.collaborator_role) order by l.position)
      from public.event_people l join public.collaborators c on c.id=l.collaborator_id where l.event_id=e.id),
    speakers = (select jsonb_agg(s.data order by l.position) from public.event_people l join public.speakers s on s.id=l.speaker_id where l.event_id=e.id),
    updated_at=clock_timestamp()
  from public.event_places p left join public.venues v on v.id=p.venue_id
  where e.id=target and p.event_id=e.id
$$;

create or replace function public.sync_directory_events() returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.sync_listing(used.event_id) from (
    select event_id from public.event_people where new.id in (host_id,vendor_id,speaker_id,collaborator_id)
    union select event_id from public.event_places where venue_id=new.id
  ) used order by used.event_id;
  return new;
end $$;
create trigger collaborator_changed after update of data on public.collaborators
  for each row execute function public.sync_directory_events();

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
      where event_id=e.id and collaborator_role is not null),'{}') as "collaboratorRoles"
  from public.events e join public.event_places p on e.id=p.event_id;

create or replace function public.save_event(item jsonb) returns text language plpgsql set search_path = '' as $$
declare e public.events; target text; kind text; prior timestamptz;
begin
  if not exists(select from public.event_admins) then raise insufficient_privilege; end if;
  e:=jsonb_populate_record(null::public.events,item - 'hosts' - 'vendors' - 'speakers' - 'collaborators');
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
  if not (item ? 'area') and exists(select from public.events where id=target and area) then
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
    reminders=e.reminders where id=target;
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
