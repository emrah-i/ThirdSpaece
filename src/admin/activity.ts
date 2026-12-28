import { onCleanup, onMount } from 'solid-js';
import { api } from './editor';

const wait = 5 * 60000;
const signs = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

/**
 * Renews the session while someone uses the portal, at most every five minutes. There is no timer, so an open page
 * that nobody touches still runs out. Returns a function that waits for a renewal in progress.
 */
export function keepSession(active: () => boolean) {
  let last = 0;
  let renewal: Promise<unknown> | undefined;
  function seen() {
    if (!active() || Date.now() - last < wait) return;
    last = Date.now();
    // A session that already ran out opens the sign-in form through `api`. Anything else is tried again later.
    renewal = api('session/renew', {}).catch(() => {}).finally(() => { renewal = undefined; });
  }
  onMount(() => { for (const sign of signs) window.addEventListener(sign, seen, { passive: true, capture: true }); });
  onCleanup(() => { for (const sign of signs) window.removeEventListener(sign, seen, { capture: true }); });
  return async () => { await renewal; };
}
