import { createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { emailAddress, isToken, proposals, readInquiry, topics } from '../shared/forms';
import site from '../content/site.json';
import { loadTurnstile } from './turnstile';
import { Icon } from './Icon';

const siteKey = import.meta.env.MODE === 'production' ? site.turnstileSiteKey : '';
type Action = 'inquiries' | 'subscribe' | 'confirm';
type ResponseData = { message?: string; accepted?: boolean; preview?: boolean; unsubscribed?: boolean };

function RequestForm(props: { action: Action; label: string; children?: JSX.Element; confirmation?: string; onExpired?: () => void; onConfirmed?: () => void }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [success, setSuccess] = createSignal('');
  const [challenge, setChallenge] = createSignal('');
  const [verification, setVerification] = createSignal<'loading' | 'pending' | 'failed'>('loading');
  let container!: HTMLDivElement;
  let dispose: (() => void) | undefined;
  let previous = '';
  let key = '';
  let stopped = false;

  async function verify() {
    if (!siteKey) return;
    dispose?.();
    setChallenge('');
    setVerification('loading');
    try {
      const api = await loadTurnstile();
      if (stopped) return;
      const fail = () => { setChallenge(''); setVerification('failed'); };
      setVerification('pending');
      const id = api.render(container, {
        sitekey: siteKey, action: props.action, size: 'flexible', theme: 'dark',
        callback: setChallenge, 'error-callback': fail, 'expired-callback': fail,
      });
      dispose = () => api.remove(id);
    } catch { setVerification('failed'); }
  }
  onMount(() => { void verify(); });
  onCleanup(() => { stopped = true; dispose?.(); });

  let activeTip: HTMLElement | undefined;
  let timer: number | undefined;
  function dismiss() {
    if (!activeTip) return;
    clearTimeout(timer);
    activeTip.hidden = true;
    activeTip = undefined;
    window.removeEventListener('keydown', escape);
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape') dismiss();
  }
  onCleanup(dismiss);

  function showTip(tip: HTMLElement) {
    dismiss();
    activeTip = tip;
    tip.hidden = false;
    tip.classList.remove('fading');
    window.addEventListener('keydown', escape);
    timer = window.setTimeout(() => {
      tip.classList.add('fading');
      window.removeEventListener('keydown', escape);
    }, 3000);
  }

  function validate(target: EventTarget | null, show = false) {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)
      || !target.required) return true;
    const message = target.name === 'email' ? 'Enter a valid email address'
      : target.name === 'name' ? 'Enter your name'
      : target.name === 'topic' ? 'Choose a reason for reaching out' : 'Enter a message';
    const valid = target.name === 'email' ? !!emailAddress(target.value) : !!target.value.trim();
    target.setAttribute('aria-invalid', String(!valid));
    const feedback = document.getElementById(target.getAttribute('aria-describedby')?.split(' ')[0] ?? '');
    if (feedback) {
      if (valid && feedback === activeTip) dismiss();
      if (valid || !feedback.textContent) feedback.textContent = valid ? '' : message;
      if (!valid && show) showTip(feedback);
    }
    return valid;
  }

  async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    if (busy()) return;
    setError('');
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const invalid = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[required]')).filter(field => !validate(field));
    if (invalid.length) {
      invalid[0].focus();
      validate(invalid[0], true);
      return;
    }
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
      if (res.status === 410 && props.onExpired) {
        if (!stopped) props.onExpired();
      } else if (!res.ok || !result.accepted) {
        setError(result.message || 'Something went wrong. Please try again.');
      } else if (result.preview) {
        setSuccess('Local preview only. Your request was validated. No email was sent or data saved.');
      } else if (result.unsubscribed) {
        setSuccess('This address was previously unsubscribed. Your preference is unchanged. Contact us if you’d like to rejoin.');
      } else {
        if (props.action === 'confirm') props.onConfirmed?.();
        const inquiry = props.action === 'inquiries' && readInquiry(data);
        const proposal = inquiry && proposals[inquiry.topic];
        setSuccess({
          inquiries: inquiry && proposal
            ? `Thanks, ${inquiry.name.split(/\s+/)[0]}! We received your ${proposal}${inquiry.organization ? ' from ' + inquiry.organization : ''}. We’ve emailed you a receipt. Our team will review your message and follow up by email.`
            : 'Thanks for getting in touch. We’ve sent you a receipt and will reply by email.',
          subscribe: 'Check your inbox for a link to confirm your subscription.',
          confirm: 'You’re on the list. You can unsubscribe from all our marketing emails using the link in your welcome email or any newsletter.',
        }[props.action]);
      }
    } catch {
      setError('We couldn’t confirm your request. Check your connection and try again.');
    } finally {
      setBusy(false);
      if (!stopped) {
        if (!success()) void verify();
        else { dispose?.(); dispose = undefined; }
      }
    }
  }

  return <form id={props.action === 'inquiries' ? 'contact-form' : undefined} method="post" novalidate onSubmit={submit}
    onFocusIn={e => { if (e.target.matches('[aria-invalid=true]')) validate(e.target, true); }}
    onFocusOut={e => validate(e.target, true)}
    onInput={e => { if (e.target.matches('[aria-invalid=true]')) validate(e.target); }}
    class={'form ' + props.action} aria-busy={busy()}>
    <Show when={!success()} fallback={
      <div role="status"><p>{success()}</p>
        <Show when={props.action === 'confirm'}><a class="text-link mt-5" href="/events"><span class="link-label">Explore Events</span> <Icon name="arrow-right"/></a></Show>
      </div>
    }>
      <input type="text" class="trap" name="website" tabindex="-1" aria-hidden="true" autocomplete="off"/>
      {props.children}
      <div class="verification" ref={container}/>
      <Show when={siteKey && !challenge()}>
        <p role="status">{verification() === 'loading' ? 'Verifying…'
          : verification() === 'failed' ? 'Verification failed. Try again.' : 'Complete verification to continue'}</p>
        <Show when={verification() === 'failed'}>
          <button class="button" type="button" onClick={verify}>Retry Verification</button>
        </Show>
      </Show>
      <button class="button" type="submit" disabled={busy() || !!siteKey && !challenge()}>
        {busy() ? 'Sending…' : props.label} <Icon name="arrow-right"/>
      </button>
      <Show when={error()}><p role="alert">{error()}</p></Show>
    </Show>
    <noscript>Enable JavaScript to submit this form, or email {site.email}.</noscript>
  </form>;
}

