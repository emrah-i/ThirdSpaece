// The only code that uses the Supabase secret key. It runs inside Supabase, so the Worker never holds it.
// Staff rows are written with the Owner's own token: row level security still decides what is allowed.
type Config = { url: string; publishable: string; secret: string };
type User = { id: string; created_at: string; email_confirmed_at?: string | null };
type Link = User & { hashed_token: string; verification_type: string };

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

class Problem extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function createHandler({ url, publishable, secret }: Config) {
  async function auth<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch(url + '/auth/v1/admin/' + path, {
      method,
      headers: { apikey: secret, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (response.ok) return result as T;
    if (response.status === 404) throw new Problem(404, 'This account no longer exists.');
    if ((result as { error_code?: string }).error_code === 'email_exists')
      throw new Problem(409, 'This email already has an account.');
    throw new Error('Auth ' + method + ' failed with ' + response.status);
  }

  return async (request: Request): Promise<Response> => {
    const token = request.headers.get('Authorization') ?? '';
    const rest = (path: string, method = 'GET', body?: unknown) => fetch(url + '/rest/v1/' + path, {
      method,
      headers: { apikey: publishable, Authorization: token, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    async function invite(input: { name: string; email: string; role_id: string }) {
      const email = input.email.toLowerCase();
      const existing = await rest('staff?select=user_id&email=eq.' + encodeURIComponent(email));
      if (!existing.ok) throw new Error('Staff lookup failed');
      if ((await existing.json() as unknown[]).length) throw new Problem(409, 'This person already has an account.');
      const link = await auth<Link>('generate_link', 'POST', { type: 'invite', email });
      const saved = await rest('staff', 'POST', { user_id: link.id, name: input.name, email, role_id: input.role_id });
      if (!saved.ok) {
        // Remove only the account this request created.
        if (Date.now() - Date.parse(link.created_at) < 60000) await auth('users/' + link.id, 'DELETE');
        throw saved.status === 409 ? new Problem(409, 'Choose a current role and try again.') : new Error('Staff insert failed');
      }
      return { id: link.id, token: link.hashed_token, type: link.verification_type };
    }

    // Locks out existing sessions, the old password and the old authenticator before issuing a new link.
    async function reset(id: string) {
      const changed = await rest('staff?select=email&user_id=eq.' + id, 'PATCH', { access_from: 'now' });
      if (!changed.ok) throw new Error('Staff update failed');
      const [member] = await changed.json() as { email: string }[];
      if (!member) throw new Problem(404, 'This account no longer exists.');
      await auth('users/' + id, 'PUT', { password: crypto.randomUUID() + 'Aa1!' });
      for (const factor of await auth<{ id: string }[]>('users/' + id + '/factors'))
        await auth('users/' + id + '/factors/' + factor.id, 'DELETE');
      const user = await auth<User>('users/' + id);
      const link = await auth<Link>('generate_link', 'POST',
        { type: user.email_confirmed_at ? 'recovery' : 'invite', email: member.email });
      if (link.id !== id) throw new Error('Unexpected account');
      return { id, email: member.email, token: link.hashed_token, type: link.verification_type };
    }

    async function remove(id: string) {
      const found = await rest('staff?select=user_id&user_id=eq.' + id);
      if (!found.ok) throw new Error('Staff lookup failed');
      if (!(await found.json() as unknown[]).length) throw new Problem(404, 'This account no longer exists.');
      await auth('users/' + id, 'DELETE');
      return { id };
    }

    try {
      if (request.method !== 'POST') throw new Problem(405, 'Method not allowed.');
      const session = token.startsWith('Bearer ') ? await rest('rpc/admin_session', 'POST', {}) : undefined;
      const caller = (session?.ok ? await session.json() : null) as { owner?: boolean; assurance?: string } | null;
      if (caller?.owner !== true || caller.assurance !== 'aal2') throw new Problem(403, 'Only the Owner can manage accounts.');

      const input = await request.json().catch(() => null) as Record<string, unknown> | null;
      if (input?.action === 'invite' && typeof input.name === 'string' && typeof input.email === 'string' &&
        typeof input.role_id === 'string' && uuid.test(input.role_id))
        return Response.json(await invite({ name: input.name, email: input.email, role_id: input.role_id }));
      if (typeof input?.id === 'string' && uuid.test(input.id)) {
        if (input.action === 'reset') return Response.json(await reset(input.id));
        if (input.action === 'delete') return Response.json(await remove(input.id));
      }
      throw new Problem(400, 'Invalid request.');
    } catch (error) {
      if (error instanceof Problem) return Response.json({ message: error.message }, { status: error.status });
      console.error(error instanceof Error ? error.message : 'Unknown error');
      return Response.json({ message: 'Account service unavailable. Try again.' }, { status: 503 });
    }
  };
}
