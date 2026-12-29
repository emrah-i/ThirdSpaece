import { z } from 'zod';

export const networks = ['instagram', 'facebook', 'linkedin', 'tiktok', 'youtube', 'x'] as const;
export type Network = (typeof networks)[number];
export const networkNames: Record<Network, string> = {
  instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', tiktok: 'TikTok', youtube: 'YouTube', x: 'X',
};
/** Posts are always scheduled and shown in the community's own time. */
export const socialZone = 'America/New_York';

export type SocialAccount = { id: string; network: Network; name: string; photo: string | null; connected: boolean };
export type MediaKind = 'photos' | 'video' | 'none';
export type Placement = 'timeline' | 'reels' | 'stories' | 'shorts';
const placementNames: Record<Placement, string> = { timeline: 'Post', reels: 'Reel', stories: 'Story', shorts: 'Short' };
export const placementName = (network: Network, placement: Placement) =>
  network === 'youtube' && placement === 'timeline' ? 'Video' : placementNames[placement];
export const audiences = { public: 'Everyone', friends: 'Friends', followers: 'Followers', private: 'Only You' } as const;
export const viewers = { public: 'Public', unlisted: 'Unlisted', private: 'Private' } as const;
export const repliers = { '': 'Everyone', following: 'Accounts You Follow', mentionedUsers: 'Mentioned Accounts', verified: 'Verified Accounts' } as const;

const text = (max: number) => z.string().max(max);
const placement = z.enum(['timeline', 'reels', 'stories']);
export const contentSchema = z.strictObject({
  accounts: z.array(z.string().regex(/^[\w-]{1,100}$/)).max(20),
  caption: text(70000),
  kind: z.enum(['photos', 'video', 'none']),
  /** `src` is an address signed by the Worker, so only files it handed out can be posted. */
  media: z.array(z.strictObject({ src: text(6000), alt: text(1000) })).max(35),
  /** Descriptions written for one network. The others use the shared one. */
  custom: z.strictObject({
    instagram: text(70000).optional(), facebook: text(70000).optional(),
    linkedin: text(70000).optional(), tiktok: text(70000).optional(),
    youtube: text(70000).optional(), x: text(70000).optional(),
  }),
  instagram: z.strictObject({ placement, collaborators: z.array(z.string().trim().regex(/^[\w.]{1,30}$/, 'Enter Instagram usernames.')).max(10) }),
  facebook: z.strictObject({ placement }),
  tiktok: z.strictObject({
    title: text(500), audience: z.enum(['', 'public', 'friends', 'followers', 'private']),
    comment: z.boolean(), duet: z.boolean(), stitch: z.boolean(), music: z.boolean(),
    ownBrand: z.boolean(), paid: z.boolean(), ai: z.boolean(),
  }),
  youtube: z.strictObject({
    placement: z.enum(['shorts', 'timeline']), title: text(500), audience: z.enum(['public', 'unlisted', 'private']),
    kids: z.boolean(), paid: z.boolean(), ai: z.boolean(),
  }),
  x: z.strictObject({ replies: z.enum(['', 'following', 'mentionedUsers', 'verified']), paid: z.boolean(), ai: z.boolean() }),
});
export type SocialContent = z.infer<typeof contentSchema>;
export type SocialMedia = SocialContent['media'][number];

export const newContent = (): SocialContent => ({
  accounts: [], caption: '', kind: 'none', media: [], custom: {},
  instagram: { placement: 'timeline', collaborators: [] },
  facebook: { placement: 'timeline' },
  // TikTok asks apps to leave the audience unset and every interaction off until someone chooses.
  tiktok: { title: '', audience: '', comment: false, duet: false, stitch: false, music: false, ownBrand: false, paid: false, ai: false },
  youtube: { placement: 'shorts', title: '', audience: 'public', kids: false, paid: false, ai: false },
  x: { replies: '', paid: false, ai: false },
});

export const saveSchema = z.strictObject({
  /** Missing for a new post. */
  id: z.string().regex(/^[\w-]{1,100}$/).optional(),
  version: z.string().max(100).optional(),
  /** Names the post before it is saved, so an uncertain request can be found again. */
  key: z.uuid(),
  event: z.string().regex(/^[\w-]{1,100}$/).optional(),
  /** The post whose failed networks this one covers. */
  retry: z.string().regex(/^[a-f0-9-]{36}(~r){0,20}$/).optional(),
  intent: z.enum(['draft', 'schedule', 'publish']),
  at: z.iso.datetime({ offset: true }).nullable(),
  content: contentSchema,
});
export type SocialSave = z.infer<typeof saveSchema>;

