import { createSignal, onMount, Show } from 'solid-js';
import { invitePath, login } from '../shared/adminRoutes';
import { DevLabel } from '../components/DevLabel';
import { Icon } from '../components/Icon';
import { api } from './editor';

type Invite = { token_hash?: string; type?: string };

export const Logo = () => <div class="logo-row"><img src="/brand/wide.svg" width="172" height="29" alt="Third Spæce" /><DevLabel /></div>;

export function SignIn(props: { onSuccess: () => void | Promise<void>; invite?: Invite }) {
  let invite = props.invite;
  let accepted = false;
  const [message, setMessage] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [step, setStep] = createSignal<{ qr?: string; secret?: string }>();
  let code: HTMLInputElement | undefined;
  async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    if (busy()) return;
    setBusy(true);
    setMessage('');
    try {
      if (!step()) {
        const data = Object.fromEntries(new FormData(e.currentTarget));
        const enrolled = props.invite ? await accept(data) : (await api<{ enrolled: boolean }>('login', data)).enrolled;
        setStep(enrolled ? {} : await api<{ qr: string; secret: string }>('mfa/enroll', {}));
        code?.focus({ preventScroll: true });
        return;
      }
      const value = code!.value;
      const { challenge } = await api<{ challenge: string }>('mfa/challenge', {});
      await api('mfa/verify', { challenge, code: value });
      await props.onSuccess();
    } catch (err) {
      setMessage((err as Error).message);
      code?.select();
    } finally {
      setBusy(false);
    }
  }
  async function accept({ password, confirmation }: Record<string, FormDataEntryValue>) {
    if (password !== confirmation) throw new Error('The passwords don’t match.');
    try {
      if (!accepted) await api('invite/accept', { ...invite, password });
      accepted = true;
    } catch (err) {
      // The link is spent once it opens. Retry a rejected password with the session it started.
      if ((err as { opened?: boolean }).opened) invite = {};
      throw err;
    }
    return false;
  }
  async function back() {
    if (props.invite) return location.assign(login);
    setBusy(true);
    setMessage('');
    try {
      await api('logout', {});
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setStep(undefined);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} class="admin-auth" aria-busy={busy()}>
      <Logo />
      <Show when={step()} fallback={<Show when={!props.invite} fallback={<>
        <h1>Set Up Your Account</h1>
        <p>Choose a password. Next, you’ll connect an authenticator app.</p>
        <label>New Password<input type="password" name="password" placeholder="Create a password" required minlength="12" maxlength="72"
          autocomplete="new-password" aria-describedby="password-help" /></label>
        <small id="password-help">Use at least 12 characters.</small>
        <label>Confirm Password<input type="password" name="confirmation" placeholder="Enter it again" required autocomplete="new-password" /></label>
      </>}>
        <h1>Admin Sign In</h1>
        <label>Email Address<input type="email" name="email" placeholder="name@example.com" required autocomplete="username" /></label>
        <label>Password<input type="password" required name="password" placeholder="Enter your password" autocomplete="current-password" /></label>
      </Show>}>
        <h1>{step()?.qr ? 'Set Up Two-Factor Authentication' : 'Verify Your Identity'}</h1>
        <Show when={step()?.qr} fallback={<p>Enter the six-digit code from your authenticator app.</p>}>
          {(qr) => <>
            <p>Scan this QR code with Google Authenticator, Microsoft Authenticator or 1Password. Then enter the six-digit code.</p>
            <img class="admin-qr" width="192" height="192" alt="Authenticator setup QR code"
              src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr())} />
            <details><summary>Enter a Setup Key Instead</summary><code>{step()?.secret}</code></details>
          </>}
        </Show>
        <label>Verification Code
          <input ref={code} name="code" required inputmode="numeric" autocomplete="one-time-code"
            pattern="[0-9]{6}" placeholder="000000" onInput={e => {
              e.currentTarget.value = e.currentTarget.value.replace(/\s/g, '');
            }} />
        </label>
      </Show>
      <Show when={message()}><p role="alert">{message()}</p></Show>
      <button class="button" disabled={busy()}>
        {busy() ? 'Checking…' : step() ? 'Verify' : props.invite ? 'Continue' : 'Sign In'}
      </button>
      <Show when={step() || props.invite}>
        <button type="button" class="text-link" disabled={busy()} onClick={back}><Icon name="arrow-left" /><span class="link-label">Back to Sign In</span></button>
      </Show>
    </form>
  );
}

/** Opened from an invitation or access reset. The token is read from the fragment and only sent on submit. */
export function InvitePage() {
  const params = new URLSearchParams(location.hash.slice(1));
  const token_hash = params.get('token') ?? '';
  onMount(() => { document.title = 'Set Up Your Account | Third Spæce'; });
  return (
    <div class="admin">
      <div class="admin-login">
        <Show when={token_hash} fallback={<div class="admin-auth">
          <Logo />
          <h1>Open Your Full Link</h1>
          <p>This link is incomplete. Open it again from your invitation, or ask the site owner for a new one.</p>
          <a class="admin-link" href={login}>Go to Sign In</a>
        </div>}>
          <SignIn invite={{ token_hash, type: params.get('type') ?? 'invite' }}
            onSuccess={() => location.replace('/admin')} />
        </Show>
      </div>
    </div>
  );
}
export const isInvite = () => location.pathname.replace(/\/$/, '') === invitePath;
