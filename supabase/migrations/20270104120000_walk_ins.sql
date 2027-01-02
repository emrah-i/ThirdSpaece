-- Walk-ins. Each event gets one QR code, created in the portal. It opens a page where a guest finds their registration or signs
-- up. The website leaves the request here, and the Check-In app on the Mac at the door collects it and prints the name tag.
--
-- Nobody can read or write these tables directly. The code in the QR link can only submit a request, and reading them takes
-- the key of the Mac that opened the door, which is stored only as a hash.
create table public.walk_in_doors (
  event_id text primary key references public.events on delete cascade,
  -- Empty until someone creates the QR code.
  code text unique,
  luma_event text not null check (luma_event ~ '^evt-[A-Za-z0-9_-]{1,96}$'),
  key_hash text,
  -- The app reports in while it runs, so nobody waits for a name tag from a Mac that is switched off.
  seen_at timestamptz not null default '-infinity'
);
create table public.walk_ins (
  id uuid primary key,
  event_id text not null references public.walk_in_doors on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'done', 'refused')),
  -- The Luma guest someone picked from the search. People who sign up send their details instead.
  guest text check (guest ~ '^[A-Za-z0-9_-]{1,100}$'),
  -- Personal details are erased as soon as the app has dealt with the request.
  email text check (length(email) <= 254),
  name text check (length(name) between 1 and 100),
  job_title text check (length(job_title) <= 100),
  company text check (length(company) <= 100),
  created_at timestamptz not null default now()
);
create index walk_ins_waiting on public.walk_ins (event_id, created_at) where state = 'waiting';
alter table public.walk_in_doors enable row level security;
alter table public.walk_ins enable row level security;
revoke all on public.walk_in_doors, public.walk_ins from public, anon, authenticated;

create function admin_private.walk_in_hash(p_key text) returns text
language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p_key, 'UTF8')), 'hex') $$;
revoke all on function admin_private.walk_in_hash(text) from public, anon, authenticated;

-- Creates the code for an event's QR link, or returns the one it has. It never changes, so a printed poster keeps working.
create function public.walk_in_code(p_event text, p_luma text) returns text
language plpgsql security definer set search_path = '' as $$
declare found_code text;
begin
  if not admin_private.can('attendees.create') then raise insufficient_privilege; end if;
  insert into public.walk_in_doors as d (event_id, code, luma_event)
    values (p_event, left(replace(gen_random_uuid()::text, '-', ''), 20), p_luma)
    on conflict (event_id) do update set code = coalesce(d.code, excluded.code), luma_event = excluded.luma_event
    returning d.code into found_code;
  return found_code;
end
$$;
create function public.saved_walk_in_code(p_event text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not admin_private.can('attendees.read') then raise insufficient_privilege; end if;
  return (select code from public.walk_in_doors where event_id = p_event);
end
$$;

-- Opens the page for the Mac that holds this key. It works before the QR code exists, which can be created later.
create function public.open_walk_ins(p_event text, p_luma text, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not admin_private.can('attendees.create') then raise insufficient_privilege; end if;
  if length(coalesce(p_key, '')) < 32 then raise exception 'The key is too short.'; end if;
  delete from public.walk_ins where created_at < now() - interval '1 day';
  insert into public.walk_in_doors (event_id, luma_event, key_hash, seen_at)
    values (p_event, p_luma, admin_private.walk_in_hash(p_key), now())
    on conflict (event_id) do update set luma_event = excluded.luma_event, key_hash = excluded.key_hash, seen_at = now();
end
$$;

create function public.close_walk_ins(p_key text) returns void
language sql security definer set search_path = '' as $$
  update public.walk_in_doors set seen_at = '-infinity' where key_hash = admin_private.walk_in_hash(p_key)
$$;

-- What the page needs to know about its own code. The website keeps luma_event to itself.
create function public.walk_in_door(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', e.title, 'luma_event', d.luma_event, 'open', d.seen_at > now() - interval '90 seconds')
  from public.walk_in_doors d join public.events e on e.id = d.event_id where d.code = p_code
$$;

-- Sending the same request again changes nothing.
create function public.add_walk_in(p_code text, p_id uuid, p_guest text, p_email text, p_name text, p_job_title text, p_company text) returns void
language plpgsql security definer set search_path = '' as $$
declare target text;
begin
  select event_id into target from public.walk_in_doors where code = p_code and seen_at > now() - interval '90 seconds';
  if target is null then raise sqlstate 'PT409' using message = 'Check-in is closed.'; end if;
  if p_guest is null and (p_email is null or p_name is null) then raise exception 'Nobody was named.'; end if;
  if (select count(*) from public.walk_ins where event_id = target and state = 'waiting') >= 200 then
    raise sqlstate 'PT429' using message = 'Too many people are waiting.';
  end if;
  insert into public.walk_ins (id, event_id, guest, email, name, job_title, company)
    values (p_id, target, p_guest, p_email, p_name, p_job_title, p_company) on conflict (id) do nothing;
end
$$;

-- The phone that sent a request can follow it with its random ID, and learns only the outcome.
create function public.walk_in_state(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$ select state from public.walk_ins where id = p_id $$;

create function public.waiting_walk_ins(p_key text)
returns table (id uuid, guest text, email text, name text, job_title text, company text)
language plpgsql security definer set search_path = '' as $$
declare target text; seen timestamptz;
begin
  select d.event_id, d.seen_at into target, seen from public.walk_in_doors d where d.key_hash = admin_private.walk_in_hash(p_key);
  if target is null then raise sqlstate 'PT404' using message = 'Another Mac has opened check-in for this event.'; end if;
  if seen < now() - interval '20 seconds' then update public.walk_in_doors d set seen_at = now() where d.event_id = target; end if;
  return query select w.id, w.guest, w.email, w.name, w.job_title, w.company from public.walk_ins w
    where w.event_id = target and w.state = 'waiting' and w.created_at > now() - interval '1 hour' order by w.created_at limit 50;
end
$$;

create function public.finish_walk_in(p_key text, p_id uuid, p_state text) returns void
language sql security definer set search_path = '' as $$
  update public.walk_ins w set state = p_state, guest = null, email = null, name = null, job_title = null, company = null
  from public.walk_in_doors d
  where w.id = p_id and w.state = 'waiting' and d.event_id = w.event_id and d.key_hash = admin_private.walk_in_hash(p_key)
$$;

revoke all on function public.walk_in_code(text, text), public.saved_walk_in_code(text), public.open_walk_ins(text, text, text), public.close_walk_ins(text), public.walk_in_door(text),
  public.add_walk_in(text, uuid, text, text, text, text, text), public.walk_in_state(uuid), public.waiting_walk_ins(text),
  public.finish_walk_in(text, uuid, text) from public, anon, authenticated;
grant execute on function public.walk_in_code(text, text), public.saved_walk_in_code(text), public.open_walk_ins(text, text, text) to authenticated;
-- The code, the key or the random ID is the permission for these.
grant execute on function public.close_walk_ins(text), public.walk_in_door(text), public.add_walk_in(text, uuid, text, text, text, text, text),
  public.walk_in_state(uuid), public.waiting_walk_ins(text), public.finish_walk_in(text, uuid, text) to anon, authenticated;
