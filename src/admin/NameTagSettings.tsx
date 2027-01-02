import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Icon } from '../components/Icon';
import { nameTagDefaults, type NameTagDefaults } from '../shared/nameTag';
import { confirmAction } from './Dialog';
import { api } from './editor';
import { LoadError } from './LoadError';
import { Message } from './Messages';
import { NameTagFields, NameTagItemFields, NameTagPreview } from './NameTag';
import { SettingsSkeleton } from './Skeleton';
import './attendance.css';

const sample = { role: 'Vendor', jobTitle: 'Event Manager', company: 'Company or organization' };

/** The defaults for every name tag, here and in the Check-In app, which shows this same form. Only the Owner can save them. */
export function NameTagSettingsForm(props: { guard: (check?: () => Promise<boolean>) => void }) {
  const [saved, setSaved] = createSignal<NameTagDefaults>();
  const [tag, setTag] = createSignal<NameTagDefaults>(nameTagDefaults);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const dirty = () => {
    const stored = saved();
    if (!stored) return false;
    const { items, ...sizes } = tag();
    return (Object.keys(sizes) as (keyof typeof sizes)[]).some(key => stored[key] !== sizes[key]) ||
      (Object.keys(items) as (keyof typeof items)[]).some(key => stored.items[key] !== items[key]);
  };
  const sizes = () => { const { items: _, ...sizes } = tag(); return sizes; };
  const content = () => {
    const { items } = tag();
    return { name: items.name === 'first' ? 'Alex' : 'Alex Rivera', role: items.role ? sample.role : undefined,
      jobTitle: items.jobTitle ? sample.jobTitle : undefined, company: items.company ? sample.company : undefined };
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
    const stored = await api<NameTagDefaults>('settings/name-tag');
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
    <Show when={saved()} fallback={
      <Show when={busy()} fallback={<LoadError message={error()} retry={() => void load()}/>}>
        <span class="sr-only" role="status">Loading settings…</span>
        <SettingsSkeleton/>
      </Show>
    }>
      <form class="admin-list admin-settings" onSubmit={save} aria-busy={busy()}>
        <h2>Name Tags</h2>
        <p>Every name tag starts like this, in the portal and in the Check-In app. You can still change one before printing. Longer names start smaller so they fit.</p>
        <div class="admin-settings-columns">
          <div class="admin-settings-fields">
            <NameTagItemFields items={tag().items} change={part => setTag({ ...tag(), items: { ...tag().items, ...part } })}/>
            <NameTagFields tag={sizes()} change={part => setTag({ ...tag(), ...part })}/>
          </div>
          <NameTagPreview tag={sizes()} content={content()}/>
        </div>
        <button class="button" disabled={busy() || !dirty()}><Icon name="save"/>{busy() ? 'Saving…' : 'Save Changes'}</button>
      </form>
    </Show>
  </>;
}
