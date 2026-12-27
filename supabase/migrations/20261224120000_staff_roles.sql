-- Roles for staff accounts. The database is the authority: the Worker and portal only mirror these rules.
-- Apply after event_collaborators and event_attendance. It also enforces MFA for every administrator query,
-- so it replaces require_admin_mfa on projects where that migration was never applied.

-- The existing administrator becomes the Owner. Nobody can be added through the API, and only one can exist.
create unique index single_owner on public.event_admins ((true));
alter policy "Check own membership" on public.event_admins
  using (user_id = (select auth.uid()) and (select auth.jwt()->>'aal') = 'aal2');

-- Keep this list and expand_permissions() in step with src/shared/permissions.ts.
create function admin_private.all_permissions() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'events.create','events.read','events.update','events.delete','events.publish',
    'attendees.create','attendees.read','attendees.update','attendees.delete',
    'hosts.create','hosts.read','hosts.update','hosts.delete',
    'vendors.create','vendors.read','vendors.update','vendors.delete',
    'collaborators.create','collaborators.read','collaborators.update','collaborators.delete',
    'venues.create','venues.read','venues.update','venues.delete',
    'speakers.create','speakers.read','speakers.update','speakers.delete',
    'templates.create','templates.read','templates.update','templates.delete'
  ]
$$;

-- Add the read access each permission depends on, and return the list in a stable order.
create function admin_private.expand_permissions(chosen text[]) returns text[]
language sql immutable set search_path = '' as $$
  with granted as (
    select p from unnest(chosen) p
    union select split_part(p, '.', 1) || '.read' from unnest(chosen) p
    union select 'events.read' from unnest(chosen) p where p like 'attendees.%'
    union select kind || '.read' from unnest(chosen) p,
      unnest(array['hosts','vendors','collaborators','venues','speakers']) kind
      where p in ('events.create','events.update','templates.create','templates.update')
  )
  select coalesce(array_agg(p order by ord), '{}')
  from unnest(admin_private.all_permissions()) with ordinality as known(p, ord)
  where p in (select granted.p from granted)
$$;

create table public.staff_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> '' and length(name) <= 60),
  description text not null default '' check (length(description) <= 200),
  permissions text[] not null default '{}'
);
create unique index staff_roles_name on public.staff_roles (lower(name));

create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 120),
  email text not null check (email = lower(email)),
  role_id uuid not null references public.staff_roles on delete restrict,
  active boolean not null default true,
  -- Sessions issued before this moment no longer count, even if their token has not expired.
  access_from timestamptz not null default '-infinity',
  created_at timestamptz not null default now()
);
create unique index staff_email on public.staff (email);
create index staff_role on public.staff (role_id);

create function public.check_staff_role() returns trigger language plpgsql set search_path = '' as $$
begin
  if array_position(new.permissions, null) is not null
    or not new.permissions <@ admin_private.all_permissions() then
    raise sqlstate 'PT400' using message = 'Unknown permission.';
  end if;
  new.permissions := admin_private.expand_permissions(new.permissions);
  return new;
end $$;
create trigger check_staff_role before insert or update on public.staff_roles
  for each row execute function public.check_staff_role();

create function public.check_staff() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select from public.event_admins where user_id = new.user_id) then
    raise sqlstate 'PT409' using message = 'The Owner already has full access.';
  end if;
  if tg_op = 'UPDATE' and old.active and not new.active then new.access_from := now(); end if;
  return new;
end $$;
create trigger check_staff before insert or update on public.staff
  for each row execute function public.check_staff();
revoke execute on function public.check_staff_role(), public.check_staff() from public, anon, authenticated;

-- The caller's membership, whatever their assurance level. Never granted: use the functions below.
create function admin_private.member()
returns table (owner boolean, name text, role text, permissions text[])
language sql stable security definer set search_path = '' as $$
  select true, 'Owner', 'Owner', admin_private.all_permissions()
    from public.event_admins where user_id = auth.uid()
  union all
  select false, s.name, r.name, r.permissions
    from public.staff s join public.staff_roles r on r.id = s.role_id
    where s.user_id = auth.uid() and s.active
      and to_timestamp((auth.jwt()->>'iat')::bigint) >= date_trunc('second', s.access_from)
