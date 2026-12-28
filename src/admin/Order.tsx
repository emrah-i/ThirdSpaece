import { createSignal, Show, type JSX } from 'solid-js';
import { Icon } from '../components/Icon';

const each = '.admin-order';

/**
 * A red X that turns into Confirm, with a gray X to its right that cancels.
 * Buttons passed as children come first and make room for the question.
 */
export function RemoveButton(props: { name: string; remove: (buttons: HTMLElement) => void; disabled?: boolean; class?: string; children?: JSX.Element }) {
  const [confirming, setConfirming] = createSignal(false);
  let root!: HTMLSpanElement;
  let main!: HTMLButtonElement;
  function cancel(event?: MouseEvent) {
    // Cancel appears under the pointer, so the second half of a double-click must not count.
    if (event && event.detail > 1) return;
    setConfirming(false);
    main.focus({ preventScroll: true });
  }
  function remove(event: MouseEvent) {
    if (!confirming()) {
      setConfirming(true);
      // WebKit does not focus a clicked button, and leaving the buttons cancels.
      main.focus({ preventScroll: true });
      return;
    }
    if (event.detail > 1) return;
    // Lists keyed by position reuse this component for the next item.
    setConfirming(false);
    props.remove(root);
  }
  return (
    <span
      class={'admin-tools admin-remover ' + (props.class ?? '')}
      classList={{ 'admin-asking': confirming() }}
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
      <Show when={!confirming()}>{props.children}</Show>
      <button
        type="button"
        ref={main}
        class="admin-secondary admin-remove"
        classList={{ 'admin-square': !confirming() }}
        disabled={props.disabled}
        aria-label={(confirming() ? 'Confirm removing ' : 'Remove ') + props.name}
        title={confirming() ? undefined : 'Remove ' + props.name}
        onClick={remove}
      >
        <Icon name={confirming() ? 'check' : 'close'} />
        <Show when={confirming()}>Confirm</Show>
      </button>
      <Show when={confirming()}>
        <button type="button" class="admin-secondary admin-square" aria-label={'Keep ' + props.name} title="Cancel" onClick={cancel}>
          <Icon name="close" />
        </button>
      </Show>
    </span>
  );
}

/** Move up, move down and remove buttons beside one item in a list. */
export function Order(props: {
  index: number;
  count: number;
  move: (to: number) => void;
  remove: () => void;
  name: string;
}) {
  function remove(root: HTMLElement) {
    const scope = root.closest('fieldset, .admin-picker, section')!;
    const position = Array.from(scope.querySelectorAll(each)).indexOf(root);
    props.remove();
    const left = scope.querySelectorAll(each);
    const next = left[Math.min(position, left.length - 1)]?.querySelector<HTMLElement>('.admin-remove')
      ?? scope.querySelector<HTMLElement>('select, input, button');
    next?.focus({ preventScroll: true });
  }
  return (
    <RemoveButton class="admin-order" name={props.name} remove={remove}>
      <button type="button" class="admin-secondary admin-square" aria-label={'Move ' + props.name + ' up'}
        disabled={!props.index} onClick={() => props.move(props.index - 1)}>
        <Icon name="arrow-up" />
      </button>
      <button type="button" class="admin-secondary admin-square" aria-label={'Move ' + props.name + ' down'}
        disabled={props.index === props.count - 1} onClick={() => props.move(props.index + 1)}>
        <Icon name="arrow-down" />
      </button>
    </RemoveButton>
  );
}

export function move<T>(items: T[], from: number, to: number) {
  const list = items.slice();
  list.splice(to, 0, ...list.splice(from, 1));
  return list;
}
