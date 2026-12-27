import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Env } from './env';

const root = 'https://api.postforme.dev/v1';

/** A failure that is safe to show in the portal. Codes avoid 401 and 403, which mean the portal session. */
export class PostForMeError extends Error {
  /** `uncertain` means the request may still have gone through. */
  constructor(message: string, public code: number, public uncertain = false) { super(message); }
}

async function failure(response: Response, reading: boolean) {
  if (response.status === 401 || response.status === 403)
    return new PostForMeError('Post for Me refused the site’s API key. Ask the site owner to check it.', 503);
  if (response.status === 404) return new PostForMeError('This is no longer in Post for Me.', 404);
  if (response.status === 429) return new PostForMeError('Post for Me is limiting requests. Try again in a minute.', 429);
  if (response.status >= 500) return new PostForMeError('Post for Me is unavailable. Try again.', 503, !reading);
  const { message, errors } = await response.json<{ message?: string | string[]; errors?: string[] }>().catch(() => ({ message: '', errors: [] }));
  const reasons = [errors?.length ? errors : message].flat().filter(Boolean).join('; ');
  return new PostForMeError('Post for Me didn’t accept this. ' + reasons, 400);
}

export async function postForMe<T = unknown>(env: Env, path: string, method = 'GET', body?: unknown): Promise<T> {
  if (!env.POST_FOR_ME_API_KEY) throw new PostForMeError('Post for Me isn’t connected. Add POST_FOR_ME_API_KEY to the Worker.', 503);
  const reading = method === 'GET';
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(root + path, {
        method,
        headers: { Authorization: 'Bearer ' + env.POST_FOR_ME_API_KEY, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new PostForMeError(reading ? 'Post for Me didn’t respond. Try again.'
        : 'Post for Me didn’t respond. Check the Social Media page before trying again.', 503, !reading);
    }
    // It allows five requests a second, which opening the page can briefly reach.
    if (response.status === 429 && attempt < 2) {
      const wait = Number(response.headers.get('retry-after') ?? 1);
      if (wait <= 2) {
        await new Promise(resolve => setTimeout(resolve, wait * 1000));
        continue;
      }
    }
    if (!response.ok) throw await failure(response, reading);
    return response.json<T>();
  }
}

const mediaPath = '/api/admin/social/media?';
const signature = (env: Env, url: string) => createHmac('sha256', 'social-media:' + env.POST_FOR_ME_API_KEY).update(url).digest('base64url');

/** An address on this site for a file held elsewhere. The signature means only files we were given can be opened or posted. */
export const signedMedia = (env: Env, url: string) => mediaPath + new URLSearchParams({ url, key: signature(env, url) });
export function openMedia(env: Env, src: string) {
  const query = new URLSearchParams(src.startsWith(mediaPath) ? src.slice(mediaPath.length) : '');
  const url = query.get('url') ?? '';
  const given = Buffer.from(query.get('key') ?? '');
  const expected = Buffer.from(signature(env, url));
  if (!env.POST_FOR_ME_API_KEY || !url.startsWith('https://') || given.length !== expected.length || !timingSafeEqual(given, expected))
    throw new PostForMeError('This file is no longer available. Add it again.', 400);
  return url;
}