$$;
create function admin_private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false) and exists (select from admin_private.member() m where m.owner)
$$;
create function admin_private.can(permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false)
    and exists (select from admin_private.member() m where permission = any(m.permissions))
$$;
-- Images are shared by events, templates and directories, but not by attendees.
create function admin_private.can_upload() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false) and exists (
    select from admin_private.member() m, unnest(m.permissions) p
    where p ~ '\.(create|update)$' and p not like 'attendees.%')
$$;
create function admin_private.can_view_media() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false)
    and exists (select from admin_private.member() m where cardinality(m.permissions) > 0)
$$;

alter table public.events add column created_by uuid references auth.users(id) on delete set null;
create index events_created_by on public.events (created_by);

-- People who can only create events keep working on their own. Published events always need events.publish.
create function admin_private.can_edit_event(target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.events e where e.id = target
      and (admin_private.can('events.update')
        or (admin_private.can('events.create') and e.created_by = auth.uid()))
      and (not e.published or admin_private.can('events.publish')))
$$;

-- Same results as before for the Owner, so the previous Worker release keeps working.
create or replace function admin_private.assurance() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.jwt()->>'aal' = 'aal2' then 'aal2'
    when auth.jwt()->>'aal' = 'aal1'
      and (auth.jwt()->>'iat')::bigint > extract(epoch from now()) - 300 then 'aal1'
  end from admin_private.member()
$$;
create function admin_private.session() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case admin_private.assurance()
    when 'aal2' then (select jsonb_build_object('assurance', 'aal2', 'id', auth.uid(), 'owner', m.owner,
      'name', m.name, 'role', m.role, 'permissions', m.permissions) from admin_private.member() m)
    when 'aal1' then jsonb_build_object('assurance', 'aal1')
  end
$$;
create function public.admin_session() returns jsonb
language sql stable security invoker set search_path = '' as $$ select admin_private.session() $$;

-- "ready" is false until the person has finished setting up an authenticator.
create function admin_private.staff_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not admin_private.is_owner() then raise insufficient_privilege; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.user_id, 'name', s.name, 'email', s.email,
    'role_id', s.role_id, 'active', s.active, 'ready', exists (select from auth.mfa_factors f
      where f.user_id = s.user_id and f.factor_type = 'totp' and f.status = 'verified')) order by lower(s.name), s.email)
    from public.staff s), '[]');
end $$;
create function public.staff_list() returns jsonb
language sql stable security invoker set search_path = '' as $$ select admin_private.staff_list() $$;

revoke all on function admin_private.all_permissions(), admin_private.expand_permissions(text[]),
  admin_private.member(), admin_private.is_owner(), admin_private.can(text), admin_private.can_upload(),
  admin_private.can_view_media(), admin_private.can_edit_event(text), admin_private.session(),
  admin_private.staff_list(), public.admin_session(), public.staff_list() from public, anon;
grant execute on function admin_private.all_permissions(), admin_private.expand_permissions(text[]),
  admin_private.is_owner(), admin_private.can(text), admin_private.can_upload(), admin_private.can_view_media(),
  admin_private.can_edit_event(text), admin_private.session(), admin_private.staff_list(),
  public.admin_session(), public.staff_list() to authenticated;

