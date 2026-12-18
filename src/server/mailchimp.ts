import { createHash } from 'node:crypto';
import type { Env } from './env';

const tag = 'Third Spæce Events';

export function mailchimpServer(env: Env) {
  return env.MAILCHIMP_API_KEY?.match(/^[a-zA-Z0-9]+-(us\d+)$/)?.[1];
}

export async function joinAudience(env: Env, email: string) {
  const server = mailchimpServer(env);
  if (!server || !env.MAILCHIMP_AUDIENCE_ID) throw new Error('Missing Mailchimp configuration');
  // Mailchimp identifies members by the MD5 of their lowercase address.
  const hash = createHash('md5').update(email.toLowerCase()).digest('hex');
  const url = `https://${server}.api.mailchimp.com/3.0/lists/${encodeURIComponent(env.MAILCHIMP_AUDIENCE_ID)}/members/${hash}`;
  const headers = { Authorization: 'Bearer ' + env.MAILCHIMP_API_KEY, 'Content-Type': 'application/json' };
  const response = await fetch(url, {
    method: 'PUT', headers, signal: AbortSignal.timeout(6000),
    // Never change the marketing status of an existing member.
    body: JSON.stringify({ email_address: email, status_if_new: 'subscribed' }),
  });
  if (!response.ok) throw new Error('Mailchimp enrollment failed');
  const member = await response.json<{ status: string; tags: { name: string }[] }>();
  if (member.status === 'unsubscribed') return 'unsubscribed';
  if (member.status !== 'subscribed') throw new Error('Subscription unavailable');
  if (!member.tags.some(item => item.name === tag)) {
    const result = await fetch(url + '/tags', {
      method: 'POST', headers, signal: AbortSignal.timeout(6000),
      body: JSON.stringify({ tags: [{ name: tag, status: 'active' }] }),
    });
    if (!result.ok) throw new Error('Mailchimp tagging failed');
  }
  return 'joined';
}