export type SocialStatus = 'Draft' | 'Scheduled' | 'Publishing' | 'Posted' | 'Partly Posted' | 'Failed';
export const socialStatuses: SocialStatus[] = ['Draft', 'Scheduled', 'Publishing', 'Posted', 'Partly Posted', 'Failed'];
export type SocialResult = { account: string; success: boolean; error: string; url: string };
export type SocialPost = {
  id: string; version: string; key: string; event?: string;
  /** Another post already covers the networks that failed. */
  retried: boolean;
  status: SocialStatus; at: string | null; content: SocialContent; results: SocialResult[];
};
export type SocialPage = { posts: SocialPost[]; next: number | null };
export type Metrics = { likes?: number; comments?: number; shares?: number; saves?: number; views?: number };
export type FeedItem = {
  id: string; account: string; network: Network; post: string | null; url: string; caption: string; at: string | null;
  thumbnail: string | null; metrics: Metrics;
};
/** `short` names accounts with more posts in the requested days than were read. */
export type SocialFeed = { items: FeedItem[]; failed: string[]; short: string[] };

export const isEditable = (status: SocialStatus) => status === 'Draft' || status === 'Scheduled';
export const isLive = (status: SocialStatus) => status === 'Posted' || status === 'Partly Posted' || status === 'Failed';

export function statusOf(state: string, accounts: string[], results: Pick<SocialResult, 'account' | 'success'>[]): SocialStatus {
  if (state === 'draft') return 'Draft';
  if (state === 'scheduled') return 'Scheduled';
  if (state !== 'processed') return 'Publishing';
  const posted = accounts.filter(id => results.some(r => r.account === id && r.success)
    && !results.some(r => r.account === id && !r.success));
  if (posted.length && posted.length === accounts.length) return 'Posted';
  return results.some(r => r.success) ? 'Partly Posted' : 'Failed';
}

/**
 * What a network accepts. Post for Me drops photos over its own counts without an error, so these match it.
 * It lists no count for Facebook, and Meta doesn’t publish one for descriptions: those two are cautious, commonly used figures.
 */
export const limits: Record<Network, { caption: number; photos: number; media: boolean }> = {
  instagram: { caption: 2200, photos: 10, media: true },
  facebook: { caption: 63206, photos: 10, media: false },
  linkedin: { caption: 3000, photos: 20, media: false },
  tiktok: { caption: 2200, photos: 32, media: true },
  // Bytes, not characters. Post for Me cuts off the rest without an error.
  youtube: { caption: 5000, photos: 0, media: true },
  // Without X Premium.
  x: { caption: 280, photos: 4, media: false },
};
export const videoTitleLimit = 100;
export const titleLimit = 85;
export const captionLimit = (network: Network, kind: MediaKind) =>
  network === 'tiktok' && kind === 'photos' ? 4000 : limits[network].caption;
