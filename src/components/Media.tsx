import { For, createSignal, createEffect, onCleanup } from 'solid-js';
import createEmblaCarousel from 'embla-carousel-solid';
import { photos, type PhotoName } from '../content/community';

export function Photo(props: { name: PhotoName | `/api/media/${string}`; class?: string; sizes?: string; eager?: boolean; decorative?: boolean }) {
  const uploaded = () => props.name.startsWith('/api/media/');
  const path = () => '/images/' + props.name;
  return <img class={props.class} src={uploaded() ? props.name : path() + '-1200.webp'}
    srcset={uploaded() ? undefined : `${path()}-560.webp 560w, ${path()}-1200.webp 1200w`}
    sizes={props.sizes || '(min-width: 900px) 42vw, 90vw'}
    alt={props.decorative ? '' : photos[props.name as PhotoName] ?? ''} loading={props.eager ? 'eager' : 'lazy'}
    decoding="async" width="1200" height="900" />;
}

const gallery = ['coffee-meetup', 'friends-at-the-table', 'laughing', 'career-chat', 'evening-courtyard', 'workshop', 'string-lights'] as const;
export function Gallery() {
  const [viewport, api] = createEmblaCarousel(() => ({ loop: true, align: 'center', dragFree: false, duration: 40 }));
  const [active, setActive] = createSignal(0);
  const [hovered, setHovered] = createSignal(false);
  const [focused, setFocused] = createSignal(false);
  const [dragging, setDragging] = createSignal(false);
  const [wheeling, setWheeling] = createSignal(false);
  let wheelEnd: number | undefined;

  createEffect(() => {
    const slider = api();
    if (!slider) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const [reduced, setReduced] = createSignal(motion.matches);
    const [hidden, setHidden] = createSignal(document.hidden);
    const syncVisibility = () => setHidden(document.hidden);
    const syncMotion = () => setReduced(motion.matches);
    const update = () => setActive(slider.selectedScrollSnap());
    const startDrag = () => setDragging(true);
    const endDrag = () => setDragging(false);
    slider.on('select', update).on('pointerDown', startDrag).on('pointerUp', endDrag);
    motion.addEventListener('change', syncMotion);
    document.addEventListener('visibilitychange', syncVisibility);
    onCleanup(() => {
      slider.off('select', update).off('pointerDown', startDrag).off('pointerUp', endDrag);
      motion.removeEventListener('change', syncMotion);
      document.removeEventListener('visibilitychange', syncVisibility);
      window.clearTimeout(wheelEnd);
    });

    createEffect(() => {
      if (hidden() || reduced() || hovered() || focused() || dragging() || wheeling()) return;
      const timer = window.setInterval(() => slider.scrollNext(), 3500);
      onCleanup(() => window.clearInterval(timer));
    });
  });

  function move(back: boolean) {
    const instant = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (back) api()?.scrollPrev(instant);
    else api()?.scrollNext(instant);
  }

  function scrollPhotos(event: WheelEvent) {
    if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    // Treat the momentum from one horizontal swipe as a single gesture.
    if (!wheeling()) move(event.deltaX < 0);
    setWheeling(true);
    window.clearTimeout(wheelEnd);
    wheelEnd = window.setTimeout(() => setWheeling(false), 180);
  }

  return <section class="gallery" style={{ "--photo-count": gallery.length }}
    aria-label="Community photos" aria-roledescription="carousel" tabindex="0"
    onPointerEnter={event => setHovered(event.pointerType === 'mouse')}
    onPointerLeave={() => setHovered(false)}
    onFocus={event => setFocused(event.currentTarget.matches(':focus-visible'))}
    onBlur={() => setFocused(false)}
    on:wheel={scrollPhotos}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      setFocused(true);
      move(event.key === 'ArrowLeft');
    }}>
    <div class="gallery-viewport" ref={viewport}>
      <div class="photo-track flex items-center touch-pan-y">
        <For each={gallery}>{(name, i) => {
          const distance = () => Math.abs(active() - i());
          const adjacent = () => distance() === 1 || distance() === gallery.length - 1;
          return <div class="slide" classList={{ current: !distance(), adjacent: adjacent() }}>
            <Photo name={name} sizes="(max-width: 767px) 84vw, 42vw" eager={!distance() || adjacent()}/>
          </div>;
        }}</For>
      </div>
    </div>
    <span class="sr-only" aria-live={focused() ? 'polite' : 'off'} aria-atomic="true">
      {active() + 1} / {gallery.length} {photos[gallery[active()]]}
    </span>
  </section>;
}
