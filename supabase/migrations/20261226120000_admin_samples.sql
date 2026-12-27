-- Sample archived events and templates for the admin portal. Adds what is missing and never deletes.
create function public.seed_admin_samples(archived jsonb, templates jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare added text[]; events integer; total integer;
begin
  if exists (
    select 1 from jsonb_array_elements(archived) s
    where coalesce(s->>'seed_key','') !~ '^sample-archived-[1-9]$'
       or s->>'id' is distinct from s->>'seed_key'
       or coalesce(s->>'description','') not like 'SAMPLE%'
       or coalesce((s->>'end')::timestamptz > now(), true)
       or s->>'was_published' is null
  ) or exists (
    select 1 from jsonb_array_elements(templates) t
    where coalesce(btrim(t->>'name'),'') = '' or coalesce(t->'event'->>'description','') not like 'SAMPLE%'
  ) then raise exception 'Invalid sample set'; end if;

  -- Archiving below happens in this transaction, so visitors never see these events.
  with rows as (
    insert into public.events
      select (jsonb_populate_record(null::public.events, value || jsonb_build_object(
        'published',(value->>'was_published')::boolean,'was_published',null,'locationHidden',false,'reminders',jsonb_build_array(),
        'created_at',now(),'updated_at',now()))).*
      from jsonb_array_elements(archived)
      on conflict (id) do nothing
      returning id
  ) select coalesce(array_agg(id),'{}') into added from rows;
  events := cardinality(added);
  -- Links hosts, vendors, speakers and venues. Archived events can no longer be edited, so this comes first.
  perform public.import_event_links();
  update public.events set archived_at = now() where id = any(added);

  insert into public.templates(data) select value from jsonb_array_elements(templates) on conflict (unique_name) do nothing;
  get diagnostics total = row_count;
  return events + total;
end;
$$;
revoke execute on function public.seed_admin_samples(jsonb, jsonb) from public, anon, authenticated;
grant select, insert on public.templates to service_role;
grant execute on function public.seed_admin_samples(jsonb, jsonb) to service_role;
