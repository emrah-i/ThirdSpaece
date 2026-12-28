-- Portal-wide settings, kept in a single row. Anyone who prints name tags can read them, and only the Owner can change them.
create table public.admin_settings (
  id boolean primary key default true check (id),
  name_tag jsonb not null check (jsonb_typeof(name_tag) = 'object')
);
-- Keep in step with nameTagDefaults in src/shared/nameTag.ts.
insert into public.admin_settings (name_tag) values
  ('{"short":60,"long":86,"orientation":"landscape","nameSize":22,"roleSize":9.5,"jobTitleSize":9.5,"companySize":9.5}');

alter table public.admin_settings enable row level security;
revoke all on public.admin_settings from public, anon, authenticated;
grant select, update on public.admin_settings to authenticated;
create policy "Read" on public.admin_settings for select to authenticated
  using ((select admin_private.can('attendees.read')));
create policy "Update" on public.admin_settings for update to authenticated
  using ((select admin_private.is_owner())) with check ((select admin_private.is_owner()));
