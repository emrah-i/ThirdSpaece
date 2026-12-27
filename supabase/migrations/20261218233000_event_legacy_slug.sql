-- Install before deploying the reader. Keep aliases empty until the backfill.
alter table public.events add column legacy_slug text unique,
  add constraint event_alias_pending check (legacy_slug is null);
