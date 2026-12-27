import { createSignal, onCleanup } from 'solid-js';
import { Icon } from './Icon';
import type { Listing } from '../shared/events';

/** Draws a poster at 1080 × 1350. */
export async function posterImage(source: HTMLElement, type: 'image/png' | 'image/jpeg' = 'image/png') {
  // Lay out at export size so the grid, container units and crop match the finished PNG.
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;top:0;left:-1200px;width:1080px;pointer-events:none';
  holder.inert = true;
  const poster = source.cloneNode(true) as HTMLElement;
  Object.assign(poster.style, { border: 'none', borderRadius: '0', height: '1350px' });
  const images = Array.from(poster.querySelectorAll('img'));
  for (const img of images) {
    img.loading = 'eager';
    img.sizes = '1080px';
  }
  holder.appendChild(poster);
  document.body.appendChild(holder);
  try {
    const [{ domToBlob }] = await Promise.all([
      import('modern-screenshot'),
      document.fonts.ready,
      ...images.map((img) => img.decode()),
    ]);
    return await domToBlob(poster, { width: 1080, height: 1350, type, quality: 0.92, ...(type === 'image/jpeg' && { backgroundColor: '#000000' }) });
  } finally {
    holder.remove();
  }
}

/** An event that was never saved has no address yet, so its title names the file. */
const fileName = ({ slug, id, title }: Listing) => slug || (id !== 'preview' && id) ||
  title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'poster';

/** The button over the poster on the event page, and in its admin preview. The poster is the element right before it. */
export function PosterDownload(props: { event: Listing }) {
  const [state, setState] = createSignal('');
  let reset: number | undefined;
  onCleanup(() => clearTimeout(reset));
  function success(message: string) {
    setState(message);
    reset = window.setTimeout(() => setState(''), 2500);
  }
  async function download(button: HTMLButtonElement) {
    clearTimeout(reset);
    setState('Preparing poster…');
    try {
      const png = await posterImage(button.previousElementSibling as HTMLElement);
      const file = new File([png], fileName(props.event) + '.png', { type: 'image/png' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          success('Poster shared');
          return;
        } catch (e) {
          if ((e as Error).name === 'AbortError') {
            setState('');
            return;
          }
        }
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      success('Download started');
    } catch {
      setState('Couldn’t prepare poster. Retry');
    }
  }
  return (
    <button
      type="button"
      class="poster-download"
      title="Download Poster"
      aria-live="polite"
      disabled={state() === 'Preparing poster…'}
      // A native listener also works in the admin preview, where Solid's delegated events do not arrive.
      on:click={(e) => download(e.currentTarget)}
    >
      <Icon name="download"/>
      <span class={state() ? 'poster-feedback' : 'sr-only'}>
        {state() || 'Download Poster'}
      </span>
    </button>
  );
}
