-- Marks guests as attended or unattended, one or many at a time, and returns only the guests that changed, so a check-in
-- can be undone without touching anyone who was already here. Row level security requires attendees.update.
create function public.mark_attendance(p_event text, p_ids uuid[], p_attended boolean)
returns setof uuid language plpgsql set search_path = '' as $$
begin
  if not admin_private.can('attendees.update') then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || p_event, 0));
  if p_attended then
    return query update public.event_attendees set manual_checked_in_at=now()
      where event_id=p_event and id=any(p_ids) and manual_checked_in_at is null and luma_checked_in_at is null
      returning id;
  else
    -- A check-in recorded on Luma returns at the next sync.
    return query update public.event_attendees set manual_checked_in_at=null, luma_checked_in_at=null
      where event_id=p_event and id=any(p_ids) and (manual_checked_in_at is not null or luma_checked_in_at is not null)
      returning id;
  end if;
end
$$;
revoke all on function public.mark_attendance(text, uuid[], boolean) from public, anon;
grant execute on function public.mark_attendance(text, uuid[], boolean) to authenticated;
