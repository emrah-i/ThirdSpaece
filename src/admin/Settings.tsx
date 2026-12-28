import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Icon } from '../components/Icon';
import { nameTagDefaults, type NameTagSettings } from '../shared/nameTag';
import { AdminSections } from './Access';
import { confirmAction } from './Dialog';
import { api } from './editor';
import { LoadError } from './LoadError';
import { Message } from './Messages';
import { NameTagFields, NameTagPreview } from './NameTag';
import { SettingsSkeleton } from './Skeleton';
import './attendance.css';

const sample = { name: 'Alex Rivera', role: 'Vendor', jobTitle: 'Event Manager', company: 'Company or organization' };

/** Visible to the Owner only, like the rest of Admin. */
export function SettingsPage(props: { guard: (check?: () => Promise<boolean>) => void }) {
  const [saved, setSaved] = createSignal<NameTagSettings>();
  const [tag, setTag] = createSignal<NameTagSettings>(nameTagDefaults);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const dirty = () => {
    const stored = saved();
    return !!stored && (Object.keys(stored) as (keyof NameTagSettings)[]).some(key => stored[key] !== tag()[key]);
  };

  async function run(action: () => Promise<void>) {
    if (busy()) return;
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  const load = () => run(async () => {
    const stored = await api<NameTagSettings>('settings/name-tag');
    setTag(stored);
    setSaved(stored);
  });
  function save(event: SubmitEvent) {
    event.preventDefault();
    const next = tag();
    if (next.short > next.long) {
      setMessage('');
      return setError('The short side can’t be longer than the long side.');
    }
    void run(async () => {
      await api('settings/name-tag', next);
      setSaved(next);
      setMessage('Name tag defaults saved.');
    });
  }

  function beforeUnload(event: BeforeUnloadEvent) {
    if (dirty() || (saved() && busy())) { event.preventDefault(); event.returnValue = true; }
  }
  onMount(() => {
    void load();
    window.addEventListener('beforeunload', beforeUnload);
    props.guard(async () => {
      if (saved() && busy()) return false;
      if (!dirty()) return true;
      const trigger = document.activeElement as HTMLElement | null;
      const leaving = await confirmAction({ title: 'Discard Changes', action: 'Discard Changes', cancel: 'Keep Editing', destructive: true,
        message: 'Discard unsaved changes and leave Settings?' });
      if (!leaving) trigger?.focus({ preventScroll: true });
      return leaving;
    });
  });
  onCleanup(() => {
    props.guard();
    window.removeEventListener('beforeunload', beforeUnload);
  });

  return <>
    <Message tone="success" text={message()} close={() => setMessage('')} />
    <Message tone="error" text={saved() ? error() : ''} close={() => setError('')} />
    <div class="admin-row"><h1>Admin</h1></div>
    <AdminSections current="settings"/>
    <Show when={saved()} fallback={
      <Show when={busy()} fallback={<LoadError message={error()} retry={() => void load()}/>}>
        <span class="sr-only" role="status">Loading settings…</span>
        <SettingsSkeleton/>
      </Show>
    }>
      <form class="admin-list admin-settings" onSubmit={save} aria-busy={busy()}>
        <h2>Name Tags</h2>
        <p>Every name tag starts with these sizes. You can still change them for one tag before printing. Longer names start smaller so they fit.</p>
        <div class="admin-settings-columns">
          <NameTagFields tag={tag()} change={part => setTag({ ...tag(), ...part })}/>
          <NameTagPreview tag={tag()} content={sample}/>
        </div>
        <button class="button" disabled={busy() || !dirty()}><Icon name="save"/>{busy() ? 'Saving…' : 'Save Changes'}</button>
      </form>
    </Show>
  </>;
}
