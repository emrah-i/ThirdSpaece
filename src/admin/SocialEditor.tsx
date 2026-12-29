import { createMemo, createSignal, For, Index, onCleanup, onMount, Show } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import { EventPoster } from '../components/EventPoster';
import { Icon } from '../components/Icon';
import { posterImage } from '../components/PosterDownload';
import type { Workspace } from '../shared/admin';
import { eventUrl } from '../shared/events';
import { can } from '../shared/permissions';
import {
  audiences, captionFor, captionLength, captionLimit, chosenNetworks, draftProblems, isEditable, isShort, limits, nameList, networkNames, networks, newContent,
  placementFor, placementName, placements, problems, repliers, socialZone, titleLimit, videoTitleLimit, viewers,
  type Network, type SocialAccount, type SocialPost, type SocialSave, type VideoShape,
} from '../shared/social';
import { AdminDialog, confirmAction } from './Dialog';
import { api, eventDates, instant, localTime, publicationTime } from './editor';
import { PreviewLink, previewListing } from './EventPreview';
import { PostEditorSkeleton } from './Skeleton';
import { LoadError } from './LoadError';
import { Message } from './Messages';
import { move, Order } from './Order';
import { postQuestion } from './Social';
import { SocialPreview } from './SocialPreview';
import './social.css';

const mostPhotos = limits.tiktok.photos;
const megabyte = 1024 * 1024;

/** Instagram only takes JPEG, so every photo becomes one. Transparent areas turn white. */
async function toJpeg(file: File) {
  const image = await createImageBitmap(file).catch(() => { throw Error('Choose a JPEG, PNG or WebP image.'); });
  const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) throw Error('Couldn’t prepare this photo. Try another.');
  return blob;
}
/** Sends the file straight to storage, because videos are too large to pass through the site. */
async function upload(file: Blob, progress: (percent: number) => void) {
  const { upload: url, src } = await api<{ upload: string; src: string }>('social/uploads', { type: file.type });
  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', file.type);
    request.upload.onprogress = e => { if (e.lengthComputable) progress(Math.round(e.loaded / e.total * 100)); };
    request.onload = () => request.status < 300 ? resolve() : reject(Error('Upload failed. Try again.'));
    request.onerror = () => reject(Error('Upload failed. Check your connection and try again.'));
    request.send(file);
  });
  return src;
}

