alter table public.events add column slug text unique, add column crop jsonb,
  add column area boolean not null default false,
  add constraint area_is_private check (not area or "locationHidden");

create function public.assign_event_slug() returns trigger language plpgsql set search_path='' as $$
declare base text; n integer := 1;
begin
  new.area := coalesce(new.area,false);
  if tg_op='UPDATE' and old.slug is not null then
    new.slug := old.slug;
    return new;
  end if;
  new.slug := null;
  if new.published then
    base := coalesce(nullif(trim(both '-' from left(regexp_replace(lower(new.title),'[^a-z0-9]+','-','g'),76)),''),'event')
      || '-' || to_char(new.start at time zone new."timeZone",'YYYY-MM-DD');
    perform pg_advisory_xact_lock(hashtextextended(base,0));
    new.slug := base;
    while exists(select from public.events where slug=new.slug or id=new.slug) or new.slug=new.id loop
      n := n+1;
      new.slug := base || '-' || n;
    end loop;
  end if;
  return new;
end $$;
revoke execute on function public.assign_event_slug() from public, anon, authenticated;
create trigger set_event_slug before insert or update on public.events for each row execute function public.assign_event_slug();
update public.events set slug=null where published;

create table public.templates (
  id uuid primary key default gen_random_uuid(), data jsonb not null,
  unique_name text generated always as (lower(data->>'name')) stored unique
);
create table public.featured (
  position int primary key check(position between 1 and 3),
  event_id text unique not null references public.events on delete cascade
);
create table public.event_galleries (
  event_id text primary key references public.events on delete cascade,
  photos jsonb not null check (jsonb_typeof(photos)='array' and jsonb_array_length(photos)<=20)
);
do $$
declare t text;
begin
  foreach t in array array['templates','featured','event_galleries'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
    execute format('create policy "Manage" on public.%I for all to authenticated using (exists(select from public.event_admins)) with check (exists(select from public.event_admins))',t);
  end loop;
end $$;
grant select on public.featured, public.event_galleries to anon;
create policy "Visible pins" on public.featured for select to anon using (
  exists(select from public.events e where e.id=event_id and e."end">now()));
create policy "Past galleries" on public.event_galleries for select to anon using (
  exists(select from public.events e where e.id=event_id and e."end"<=now()));
create policy "Public recap photos" on storage.objects for select to anon using (
  bucket_id='event-media' and exists(select from public.event_galleries g
    where g.photos @> jsonb_build_array(jsonb_build_object('src','/api/media/'||objects.name))));
create view public.home_photos with (security_invoker=true) as
  select images.photo->>'src' as src,images.photo->>'caption' as caption,images.photo->>'alt' as alt
  from public.event_galleries g join public.events e on e.id=g.event_id
    cross join lateral jsonb_array_elements(g.photos) with ordinality as images(photo,ord)
  where images.photo->>'home'='true' and e.published and e."end"<=now() and (e.publish_at is null or e.publish_at<=now())
  order by e.start desc,e.id,ord limit 10;
revoke all on public.home_photos from public,authenticated;
grant select on public.home_photos to anon;

create function public.set_featured(slots text[]) returns void language plpgsql set search_path='' as $$
begin
  if not exists(select from public.event_admins) or cardinality(slots)<>3 then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(145762868);
  if exists(select from unnest(slots) s where s is not null and not exists(
    select from public.events where id=s and published and "end">now())) then
    raise sqlstate 'PT409' using message='Event no longer eligible';
  end if;
  delete from public.featured;
  insert into public.featured select ord,id from unnest(slots) with ordinality as links(id,ord) where id is not null;
end $$;
revoke execute on function public.set_featured(text[]) from public,anon;
grant execute on function public.set_featured(text[]) to authenticated;

create function public.event_area(a jsonb) returns text language sql immutable set search_path='' as $$
  select nullif(trim(a->>'region'),'') || ' · ' || nullif(trim(a->>'city'),'') || ', ' || nullif(trim(a->>'state'),'')
$$;
revoke execute on function public.event_area(jsonb) from public,anon;
grant execute on function public.event_area(jsonb) to authenticated,service_role;
create or replace function public.sync_listing(target text) returns void language sql set search_path = '' as $$
  update public.events e set
    location = case when e.area then coalesce(public.event_area(coalesce(v.data,p.address)), 'Location hidden')
      when e."locationHidden"  then coalesce(nullif(p.label,''),'Location hidden')
      else public.event_address(coalesce(v.data,p.address)) end,
    hosts = (select jsonb_agg(h.data order by l.position) from public.event_people l join public.hosts h on h.id=l.host_id where l.event_id=e.id),
    vendors = (select jsonb_agg(d.data order by l.position) from public.event_people l join public.vendors d on d.id=l.vendor_id where l.event_id=e.id),
    speakers = (select jsonb_agg(s.data order by l.position) from public.event_people l join public.speakers s on s.id=l.speaker_id where l.event_id=e.id),
    updated_at=clock_timestamp()
  from public.event_places p left join public.venues v on v.id=p.venue_id
  where e.id=target and p.event_id=e.id
$$;

create function public.check_event_area() returns trigger language plpgsql set search_path='' as $$
begin
  if new.area and new.published and new.location='Location hidden' then
    raise sqlstate 'PT400' using message='Region, city and state are required.';
  end if;
  return new;
end $$;
revoke execute on function public.check_event_area() from public,anon,authenticated;
create trigger validate_event_area before insert or update on public.events for each row execute function public.check_event_area();

create or replace view public.admin_events with (security_invoker=true) as
  select e.id,e.seed_key,e.title,e.url,e."start",e."end",e."timeZone",e."allDay",e.description,e.summary,e.photo,
    e.agenda,e."registrationClosed",e.recap,e.published,e."locationHidden",e.reminders,e.updated_at,
    p.venue_id,p.address,p.label,
    array(select host_id from public.event_people where event_id=e.id and host_id is not null order by position) hosts,
    array(select vendor_id from public.event_people where event_id=e.id and vendor_id is not null order by position) vendors,
    array(select speaker_id from public.event_people where event_id=e.id and speaker_id is not null order by position) speakers, e.archived_at, e.was_published, e.publish_at, e."whatToExpect", e.slug, e.area, e.crop,
    coalesce((select photos from public.event_galleries where event_id=e.id),'[]') as gallery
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
