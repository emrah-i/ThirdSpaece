-- Supabase refuses a DELETE without a WHERE clause from the API, so every save of the featured events failed.
create or replace function public.set_featured(slots text[]) returns void language plpgsql set search_path='' as $$
begin
  if not admin_private.can('events.publish') or cardinality(slots)<>3 then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(145762868);
  if exists(select from unnest(slots) s where s is not null and not exists(
    select from public.events where id=s and published and "end">now())) then
    raise sqlstate 'PT409' using message='Event no longer eligible';
  end if;
  delete from public.featured where position is not null;
  insert into public.featured select ord,id from unnest(slots) with ordinality as links(id,ord) where id is not null;
end $$;
