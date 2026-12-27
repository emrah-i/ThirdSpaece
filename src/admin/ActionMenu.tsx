import { createEffect, createSignal, createUniqueId, onCleanup, type JSX } from 'solid-js';
import { Icon } from '../components/Icon';

/** The three-dot menu at the end of a row. Each child `div` is a group, set apart by a divider and hidden while empty. Its links and buttons close it and return focus to the trigger. */
export function ActionMenu(props: { name: string; ref?: (trigger: HTMLButtonElement) => void; children: JSX.Element }) {
  const id = createUniqueId();
  let trigger!: HTMLButtonElement;
  let panel!: HTMLDivElement;
  const [open, setOpen] = createSignal(false);

  function position() {
    const rect = trigger.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) return panel.hidePopover();
    const below = innerHeight - rect.bottom;
    const above = below < panel.scrollHeight + 16 && rect.top > below;
    panel.style.maxHeight = Math.max(0, (above ? rect.top : below) - 16) + 'px';
    panel.style.top = (above ? rect.top - panel.offsetHeight - 6 : rect.bottom + 6) + 'px';
    panel.style.left = Math.max(8, rect.right - panel.offsetWidth) + 'px';
  }
  createEffect(() => {
    if (!open()) return;
    // A popover has no layout yet during beforetoggle.
    const frame = requestAnimationFrame(position);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position);
    });
  });
  function close() {
    panel.hidePopover();
    trigger.focus({ preventScroll: true });
  }
  function navigate(event: KeyboardEvent) {
    if (event.key === 'Escape' && open()) return close();
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (!open()) panel.showPopover();
    const items = Array.from(panel.querySelectorAll<HTMLElement>('button, a'));
    const current = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : event.key === 'ArrowUp'
            ? current <= 0
              ? last
              : current - 1
            : (current + 1) % items.length;
    items[index].focus();
  }
  return (
    <div class="event-more" onKeyDown={navigate}>
      <button
        class="admin-icon"
        ref={(el) => {
          trigger = el;
          props.ref?.(el);
        }}
        popovertarget={id}
        aria-expanded={open()}
        aria-label={'More actions for ' + props.name}
      >
        <Icon name="more" />
      </button>
      <div
        id={id}
        ref={(el) => {
          panel = el;
          // Closing first lets a dialog opened by an item return focus to the trigger.
          el.addEventListener('click', (ev) => {
            if (open() && (ev.target as Element).closest('a,button')) close();
          }, true);
        }}
        class="admin-options"
        popover="auto"
        onBeforeToggle={(ev) => setOpen(ev.newState === 'open')}
        onFocusOut={(ev) => {
          if (ev.relatedTarget && !panel.contains(ev.relatedTarget as Node) && ev.relatedTarget !== trigger)
            panel.hidePopover();
        }}
      >
        {props.children}
      </div>
    </div>
  );
}