do $$
declare t text;
begin
  -- Accounts and roles: Owner only.
  foreach t in array array['staff','staff_roles'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "Owner only" on public.%I for all to authenticated
      using ((select admin_private.is_owner())) with check ((select admin_private.is_owner()))', t);
  end loop;

  -- One permission per operation.
  drop policy "Attendance administrators" on public.event_attendees;
  drop policy "Manage" on public.templates;
  foreach t in array array['hosts','vendors','collaborators','venues','speakers'] loop
    execute format('drop policy "Administrator only" on public.%I', t);
  end loop;
  grant delete on public.event_attendees to authenticated;
  foreach t in array array['hosts','vendors','collaborators','venues','speakers','templates','event_attendees'] loop
    execute format('create policy "Create" on public.%I for insert to authenticated with check ((select admin_private.can(%L)))',
      t, replace(t, 'event_', '') || '.create');
    execute format('create policy "Read" on public.%I for select to authenticated using ((select admin_private.can(%L)))',
      t, replace(t, 'event_', '') || '.read');
    execute format('create policy "Update" on public.%I for update to authenticated
      using ((select admin_private.can(%L))) with check ((select admin_private.can(%2$L)))',
      t, replace(t, 'event_', '') || '.update');
    execute format('create policy "Delete" on public.%I for delete to authenticated using ((select admin_private.can(%L)))',
      t, replace(t, 'event_', '') || '.delete');
  end loop;

  -- An event's private details follow the event itself.
  drop policy "Administrator only" on public.event_places;
  drop policy "Administrator only" on public.event_people;
  drop policy "Manage" on public.event_galleries;
  foreach t in array array['event_places','event_people','event_galleries'] loop
    execute format('create policy "Read" on public.%I for select to authenticated using ((select admin_private.can(''events.read'')))', t);
    execute format('create policy "Create" on public.%I for insert to authenticated with check (admin_private.can_edit_event(event_id))', t);
    execute format('create policy "Update" on public.%I for update to authenticated
      using (admin_private.can_edit_event(event_id)) with check (admin_private.can_edit_event(event_id))', t);
    execute format('create policy "Delete" on public.%I for delete to authenticated using (admin_private.can_edit_event(event_id))', t);
  end loop;
end $$;

alter policy "Read events" on public.events
  using ((published and (publish_at is null or publish_at <= now())) or (select admin_private.can('events.read')));
alter policy "Create events" on public.events with check ((select admin_private.can('events.create')));
alter policy "Update events" on public.events
  using ((select admin_private.can('events.update'))
    or (created_by = (select auth.uid()) and (select admin_private.can('events.create'))))
  with check ((select admin_private.can('events.update'))
    or (created_by = (select auth.uid()) and (select admin_private.can('events.create'))));
alter policy "Delete events" on public.events using ((select admin_private.can('events.delete')));

drop policy "Manage" on public.featured;
create policy "Read" on public.featured for select to authenticated using ((select admin_private.can('events.read')));
create policy "Create" on public.featured for insert to authenticated with check ((select admin_private.can('events.publish')));
create policy "Update" on public.featured for update to authenticated
  using ((select admin_private.can('events.publish'))) with check ((select admin_private.can('events.publish')));
create policy "Delete" on public.featured for delete to authenticated using ((select admin_private.can('events.publish')));

-- Linking and syncing Luma both add and change guests.
drop policy "Attendance administrators" on public.event_attendance_settings;
create policy "Read" on public.event_attendance_settings for select to authenticated
  using ((select admin_private.can('attendees.read')));
create policy "Create" on public.event_attendance_settings for insert to authenticated
  with check ((select admin_private.can('attendees.create') and admin_private.can('attendees.update')));
create policy "Update" on public.event_attendance_settings for update to authenticated
  using ((select admin_private.can('attendees.create') and admin_private.can('attendees.update')))
  with check ((select admin_private.can('attendees.create') and admin_private.can('attendees.update')));

alter policy "Create event media bucket" on storage.buckets
  with check (id='event-media' and name=id and not public and file_size_limit<=5242880
    and allowed_mime_types <@ array['image/jpeg','image/png','image/webp']::text[]
    and (select admin_private.can_upload()));
alter policy "Check event media bucket" on storage.buckets
  using (id='event-media' and (select admin_private.can_upload()));
alter policy "Upload event media" on storage.objects
  with check (bucket_id='event-media' and name ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$' and (select admin_private.can_upload()));
alter policy "Admin event media" on storage.objects
  using (bucket_id='event-media' and (select admin_private.can_view_media()));

-- Runs after guard_event_archive, which decides the published value when an event is restored.
create function public.guard_event_publication() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
    elsif tg_op = 'UPDATE' then
      new.created_by := old.created_by;
    end if;
    if ((tg_op <> 'INSERT' and old.published) or (tg_op <> 'DELETE' and new.published))
      and not admin_private.can('events.publish') then
      raise insufficient_privilege using message = 'Publishing permission required.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function public.guard_event_publication() from public, anon, authenticated;
create trigger guard_event_publication before insert or update or delete on public.events
  for each row execute function public.guard_event_publication();

-- Rebuilding a listing reads every linked directory and writes the event, whatever the editor's own
-- permissions are. Only the checked wrapper and the directory triggers can reach it.
create function admin_private.refresh_listing(target text) returns void
language sql security definer set search_path = '' as $$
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
revoke all on function admin_private.refresh_listing(text) from public, anon, authenticated;
-- Requests without a user come from the service role, which imports samples.
create or replace function public.sync_listing(target text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not admin_private.can_edit_event(target) then raise insufficient_privilege; end if;
  perform admin_private.refresh_listing(target);
end $$;
create or replace function public.sync_directory_events() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform admin_private.refresh_listing(used.event_id) from (
    select event_id from public.event_people where new.id in (host_id,vendor_id,speaker_id,collaborator_id)
    union select event_id from public.event_places where venue_id=new.id
  ) used order by used.event_id;
  return new;
end $$;

-- "credits" and "location" let people who can read events, but not directories, see who is taking part.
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
    jsonb_build_object('hosts',e.hosts,'vendors',e.vendors,'collaborators',e.collaborators,'speakers',e.speakers) as credits
  from public.events e join public.event_places p on e.id=p.event_id;

create or replace function public.set_featured(slots text[]) returns void language plpgsql set search_path='' as $$
begin
  if not admin_private.can('events.publish') or cardinality(slots)<>3 then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(145762868);
  if exists(select from unnest(slots) s where s is not null and not exists(
    select from public.events where id=s and published and "end">now())) then
    raise sqlstate 'PT409' using message='Event no longer eligible';
  end if;
  delete from public.featured;
  insert into public.featured select ord,id from unnest(slots) with ordinality as links(id,ord) where id is not null;
end $$;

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

create or replace function public.save_event_versioned(item jsonb, write_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  target text := coalesce(item->>'id', replace(write_id::text, '-', ''));
  version timestamptz;
begin
  if not (admin_private.can('events.create') or admin_private.can('events.update')) then raise insufficient_privilege; end if;
  if exists(select from public.events where id=target) and not admin_private.can_edit_event(target) then
    raise insufficient_privilege;
  end if;
  if item->>'id' is null then
    insert into public.events(id,title,location,description) values(target,item->>'title','','')
      on conflict(id) do nothing returning updated_at into version;
    if found then
      item := item || jsonb_build_object('id',target,'updated_at',version);
    end if;
  end if;
  select updated_at into version from public.events where id=target for update;
  if not exists(select from public.event_places where event_id=target and last_write=write_id and saved_version=version) then
    if item->>'id' is null then
      raise sqlstate 'PT409' using message='Event changed. Reload before saving.';
    end if;
    perform public.save_event(item);
    select updated_at into version from public.events where id=target;
    update public.event_places set last_write=write_id, saved_version=version where event_id=target;
  end if;
  return jsonb_build_object('id',target,'updated_at',version);
end $$;

insert into public.staff_roles(name, description, permissions) values
  ('Event Manager', 'Runs events from draft to publication, including directories and attendance.', admin_private.all_permissions()),
  ('Event Editor', 'Prepares drafts, templates and directories. Someone else publishes.', array[
    'events.create','events.update','templates.create','templates.update','hosts.create','hosts.update',
    'vendors.create','vendors.update','collaborators.create','collaborators.update',
    'venues.create','venues.update','speakers.create','speakers.update']),
  ('Check-in Staff', 'Adds guests and records attendance.', array['attendees.create','attendees.update']),
  ('Viewer', 'Sees everything without making changes.',
    array(select p from unnest(admin_private.all_permissions()) p where p like '%.read'));
