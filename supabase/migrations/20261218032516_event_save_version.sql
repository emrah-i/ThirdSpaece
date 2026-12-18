-- Keep retry information private and return the version from the same transaction as the write.
alter table public.event_places add column last_write uuid, add column saved_version timestamptz;

create function public.save_event_versioned(item jsonb, write_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  target text := coalesce(item->>'id', replace(write_id::text, '-', ''));
  version timestamptz;
begin
  if not exists(select from public.event_admins) then raise insufficient_privilege; end if;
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
revoke execute on function public.save_event_versioned(jsonb,uuid) from public,anon;
grant execute on function public.save_event_versioned(jsonb,uuid) to authenticated;
