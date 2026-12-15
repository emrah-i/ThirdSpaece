import { createSignal, For, onCleanup, onMount } from 'solid-js';
import { Icon } from './Icon';

type Link = { label: string; href: string; download?: boolean };

export function EventMenu(props: { label: string; links: Link[] }) {
  const [open, setOpen] = createSignal(false);
  let root!: HTMLDivElement;
  let trigger!: HTMLButtonElement;
  function dismiss(event: Event) {
    const target = event.target as Node;
    // WebKit can focus the enclosing main element while clicking a link.
    if (event.type === 'focusin' && target.contains(root)) return;
    if (!root.contains(target)) setOpen(false);
  }
  onMount(() => {
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    onCleanup(() => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    });
  });
  return <div class="event-menu" ref={root} onKeyDown={event => {
    if (event.key === 'Escape' && open()) {
      setOpen(false);
      trigger.focus();
    }
  }}>
    <button type="button" class="text-link" ref={trigger} aria-expanded={open()}
      onClick={() => { trigger.focus(); setOpen(!open()); }}>
      <span class="link-label">{props.label}</span><Icon name="arrow-right"/>
    </button>
    <div class="event-options" hidden={!open()}>
      <For each={props.links}>{link =>
        <a href={link.href} download={link.download ? 'third-spaece.ics' : undefined}
          target={link.download ? undefined : '_blank'}
          rel="noopener noreferrer" onClick={() => { trigger.focus(); setOpen(false); }}>{link.label}</a>
      }</For>
    </div>
  </div>;
}
