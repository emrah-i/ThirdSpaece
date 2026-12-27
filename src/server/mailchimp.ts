import { createHash } from 'node:crypto';
import type { Env } from './env';

export const eventsTag = 'Third Spæce Events';

export function mailchimpServer(env: Env) {
  return env.MAILCHIMP_API_KEY?.match(/^[a-zA-Z0-9]+-(us\d+)$/)?.[1];
}

/** Mailchimp identifies members by the MD5 of their lowercase address. */
export const memberId = (email: string) => createHash('md5').update(email.toLowerCase()).digest('hex');

/** A failure that is safe to show in the portal. Codes avoid 401 and 403, which mean the portal session. */
export class MailchimpError extends Error {
  constructor(message: string, public code: number, public compliance = false) { super(message); }
}

type Problem = { title?: string; detail?: string; errors?: { field?: string; message?: string }[] };

async function failure(response: Response) {
  if (response.status === 401 || response.status === 403)
    return new MailchimpError('Mailchimp refused the site’s API key. Ask the site owner to check it.', 503);
  if (response.status === 404) return new MailchimpError('This contact is no longer in Mailchimp.', 404);
  if (response.status === 429) return new MailchimpError('Mailchimp is limiting requests. Try again in a minute.', 429);
  if (response.status !== 400) return new MailchimpError('Mailchimp is unavailable. Try again.', 503);
  const { title = '', detail = '', errors = [] } = await response.json<Problem>().catch((): Problem => ({}));
  if (/compliance state/i.test(title + detail))
    return new MailchimpError('Mailchimp won’t let this person be invited again because they unsubscribed or bounced. They can rejoin with the audience’s sign-up form.', 409, true);
  const reasons = errors.map(({ field, message }) => [field, message].filter(Boolean).join(': ')).filter(Boolean).join('; ');
  return new MailchimpError('Mailchimp didn’t accept this change. ' + (reasons || detail), 400);
}

/** Calls the Marketing API. Paths are relative to the audience, except /search-members. */
export async function mailchimp<T = unknown>(env: Env, path: string, method = 'GET', body?: unknown): Promise<T> {
  const server = mailchimpServer(env);
  const missing = (['MAILCHIMP_API_KEY', 'MAILCHIMP_AUDIENCE_ID'] as const).filter(name => !env[name]);
  if (missing.length)
    throw new MailchimpError('Mailchimp isn’t connected. Add ' + missing.join(' and ') + ' to the Worker.', 503);
  if (!server)
    throw new MailchimpError('Mailchimp isn’t connected. MAILCHIMP_API_KEY needs its server suffix, such as -us21.', 503);
  const audience = '/lists/' + encodeURIComponent(env.MAILCHIMP_AUDIENCE_ID!);
  const url = `https://${server}.api.mailchimp.com/3.0` + (path.startsWith('/search-members') ? path : audience + path);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { Authorization: 'Bearer ' + env.MAILCHIMP_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(method === 'GET' ? 12000 : 6000),
    });
  } catch {
    throw new MailchimpError(method === 'GET' ? 'Mailchimp didn’t respond. Try again.'
      : 'Mailchimp didn’t respond. Refresh to see whether the change was saved.', 503);
  }
  if (!response.ok) throw await failure(response);
  return response.status === 204 ? undefined as T : response.json<T>();
}

/** Runs after someone clicks the confirmation link we emailed them. */
export async function joinAudience(env: Env, email: string) {
  type Member = { status: string; tags?: { name: string }[] };
  const path = '/members/' + memberId(email);
  // Never resubscribe someone who opted out.
  let member = await mailchimp<Member>(env, path, 'PUT', { email_address: email, status_if_new: 'subscribed' });
  if (member.status === 'unsubscribed') return 'unsubscribed';
  // They just confirmed, so finish an invitation from the portal or bring back an archived contact.
  if (member.status === 'pending' || member.status === 'archived')
    member = await mailchimp<Member>(env, path, 'PATCH', { status: 'subscribed' });
  if (member.status !== 'subscribed') throw new Error('Subscription unavailable');
  if (!member.tags?.some(item => item.name === eventsTag))
    await mailchimp(env, path + '/tags', 'POST', { tags: [{ name: eventsTag, status: 'active' }] });
  return 'joined';
}