/** The characters X counts once. It counts every other one twice. */
const single = (code: number) => code <= 4351 || (code >= 8192 && code <= 8205) || (code >= 8208 && code <= 8223) || (code >= 8242 && code <= 8247);
const address = /(?<![@\w.-])(?:https?:\/\/)?(?:[A-Za-z0-9-]+\.)+[a-z]{2,}(?![\w-])(?:[/?#](?:\S*[^\s.,;:!?'")\]])?)?/g;
const graphemes = new Intl.Segmenter('en');
/** A description’s length as the network counts it: X gives every link 23 and every emoji 2, and YouTube counts bytes. */
export function captionLength(network: Network, caption: string) {
  if (network === 'youtube') return new TextEncoder().encode(caption).length;
  if (network !== 'x') return caption.length;
  let length = 0;
  for (const { segment } of graphemes.segment(caption.normalize('NFC').replace(address, 'x'.repeat(23)))) {
    if (/\p{Emoji_Presentation}|\u{fe0f}/u.test(segment)) length += 2;
    else for (const character of segment) length += single(character.codePointAt(0)!) ? 1 : 2;
  }
  return length;
}
export const captionFor = (content: SocialContent, network: Network) => content.custom[network] ?? content.caption;

/** The formats a network offers for this media. The first is used when the chosen one doesn't apply. */
export function placements(network: Network, kind: MediaKind): Placement[] {
  if (network === 'instagram') return kind === 'video' ? ['reels', 'stories'] : ['timeline', 'stories'];
  if (network === 'facebook') return kind === 'video' ? ['timeline', 'reels', 'stories'] : kind === 'photos' ? ['timeline', 'stories'] : ['timeline'];
  if (network === 'youtube') return ['shorts', 'timeline'];
  return ['timeline'];
}
export function placementFor(content: SocialContent, network: Network): Placement {
  const offered = placements(network, content.kind);
  const chosen = network === 'instagram' || network === 'facebook' || network === 'youtube' ? content[network].placement : 'timeline';
  return offered.includes(chosen) ? chosen : offered[0];
}

/** Only a browser can measure a video, so the server never knows this. */
export type VideoShape = { width: number; height: number; seconds: number };
/** YouTube has no setting for Shorts. It turns every upright or square video of up to three minutes into one. */
export const isShort = ({ width, height, seconds }: VideoShape) => height >= width && seconds <= 180;

export type Problem = { network?: Network; text: string };
/** What stops a post from being saved at all, then what stops it from going out. The editor and the server both use this. */
export function draftProblems(content: SocialContent): Problem[] {
  return [
    ...(content.accounts.length ? [] : [{ text: 'Choose at least one network.' }]),
    ...(content.caption.trim() ? [] : [{ text: 'Write a description.' }]),
  ];
}
export function problems(content: SocialContent, chosen: readonly Network[], shape?: VideoShape): Problem[] {
  const found = draftProblems(content);
  for (const network of networks) {
    if (!chosen.includes(network)) continue;
    const add = (message: string) => found.push({ network, text: message });
    const caption = captionFor(content, network);
    const max = captionLimit(network, content.kind);
    const count = content.media.length;
    const over = captionLength(network, caption) - max;
    if (!caption.trim()) add('Write a description or use the shared one.');
    if (over > 0) add('Shorten the description by ' + over.toLocaleString('en-US') + (over === 1 ? ' character.' : ' characters.'));
    if (network === 'youtube') {
      const title = content.youtube.title.trim();
      if (!count || content.kind !== 'video') add('Add a video. YouTube doesn’t take photos.');
      if (!title) add('Write a title.');
      if (title.length > videoTitleLimit) add('Shorten the title to ' + videoTitleLimit + ' characters.');
      if (/[<>]/.test(title + caption)) add('Remove < and > from the title and description.');
      if (count && content.kind === 'video' && shape && content.youtube.placement === 'shorts') {
        if (shape.height < shape.width) add('Shorts are vertical or square. Choose Video or add a taller one.');
        if (shape.seconds > 180) add('Shorts last up to 3 minutes. Choose Video or add a shorter one.');
      }
      continue;
    }
    if (limits[network].media && !count) add('Add a photo or video.');
    if (content.kind === 'photos' && count > limits[network].photos) add('Use up to ' + limits[network].photos + ' photos.');
    if (network === 'instagram') {
      if ((caption.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 30) add('Use up to 30 hashtags.');
      if ((caption.match(/(^|[^\w.])@[\w.]+/g)?.length ?? 0) > 20) add('Mention up to 20 accounts.');
      if (content.instagram.collaborators.length > 3) add('Invite up to 3 collaborators.');
    }
    if (network === 'tiktok') {
      if (!content.tiktok.audience) add('Choose who can view the post.');
      if (content.kind === 'photos' && content.tiktok.title.length > titleLimit) add('Shorten the title to ' + titleLimit + ' characters.');
      if (content.tiktok.paid && content.tiktok.audience === 'private') add('Paid partnerships can’t be visible to only you.');
    }
  }
  return found;
}

/** “Instagram, Facebook and TikTok” */
export const nameList = (names: string[]) => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
export const chosenNetworks = (content: SocialContent, accounts: SocialAccount[]) =>
  networks.filter(network => accounts.some(a => a.network === network && content.accounts.includes(a.id)));

export type SocialRow = { post?: SocialPost; outside?: FeedItem; at: string | null; status: SocialStatus; networks: Network[]; caption: string; found: FeedItem[] };
/** Where a row belongs: on its way, a draft, or already out. */
export const socialStage = (row: Pick<SocialRow, 'status'>) => row.status === 'Scheduled' || row.status === 'Publishing' ? 'upcoming' : row.status === 'Draft' ? 'draft' : 'done';

/** Posts and the ones made directly in the apps: upcoming soonest first, then drafts, then finished ones newest first. */
export function socialRows(posts: SocialPost[], items: FeedItem[], accounts: SocialAccount[]): SocialRow[] {
  const ours = posts.map((post): SocialRow => {
    const found = items.filter(item => item.post === post.id);
    return { post, status: post.status, found, caption: post.content.caption, networks: chosenNetworks(post.content, accounts),
      at: isLive(post.status) ? found.flatMap(item => item.at ?? []).sort()[0] ?? post.at : post.at };
  });
  const outside = items.filter(item => !item.post).map((item): SocialRow =>
    ({ outside: item, status: 'Posted', at: item.at, networks: [item.network], caption: item.caption, found: [item] }));
  const order = ['upcoming', 'draft', 'done'];
  const time = (row: SocialRow) => Date.parse(row.at ?? '') || 0;
  return [...ours, ...outside].sort((a, b) => order.indexOf(socialStage(a)) - order.indexOf(socialStage(b))
    || (socialStage(a) === 'upcoming' ? time(a) - time(b) : time(b) - time(a)));
}
/** How many went out in the last 30 days, on at least one network. */
export const recentPosts = (rows: SocialRow[], now = Date.now()) =>
  rows.filter(row => (row.status === 'Posted' || row.status === 'Partly Posted') && now - (Date.parse(row.at ?? '') || 0) < 30 * 86400000).length;
