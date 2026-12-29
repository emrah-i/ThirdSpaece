import { createEffect, createSignal, For, Match, on, onCleanup, onMount, Show, Switch, type JSX } from 'solid-js';
import { Portal } from 'solid-js/web';
import { Icon } from '../components/Icon';
import {
  captionFor, chosenNetworks, networkNames, placementFor, repliers, type Network, type SocialAccount, type SocialContent, type SocialMedia,
} from '../shared/social';

/** The thin outlined symbols the apps use. The site's own icon set only has solid ones, so these stay here. */
const glyphs = {
  heart: 'M12 20.5S3.5 15.6 3.5 9.3A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.7c0 6.3-8.5 11.2-8.5 11.2Z',
  comment: 'M20.7 17.2A9.5 9.5 0 1 0 17 20.6l4 1Z',
  send: 'M21.5 3 2.8 9.4l7.4 3.7M21.5 3l-6.7 18.3-4.6-8.2M21.5 3 10.2 13.1',
  save: 'M5.5 3.5h13v17L12 14.8l-6.5 5.7Z',
  like: 'M7.5 10.5v10M7.5 10.5l4-7.5c1.8 0 2.7 1.3 2.4 3l-.6 3.5h5.2c1.4 0 2.4 1.3 2 2.7l-1.8 6.5c-.3 1-1.200 1.800-2.300 1.800H3.500v-10Z',
  share: 'M13.500 5v4C7 9.500 3.800 13.500 3 19.500c2.500-3.500 5.500-5 10.500-5v4L21 11.800Z',
  repost: 'M4 9.500 7.500 6 11 9.500M7.500 6v10.500h6M20 14.500 16.500 18 13 14.500M16.500 18V7.500h-6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  world: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  dislike: 'M16.5 13.5v-10M16.5 13.5l-4 7.5c-1.8 0-2.7-1.3-2.4-3l.6-3.5H5.5c-1.4 0-2.4-1.3-2-2.7l1.8-6.5c.3-1 1.2-1.8 2.3-1.8h12.9v10Z',
  chart: 'M4 20v-6M9.3 20V9M14.7 20v-8M20 20V4',
  bookmark: 'M6 3.5h12v17l-6-4.7-6 4.7Z',
  upload: 'M12 15V3.5M7.5 8 12 3.5 16.5 8M4 14.5v6h16v-6',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
} as const;
const Glyph = (props: { name: keyof typeof glyphs; label?: string }) => (
  <span class="sp-glyph"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width={props.name === 'more' ? 3 : 1.8} stroke-linecap="round" stroke-linejoin="round"><path d={glyphs[props.name]} /></svg>{props.label}</span>
);

type View = { content: SocialContent; account: SocialAccount; caption: string };

function Avatar(props: { account: SocialAccount }) {
  const [broken, setBroken] = createSignal(false);
  return <span class="sp-avatar" aria-hidden="true"><Show when={props.account.photo && !broken()} fallback={props.account.name.replace(/^@/, '').slice(0, 1).toUpperCase()}>
    <img src={props.account.photo!} alt="" onError={() => setBroken(true)} /></Show></span>;
}

