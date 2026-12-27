import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// Only what the migrations rely on from a hosted Supabase project.
const platform = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema storage;
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
  create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, deleted_at timestamptz);
  create table auth.mfa_factors(id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users on delete cascade, factor_type text, status text);
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.buckets enable row level security; alter table storage.objects enable row level security;
  grant select, insert, update, delete on storage.buckets, storage.objects to anon, authenticated, service_role;
`;
const folder = new URL('../supabase/migrations/', import.meta.url);

export async function database(before?: (db: PGlite, file: string) => Promise<unknown>) {
  const db = await PGlite.create();
  await db.exec(platform);
  for (const file of readdirSync(folder).filter(name => name.endsWith('.sql')).sort()) {
    await before?.(db, file);
    await db.transaction(async tx => { await tx.exec(readFileSync(new URL(file, folder), 'utf8')); });
  }
  return db;
}

export type Claims = { sub?: string; aal?: 'aal1' | 'aal2'; iat?: number; role?: 'anon' | 'authenticated' | 'service_role' };

/** Runs one statement exactly as PostgREST would for this session. */
export async function as<T = Record<string, unknown>>(db: PGlite, who: Claims, sql: string, params: unknown[] = []) {
  const { role = 'authenticated', ...claims } = who;
  const jwt = { aal: 'aal2', iat: Math.floor(Date.now() / 1000), ...claims };
  return db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(role === 'authenticated' ? jwt : {})]);
    await tx.exec('set local role ' + role);
    return (await tx.query<T>(sql, params)).rows;
  });
}
