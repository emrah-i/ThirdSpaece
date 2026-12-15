import site from '../content/site.json';
import { topics, type Inquiry } from '../shared/forms';
import { issueToken } from './confirm';
import type { Env } from './env';

function resend(env: Env, path: string, data?: unknown, idempotency?: string) {
  return fetch('https://api.resend.com/' + path, {
    method: data ? 'POST' : 'GET',
    headers: {
      'Authorization': 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json',
      ...(idempotency && { 'Idempotency-Key': idempotency }),
    },
    body: JSON.stringify(data), signal: AbortSignal.timeout(6000),
  });
}

export async function sendInquiry(env: Env, data: Inquiry, key: string) {
  const subject = topics[data.topic];
  const details = [subject, data.name, data.organization, data.email, data.message, 'Reference ' + key].filter(Boolean).join('\n\n');
  const response = await resend(env, 'emails/batch', [
    { from: env.EMAIL_FROM, to: [env.LEAD_EMAIL], reply_to: data.email, subject: 'Third Spæce | ' + subject, text: details },
    { from: env.EMAIL_FROM, to: [data.email], reply_to: site.email, subject: 'Thanks for contacting Third Spæce',
      text: `We’ve received your message. We’ll get back to you by email.\n\nReference ${key}\n\nThird Spæce\n${site.url}` },
  ], 'third-spaece/inquiry/' + key);
  if (!response.ok) throw new Error('Inquiry send failed');
  const { data: sent } = await response.json<{data?: {id?: string}[]}>();
  if (sent?.length !== 2 || !sent.every(message => message.id)) throw new Error('Incomplete batch');
}

export async function sendConfirmation(env: Env, email: string) {
  const token = await issueToken(email, env.CONFIRMATION_KEY!);
  const url = site.url + '/confirm#' + token;
  const copy = 'Confirm your email to get invitations to Third Spæce events across DC, Maryland and Virginia.';
  const note = 'This link expires in 24 hours. If you didn’t sign up, you can ignore this email.';
  const response = await resend(env, 'emails', {
    from: env.EMAIL_FROM, to: [email], reply_to: site.email, subject: 'Confirm your Third Spæce event emails',
    text: `${copy}\n\n${url}\n\n${note}`,
    html: `<div style="background:#000;color:#fff;font:18px/1.5 Arial,sans-serif;padding:36px">
      <img src="${site.url}/brand/email-logo.png" width="162" alt="Third Spæce">
      <h1 style="font-size:34px">Pull Up a Chair.</h1>
      <p>${copy}</p>
      <a href="${url}" style="background:#1e90ff;color:#ffffff;border-radius:40px;padding:15px 24px;display:inline-block;text-decoration:none">Confirm My Email</a>
      <p style="font-size:14px;color:#bdbdbd">${note}</p></div>`,
  });
  if (!response.ok || !(await response.json<{id?: string}>()).id) throw new Error('Confirmation send failed');
}

export async function joinSegment(env: Env, email: string) {
  const segment = env.RESEND_SEGMENT_ID!;
  const existing = await resend(env, 'contacts/' + encodeURIComponent(email));
  if (existing.status === 404) {
    const created = await resend(env, 'contacts', { email, segments: [{ id: segment }] });
    if (!created.ok || !(await created.json<{id: string}>()).id) throw new Error('Contact creation failed');
    return 'joined';
  }
  if (!existing.ok) throw new Error('Contact lookup failed');
  const contact = await existing.json<{ id: string; unsubscribed: boolean }>();
  if (!contact.id || typeof contact.unsubscribed !== 'boolean') throw new Error('Missing contact status');
  if (contact.unsubscribed) return 'unsubscribed';
  const path = 'contacts/' + encodeURIComponent(contact.id) + '/segments';
  const memberships = await resend(env, path);
  if (!memberships.ok) throw new Error('Segment lookup failed');
  const { data } = await memberships.json<{data: {id: string}[]}>();
  if (!data.some(item => item.id === segment)) {
    const added = await resend(env, path + '/' + encodeURIComponent(segment), {});
    if (!added.ok) throw new Error('Segment assignment failed');
  }
  return 'joined';
}