function FieldError(props: { id: string }) {
  return <span class="field-error" id={props.id} role="tooltip" aria-live="polite" hidden/>;
}

function EmailField() {
  return <label>Email Address<input aria-describedby="inquiries-email-error" type="email" placeholder="you@example.com" name="email" autocomplete="email" required maxlength="254"/><FieldError id="inquiries-email-error"/></label>;
}

function SubscriptionForm(props: { label: string; recovery?: boolean }) {
  const errorId = props.recovery ? 'resend-email-error' : 'subscribe-email-error';
  return <RequestForm action="subscribe" label={props.label}>
    <input aria-describedby={errorId} aria-label={props.recovery ? 'Confirmation email address' : 'Newsletter email address'} type="email" name="email" placeholder="you@example.com"
      autocomplete="email" required maxlength="254"/>
    <FieldError id={errorId}/>
  </RequestForm>;
}

export function Newsletter() {
  return <section class="newsletter" aria-labelledby="newsletter-title">
    <header class="page-intro title-glow">
      <h2 id="newsletter-title">Stay Updated on <span class="text-space-blue">New Events</span></h2>
      <p class="lead">Get an email when we announce our next event. Confirm your email to join. Unsubscribe anytime.</p>
    </header>
    <SubscriptionForm label="Subscribe"/>
  </section>;
}

export function InquiryForm() {
  const [length, setLength] = createSignal(0);
  let reason!: HTMLSelectElement;
  onMount(() => {
    const topic = new URLSearchParams(location.search).get('topic');
    if (topic && Object.hasOwn(topics, topic)) reason.value = topic;
  });
  return <RequestForm action="inquiries" label="Send Message">
    <div class="form-pair">
    <label>Your Name<input aria-describedby="inquiries-name-error" name="name" placeholder="e.g. Avery Johnson" autocomplete="name" required maxlength="100"/><FieldError id="inquiries-name-error"/></label>
    <EmailField/>
    </div>
    <div class="form-pair">
    <label>Organization (Optional)<input name="organization" placeholder="e.g. Neighborhood Studio" autocomplete="organization" maxlength="150"/></label>
    <label>Reason for Reaching Out
      <span class="select-field">
        <select aria-describedby="inquiries-topic-error" ref={reason} required name="topic">
          <option value="">Choose a Reason</option>
          <For each={Object.entries(topics)}>{([key, value]) => <option value={key}>{value}</option>}</For>
        </select>
        <Icon name="chevron" class="select-chevron"/>
      </span>
      <FieldError id="inquiries-topic-error"/>
    </label>
    </div>
    <label>Message<textarea name="message" aria-describedby="inquiries-message-error message-count"
      onInput={e => setLength(e.currentTarget.value.length)} placeholder="Tell us how we can help…" required maxlength="3000" rows="5"/>
      <FieldError id="inquiries-message-error"/>
      <span id="message-count" classList={{ 'near-limit': length() >= 2700 }} aria-hidden="true">{length().toLocaleString('en-US')} / 3,000</span>
    </label>
  </RequestForm>;
}

export function Confirm() {
  const [confirmed,setConfirmed] = createSignal(false);
  const [token, setToken] = createSignal<string>();
  onMount(() => {
    const readLink = () => {
      if (location.hash === '#main' && token() !== undefined) return;
      const value = location.hash.slice(1);
      setConfirmed(false);
      setToken(isToken(value) ? value : '');
      history.replaceState(null, '', '/confirm');
    };
    readLink();
    window.addEventListener('hashchange', readLink);
    onCleanup(() => window.removeEventListener('hashchange', readLink));
  });
  return <section class="shell inner focused">
    <div class="confirmation">
      <img src="/brand/wide.svg" alt="Third Spæce" width="160" class="mx-auto mb-6"/>
      <header class="title-glow">
        <h1 aria-live="polite">{confirmed() ? <>Email <span class="text-space-blue">Confirmed</span></> : token() === '' ? 'Request a New Confirmation Link' : 'Confirm Your Email'}</h1>
        <Show when={token()!==undefined && !confirmed()}>
          <p class="lead">{token() ? 'Choose the button below to receive event announcements from Third Spæce.' : 'Enter your email address and we’ll send you a new confirmation link'}</p>
        </Show>
      </header>
      <Show when={token() !== undefined}>
        <Show keyed when={token()} fallback={<>
          <SubscriptionForm label="Resend Confirmation" recovery/>
          <a class="text-link mt-5" href="/events"><span class="link-label">Browse Events</span> <Icon name="arrow-right"/></a>
        </>}>
          {value => <div class="mt-6">
            <RequestForm action="confirm" confirmation={value} label="Confirm Subscription" onExpired={() => setToken('')} onConfirmed={()=>setConfirmed(true)}/>
          </div>}
        </Show>
      </Show>
    </div>
  </section>;
}
