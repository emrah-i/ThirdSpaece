import { createSignal, For, Match, onCleanup, onMount, Show, Switch, type JSX } from 'solid-js';
import { emailAddress, isToken, isWalkInCode, proposals, readInquiry, topics, type WalkInMatch, type WalkInState } from '../shared/forms';
import site from '../content/site.json';
import { loadTurnstile } from './turnstile';
import { Icon } from './Icon';

const siteKey = import.meta.env.MODE === 'production' ? site.turnstileSiteKey : '';
type Action = 'inquiries' | 'subscribe' | 'confirm' | 'check-in';
type ResponseData = { message?: string; accepted?: boolean; preview?: boolean; unsubscribed?: boolean; matches?: WalkInMatch[]; more?: boolean };

function RequestForm(props: { action: Action; label: string; children?: JSX.Element; confirmation?: string; details?: Record<string, string>; endpoint?: string; onExpired?: () => void; onConfirmed?: (result: ResponseData) => void }) {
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
      : target.name === 'query' ? 'Enter your name or email'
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
      const endpoint = props.endpoint ?? (props.action === 'confirm' ? 'subscribe/confirm' : props.action);
      const res = await fetch('/api/' + endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, key, token: challenge(), confirmation: props.confirmation, ...props.details }),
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
        props.onConfirmed?.(result);
        if (props.action === 'check-in') return;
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
    class={'form ' + (props.action === 'check-in' ? 'inquiries' : props.action)} aria-busy={busy()}>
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

const outcomes: Record<WalkInState | 'slow', [string, string]> = {
  waiting: ['Checking You In…', 'Keep this page open. It only takes a moment.'],
  done: ['You’re Checked In', 'Your name tag is printing. Pick it up at the door.'],
  refused: ['We Couldn’t Check You In', 'Please see our team at the door. They’ll sort it out.'],
  slow: ['This Is Taking Longer Than Usual', 'Your request is saved. Please see our team at the door.'],
};

