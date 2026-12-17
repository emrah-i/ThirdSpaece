-- Authorization is granted explicitly to a confirmed Auth user, never by email alone.
create table public.event_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.event_admins enable row level security;
revoke all on public.event_admins from public, anon, authenticated;
grant select on public.event_admins to authenticated;
create policy "Check own membership" on public.event_admins for select to authenticated
  using (user_id = (select auth.uid()));

alter table public.events
  add column published boolean not null default true,
  add column "locationHidden" boolean not null default false,
  add column reminders integer[] not null default '{}',
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();
alter table public.events alter column published set default false;
-- An incomplete draft may be saved with just a title.
alter table public.events alter column "start" drop not null, alter column "end" drop not null;
alter table public.events add constraint event_publication check (
  not published or ("start" is not null and "end" is not null and btrim(description) <> '' and btrim(location) <> '')
);
drop policy "Public event listings" on public.events;
create policy "Published listings" on public.events for select to anon, authenticated using (published);
grant insert, update, delete on public.events to authenticated;
create policy "Manage events" on public.events for all to authenticated
  using (exists (select 1 from public.event_admins)) with check (exists (select 1 from public.event_admins));

-- The public event row contains only the display fields. Private addresses and
-- foreign keys never enter the public read path.
create table public.hosts (
  id uuid primary key default gen_random_uuid(), seed_key text unique,
  data jsonb not null check (coalesce(btrim(data->>'name'),'') <> '')
);
create table public.vendors (like public.hosts including all);
create table public.speakers (like public.hosts including all);
create table public.venues (like public.hosts including all);
create table public.event_places (
  event_id text primary key references public.events on delete cascade,
  venue_id uuid references public.venues,
  address jsonb not null default '{}',
  label text not null default ''
);
create index event_places_venue on public.event_places(venue_id);
create table public.event_people (
  event_id text not null references public.events on delete cascade,
  position integer not null,
  host_id uuid references public.hosts,
  vendor_id uuid references public.vendors,
  speaker_id uuid references public.speakers,
  check (num_nonnulls(host_id,vendor_id,speaker_id) = 1),
  unique(event_id,host_id), unique(event_id,vendor_id), unique(event_id,speaker_id)
);
create index people_host on public.event_people(host_id);
create index people_vendor on public.event_people(vendor_id);
create index people_speaker on public.event_people(speaker_id);

