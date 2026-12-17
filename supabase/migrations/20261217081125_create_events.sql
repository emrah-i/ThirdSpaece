create table public.events (
  id text primary key default replace(gen_random_uuid()::text, '-', '')
    check (id ~ '^[a-zA-Z0-9_-]{1,100}$'),
  seed_key text unique,
  title text not null check (btrim(title) <> ''),
  location text not null,
  url text not null default '' check (url = '' or url ~ '^https://[^[:space:]]+$'),
  "start" timestamptz not null,
  "end" timestamptz not null check ("end" > "start"),
  "timeZone" text not null default 'America/New_York',
  "allDay" boolean not null default false,
  description text not null,
  summary text,
  photo text,
  hosts jsonb check (jsonb_typeof(hosts) = 'array'),
  vendors jsonb check (jsonb_typeof(vendors) = 'array'),
  speakers jsonb check (jsonb_typeof(speakers) = 'array'),
  agenda jsonb check (jsonb_typeof(agenda) = 'array'),
  "registrationClosed" boolean not null default false,
  recap text
);
create index events_start_id_idx on public.events ("start", id);
create index events_end_idx on public.events ("end");
alter table public.events enable row level security;
revoke all on public.events from public, anon, authenticated;
grant select on public.events to anon, authenticated;
grant select, insert, update, delete on public.events to service_role;
create policy "Public event listings" on public.events for select to anon, authenticated using (true);

-- A failed insert rolls back the deletion in the same RPC transaction.
create function public.seed_events(samples jsonb, reset_events boolean default false)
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
  insert into public.events select * from jsonb_populate_recordset(null::public.events, samples);
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
revoke execute on function public.seed_events(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.seed_events(jsonb, boolean) to service_role;
