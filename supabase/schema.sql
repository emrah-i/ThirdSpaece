-- Lists everything in the schema as one line each, so two databases can be compared. It reads no rows from any table.
with spaces as (select oid, nspname from pg_namespace where nspname in ('public', 'admin_private')),
-- The storage and auth schemas belong to Supabase. Only our own policies and buckets count there.
parts(kind, name, definition) as (
  select 'schema', nspname, coalesce((select string_agg(a::text, ',' order by a::text) from unnest(n.nspacl) a), '')
    from pg_namespace n where nspname = 'admin_private'
  union all
  -- What new tables and functions allow before a migration says otherwise.
  select 'default', defaclrole::regrole || '.' || defaclobjtype::text, (select string_agg(a::text, ',' order by a::text) from unnest(defaclacl) a)
    from pg_default_acl where defaclnamespace = 'public'::regnamespace and defaclrole = 'postgres'::regrole
  union all
  select 'table', s.nspname || '.' || c.relname, concat_ws(' ', c.relkind, 'rls=' || c.relrowsecurity, 'forced=' || c.relforcerowsecurity, c.reloptions::text)
    from pg_class c join spaces s on s.oid = c.relnamespace where c.relkind in ('r', 'p', 'v', 'm', 'S')
  union all
  select 'grant', s.nspname || '.' || c.relname, coalesce((select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a), '')
    from pg_class c join spaces s on s.oid = c.relnamespace where c.relkind in ('r', 'p', 'v', 'm', 'S')
  union all
  select 'view', s.nspname || '.' || c.relname, pg_get_viewdef(c.oid)
    from pg_class c join spaces s on s.oid = c.relnamespace where c.relkind in ('v', 'm')
  union all
  select 'column', s.nspname || '.' || c.relname || '.' || a.attname,
      concat_ws(' ', format_type(a.atttypid, a.atttypmod), case when a.attnotnull then 'not null' end, a.attidentity, a.attgenerated, pg_get_expr(d.adbin, d.adrelid), a.attacl::text)
    from pg_attribute a join pg_class c on c.oid = a.attrelid join spaces s on s.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where a.attnum > 0 and not a.attisdropped and c.relkind in ('r', 'p', 'v', 'm')
  union all
  select 'constraint', s.nspname || '.' || t.relname || '.' || c.conname, pg_get_constraintdef(c.oid)
    from pg_constraint c join pg_class t on t.oid = c.conrelid join spaces s on s.oid = t.relnamespace where c.contype <> 'n'
  union all
  select 'index', schemaname || '.' || indexname, indexdef from pg_indexes where schemaname in (select nspname from spaces)
  union all
  select 'trigger', s.nspname || '.' || c.relname || '.' || t.tgname, pg_get_triggerdef(t.oid) || ' ' || t.tgenabled::text
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join spaces s on s.oid = c.relnamespace where not t.tgisinternal
  union all
  select 'policy', schemaname || '.' || tablename || '.' || policyname, concat_ws(' | ', permissive, roles::text, cmd, qual, with_check)
    from pg_policies where schemaname in ('public', 'admin_private', 'storage', 'auth')
  union all
  select 'function', p.oid::regprocedure::text, pg_get_functiondef(p.oid) || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '')
    from pg_proc p join spaces s on s.oid = p.pronamespace where p.prokind in ('f', 'p')
  union all
  select 'type', s.nspname || '.' || t.typname, t.typtype::text || coalesce((select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid), '')
    from pg_type t join spaces s on s.oid = t.typnamespace where t.typtype in ('e', 'd')
  union all
  select 'bucket', id, concat_ws(' ', public, file_size_limit, allowed_mime_types::text) from storage.buckets
)
select kind, name, md5(definition) as hash from parts order by kind, name;