/** Text with the links, tags and mentions colored, cut to a few lines until someone opens it. */
function Caption(props: { text: string; more: string; name?: string }) {
  const [open, setOpen] = createSignal(false);
  const [long, setLong] = createSignal(false);
  let text!: HTMLParagraphElement;
  onMount(() => {
    const measure = () => { if (!open()) setLong(text.scrollHeight > text.clientHeight + 1); };
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    createEffect(on(() => props.text, () => { setOpen(false); measure(); }));
    onCleanup(() => observer.disconnect());
  });
  return (
    <div class="sp-caption" classList={{ 'sp-open': open() }}>
      <p ref={text}><Show when={props.name}><strong>{props.name}</strong> </Show>
        <For each={props.text.split(/(https?:\/\/\S+|[#@][\p{L}\p{N}_.]+)/u)}>{(part, i) => i() % 2 ? <span class="sp-tag">{part}</span> : part}</For>
      </p>
      <Show when={long() && !open()}><button type="button" onClick={() => setOpen(true)}>{props.more}</button></Show>
    </div>
  );
}

function Media(props: { item: SocialMedia; video: boolean; clamp?: [number, number] }) {
  const [ratio, setRatio] = createSignal<number>();
  const [broken, setBroken] = createSignal(false);
  const measure = (width: number, height: number) => {
    if (width && height) setRatio(props.clamp ? Math.min(props.clamp[1], Math.max(props.clamp[0], width / height)) : width / height);
  };
  const style = (): JSX.CSSProperties => ({ '--ratio': ratio() ?? 1 });
  return (
    <Show when={!broken()} fallback={<div class="sp-gone">This {props.video ? 'video' : 'photo'} is no longer stored</div>}>
      <Show when={props.video} fallback={<img src={props.item.src} alt={props.item.alt} style={style()} onError={() => setBroken(true)}
        onLoad={e => measure(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />}>
        <video src={props.item.src} style={style()} controls playsinline preload="metadata" onError={() => setBroken(true)}
          onLoadedMetadata={e => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)} />
      </Show>
    </Show>
  );
}

function Carousel(props: { items: SocialMedia[]; video: boolean; clamp?: [number, number]; bars?: boolean }) {
  const [index, setIndex] = createSignal(0);
  let track!: HTMLDivElement;
  const go = (to: number) => track.scrollTo({ left: to * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  const many = () => props.items.length > 1;
  return (
    <div class="sp-carousel" classList={{ 'sp-bars': props.bars }}>
      <div class="sp-track" ref={track} tabindex={many() ? 0 : undefined} role={many() ? 'group' : undefined} aria-label={many() ? 'Photos' : undefined}
        onScroll={() => setIndex(Math.round(track.scrollLeft / (track.clientWidth || 1)))}>
        <For each={props.items}>{item => <div><Media item={item} video={props.video} clamp={props.clamp} /></div>}</For>
      </div>
      <Show when={many()}>
        <button type="button" class="sp-arrow" aria-label="Previous photo" disabled={!index()} onClick={() => go(index() - 1)}><Icon name="arrow-left" /></button>
        <button type="button" class="sp-arrow sp-next" aria-label="Next photo" disabled={index() === props.items.length - 1} onClick={() => go(index() + 1)}><Icon name="arrow-right" /></button>
        <div class="sp-dots" aria-hidden="true"><For each={props.items}>{(_, i) => <span classList={{ 'sp-current': i() === index() }} />}</For></div>
      </Show>
    </div>
  );
}

/** Up to five photos in the arrangement Facebook and LinkedIn use, with the rest counted on the last one. */
function Grid(props: { items: SocialMedia[]; most: number }) {
  const shown = () => props.items.slice(0, props.most);
  return (
    <div class="sp-grid" data-count={shown().length}>
      <For each={shown()}>{(item, i) => <div>
        <Media item={item} video={false} clamp={shown().length === 1 ? [0.8, 3] : undefined} />
        <Show when={i() === props.most - 1 && props.items.length > props.most}><span>+{props.items.length - props.most}</span></Show>
      </div>}</For>
    </div>
  );
}
const Attached = (props: { content: SocialContent; most: number }) => (
  <Show when={props.content.media.length}>
    <Show when={props.content.kind === 'video'} fallback={<Grid items={props.content.media} most={props.most} />}>
      <div class="sp-grid" data-count="1"><div><Media item={props.content.media[0]} video clamp={[0.8, 3]} /></div></div>
    </Show>
  </Show>
);
const Nothing = (props: { video?: boolean }) => <div class="sp-gone">{props.video ? 'Add a video' : 'Add a photo or video'}</div>;
const handle = (account: SocialAccount) => '@' + account.name.replace(/^@/, '');
const hasVideo = (content: SocialContent) => content.kind === 'video' && !!content.media.length;

const InstagramPost = (props: View) => (
  <article class="sp-instagram">
    <header><Avatar account={props.account} /><strong>{props.account.name}</strong><Glyph name="more" /></header>
    <Show when={props.content.media.length} fallback={<Nothing />}><Carousel items={props.content.media} video={false} clamp={[0.8, 1.91]} /></Show>
    <div class="sp-actions"><Glyph name="heart" /><Glyph name="comment" /><Glyph name="send" /><Glyph name="save" /></div>
    <Caption text={props.caption} name={props.account.name} more="… more" />
    <small>Just now</small>
  </article>
);
const FacebookPost = (props: View) => (
  <article class="sp-facebook">
    <header><Avatar account={props.account} /><div><strong>{props.account.name}</strong><small>Just now <Glyph name="world" /></small></div><Glyph name="more" /></header>
    <Caption text={props.caption} more="… See more" />
    <Attached content={props.content} most={5} />
    <div class="sp-actions"><Glyph name="like" label="Like" /><Glyph name="comment" label="Comment" /><Glyph name="share" label="Share" /></div>
  </article>
);
const LinkedInPost = (props: View) => (
  <article class="sp-linkedin">
    <header><Avatar account={props.account} /><div><strong>{props.account.name}</strong><small>Followers</small><small>Now <Glyph name="world" /></small></div><Glyph name="more" /></header>
    <Caption text={props.caption} more="…more" />
    <Attached content={props.content} most={4} />
    <div class="sp-actions"><Glyph name="like" label="Like" /><Glyph name="comment" label="Comment" /><Glyph name="repost" label="Repost" /><Glyph name="send" label="Send" /></div>
  </article>
);
const Story = (props: View & { network: Network }) => (
  <article class="sp-tall sp-story">
    <Show when={props.content.media.length} fallback={<Nothing />}><Carousel items={props.content.media} video={props.content.kind === 'video'} bars /></Show>
    <header><Avatar account={props.account} /><strong>{props.account.name}</strong><small>Now</small></header>
    <footer><span>{props.network === 'instagram' ? 'Send message' : 'Write a comment…'}</span><Glyph name="heart" /><Show when={props.network === 'instagram'}><Glyph name="send" /></Show></footer>
  </article>
);
/** Reels and TikTok: the media fills the screen, with the text over the bottom and the actions down the side. */
const Tall = (props: View & { network: Network }) => (
  <article class={'sp-tall ' + (props.network === 'tiktok' ? 'sp-tiktok' : 'sp-reel')}>
    <Show when={props.network === 'tiktok'}><div class="sp-tabs" aria-hidden="true"><span>Following</span><span>For You</span></div></Show>
    <Show when={props.content.media.length} fallback={<Nothing />}><Carousel items={props.content.media} video={props.content.kind === 'video'} /></Show>
    <div class="sp-side">
      <Show when={props.network === 'tiktok'}><Avatar account={props.account} /></Show>
      <Glyph name="heart" label="0" /><Glyph name="comment" label="0" /><Show when={props.network === 'tiktok'}><Glyph name="save" label="0" /></Show>
      <Glyph name={props.network === 'tiktok' ? 'share' : 'send'} label="0" /><Show when={props.network !== 'tiktok'}><Glyph name="more" /></Show>
    </div>
    <div class="sp-over">
      <header><Show when={props.network !== 'tiktok'}><Avatar account={props.account} /></Show><strong>{props.account.name}</strong></header>
      <Show when={props.network === 'tiktok' && props.content.kind === 'photos' && props.content.tiktok.title.trim()}><strong class="sp-title">{props.content.tiktok.title}</strong></Show>
      <Caption text={props.caption} more={props.network === 'tiktok' ? 'more' : '… more'} />
      <Show when={props.network === 'tiktok' && (props.content.tiktok.paid || props.content.tiktok.ownBrand)}><small class="sp-label">{props.content.tiktok.paid ? 'Paid partnership' : 'Promotional content'}</small></Show>
      <small><Glyph name="music" />{props.content.kind === 'photos' && !props.content.tiktok.music ? 'No music' : 'Original audio'}</small>
    </div>
  </article>
);

/** Shorts show the title over the video. The description opens from a menu. */
const YouTubeShort = (props: View) => (
  <article class="sp-tall sp-short">
    <Show when={hasVideo(props.content)} fallback={<Nothing video />}><Carousel items={props.content.media} video /></Show>
    <div class="sp-side">
      <Glyph name="like" label="Like" /><Glyph name="dislike" label="Dislike" /><Glyph name="comment" label="0" /><Glyph name="share" label="Share" />
    </div>
    <div class="sp-over">
      <header><Avatar account={props.account} /><strong>{handle(props.account)}</strong><span class="sp-subscribe">Subscribe</span></header>
      <p class="sp-title">{props.content.youtube.title || 'Add a title'}</p>
      <Show when={props.content.youtube.paid}><small class="sp-label">Includes paid promotion</small></Show>
    </div>
  </article>
);
const YouTubeVideo = (props: View) => (
  <article class="sp-youtube">
    <Show when={hasVideo(props.content)} fallback={<Nothing video />}><Media item={props.content.media[0]} video /></Show>
    <strong class="sp-title">{props.content.youtube.title || 'Add a title'}</strong>
    <header><Avatar account={props.account} /><strong>{handle(props.account)}</strong><span class="sp-subscribe">Subscribe</span></header>
    <div class="sp-actions"><Glyph name="like" label="0" /><Glyph name="dislike" /><Glyph name="share" label="Share" /><Glyph name="bookmark" label="Save" /></div>
    <div class="sp-about"><strong>0 views, just now</strong><Caption text={props.caption} more="…more" /></div>
  </article>
);
const XPost = (props: View) => (
  <article class="sp-x">
    <Avatar account={props.account} />
    <div>
      <header><strong>{props.account.name.replace(/^@/, '')}</strong><small>{handle(props.account)}, now</small><Glyph name="more" /></header>
      <Caption text={props.caption} more="Show more" />
      <Attached content={props.content} most={4} />
      <Show when={props.content.x.replies}>{who => <small class="sp-replies">{repliers[who()]} can reply</small>}</Show>
      <div class="sp-actions"><Glyph name="comment" label="0" /><Glyph name="repost" label="0" /><Glyph name="heart" label="0" /><Glyph name="chart" label="0" /><Glyph name="bookmark" /><Glyph name="upload" /></div>
    </div>
  </article>
);

export function SocialPreview(props: { content: SocialContent; accounts: SocialAccount[]; close: () => void }) {
  return <Portal><PreviewDialog {...props} /></Portal>;
}

function PreviewDialog(props: { content: SocialContent; accounts: SocialAccount[]; close: () => void }) {
  const chosen = () => chosenNetworks(props.content, props.accounts);
  const params = new URLSearchParams(location.search);
  const [view, setView] = createSignal(params.get('view') ?? '');
  const network = () => chosen().find(n => n === view()) ?? chosen()[0];
  const account = () => props.accounts.find(a => a.network === network() && props.content.accounts.includes(a.id))!;
  let dialog!: HTMLDialogElement;
  onMount(() => dialog.showModal());
  function show(name: Network) {
    setView(name);
    params.set('view', name);
    history.replaceState(history.state, '', location.pathname + '?' + params);
  }
  return (
    <dialog class="event-preview social-preview" aria-label="Post preview" ref={dialog} onClose={props.close}>
      <div class="preview-tools">
        <div class="admin-switch" role="group" aria-label="Network">
          <For each={chosen()}>{name => <button aria-pressed={network() === name} onClick={() => show(name)}><Icon name={name} />{networkNames[name]}</button>}</For>
        </div>
        <button class="admin-icon preview-close" aria-label="Close preview" onClick={() => dialog.close()}><Icon name="close" /></button>
      </div>
      <div class="social-stage" data-network={network()}>
        <Show when={network()} keyed fallback={<p>Choose at least one network to preview this post.</p>}>
          {name => {
            const view = { get content() { return props.content; }, get account() { return account(); }, get caption() { return captionFor(props.content, name); } };
            return (
              <Switch fallback={<Tall {...view} network={name} />}>
                <Match when={placementFor(props.content, name) === 'stories'}><Story {...view} network={name} /></Match>
                <Match when={placementFor(props.content, name) === 'reels'}><Tall {...view} network={name} /></Match>
                <Match when={placementFor(props.content, name) === 'shorts'}><YouTubeShort {...view} /></Match>
                <Match when={name === 'youtube'}><YouTubeVideo {...view} /></Match>
                <Match when={name === 'x'}><XPost {...view} /></Match>
                <Match when={name === 'instagram'}><InstagramPost {...view} /></Match>
                <Match when={name === 'facebook'}><FacebookPost {...view} /></Match>
                <Match when={name === 'linkedin'}><LinkedInPost {...view} /></Match>
              </Switch>
            );
          }}
        </Show>
        <p class="social-note">A close match. The app may crop or wrap things slightly differently.</p>
      </div>
    </dialog>
  );
}
