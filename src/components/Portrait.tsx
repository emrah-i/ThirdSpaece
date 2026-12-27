import type { Framing } from '../shared/events';

/** A logo or portrait in a round frame, positioned the way it was set in the directory. */
export function Portrait(props: { src: string; framing: Framing; size: number; alt?: string; lazy?: boolean }) {
  return <span class="portrait">
    <img src={props.src} alt={props.alt ?? ''} width={props.size} height={props.size} loading={props.lazy ? 'lazy' : undefined}
      style={{ 'object-fit': props.framing.fit, 'object-position': props.framing.focus, 'transform-origin': props.framing.focus, scale: props.framing.zoom }}/>
  </span>;
}