export function SocialEditor(props: {
  id?: string; path: string; workspace: Workspace; locked: boolean; preview: boolean; closePreview: () => void;
  guard: (check?: () => Promise<boolean>) => void; saved: (id: string) => void; close: () => void;
  done: (text: string) => Promise<void>; failed: (text: string) => void;
}) {
  const params = new URLSearchParams(location.search);
  const event = props.id ? undefined : props.workspace.events.find(e => e.id === params.get('event') && e.published);
  const opened = props.id;
  const [content, set] = createStore(newContent());
  const [accounts, setAccounts] = createSignal<SocialAccount[]>([]);
  const [post, setPost] = createSignal<Pick<SocialPost, 'id' | 'version' | 'status' | 'at'>>();
  const [accountsError, setAccountsError] = createSignal('');
  const [ready, setReady] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [progress, setProgress] = createSignal('');
  const [mediaError, setMediaError] = createSignal('');
  const [measured, setMeasured] = createSignal<VideoShape & { src: string }>();
  /** Missing until the browser has read the video, or when it can’t play this kind. */
  const shape = () => content.kind === 'video' && content.media[0]?.src === measured()?.src ? measured() : undefined;
  const [scheduling, setScheduling] = createSignal(false);
  const [date, setDate] = createSignal('');
  const snapshot = createMemo(() => JSON.stringify(content));
  const [saved, setSaved] = createSignal(snapshot());
  const dirty = () => ready() && snapshot() !== saved();
  const may = (permission: 'create' | 'update' | 'publish') => can(props.workspace.session, `social.${permission}`);
  const scheduled = () => post()?.status === 'Scheduled';
  const chosen = () => chosenNetworks(content, accounts());
  // Kept for every attempt to save this post, so an uncertain one is recognized instead of repeated.
  const key = crypto.randomUUID();
  let retry: string | undefined;
  let origin = event?.id;
  let form!: HTMLFormElement;
  let poster!: HTMLDivElement;
  let gone = false;

  async function add(files: Blob[], alt = '') {
    if (progress()) return;
    setMediaError('');
    for (const [i, file] of files.entries()) {
      const label = files.length > 1 ? 'Uploading ' + (i + 1) + ' of ' + files.length : 'Uploading';
      setProgress(label + '…');
      try {
        const video = file.type.startsWith('video/');
        if (video && !/^video\/(mp4|quicktime)$/.test(file.type)) throw Error('Choose an MP4 or MOV video.');
        if (video && file.size > 300 * megabyte) throw Error('Choose a video up to 300 MB.');
        if (content.media.length && (video || content.kind === 'video')) throw Error('A post can have photos or one video. Remove what’s there first.');
        if (content.media.length >= mostPhotos) throw Error('Remove a photo before adding another.');
        const src = await upload(video ? file : await toJpeg(file as File), percent => setProgress(label + ' (' + percent + '%)'));
        if (gone) return;
        set({ kind: video ? 'video' : 'photos', media: [...content.media, { src, alt }] });
      } catch (err) {
        setMediaError(('name' in file ? file.name + ': ' : '') + (err as Error).message);
      }
    }
    setProgress('');
  }

  async function fromEvent() {
    if (!event) return;
    const link = eventUrl(event.slug || event.id!);
    set({ caption: [event.title, eventDates(event), event.summary, 'Details and registration: ' + link].filter(Boolean).join('\n\n') });
    set('youtube', 'title', event.title.replace(/[<>]/g, '').slice(0, videoTitleLimit));
    setSaved('');
    setReady(true);
    try {
      const picture = await posterImage(poster.firstElementChild as HTMLElement, 'image/jpeg');
      await add([picture], 'Poster for ' + event.title);
    } catch { setMediaError('Couldn’t prepare the event’s poster. Add an image instead.'); }
  }
  async function fromPost(id: string) {
    const source = await api<SocialPost>('social/posts/' + id);
    const failed = params.has('failed') ? source.results.filter(r => !r.success).map(r => r.account) : undefined;
    if (failed) {
      if (!failed.length || !source.key || source.retried) throw Error('This post has already been tried again.');
      retry = source.key;
    }
    origin = source.event;
    set(reconcile({ ...source.content, accounts: failed ?? source.content.accounts, media: [], kind: 'none' }));
    setSaved('');
    setReady(true);
    // Post for Me deletes files once a post goes out, so copy whatever is still there.
    const files = await Promise.all(source.content.media.map(({ src }) => fetch(src).then(r => r.ok ? r.blob() : undefined, () => undefined)));
    for (const [i, file] of files.entries()) if (file) await add([file], source.content.media[i].alt);
    if (files.some(file => !file)) setMediaError('The original photos or video are no longer stored. Add them again.');
  }
  async function loadAccounts() {
    setAccountsError('');
    try { setAccounts(await api<SocialAccount[]>('social/accounts')); }
    catch (err) {
      // A new post can still be written, but an existing one lives in Post for Me.
      if (opened || params.get('from')) throw err;
      setAccountsError((err as Error).message);
    }
  }
  onMount(async () => {
    try {
      await loadAccounts();
      if (opened) {
        const row = await api<SocialPost>('social/posts/' + opened);
        if (gone) return;
        if (!isEditable(row.status)) return props.failed('This post has already gone out, so it can’t be edited.');
        if (row.status === 'Scheduled' && !may('publish')) return props.failed('You don’t have permission to edit scheduled posts.');
        set(reconcile(row.content));
        setPost(row);
        setSaved(snapshot());
      } else if (params.get('from')) await fromPost(params.get('from')!);
      else if (params.has('event')) {
        if (!event) throw Error('Publish the event before creating a post for it.');
        await fromEvent();
      }
      setReady(true);
    } catch (err) { if (!gone) props.failed((err as Error).message); }
  });

  function beforeUnload(e: BeforeUnloadEvent) {
    if (dirty() || busy() || progress()) { e.preventDefault(); e.returnValue = true; }
  }
  window.addEventListener('beforeunload', beforeUnload);
  props.guard(async () => {
    if (busy() || props.locked) return false;
    if (progress()) { setError('Wait for the upload to finish.'); return false; }
    if (!dirty()) return true;
    const trigger = document.activeElement as HTMLElement | null;
    const leaving = await confirmAction({ title: 'Discard Changes', action: 'Discard Changes', cancel: 'Keep Editing', destructive: true,
      message: 'Discard unsaved changes and leave this post?' });
    if (!leaving) trigger?.focus({ preventScroll: true });
    return leaving && !props.locked;
  });
  onCleanup(() => {
    gone = true;
    props.guard();
    window.removeEventListener('beforeunload', beforeUnload);
  });

  /** Reports the first problem, so nothing incomplete can be scheduled or published. */
  function complete(draft = false) {
    setNotice('');
    setError('');
    if (progress()) { setError('Wait for the upload to finish.'); return false; }
    const [first] = draft ? draftProblems(content) : problems(content, chosen(), shape());
    const away = draft ? undefined : accounts().find(a => content.accounts.includes(a.id) && !a.connected);
    if (first) setError((first.network ? networkNames[first.network] + ': ' : '') + first.text);
    else if (away) setError(networkNames[away.network] + ' needs to be reconnected before posting.');
    return !first && !away;
  }
  async function send(intent: SocialSave['intent'], at: string | null = null) {
    setBusy(true);
    setError('');
    const state = snapshot();
    try {
      const save: SocialSave = { id: post()?.id, version: post()?.version, key, event: post() ? undefined : origin, retry, intent, at,
        content: JSON.parse(JSON.stringify(unwrap(content))) };
      const row = await api<SocialPost>('social/posts', save);
      setPost(row);
      setSaved(state);
      return row;
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }
  async function save() {
    if (busy() || !complete(!scheduled())) return;
    const trigger = document.activeElement as HTMLElement | null;
    const row = await send(scheduled() ? 'schedule' : 'draft', scheduled() ? post()!.at : null);
    trigger?.focus({ preventScroll: true });
    if (!row) return;
    props.saved(row.id);
    setNotice(scheduled() ? 'Changes saved. The scheduled time is the same.' : 'Draft saved.');
  }
  async function publish() {
    if (busy() || !complete() || !await confirmAction(postQuestion('publish', content, accounts(), scheduled()))) return;
    if (await send('publish')) await props.done('Publishing now. Refresh in a minute to see the result.');
  }
  async function unschedule() {
    if (busy() || !await confirmAction(postQuestion('cancel', content, accounts(), true))) return;
    if (await send('draft')) await props.done('Schedule canceled. The post is a draft again.');
  }
  function openSchedule() {
    if (!complete()) return;
    setDate(localTime(post()?.at ?? null, socialZone, false));
    setScheduling(true);
  }
  const chosenTime = createMemo(() => { try { return instant(date(), socialZone, false); } catch { return null; } });
  async function schedule() {
    setError('');
    let at: string | null;
    try { at = instant(date(), socialZone, false); } catch (err) { return setError((err as Error).message); }
    if (!at || Date.parse(at) - Date.now() < 300000) return setError('Choose a time at least five minutes from now.');
    if (!await send('schedule', at)) return;
    setScheduling(false);
    await props.done('Scheduled for ' + publicationTime(at, socialZone) + '.');
  }
  const mediaText = () => content.kind === 'video' && content.media.length ? '1 video'
    : content.media.length ? content.media.length + (content.media.length === 1 ? ' photo' : ' photos') : 'None';

  const Check = (check: { label: string; checked: boolean; change: (on: boolean) => void }) => (
    <label class="admin-check"><input type="checkbox" checked={check.checked} onChange={e => check.change(e.currentTarget.checked)} />{check.label}</label>
  );
  function Count(count: { network: Network }) {
    const length = () => captionLength(count.network, captionFor(content, count.network));
    const max = () => captionLimit(count.network, content.kind);
    return <small class="social-count" classList={{ 'social-over': length() > max() }}>{length().toLocaleString('en-US')} of {max().toLocaleString('en-US')} characters</small>;
  }
  function Options(section: { network: Network }) {
    const name = networkNames[section.network];
    const custom = () => content.custom[section.network] !== undefined;
    const found = () => problems(content, [section.network], shape()).filter(p => p.network === section.network);
    const formats = () => placements(section.network, content.kind);
    const placed = () => placementFor(content, section.network);
    return (
      <section aria-label={name + ' options'}>
        <div class="admin-row admin-section-top">
          <h2 class="social-account"><Icon name={section.network} />{name}</h2>
          <button type="button" class="admin-secondary" aria-pressed={custom()}
            onClick={() => set('custom', section.network, custom() ? undefined : content.caption)}>
            <Icon name={custom() ? 'restore' : 'edit'} />{custom() ? 'Use Shared Description' : 'Customize Description'}
          </button>
        </div>
        <Show when={custom()}>
          <label>{name} Description
            <textarea rows="5" placeholder={'What people on ' + name + ' will read…'} value={content.custom[section.network]}
              onInput={e => set('custom', section.network, e.currentTarget.value)} />
          </label>
        </Show>
        <Count network={section.network} />
        <Show when={formats().length > 1}>
          <div class="admin-switch" role="group" aria-label={name + ' format'}>
            <For each={formats()}>{format => (
              <button type="button" aria-pressed={placed() === format}
                onClick={() => {
                  if (section.network === 'youtube') { if (format === 'shorts' || format === 'timeline') set('youtube', 'placement', format); }
                  else if (format !== 'shorts' && (section.network === 'instagram' || section.network === 'facebook')) set(section.network, 'placement', format);
                }}>
                {placementName(section.network, format)}
              </button>
            )}</For>
          </div>
          <Show when={placed() === 'stories'}><p>Stories last 24 hours and don’t show the description.{content.media.length > 1 ? ' Each photo becomes its own story.' : ''}</p></Show>
        </Show>
        <Show when={section.network === 'instagram' && placed() !== 'stories'}>
          <label>Collaborators (Optional)
            <input placeholder="username, another.username" value={content.instagram.collaborators.join(', ')}
              onChange={e => set('instagram', 'collaborators', e.currentTarget.value.split(/[\s,]+/).map(n => n.replace(/^@/, '')).filter(Boolean))} />
          </label>
        </Show>
        <Show when={section.network === 'tiktok'}>
          <div class="admin-grid">
            <Show when={content.kind === 'photos'}>
              <label>Title (Optional)
                <input maxlength={titleLimit} placeholder="Coffee and Conversation" value={content.tiktok.title} onInput={e => set('tiktok', 'title', e.currentTarget.value)} />
              </label>
            </Show>
            <label>Who Can View This Post
              <select onChange={e => set('tiktok', 'audience', e.currentTarget.value as keyof typeof audiences)}>
                <option value="" disabled selected={!content.tiktok.audience}>Choose an Audience</option>
                <For each={Object.entries(audiences)}>{([value, label]) => <option value={value} selected={content.tiktok.audience === value}>{label}</option>}</For>
              </select>
            </label>
          </div>
          <div class="social-checks" role="group" aria-label="TikTok settings">
            <Check label="Allow Comments" checked={content.tiktok.comment} change={on => set('tiktok', 'comment', on)} />
            <Show when={content.kind !== 'photos'} fallback={<Check label="Add Music Automatically" checked={content.tiktok.music} change={on => set('tiktok', 'music', on)} />}>
              <Check label="Allow Duets" checked={content.tiktok.duet} change={on => set('tiktok', 'duet', on)} />
              <Check label="Allow Stitches" checked={content.tiktok.stitch} change={on => set('tiktok', 'stitch', on)} />
            </Show>
            <Check label="Promotes Third Spæce" checked={content.tiktok.ownBrand} change={on => set('tiktok', 'ownBrand', on)} />
            <Check label="Paid Partnership" checked={content.tiktok.paid} change={on => set('tiktok', 'paid', on)} />
            <Check label="Made with AI" checked={content.tiktok.ai} change={on => set('tiktok', 'ai', on)} />
          </div>
          <Show when={content.tiktok.ownBrand || content.tiktok.paid}>
            <p>TikTok will label this post as {content.tiktok.paid ? '“Paid partnership”' : '“Promotional content”'}.</p>
          </Show>
          <p>By posting, you agree to TikTok’s <Show when={content.tiktok.paid}><a class="admin-link social-legal" href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noopener noreferrer">Branded Content Policy</a> and </Show>
            <a class="admin-link social-legal" href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener noreferrer">Music Usage Confirmation</a>.</p>
        </Show>
        <Show when={section.network === 'youtube'}>
          <p>{placed() === 'shorts' ? 'Shorts are vertical or square and last up to 3 minutes.'
            : shape() && isShort(shape()!) ? 'YouTube will show this as a Short, because it’s vertical or square and lasts up to 3 minutes.'
            : 'Regular videos are wider than they are tall, or longer than 3 minutes.'}</p>
          <div class="admin-grid">
            <label>Title
              <input maxlength={videoTitleLimit} placeholder="Coffee and Conversation" value={content.youtube.title} onInput={e => set('youtube', 'title', e.currentTarget.value)} />
            </label>
            <label>Who Can Watch
              <select onChange={e => set('youtube', 'audience', e.currentTarget.value as keyof typeof viewers)}>
                <For each={Object.entries(viewers)}>{([value, label]) => <option value={value} selected={content.youtube.audience === value}>{label}</option>}</For>
              </select>
            </label>
          </div>
          <div class="social-checks" role="group" aria-label="YouTube settings">
            <Check label="Made for Kids" checked={content.youtube.kids} change={on => set('youtube', 'kids', on)} />
            <Check label="Paid Promotion" checked={content.youtube.paid} change={on => set('youtube', 'paid', on)} />
            <Check label="Made with AI" checked={content.youtube.ai} change={on => set('youtube', 'ai', on)} />
          </div>
        </Show>
        <Show when={section.network === 'x'}>
          <div class="admin-grid">
            <label>Who Can Reply
              <select onChange={e => set('x', 'replies', e.currentTarget.value as keyof typeof repliers)}>
                <For each={Object.entries(repliers)}>{([value, label]) => <option value={value} selected={content.x.replies === value}>{label}</option>}</For>
              </select>
            </label>
          </div>
          <div class="social-checks" role="group" aria-label="X settings">
            <Check label="Paid Partnership" checked={content.x.paid} change={on => set('x', 'paid', on)} />
            <Check label="Made with AI" checked={content.x.ai} change={on => set('x', 'ai', on)} />
          </div>
        </Show>
        <For each={found()}>{problem => <p class="admin-missing">{problem.text}</p>}</For>
      </section>
    );
  }

  return (
    <>
      <Show when={ready()} fallback={<><span class="sr-only" role="status">Loading post…</span>
        <PostEditorSkeleton /></>}>
        <form class="admin-editor" ref={form} inert={busy()} onSubmit={e => e.preventDefault()}>
          <div class="admin-topbar">
            <h1>{post() ? 'Edit Post' : 'New Post'}</h1>
            <span class="draft-status" role="status">{busy() ? 'Saving…' : dirty() ? 'Unsaved changes' : post() ? 'Saved' : 'New draft'}</span>
            <button type="button" class="admin-secondary" onClick={props.close}>
              <Icon name={dirty() ? 'close' : 'arrow-left'} /> {dirty() ? 'Cancel' : 'Exit'}
            </button>
          </div>
          <Show when={scheduled()}><p class="admin-warning">Scheduled for {publicationTime(post()!.at!, socialZone)}. Only saved changes will go out.</p></Show>
          <section>
            <h2>Networks</h2>
            <Show when={!accountsError()} fallback={<LoadError message={accountsError()} retry={() => void loadAccounts()} />}><div class="social-choices" role="group" aria-label="Networks">
              <For each={accounts()} fallback={<p>No accounts are connected yet.{props.workspace.session.owner ? ' Connect them from Accounts on the Social Media page.' : ' Ask the site owner to connect them.'}</p>}>
                {account => (
                  <label class="admin-check social-choice">
                    <input type="checkbox" checked={content.accounts.includes(account.id)} disabled={!account.connected && !content.accounts.includes(account.id)}
                      onChange={e => set('accounts', e.currentTarget.checked ? [...content.accounts, account.id] : content.accounts.filter(id => id !== account.id))} />
                    <Icon name={account.network} />
                    <span>{networkNames[account.network]}<small>{account.connected ? account.name : 'Needs to be reconnected'}</small></span>
                  </label>
                )}
              </For>
            </div></Show>
          </section>
          <section>
            <h2>Photos or Video</h2>
            <p>Add up to {mostPhotos} photos or one MP4 or MOV video. Instagram and TikTok need at least one, and YouTube needs a video.</p>
            <label class="admin-secondary upload" aria-busy={!!progress()}>
              <Icon name="camera" /> {progress() || 'Add Photos or Video'}
              <input type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" disabled={!!progress() || (content.kind === 'video' && !!content.media.length)}
                onChange={e => { void add(Array.from(e.currentTarget.files ?? [])); e.currentTarget.value = ''; }} />
            </label>
            <Show when={mediaError()}><p role="alert">{mediaError()}</p></Show>
            <Index each={content.media}>
              {(item, i) => {
                const name = () => content.kind === 'video' ? 'Video' : 'Photo ' + (i + 1);
                return (
                  <div class="admin-person photo-editor" role="group" aria-label={name()}>
                    <span class="admin-person-number">{i + 1}</span>
                    <div>
                      <Show when={content.kind === 'video'} fallback={<img class="admin-thumb" src={item().src} alt={item().alt} />}>
                        <video class="admin-thumb" src={item().src} muted preload="metadata" onLoadedMetadata={e => {
                          const { videoWidth: width, videoHeight: height, duration: seconds } = e.currentTarget;
                          if (width && height) setMeasured({ src: item().src, width, height, seconds });
                        }} />
                      </Show>
                      <div class="photo-text"><Show when={content.kind === 'photos'} fallback={<div>Video</div>}><div>
                        <span aria-hidden="true">Alt</span>
                        <input aria-label="Alternative Text" maxlength="1000" placeholder="Describe the photo for people who can’t see it"
                          value={item().alt} onInput={e => set('media', i, 'alt', e.currentTarget.value)} />
                      </div></Show></div>
                    </div>
                    <Order index={i} count={content.media.length} name={name().toLowerCase()}
                      move={to => set('media', move([...content.media], i, to))}
                      remove={() => {
                        const media = content.media.filter((_, n) => n !== i);
                        set({ media, kind: media.length ? content.kind : 'none' });
                      }} />
                  </div>
                );
              }}
            </Index>
          </section>
          <section>
            <h2>Description</h2>
            <label>Shared Description
              <textarea rows="7" placeholder="Tell people what’s happening…" value={content.caption} onInput={e => set('caption', e.currentTarget.value)} />
            </label>
            <small class="social-hint">Every network uses this unless you customize it below. Links can’t be tapped in Instagram, TikTok or YouTube Shorts descriptions. X allows {captionLimit('x', 'none')} characters.</small>
          </section>
          <For each={chosen()}>{network => <Options network={network} />}</For>
          <Message tone="success" text={notice()} close={() => setNotice('')} />
          <Message tone="error" text={scheduling() ? '' : error()} close={() => setError('')} />
          <div class="admin-save">
            <div class="admin-group" role="group" aria-label="Post actions">
              <PreviewLink href={props.path + '/preview'} />
              <Show when={may('publish')}>
                <button class="admin-secondary" type="button" onClick={openSchedule}><Icon name="date" /> {scheduled() ? 'Reschedule' : 'Schedule'}</button>
                <button class="admin-secondary admin-publish" type="button" onClick={() => void publish()}><Icon name="globe" /> {scheduled() ? 'Publish Now' : 'Publish'}</button>
                <Show when={scheduled()}>
                  <button class="admin-secondary admin-takedown" type="button" onClick={() => void unschedule()}><Icon name="close" /> Cancel Schedule</button>
                </Show>
              </Show>
            </div>
            <Show when={!post() || may('update')}>
              <button type="button" class="button" onClick={() => void save()}><Icon name="save" /> {scheduled() ? 'Save Changes' : 'Save Draft'}</button>
            </Show>
          </div>
        </form>
      </Show>
      <Show when={event}>{item => <div class="social-poster" inert ref={poster}><EventPoster event={previewListing(item(), props.workspace)} /></div>}</Show>
      <Show when={scheduling()}>
        <AdminDialog title={scheduled() ? 'Reschedule Post' : 'Schedule Post'} close={() => { setScheduling(false); setError(''); }} busy={busy()}>
          <form onSubmit={e => { e.preventDefault(); void schedule(); }}>
            <label>Date and Time ({socialZone})
              <input type="datetime-local" required value={date()} onInput={e => { setDate(e.currentTarget.value); setError(''); }} />
            </label>
            <dl class="admin-facts">
              <div><dt>Networks</dt><dd>{nameList(chosen().map(n => networkNames[n]))}</dd></div>
              <div><dt>Photos or Video</dt><dd>{mediaText()}</dd></div>
            </dl>
            <Show when={chosenTime()}>{time => <p>Goes out on {publicationTime(time(), socialZone)}.</p>}</Show>
            <Show when={error()}><p role="alert">{error()}</p></Show>
            <div class="admin-dialog-actions">
              <button type="button" class="admin-secondary" disabled={busy()} onClick={() => { setScheduling(false); setError(''); }}>Cancel</button>
              <button class="button" disabled={busy()}>{busy() ? 'Scheduling…' : 'Confirm Schedule'}</button>
            </div>
          </form>
        </AdminDialog>
      </Show>
      <Show when={props.preview && ready()}><SocialPreview content={content} accounts={accounts()} close={props.closePreview} /></Show>
    </>
  );
}