/** For guests without a ticket, opened by an event's QR code. They find their registration or sign up, and get a name tag. */
export function CheckIn() {
  const [door, setDoor] = createSignal<{ title: string; open: boolean }>();
  const [problem, setProblem] = createSignal<'' | 'missing' | 'offline'>('');
  const [loading, setLoading] = createSignal(true);
  const [signUp, setSignUp] = createSignal(false);
  /** Every sign-up gets its own ID, which follows the request to the name tag. */
  const [visit, setVisit] = createSignal('');
  const [found, setFound] = createSignal<ResponseData>();
  const [picking, setPicking] = createSignal(false);
  const [error, setError] = createSignal('');
  const [state, setState] = createSignal<WalkInState | 'slow'>();
  let code = '';
  let timer: number | undefined;
  let stopped = false;
  onCleanup(() => { stopped = true; clearTimeout(timer); });

  async function load() {
    setLoading(true);
    setProblem('');
    try {
      const response = isWalkInCode(code) ? await fetch('/api/check-in/' + code, { signal: AbortSignal.timeout(10000) }) : undefined;
      if (!response || response.status === 404) setProblem('missing');
      else if (!response.ok) setProblem('offline');
      else setDoor(await response.json());
    } catch { setProblem('offline'); }
    finally { setLoading(false); }
  }
  function choose(next: boolean) {
    setSignUp(next);
    setFound(undefined);
    setError('');
  }
  function restart() {
    setVisit(crypto.randomUUID());
    choose(false);
    setState(undefined);
  }
  onMount(() => {
    code = new URLSearchParams(location.search).get('code') ?? '';
    restart();
    void load();
  });

  /** Follows a request until the door answers, for a minute and a half. */
  function follow(id: string) {
    const end = Date.now() + 90000;
    setState('waiting');
    async function look() {
      try {
        const response = await fetch('/api/check-in/status/' + id, { signal: AbortSignal.timeout(8000) });
        if (response.ok && !stopped) setState((await response.json<{ state: WalkInState }>()).state);
      } catch { /* asked again below */ }
      if (stopped || state() !== 'waiting') return;
      if (Date.now() > end) setState('slow');
      else timer = window.setTimeout(look, 2000);
    }
    timer = window.setTimeout(look, 1500);
  }
  async function pick(match: WalkInMatch) {
    setPicking(true);
    setError('');
    try {
      const response = await fetch('/api/check-in/pick', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, ref: match.ref }), signal: AbortSignal.timeout(15000) });
      const result: ResponseData = await response.json();
      if (response.ok && result.accepted) follow(match.id);
      else setError(result.message || 'Something went wrong. Please try again.');
    } catch { setError('We couldn’t confirm your request. Check your connection and try again.'); }
    finally { setPicking(false); }
  }

  return <section class="inner">
    <div class="shell inquiry-page check-in-page">
      <header class="page-intro title-glow">
        <h1>Event <span class="text-space-blue">Check-In</span></h1>
        <Show when={door()}>{door => <p class="lead check-in-event">{door().title}</p>}</Show>
      </header>
      <Switch>
        <Match when={state()}>{now => <div class="check-in-state">
          <div role="status"><h2>{outcomes[now()][0]}</h2><p>{outcomes[now()][1]}</p></div>
          <Show when={now() !== 'waiting'}>
            <button class="button" type="button" onClick={restart}>Check In Someone Else <Icon name="arrow-right"/></button>
          </Show>
        </div>}</Match>
        <Match when={loading()}><p class="check-in-state" role="status">Loading…</p></Match>
        <Match when={problem() === 'missing'}>
          <div class="check-in-state"><div role="status"><h2>Scan the Code Again</h2><p>This check-in link isn’t valid. Scan the QR code at the door, or ask our team for help.</p></div></div>
        </Match>
        <Match when={problem() || !door()?.open}>
          <div class="check-in-state">
            <div role="status">
              <h2>{problem() ? 'Check-In Didn’t Load' : 'Check-In Isn’t Open Yet'}</h2>
              <p>{problem() ? 'Check your connection, then try again.' : 'Try again in a moment, or ask our team at the door.'}</p>
            </div>
            <button class="button" type="button" onClick={load}><Icon name="retry"/>Try Again</button>
          </div>
        </Match>
        <Match when={visit()} keyed>{id => <>
          <div class="check-in-choice" role="group" aria-label="How to check in">
            <button type="button" aria-pressed={!signUp()} onClick={() => choose(false)}>I’m Registered</button>
            <button type="button" aria-pressed={signUp()} onClick={() => choose(true)}>Sign Up</button>
          </div>
          <Show when={signUp()} fallback={<>
            <RequestForm action="check-in" endpoint="check-in/search" label="Find Me" details={{ code }} onConfirmed={result => { setError(''); setFound(result); }}>
              <label>Name or Email<input aria-describedby="check-in-query-error" name="query" placeholder="e.g. Avery or you@example.com" autocomplete="off" autocapitalize="words" spellcheck={false} required maxlength="254"/><FieldError id="check-in-query-error"/></label>
            </RequestForm>
            <div aria-live="polite">
              <Show when={found()}>{found => <Show when={found().matches?.length} fallback={
                <div class="check-in-matches"><p>We couldn’t find you on the guest list. Check the spelling, try your email address, or sign up.</p>
                  <button class="text-link" type="button" onClick={() => choose(true)}><span class="link-label">Sign Up Instead</span> <Icon name="arrow-right"/></button></div>}>
                <div class="check-in-matches">
                  <h2>Choose Your Name</h2>
                  <ul><For each={found().matches}>{match => <li>
                    <button type="button" disabled={picking()} aria-label={'Check in ' + match.name} onClick={() => void pick(match)}><span>{match.name}</span><Icon name="arrow-right"/></button>
                  </li>}</For></ul>
                  <p>{found().more ? 'More people match. Add your last name, or use your email address.' : 'Not sure which one is you? Search for your email address instead.'}</p>
                </div>
              </Show>}</Show>
              <Show when={error()}><p class="check-in-error" role="alert">{error()}</p></Show>
            </div>
          </>}>
            <RequestForm action="check-in" label="Check In" details={{ id, code }} onConfirmed={() => follow(id)}>
              <div class="form-pair">
                <label>Full Name<input aria-describedby="inquiries-name-error" name="name" placeholder="e.g. Avery Johnson" autocomplete="name" required maxlength="100"/><FieldError id="inquiries-name-error"/></label>
                <EmailField/>
              </div>
              <div class="form-pair">
                <label>Job Title (Optional)<input name="jobTitle" placeholder="e.g. Designer" autocomplete="organization-title" maxlength="100"/></label>
                <label>Company (Optional)<input name="company" placeholder="e.g. Neighborhood Studio" autocomplete="organization" maxlength="100"/></label>
              </div>
            </RequestForm>
          </Show>
        </>}</Match>
      </Switch>
    </div>
  </section>;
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
