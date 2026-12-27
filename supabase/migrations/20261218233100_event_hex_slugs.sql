-- Apply transactionally after the legacy-aware reader is live.
alter table public.events drop constraint event_alias_pending,
  disable trigger guard_event_archive, disable trigger set_event_slug;

update public.events set legacy_slug = slug, slug = null where slug is not null;

create or replace function public.assign_event_slug() returns trigger language plpgsql set search_path='' as $$
declare base text;
begin
  new.area := coalesce(new.area,false);
  new.legacy_slug := null;
  new.slug := null;
  if tg_op = 'UPDATE' then
    new.legacy_slug := old.legacy_slug;
    new.slug := old.slug;
  end if;
  if new.slug is null and (new.published or new.legacy_slug is not null) then
    base := coalesce(nullif(trim(both '-' from left(regexp_replace(lower(new.title),'[^a-z0-9]+','-','g'),76)),''),'event');
    perform pg_advisory_xact_lock(hashtextextended(base,0));
    loop
      new.slug := base || '-' || left(gen_random_uuid()::text,6);
      exit when new.slug <> new.id and not exists (
        select from public.events where slug = new.slug or id = new.slug or legacy_slug = new.slug
      );
    end loop;
  end if;
  return new;
end $$;

alter table public.events enable trigger set_event_slug;
-- Run the same generator for every reserved address, including archived events.
update public.events set slug = null where legacy_slug is not null;
alter table public.events enable trigger guard_event_archive;
