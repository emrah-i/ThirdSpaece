-- Permissions for the Subscribers page. Mailchimp holds the contacts, so there is no table to protect here:
-- the Worker checks these permissions, from admin_session(), before it calls Mailchimp.
-- Apply after staff_roles. Existing roles gain nothing until the Owner edits them.

-- Keep this list in step with src/shared/permissions.ts.
create or replace function admin_private.all_permissions() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'events.create','events.read','events.update','events.delete','events.publish',
    'attendees.create','attendees.read','attendees.update','attendees.delete',
    'hosts.create','hosts.read','hosts.update','hosts.delete',
    'vendors.create','vendors.read','vendors.update','vendors.delete',
    'collaborators.create','collaborators.read','collaborators.update','collaborators.delete',
    'venues.create','venues.read','venues.update','venues.delete',
    'speakers.create','speakers.read','speakers.update','speakers.delete',
    'templates.create','templates.read','templates.update','templates.delete',
    'subscribers.create','subscribers.read','subscribers.update','subscribers.delete'
  ]
$$;

-- Managing guests or subscribers never involves images.
create or replace function admin_private.can_upload() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false) and exists (
    select from admin_private.member() m, unnest(m.permissions) p
    where p ~ '\.(create|update)$' and p not like 'attendees.%' and p not like 'subscribers.%')
$$;
