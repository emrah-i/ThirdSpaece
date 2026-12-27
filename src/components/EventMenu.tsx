import { createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { Icon } from './Icon';

type Link = { label: string; detail?: string; href: string; icon?: Parameters<typeof Icon>[0]['name']; download?: boolean };

/** Closes the menu that is open, so hovering a second one never leaves two showing. */
let closeCurrent: (() => void) | undefined;

export function EventMenu(props: {
  links: Link[];
  label?: string;
  /** Replaces the text label with custom trigger content. */
  children?: JSX.Element;
  heading?: boolean;
  /** Opens a profile from the trigger. The links then show on hover only, because the profile lists them too. */
  select?: (trigger: HTMLButtonElement) => void;
}) {
  const [open, setOpen] = createSignal(false);
  let root!: HTMLDivElement;
  let trigger!: HTMLButtonElement;
  let options!: HTMLDivElement;
  let hovered = false;
  const close = () => {
    hovered = false;
    setOpen(false);
    if (closeCurrent === close) closeCurrent = undefined;
  };
  onCleanup(close);
  function dismiss(event: Event) {
    const target = event.target as Node;
    // WebKit can focus the enclosing main element while clicking a link.
    if (event.type === 'focusin' && target.contains(root)) return;
    if (!root.contains(target)) close();
  }
  onMount(() => {
    // The admin preview renders this inside an iframe.
    const doc = root.ownerDocument;
    doc.addEventListener('pointerdown', dismiss);
    doc.addEventListener('focusin', dismiss);
    onCleanup(() => {
      doc.removeEventListener('pointerdown', dismiss);
      doc.removeEventListener('focusin', dismiss);
    });
  });
  function show() {
    if (closeCurrent !== close) closeCurrent?.();
    closeCurrent = close;
    setOpen(true);
    options.style.removeProperty('--shift');
    const { left, right } = options.getBoundingClientRect();
    // A speaker’s menu starts at the name at the earliest, because the portrait beside it opens the profile.
    const start = props.heading ? root.getBoundingClientRect().left : 12;
    const shift = Math.min(Math.max(0, start - left), root.ownerDocument.documentElement.clientWidth - 12 - right);
    options.style.setProperty('--shift', shift + 'px');
  }
  function toggle() {
    trigger.focus();
    if (props.select) {
      close();
      return props.select(trigger);
    }
    // Clicking a menu that hover opened keeps it open.
    if (open() && !hovered) return close();
    hovered = false;
    if (!open()) show();
    options.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function enter(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    if (open()) return;
    show();
    hovered = true;
  }
  function leave() {
    // Returning while the menu fades out opens it again.
    if (hovered) close();
  }
  const custom = 'children' in props;
  const button = <button type="button" class={custom ? 'social-target' : 'text-link'} ref={trigger}
    aria-expanded={props.select ? undefined : open()} aria-haspopup={props.select ? 'dialog' : undefined} on:click={toggle}>
    {custom ? props.children
      : <><span class="link-label">{props.label}</span><Icon name="arrow-right"/></>}
  </button>;
  // Native listeners also work in the preview, where Solid's delegated events do not arrive.
  return <div class="event-menu" classList={{ 'social-menu': custom }} ref={root} on:pointerenter={enter} on:pointerleave={leave} on:keydown={event => {
    if (event.key === 'Escape' && open()) {
      event.stopPropagation();
      close();
      trigger.focus();
    }
  }}>
    {props.heading ? <h3>{button}</h3> : button}
    <div class="event-options" classList={{ open: open() }} ref={options}>
      <For each={props.links}>{link =>
        <a href={link.href} download={link.download ? 'third-spaece.ics' : undefined}
          target={link.download ? undefined : '_blank'}
          // Tab skips a menu that is still fading out.
          tabIndex={open() ? undefined : -1}
          rel="noopener noreferrer" on:click={() => { trigger.focus(); close(); }}>
          <Show when={link.icon}>{name => <Icon name={name()}/>}</Show>
          <Show when={link.detail} fallback={link.label}>
            <span>{link.label} <small>{link.detail}</small></span>
          </Show>
        </a>
      }</For>
    </div>
  </div>;
}
