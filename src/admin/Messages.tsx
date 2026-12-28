import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack, type ComponentProps } from 'solid-js';
import { Icon } from '../components/Icon';

type Tone = 'success' | 'warning' | 'error';
type Action = { label: string; icon: ComponentProps<typeof Icon>['name']; run: () => void };
type Entry = {
  tone: Tone; text: string; action?: Action; close: () => void;
  paused: () => boolean; setPaused: (on: boolean) => void; leaving: () => boolean; setLeaving: (on: boolean) => void;
};
/** How long good news stays, and how long a message fades. */
const [stay, fade] = [8000, 200];
/** Newest first. */
const [entries, setEntries] = createSignal<Entry[]>([]);

function leave(entry: Entry) {
  if (untrack(entry.leaving)) return;
  entry.setLeaving(true);
  window.setTimeout(() => setEntries(list => list.filter(item => item !== entry)), fade);
}
function show(tone: Tone, text: string, close: () => void, action?: Action) {
  const [paused, setPaused] = createSignal(false);
  const [leaving, setLeaving] = createSignal(false);
  const entry: Entry = { tone, text, action, close, paused, setPaused, leaving, setLeaving };
  setEntries(list => [entry, ...list]);
  return entry;
}

/**
 * Pops up at the top of the page when `text` gets a value. `close` should empty it.
 * Good news empties it right away and leaves on its own time. Other tones stay until `text` is empty.
 */
export function Message(props: { tone: Tone; text: string; close: () => void; action?: Action }) {
  const undoable: Entry[] = [];
  createEffect(() => {
    const text = props.text;
    if (!text) return;
    untrack(() => {
      const entry = show(props.tone, text, () => props.close(), props.action);
      if (props.tone !== 'success') return onCleanup(() => leave(entry));
      if (entry.action) undoable.push(entry);
      props.close();
    });
  });
  // An action belongs to its page.
  onCleanup(() => undoable.forEach(leave));
  return null;
}

function PopUp(props: { entry: Entry }) {
  const entry = props.entry;
  const timed = entry.tone === 'success';
  const [hovered, setHovered] = createSignal(false);
  const [focused, setFocused] = createSignal(false);
  const held = createMemo(() => entry.paused() || hovered() || focused());
  let box!: HTMLDivElement;
  let before: HTMLElement | null = null;
  let left = stay;
  createEffect(() => {
    if (!timed || held() || entry.leaving()) return;
    const start = performance.now();
    const timer = window.setTimeout(() => leave(entry), left);
    onCleanup(() => {
      window.clearTimeout(timer);
      left = Math.max(0, left - (performance.now() - start));
    });
  });
  const finish = (then?: () => void) => {
    const back = before;
    if (!timed) entry.close();
    then?.();
    leave(entry);
    if (back?.isConnected) back.focus({ preventScroll: true });
  };
  return (
    <div class="admin-message-row" inert={entry.leaving()}><div>
      <div ref={box} class="admin-message" data-tone={{ success: 'green', warning: 'amber', error: 'red' }[entry.tone]}
        data-held={held() ? '' : undefined} style={{ '--message-time': stay + 'ms' }}
        onPointerEnter={e => setHovered(e.pointerType !== 'touch')} onPointerLeave={() => setHovered(false)}
        onFocusIn={e => {
          setFocused(e.target.matches(':focus-visible'));
          if (!box.contains(e.relatedTarget as Node | null)) before = e.relatedTarget as HTMLElement | null;
        }}
        onFocusOut={() => setFocused(false)}>
        <p role={entry.leaving() ? undefined : entry.tone === 'error' ? 'alert' : 'status'}>{entry.text}</p>
        <Show when={entry.action}>{action =>
          <button type="button" class="admin-icon" aria-label={action().label} title={action().label} onClick={() => finish(action().run)}><Icon name={action().icon} /></button>}</Show>
        <Show when={timed}>
          <button type="button" class="admin-icon" aria-label={entry.paused() ? 'Resume Timer' : 'Keep Message'} title={entry.paused() ? 'Resume Timer' : 'Keep Message'}
            onClick={() => {
              entry.setPaused(!entry.paused());
              // Resuming starts the timer again even while the button has the keyboard.
              if (!entry.paused()) setFocused(false);
            }}><Icon name={entry.paused() ? 'play' : 'pause'} /></button>
        </Show>
        <button type="button" class="admin-icon" aria-label="Dismiss" title="Dismiss" onClick={() => finish()}>
          <Show when={timed}><svg class="admin-message-ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" /><circle cx="20" cy="20" r="16" pathLength="1" /></svg></Show>
          <Icon name="close" />
        </button>
      </div>
    </div></div>
  );
}

/** Shows every Message. The portal mounts this once. */
export function Messages() {
  onCleanup(() => setEntries([]));
  return <div class="admin-messages"><For each={entries()}>{entry => <PopUp entry={entry} />}</For></div>;
}
