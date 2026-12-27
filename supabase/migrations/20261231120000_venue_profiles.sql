-- Venues open the same profile as hosts and vendors, with a description and a photo.
-- As before, the public row carries them only while the event's full address is public.
-- Apply after event_venue_links.

create or replace function admin_private.refresh_listing(target text) returns void
language sql security definer set search_path = '' as $$
  update public.events e set
    location = case when e.area then coalesce(public.event_area(coalesce(v.data,p.address)), 'Location hidden')
      when e."locationHidden"  then coalesce(nullif(p.label,''),'Location hidden')
      else public.event_address(coalesce(v.data,p.address)) end,
    venue = case when not coalesce(e.area,false) and not e."locationHidden" and v.id is not null
      then jsonb_strip_nulls(jsonb_build_object('name',v.data->'name','bio',v.data->'bio','logo',v.data->'logo',
        'focus',v.data->'focus','zoom',v.data->'zoom','fit',v.data->'fit',
        'socialUrl',v.data->'socialUrl','socialLinks',v.data->'socialLinks')) end,
    hosts = (select jsonb_agg(h.data order by l.position) from public.event_people l join public.hosts h on h.id=l.host_id where l.event_id=e.id),
    vendors = (select jsonb_agg(d.data order by l.position) from public.event_people l join public.vendors d on d.id=l.vendor_id where l.event_id=e.id),
    collaborators = (select jsonb_agg(c.data || jsonb_build_object('role',l.collaborator_role) order by l.position)
      from public.event_people l join public.collaborators c on c.id=l.collaborator_id where l.event_id=e.id),
    speakers = (select jsonb_agg(s.data order by l.position) from public.event_people l join public.speakers s on s.id=l.speaker_id where l.event_id=e.id),
    updated_at=clock_timestamp()
  from public.event_places p left join public.venues v on v.id=p.venue_id
  where e.id=target and p.event_id=e.id
$$;

alter policy "Published event media" on storage.objects
  using (bucket_id='event-media' and exists (
    select from public.events e where e.published and (e.publish_at is null or e.publish_at <= now()) and
      ('/api/media/'||objects.name in (e.photo, e.venue->>'logo') or exists (
        select from jsonb_array_elements(coalesce(e.hosts,'[]') || coalesce(e.vendors,'[]') || coalesce(e.speakers,'[]') || coalesce(e.collaborators,'[]')) person
        where '/api/media/'||objects.name in (person->>'logo', person->>'portrait')
      ))
  ));

-- Refresh through the directory trigger, so venues without links also reach their events.
update public.venues set data = data;
