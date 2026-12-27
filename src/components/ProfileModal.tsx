import { createSignal, createUniqueId, For, onCleanup, onMount, Show } from 'solid-js';
import { dateRange } from '../shared/days';
import type { Framing, PersonEvents, Profile } from '../shared/events';
import { socialLabels, socialLinksOf } from '../shared/socials';
import { Icon } from './Icon';
import { Portrait } from './Portrait';

export type Person = Profile & Framing & { logo?: string; portrait?: string };

/** Labels, addresses and icons for a profile’s links, shared by the hover menu and the modal. */
export function socialMenu(profile: Parameters<typeof socialLinksOf>[0]) {
  const links = socialLinksOf(profile).filter(link => link.url.startsWith('https://'));
  const labels = socialLabels(links);
  return links.map(({ platform, url }, i) => ({
    ...labels[i], href: url, icon: platform === 'website' ? 'globe' as const : platform,
  }));
}

export const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();

/** A description of up to four lines, with a button that shows the rest of a longer one. */
function Description(props: { text: string }) {
  const id = createUniqueId();
  const [long, setLong] = createSignal(false);
  const [open, setOpen] = createSignal(false);
  let text!: HTMLParagraphElement;
  onMount(() => {
    // The width and the font decide where lines break, and both can change while the profile is open.
    const observer = new ResizeObserver(() => { if (!open()) setLong(text.scrollHeight > text.clientHeight + 1); });
    observer.observe(text);
    onCleanup(() => observer.disconnect());
  });
  return <>
    <p class="profile-bio" classList={{ open: open() }} id={id} ref={text}>{props.text}</p>
    <Show when={long()}>
      <button type="button" class="text-link" aria-expanded={open()} aria-controls={id} on:click={() => setOpen(!open())}>
        <span class="link-label">{open() ? 'Show Less' : 'Show More'}</span>
      </button>
    </Show>
  </>;
}

/** Shrinks a long name to one line, or to two small ones that fit in the same space. */
function fitName(name: HTMLHeadingElement) {
  const lines = (el: HTMLElement) => Math.round(el.scrollHeight / parseFloat(getComputedStyle(el).lineHeight));
  onMount(() => {
    const observer = new ResizeObserver(() => {
      name.style.setProperty('--fit', '1');
      name.style.whiteSpace = 'nowrap';
      const style = getComputedStyle(name), padding = parseFloat(style.paddingRight);
      const range = name.ownerDocument.createRange();
      range.selectNodeContents(name);
      const fit = (name.clientWidth - padding - 1) / range.getBoundingClientRect().width;
      name.style.whiteSpace = '';
      let size = Math.min(1, Math.max(2 / 3, fit));
      name.style.setProperty('--fit', String(size));
      while (fit < size && size > .5 && lines(name) > 2) {
        size -= .02;
        name.style.setProperty('--fit', String(size));
      }
    });
    observer.observe(name.parentElement!);
    onCleanup(() => observer.disconnect());
  });
}

/** One person or organization. Mount it to open it and unmount it to close it. */
export function ProfileModal(props: { person: Person; close: () => void }) {
  const id = createUniqueId();
  const person = props.person;
  const links = socialMenu(person);
  const image = person.logo || person.portrait;
  const bio = person.bio?.trim();
  const [data, setData] = createSignal<PersonEvents>();
  const [failed, setFailed] = createSignal(false);
  let dialog!: HTMLDialogElement;
  let pressedOutside = false;

  function outside(event: MouseEvent) {
    const box = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom);
  }
  onMount(async () => {
    // The admin preview shows this inside an iframe, and closes on any Escape that reaches its document.
    const doc = dialog.ownerDocument;
    const keepEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') event.stopPropagation(); };
    doc.addEventListener('keydown', keepEscape, true);
    onCleanup(() => doc.removeEventListener('keydown', keepEscape, true));
    dialog.showModal();
    try {
      const response = await fetch('/api/people/events?name=' + encodeURIComponent(person.name), { signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error();
      setData(await response.json() as PersonEvents);
    } catch {
      setFailed(true);
    }
  });

  // Native listeners also work in the preview, where Solid's delegated events do not arrive.
  return <dialog class="profile-modal" ref={dialog} aria-labelledby={id} on:close={() => props.close()}
    on:pointerdown={event => { pressedOutside = outside(event); }}
    on:click={event => { if (pressedOutside && outside(event)) dialog.close(); }}>
    <button type="button" class="profile-close" aria-label="Close profile" on:click={() => dialog.close()}><Icon name="close"/></button>
    <header>
      <Show when={image} fallback={<span class="monogram" aria-hidden="true">{initials(person.name)}</span>}>
        <Portrait src={image!} framing={person} size={56}/>
      </Show>
      <h2 id={id} ref={fitName}>{person.name}</h2>
      {/* Third Spæce hosts every event, so its count would say nothing. */}
      <Show when={person.name !== 'Third Spæce'} fallback={<div class="profile-role">The one and only</div>}>
        <Show when={!failed() && (!data() || data()!.count)}>
          <div class="profile-role" aria-busy={!data()}>
            <Show when={data()} fallback={<span class="calendar-skeleton" aria-hidden="true"><span/></span>}>
              {page => <span class="profile-count">{page().count} event(s) together</span>}
            </Show>
          </div>
        </Show>
      </Show>
    </header>
    <div class="profile-content">
      <Show when={bio}>
        <section>
          <h3>About</h3>
          <Description text={bio!}/>
        </section>
      </Show>
      <p classList={{ 'sr-only': !failed() }} role="status">
        {failed() ? 'We couldn’t load past events right now.' : data() ? 'Past events loaded' : 'Loading past events…'}
      </p>
      <Show when={!failed() && (!data() || data()!.events.length)}>
        <section>
          <h3>Recent Events</h3>
          <Show when={data()} fallback={
            <div class="calendar-skeleton profile-skeleton" aria-hidden="true"><span/><span/><span/></div>
          }>{page =>
            <ul class="profile-events">
              <For each={page().events}>{event => <li>
                <a href={'/events/' + (event.slug || event.id)}>
                  <span>{event.title}</span>
                  <time datetime={event.start}>{dateRange(event) || new Date(event.start).toLocaleDateString('en-US', {
                    month: 'short', day: 'numeric', year: 'numeric', timeZone: event.timeZone,
                  })}</time>
                </a>
              </li>}</For>
            </ul>
          }</Show>
        </section>
      </Show>
      <Show when={links.length}>
        <section>
          <h3>Social Media</h3>
          <ul class="profile-links">
            <For each={links}>{link => <li>
              <a href={link.href} target="_blank" rel="noopener noreferrer">
                <Icon name={link.icon}/>
                <span>{link.label}<Show when={'detail' in link && link.detail}>{detail => <> <small>{detail()}</small></>}</Show></span>
              </a>
            </li>}</For>
          </ul>
        </section>
      </Show>
    </div>
  </dialog>;
}
