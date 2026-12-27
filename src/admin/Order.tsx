import { createSignal, Show } from 'solid-js';
import { Icon } from '../components/Icon';

const each = '.admin-order';

/** Move up, move down and remove buttons beside one item in a list. Remove turns them into Cancel and Confirm first. */
export function Order(props: {
  index: number;
  count: number;
  move: (to: number) => void;
  remove: () => void;
  name: string;
}) {
  const [confirming, setConfirming] = createSignal(false);
  let root!: HTMLSpanElement;
  let last!: HTMLButtonElement;
  function cancel() {
    setConfirming(false);
    last.focus({ preventScroll: true });
  }
  function remove(event: MouseEvent) {
    if (!confirming()) {
      setConfirming(true);
      // WebKit does not focus a clicked button, and leaving the buttons cancels.
      last.focus({ preventScroll: true });
      return;
    }
    // Confirm appears under the pointer, so the second half of a double-click must not count.
    if (event.detail > 1) return;
    const scope = root.closest('fieldset, .admin-picker, section')!;
    const position = Array.from(scope.querySelectorAll(each)).indexOf(root);
    // Lists keyed by position reuse this component for the next item.
    setConfirming(false);
    props.remove();
    const left = scope.querySelectorAll(each);
    const next = left[Math.min(position, left.length - 1)]?.querySelector<HTMLElement>('.admin-remove')
      ?? scope.querySelector<HTMLElement>('select, input, button');
    next?.focus({ preventScroll: true });
  }
  return (
    <span
      class="admin-tools admin-order"
      ref={root}
      onMouseDown={(e) => {
        // Pressing a button would otherwise take focus away in WebKit and cancel before the click.
        if (confirming()) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (!confirming()) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        } else if (e.repeat && e.key === 'Enter') e.preventDefault();
      }}
      onFocusOut={(e) => {
        if (document.hasFocus() && !root.contains(e.relatedTarget as Node | null)) setConfirming(false);
      }}
    >
      <button
        type="button"
        class="admin-secondary admin-square"
        aria-label={confirming() ? 'Keep ' + props.name : 'Move ' + props.name + ' up'}
        title={confirming() ? 'Cancel' : undefined}
        disabled={!confirming() && !props.index}
        onClick={() => (confirming() ? cancel() : props.move(props.index - 1))}
      >
        <Icon name={confirming() ? 'close' : 'arrow-up'} />
      </button>
      <Show when={!confirming()}>
        <button
          type="button"
          class="admin-secondary admin-square"
          aria-label={'Move ' + props.name + ' down'}
          disabled={props.index === props.count - 1}
          onClick={() => props.move(props.index + 1)}
        >
          <Icon name="arrow-down" />
        </button>
      </Show>
      <button
        type="button"
        ref={last}
        class="admin-secondary admin-remove"
        classList={{ 'admin-square': !confirming() }}
        aria-label={(confirming() ? 'Confirm removing ' : 'Remove ') + props.name}
        onClick={remove}
      >
        <Icon name={confirming() ? 'check' : 'close'} />
        <Show when={confirming()}>Confirm</Show>
      </button>
    </span>
  );
}

export function move<T>(items: T[], from: number, to: number) {
  const list = items.slice();
  list.splice(to, 0, ...list.splice(from, 1));
  return list;
}