do $$
declare t text;
begin
  foreach t in array array['hosts','vendors','speakers','venues','event_places','event_people'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role',t);
    execute format('create policy "Administrator only" on public.%I for all to authenticated using (exists (select 1 from public.event_admins)) with check (exists (select 1 from public.event_admins))',t);
  end loop;
end $$;

create function public.event_address(a jsonb) returns text language sql immutable set search_path = '' as $$
  select concat_ws(', ',nullif(a->>'name',''),nullif(a->>'street',''),nullif(a->>'suite',''),
    nullif(a->>'city',''),nullif(concat_ws(' ',nullif(a->>'state',''),nullif(a->>'zip','')),''),nullif(a->>'country',''))
$$;
revoke execute on function public.event_address from public,anon;
grant execute on function public.event_address to authenticated,service_role;

create function public.sync_listing(target text) returns void language sql set search_path = '' as $$
  update public.events e set
    location = case when e."locationHidden" then coalesce(nullif(p.label,''),'Location hidden')
      else public.event_address(coalesce(v.data,p.address)) end,
    hosts = (select jsonb_agg(h.data order by l.position) from public.event_people l join public.hosts h on h.id=l.host_id where l.event_id=e.id),
    vendors = (select jsonb_agg(d.data order by l.position) from public.event_people l join public.vendors d on d.id=l.vendor_id where l.event_id=e.id),
    speakers = (select jsonb_agg(s.data order by l.position) from public.event_people l join public.speakers s on s.id=l.speaker_id where l.event_id=e.id),
    updated_at=clock_timestamp()
  from public.event_places p left join public.venues v on v.id=p.venue_id
  where e.id=target and p.event_id=e.id
$$;
revoke execute on function public.sync_listing from public,anon;
grant execute on function public.sync_listing to authenticated,service_role;

create function public.sync_directory_events() returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.sync_listing(used.event_id) from (
    select event_id from public.event_people where new.id in (host_id,vendor_id,speaker_id)
    union select event_id from public.event_places where venue_id=new.id
  ) used order by used.event_id;
  return new;
end $$;
revoke execute on function public.sync_directory_events from public,anon,authenticated;
create trigger host_changed after update of data on public.hosts for each row execute function public.sync_directory_events();
create trigger vendor_changed after update of data on public.vendors for each row execute function public.sync_directory_events();
create trigger venue_changed after update of data on public.venues for each row execute function public.sync_directory_events();
create trigger speaker_changed after update of data on public.speakers for each row execute function public.sync_directory_events();

-- Match imported profiles by stable seed identity, even after editorial changes.
create function public.import_event_links() returns void language plpgsql set search_path = '' as $$
declare e public.events; k text; person jsonb; n integer; ref uuid; place jsonb;
begin
  for e in select * from public.events where not exists (select from public.event_places where event_id=events.id) loop
    place := jsonb_build_object('name',split_part(e.location,', ',1),'city',split_part(e.location,', ',2),'state',split_part(e.location,', ',3));
    insert into public.venues(seed_key,data) values (e.location,place) on conflict(seed_key) do nothing;
    insert into public.event_places(event_id,venue_id) select e.id,id from public.venues where seed_key=e.location;
    foreach k in array array['host','vendor','speaker'] loop
      n:=0;
      for person in select value from jsonb_array_elements(to_jsonb(e)->(k||'s')) loop
        execute format('insert into public.%I(seed_key,data) values ($1,$2) on conflict(seed_key) do nothing',k||'s') using person->>'name',person;
        execute format('select id from public.%I where seed_key=$1',k||'s') into ref using person->>'name';
        execute format('insert into public.event_people(event_id,position,%I) values ($1,$2,$3)',k||'_id') using e.id,n,ref;
        n:=n+1;
      end loop;
    end loop;
    perform public.sync_listing(e.id);
  end loop;
end $$;
revoke execute on function public.import_event_links from public,anon,authenticated;
grant execute on function public.import_event_links to service_role;
select public.import_event_links();

create view public.admin_events with (security_invoker=true) as
  select e.id,e.seed_key,e.title,e.url,e."start",e."end",e."timeZone",e."allDay",e.description,e.summary,e.photo,
    e.agenda,e."registrationClosed",e.recap,e.published,e."locationHidden",e.reminders,e.updated_at,
    p.venue_id,p.address,p.label,
    array(select host_id from public.event_people where event_id=e.id and host_id is not null order by position) hosts,
    array(select vendor_id from public.event_people where event_id=e.id and vendor_id is not null order by position) vendors,
    array(select speaker_id from public.event_people where event_id=e.id and speaker_id is not null order by position) speakers
  from public.events e join public.event_places p on e.id=p.event_id;
revoke all on public.admin_events from public,anon,authenticated;
grant select on public.admin_events to authenticated;

create function public.save_event(item jsonb) returns text language plpgsql set search_path = '' as $$
declare e public.events; target text; kind text;
begin
  if not exists(select from public.event_admins) then raise insufficient_privilege; end if;
  e:=jsonb_populate_record(null::public.events,item - 'hosts' - 'vendors' - 'speakers');
  target:=coalesce(e.id,replace(gen_random_uuid()::text,'-',''));
  if e.id is null then
    insert into public.events(id,title,location,description) values(target,e.title,'','');
  else
    perform 1 from public.events where id=target and updated_at=e.updated_at for update;
    if not found then raise sqlstate 'PT409' using message='Event changed. Reload before saving.'; end if;
  end if;
  update public.events set title=e.title,url=e.url,"start"=e."start","end"=e."end","timeZone"=e."timeZone",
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
  return target;
end $$;
revoke execute on function public.save_event from public,anon;
grant execute on function public.save_event to authenticated;

create or replace function public.seed_events(samples jsonb, reset_events boolean default false)
returns integer language plpgsql security invoker set search_path = '' as $$
declare inserted integer;
begin
  if jsonb_array_length(samples) is distinct from 12 or exists (
    select 1 from jsonb_array_elements(samples) s
    where coalesce(s->>'seed_key', '') !~ '^sample-(upcoming-[1-4]|past-[1-8])$'
       or s->>'id' is distinct from s->>'seed_key'
       or coalesce(s->>'description', '') not like 'SAMPLE%'
  ) then raise exception 'Invalid sample set'; end if;
  lock table public.events in share row exclusive mode;
  delete from public.events where reset_events or seed_key is not null;
  insert into public.events
    select (jsonb_populate_record(null::public.events, value || jsonb_build_object(
      'published',true,'locationHidden',false,'reminders',jsonb_build_array(),'created_at',now(),'updated_at',now()))).*
    from jsonb_array_elements(samples);
  get diagnostics inserted = row_count;
  perform public.import_event_links();
  return inserted;
end;
$$;
revoke execute on function public.seed_events(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.seed_events(jsonb, boolean) to service_role;

-- The portal creates this private bucket via the Storage API on first use.
create policy "Create event media bucket" on storage.buckets for insert to authenticated
  with check (id='event-media' and name=id and not public and file_size_limit<=5242880
    and allowed_mime_types <@ array['image/jpeg','image/png','image/webp']::text[]
    and exists(select from public.event_admins));
create policy "Check event media bucket" on storage.buckets for select to authenticated
  using (id='event-media' and exists(select from public.event_admins));
create policy "Upload event media" on storage.objects for insert to authenticated
  with check (bucket_id='event-media' and name ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$' and exists(select from public.event_admins));
create policy "Admin event media" on storage.objects for select to authenticated
  using (bucket_id='event-media' and exists(select from public.event_admins));
create policy "Published event media" on storage.objects for select to anon, authenticated
  using (bucket_id='event-media' and exists (
    select from public.events e where e.published and
      (e.photo='/api/media/'||objects.name or exists (
        select from jsonb_array_elements(coalesce(e.hosts,'[]') || coalesce(e.vendors,'[]') || coalesce(e.speakers,'[]')) person
        where '/api/media/'||objects.name in (person->>'logo', person->>'portrait')
      ))
  ));
