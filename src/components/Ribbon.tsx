import { createSignal, Index, onCleanup, onMount } from 'solid-js';

const repeats = [0, 1, 2, 3, 4, 5];

export function Ribbon(props: { href: string; message: string; downward?: boolean }) {
  const [duration, setDuration] = createSignal(0);
  let track!: HTMLSpanElement;

  onMount(() => {
    const observer = new ResizeObserver(([entry]) => {
      // The track repeats the same group twice. One loop travels one group.
      setDuration(entry.contentRect.width / 2 / 56);
    });
    observer.observe(track);
    onCleanup(() => observer.disconnect());
  });

  return <div class="ribbon">
    <div class="ribbon-strip" classList={{ 'ribbon-ready': duration() > 0, 'ribbon-downward': props.downward }}>
      <a class="ribbon-link" href={props.href}>
        <span class="ribbon-message">{props.message}</span>
        <span class="ribbon-track" ref={track} aria-hidden="true" style={{ "--ribbon-duration": duration() + "s" }}>
          <Index each={[0, 1]}>{() => <span class="ribbon-group">
            <Index each={repeats}>{() => <span class="ribbon-repeat">{props.message}</span>}</Index>
          </span>}</Index>
        </span>
      </a>
    </div>
  </div>;
}
