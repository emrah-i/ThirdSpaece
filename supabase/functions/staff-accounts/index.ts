import { createHandler } from './handler.ts';

// Supabase provides these to every function. The legacy names cover projects without the new API keys.
const key = (names: string, legacy: string): string =>
  JSON.parse(Deno.env.get(names) || '{}').default ?? Deno.env.get(legacy);

Deno.serve(createHandler({
  url: Deno.env.get('SUPABASE_URL')!,
  publishable: key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'),
  secret: key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'),
}));
