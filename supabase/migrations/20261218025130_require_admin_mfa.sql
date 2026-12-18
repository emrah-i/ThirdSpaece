-- Apply after administrators have enrolled through the updated portal.
do $$
begin
  if exists (
    select from public.event_admins a where not exists (
      select from auth.mfa_factors f where f.user_id = a.user_id
        and f.factor_type = 'totp' and f.status = 'verified'
    )
  ) then
    raise exception 'Complete authenticator enrollment for every administrator first';
  end if;
end
$$;

alter policy "Check own membership" on public.event_admins
  using (user_id = (select auth.uid()) and (select auth.jwt()->>'aal') = 'aal2');
