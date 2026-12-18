import { createSignal, onCleanup, Show } from 'solid-js';
import site from '../content/site.json';
import { Icon } from './Icon';

export function EventLink(props: { id: string; title?: string; disabled?: boolean }) {
  const url = site.url + '/events/' + props.id;
  const [feedback, setFeedback] = createSignal('');
  let timer: number | undefined;
  onCleanup(() => clearTimeout(timer));

  async function share(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    if (props.title && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      event.currentTarget.querySelector('.icon')?.animate(
        { transform: ['translateX(0)', 'translateX(3px)', 'translateX(0)'] },
        { duration: 240, easing: 'ease-in-out' },
      );
    }
    if (props.title && navigator.share) {
      try {
        await navigator.share({ title: props.title, url });
        return;
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setFeedback('Link copied');
    } catch {
      window.prompt('Copy this event link', url);
      return;
    }
    clearTimeout(timer);
    timer = window.setTimeout(() => setFeedback(''), 2000);
  }

  return <>
    <button type="button" class={props.title ? 'text-link event-share' : 'admin-secondary'}
      disabled={props.disabled} onClick={share}>
      <Icon name={props.title ? 'share' : 'link'}/>
      <span class="link-label" aria-live="polite">{feedback() || (props.title ? 'Share Event' : 'Copy Link')}</span>
    </button>
    <Show when={!props.title}>
      <a class="admin-secondary" href={url} target="_blank" rel="noopener noreferrer">View Event <Icon name="external-link"/></a>
    </Show>
  </>;
}
