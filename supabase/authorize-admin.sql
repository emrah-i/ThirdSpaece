-- Run once in the project's SQL Editor after creating and verifying the user in Auth.
-- This account becomes the Owner. Only one can exist. Invite everyone else from the Admin tab.
-- Production has operations@ and development has dev@. This stops if a project has both, or neither.
do $$
declare account uuid;
begin
  select id into strict account from auth.users
    where lower(email) in ('operations@thirdspaece.com', 'dev@thirdspaece.com') and email_confirmed_at is not null and deleted_at is null;
  insert into public.event_admins(user_id) values(account) on conflict do nothing;
end $$;
