-- Nothing new is open to visitors or signed-in people until a migration grants it. Supabase projects start with different
-- defaults depending on when and how they were created, so this comes first and makes every project the same.
alter default privileges for role postgres in schema public revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
