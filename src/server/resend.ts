import site from '../content/site.json';
import { proposals, topics, type Inquiry } from '../shared/forms';
import { issueToken } from './confirm';
import { emailFrom, leadEmail } from './email';
import type { Env } from './env';

function resend(env: Env, path: string, data: unknown, idempotency?: string) {
  return fetch('https://api.resend.com/' + path, {
    method: 'POST',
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
  const proposal = proposals[data.topic];
  const receipt = proposal
    ? `Thank you for your ${proposal}. The Third Spæce team will review your message and follow up by email.`
    : 'We’ve received your message. We’ll get back to you by email.';
  const details = [subject, data.name, data.organization, data.email, data.message, 'Reference ' + key].filter(Boolean).join('\n\n');
  const response = await resend(env, 'emails/batch', [
    { from: emailFrom, to: [leadEmail], reply_to: data.email, subject: 'Third Spæce | ' + subject, text: details },
    { from: emailFrom, to: [data.email], reply_to: site.email, subject: 'Thanks for contacting Third Spæce',
      text: `${receipt}\n\nReference ${key}\n\nThird Spæce\n${site.url}` },
  ], 'third-spaece/inquiry/' + key);
  if (!response.ok) throw new Error('Inquiry send failed');
  const { data: sent } = await response.json<{data?: {id?: string}[]}>();
  if (sent?.length !== 2 || !sent.every(message => message.id)) throw new Error('Incomplete batch');
}

const button = (url: string, label: string) =>
  `<a href="${url}" style="background:#269fff;color:#ffffff;border-radius:40px;padding:15px 24px;display:inline-block;text-decoration:none">${label}</a>`;
const layout = (heading: string, copy: string, action: string, note: string) =>
  `<div style="background:#000;color:#fff;font:18px/1.5 Arial,sans-serif;padding:36px">
      <img src="${site.url}/brand/email-logo.png" width="162" alt="Third Spæce">
      <h1 style="font-size:34px">${heading}</h1>
      <p>${copy}</p>
      ${action}
      <p style="font-size:14px;color:#bdbdbd">${note}</p></div>`;

export async function sendInvite(env: Env, email: string, name: string, url: string) {
  const copy = 'You’ve been invited to the Third Spæce admin portal. Choose a password and set up an authenticator app to sign in.';
  const note = 'This link works once and expires soon. If you weren’t expecting it, you can ignore this email.';
  const safe = name.replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
  const response = await resend(env, 'emails', {
    from: emailFrom, to: [email], reply_to: site.email, subject: 'Set up your Third Spæce admin account',
    text: `Hi ${name},\n\n${copy}\n\n${url}\n\n${note}`,
    html: layout('Welcome to the Team.', `Hi ${safe},<br><br>${copy}`, button(url.replaceAll('&', '&amp;'), 'Set Up My Account'), note),
  });
  if (!response.ok || !(await response.json<{id?: string}>()).id) throw new Error('Invitation send failed');
}

export async function sendConfirmation(env: Env, email: string) {
  const token = await issueToken(email, env.CONFIRMATION_KEY!);
  const url = site.url + '/confirm#' + token;
  const copy = 'Confirm your email to get invitations to Third Spæce events across the DMV and PA.';
  const note = 'This link expires in 24 hours. If you didn’t sign up, you can ignore this email.';
  const response = await resend(env, 'emails', {
    from: emailFrom, to: [email], reply_to: site.email, subject: 'Confirm your Third Spæce event emails',
    text: `${copy}\n\n${url}\n\n${note}`,
    html: layout('Pull Up a Chair.', copy, button(url, 'Confirm My Email'), note),
  });
  if (!response.ok || !(await response.json<{id?: string}>()).id) throw new Error('Confirmation send failed');
}
