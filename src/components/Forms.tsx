import { createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { emailAddress, isToken, readInquiry, topics } from '../shared/forms';
import site from '../content/site.json';
import { loadTurnstile } from './turnstile';
import { Icon } from './Icon';

const siteKey = import.meta.env.MODE === 'production' ? site.turnstileSiteKey : '';
type Action = 'inquiries' | 'subscribe' | 'confirm';
type ResponseData = { message?: string; accepted?: boolean; preview?: boolean; unsubscribed?: boolean };

function RequestForm(props: { action: Action; label: string; children?: JSX.Element; confirmation?: string }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [success, setSuccess] = createSignal('');
  const [challenge, setChallenge] = createSignal('');
  const [verificationFailed, setVerificationFailed] = createSignal(false);
  let container!: HTMLDivElement;
  let dispose: (() => void) | undefined;
  let previous = '';
  let key = '';
  let stopped = false;

  async function verify() {
    if (!siteKey) return;
    dispose?.();
    setChallenge('');
    setVerificationFailed(false);
    try {
      const api = await loadTurnstile();
      if (stopped) return;
      const fail = () => { setChallenge(''); setVerificationFailed(true); };
      const id = api.render(container, {
        sitekey: siteKey, action: props.action, size: 'flexible', theme: 'dark',
        callback: setChallenge, 'error-callback': fail, 'expired-callback': fail,
      });
      dispose = () => api.remove(id);
    } catch { setVerificationFailed(true); }
  }
  onMount(() => { void verify(); });
  onCleanup(() => { stopped = true; dispose?.(); });

  async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    if (busy()) return;
    setError('');
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (props.action !== 'confirm' && !emailAddress(data.email)) return setError('Enter a valid email address.');
    if (siteKey && !challenge()) return setError('Please complete verification first.');
    if (props.action === 'inquiries') {
      const inquiry = readInquiry(data);
      if (!inquiry) return setError('Check your name, email, reason and message.');
      const values = JSON.stringify(inquiry);
      if (previous !== values) { key = crypto.randomUUID(); previous = values; }
    }
    delete data['cf-turnstile-response'];
    setBusy(true);
    try {
      const endpoint = props.action === 'confirm' ? 'subscribe/confirm' : props.action;
      const res = await fetch('/api/' + endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, key, token: challenge(), confirmation: props.confirmation }),
        signal: AbortSignal.timeout(26000),
      });
      const result: ResponseData = await res.json();
      if (res.status === 410) {
        setSuccess('This confirmation link has expired or is invalid.');
      } else if (!res.ok || !result.accepted) {
        setError(result.message || 'Something went wrong. Please try again.');
      } else if (result.preview) {
        setSuccess('Local preview only. Your request was validated. No email was sent or data saved.');
      } else if (result.unsubscribed) {
        setSuccess('This address was previously unsubscribed. Your preference is unchanged. Contact us if you’d like to rejoin.');
      } else {
        setSuccess({
          inquiries: 'Thanks for getting in touch. We’ve sent you a receipt and will reply by email.',
          subscribe: 'Check your inbox for a link to confirm your subscription.',
          confirm: 'You’re on the list. We’ll send new event announcements to your inbox.',
        }[props.action]);
      }
    } catch {
      setError('We couldn’t confirm your request. Check your connection and try again.');
    } finally {
      setBusy(false);
      if (!success()) void verify();
      else { dispose?.(); dispose = undefined; }
    }
  }

  return <form id={props.action === 'inquiries' ? 'contact-form' : undefined} method="post" onSubmit={submit} class={'form ' + props.action} aria-busy={busy()}>
    <Show when={!success()} fallback={
      <div role="status"><p>{success()}</p>
        <Show when={props.action === 'confirm'}><a class="text-link mt-5" href="/events"><span class="link-label">Browse Events</span> <Icon name="arrow-right"/></a></Show>
      </div>
    }>
      <input type="text" class="trap" name="website" tabindex="-1" aria-hidden="true" autocomplete="off"/>
      {props.children}
      <div class="verification" ref={container}/>
      <Show when={verificationFailed()}>
        <button class="button" type="button" onClick={verify}>Retry Verification</button>
      </Show>
      <button class="button" type="submit" disabled={busy() || !!siteKey && !challenge()}>
        {busy() ? 'Sending…' : props.label} <Icon name="arrow-right"/>
      </button>
      <Show when={error()}><p role="alert">{error()}</p></Show>
    </Show>
    <noscript>Enable JavaScript to submit this form, or email {site.email}.</noscript>
  </form>;
}

function EmailField() {
  return <label>Email Address<input type="email" placeholder="you@example.com" name="email" autocomplete="email" required maxlength="254"/></label>;
}

export function Newsletter() {
  return <section class="newsletter" aria-labelledby="newsletter-title">
    <header class="page-intro">
      <h2 id="newsletter-title">Stay Updated on <span class="text-space-blue">New Events</span></h2>
      <p class="lead">Get an email when we announce our next coffee meetup, workshop, or community gathering.</p>
    </header>
    <RequestForm action="subscribe" label="Subscribe">
      <input aria-label="Newsletter email address" type="email" name="email" placeholder="you@example.com"
        autocomplete="email" required maxlength="254"/>
    </RequestForm>
  </section>;
}

export function InquiryForm() {
  return <RequestForm action="inquiries" label="Send Message">
    <label>Your Name<input name="name" placeholder="e.g. Avery Johnson" autocomplete="name" required maxlength="100"/></label>
    <EmailField/>
    <label>Organization (Optional)<input name="organization" placeholder="e.g. Neighborhood Studio" autocomplete="organization" maxlength="150"/></label>
    <label>Reason for Reaching Out
      <span class="select-field">
        <select required name="topic">
          <option value="">Choose a Reason</option>
          <For each={Object.entries(topics)}>{([key, value]) => <option value={key}>{value}</option>}</For>
        </select>
        <Icon name="chevron" class="select-chevron"/>
      </span>
    </label>
    <label>Message<textarea name="message" placeholder="Tell us how we can help…" required maxlength="3000" rows="5"/></label>
    <p class="fine">We’ll use your details to respond to this inquiry. <a class="inline-link" href="/privacy">Privacy policy</a></p>
  </RequestForm>;
}

export function Confirm() {
  const [token, setToken] = createSignal<string>();
  onMount(() => {
    const readLink = () => {
      if (location.hash === '#main' && token() !== undefined) return;
      const value = location.hash.slice(1);
      setToken(isToken(value) ? value : '');
      history.replaceState(null, '', '/confirm');
    };
    readLink();
    window.addEventListener('hashchange', readLink);
    onCleanup(() => window.removeEventListener('hashchange', readLink));
  });
  return <section class="shell inner focused">
    <div class="title-glow">
      <h1>Confirm Your Email</h1>
      <Show when={token() !== undefined}>
        <Show keyed when={token()} fallback={<p class="lead">Open the confirmation link in your email or <a class="inline-link" href="/events">browse events</a>.</p>}>
          {value => <div class="mt-6">
            <RequestForm action="confirm" confirmation={value} label="Confirm Subscription">
              <p>Choose the button below to receive event announcements from Third Spæce.</p>
            </RequestForm>
          </div>}
        </Show>
      </Show>
    </div>
  </section>;
}
