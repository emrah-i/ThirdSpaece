create schema if not exists admin_private;
revoke all on schema admin_private from public, anon;
grant usage on schema admin_private to authenticated;

-- Read only the caller's membership, even when RLS hides it until MFA completes.
create function admin_private.assurance() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.jwt()->>'aal' = 'aal2' then 'aal2'
    when auth.jwt()->>'aal' = 'aal1'
      and (auth.jwt()->>'iat')::bigint > extract(epoch from now()) - 300 then 'aal1'
  end from public.event_admins where user_id = auth.uid()
$$;
create function public.admin_assurance() returns text
language sql stable security invoker set search_path = '' as $$
  select admin_private.assurance()
$$;
revoke all on function admin_private.assurance(), public.admin_assurance() from public, anon;
grant execute on function admin_private.assurance(), public.admin_assurance() to authenticated;
