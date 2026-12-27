-- Area-only locations read "Region, City, State".
create or replace function public.event_area(a jsonb) returns text language sql immutable set search_path='' as $$
  select nullif(trim(a->>'region'),'') || ', ' || nullif(trim(a->>'city'),'') || ', ' || nullif(trim(a->>'state'),'')
$$;

select public.sync_listing(id) from public.events where area;
