create or replace function public.import_event_links() returns void language plpgsql set search_path = '' as $$
declare e public.events; k text; person jsonb; n integer; ref uuid; place jsonb;
begin
  for e in select * from public.events where seed_key is not null and not exists (select from public.event_places where event_id=events.id) loop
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
