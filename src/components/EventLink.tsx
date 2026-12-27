import { createSignal, onCleanup, Show } from 'solid-js';
import { Icon } from './Icon';

import { dayTimes, eventDays } from '../shared/days';
import { eventUrl, type Listing } from '../shared/events';

export function invitation(event: Listing, past?: boolean) {
  const date = event.start && new Date(event.start);
  const zone = {timeZone:event.timeZone};
  const days = eventDays(event);
  return [event.title + ' — Third Spæce',
    ...days.map(day => dayTimes(day, event.timeZone)),
    date && !days.length && date.toLocaleDateString('en-US',{...zone,dateStyle:'full'}),
    date && !event.allDay && !days.length && date.toLocaleTimeString('en-US',{...zone,hour:'numeric',minute:'2-digit',timeZoneName:'short'}),
    event.location, past ? 'Look back at this gathering with us.' : event.summary || 'Join us at Third Spæce.'].filter(Boolean).join('\n');
}

/** Without an event, renders the admin menu items View Event and Copy Link. */
export function EventLink(props: { id: string; event?: Listing; past?: boolean; disabled?: boolean; onFeedback?: (message: string) => void }) {
  const url = eventUrl(props.id);
  const [feedback, setFeedback] = createSignal('');
  const notify = props.onFeedback ?? setFeedback;
  let timer: number | undefined;
  onCleanup(() => clearTimeout(timer));

  async function share(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    if (props.event && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      event.currentTarget.querySelector('.icon')?.animate(
        { transform: ['translateX(0)', 'translateX(3px)', 'translateX(0)'] },
        { duration: 240, easing: 'ease-in-out' },
      );
    }
    if (props.event && navigator.share) {
      try {
        await navigator.share({ title: props.event.title, text: invitation(props.event, props.past), url });
        return;
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      notify('Link copied');
    } catch {
      window.prompt('Copy this event link', url);
      return;
    }
    clearTimeout(timer);
    timer = window.setTimeout(() => notify(''), 2000);
  }

  return <>
    <Show when={!props.event}>
      <a href={url} target="_blank" rel="noopener noreferrer"><Icon name="external-link"/> View Event</a>
    </Show>
    <button type="button" class={props.event ? 'text-link event-share' : undefined}
      disabled={props.disabled} onClick={share}>
      <Icon name={props.event ? 'share' : 'link'}/>
      <span class={props.event ? 'link-label' : undefined} aria-live="polite">{feedback() || (props.event ? 'Share Event' : 'Copy Link')}</span>
    </button>
  </>;
}
