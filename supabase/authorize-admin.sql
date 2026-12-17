-- Run once in the project's SQL Editor after creating and verifying the user in Auth.
do $$
declare account uuid;
begin
  select id into strict account from auth.users
    where lower(email)='operations@thirdspaece.com' and email_confirmed_at is not null and deleted_at is null;
  insert into public.event_admins(user_id) values(account) on conflict do nothing;
end $$;
