export const platforms = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  x: 'X',
  threads: 'Threads',
  website: 'Website',
} as const;
export type Platform = keyof typeof platforms;
export const platformNames = Object.keys(platforms) as Platform[];
export type SocialLink = { platform: Platform; url: string };
export const maxSocialLinks = 10;

const domains: Record<string, Platform> = {
  'instagram.com': 'instagram', 'facebook.com': 'facebook', 'fb.com': 'facebook', 'linkedin.com': 'linkedin',
  'tiktok.com': 'tiktok', 'youtube.com': 'youtube', 'youtu.be': 'youtube', 'x.com': 'x', 'twitter.com': 'x',
  'threads.net': 'threads', 'threads.com': 'threads',
};

function platformOf(url: string): Platform {
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  return Object.entries(domains).find(([domain]) => host === domain || host.endsWith('.' + domain))?.[1] ?? 'website';
}

/** Profiles saved before multiple links were supported have only `socialUrl`. */
export function socialLinksOf(profile: { socialUrl?: string; socialLinks?: SocialLink[] }): SocialLink[] {
  if (profile.socialLinks) return profile.socialLinks;
  return profile.socialUrl ? [{ platform: platformOf(profile.socialUrl), url: profile.socialUrl }] : [];
}

/** Keeps `socialUrl` on the first link, because the previous release reads only that field. */
export function withSocialLinks<T extends { socialUrl?: string; socialLinks?: SocialLink[] }>({ socialUrl, ...profile }: T) {
  const socialLinks = socialLinksOf({ ...profile, socialUrl });
  return { ...profile, socialLinks, ...(socialLinks.length && { socialUrl: socialLinks[0].url }) };
}

/** Menu labels, adding the address when one platform appears more than once. */
export function socialLabels(links: SocialLink[]) {
  return links.map(({ platform, url }) => {
    const label = platforms[platform] ?? platforms.website;
    return links.filter(other => other.platform === platform).length < 2 ? { label }
      : { label, detail: url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '') };
  });
}
