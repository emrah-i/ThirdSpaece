alter table public.event_people add column id bigint generated always as identity primary key;

-- Keep public reads available to signed-in visitors without running two select policies.
alter policy "Published listings" on public.events to anon;
drop policy "Manage events" on public.events;
create policy "Read events" on public.events for select to authenticated
  using (published or exists (select 1 from public.event_admins));
create policy "Create events" on public.events for insert to authenticated
  with check (exists (select 1 from public.event_admins));
create policy "Update events" on public.events for update to authenticated
  using (exists (select 1 from public.event_admins))
  with check (exists (select 1 from public.event_admins));
create policy "Delete events" on public.events for delete to authenticated
  using (exists (select 1 from public.event_admins));
