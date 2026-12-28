import type { Directory } from './admin';

export const paths = {
  dashboard: '/admin',
  events: '/admin/events',
  templates: '/admin/templates',
  archived: '/admin/events/archived',
  hosts: '/admin/hosts',
  vendors: '/admin/vendors',
  collaborators: '/admin/collaborators',
  venues: '/admin/venues',
  speakers: '/admin/speakers',
  subscribers: '/admin/subscribers',
  social: '/admin/social',
  access: '/admin/access',
};
export const rolesPath = '/admin/access/roles';
export const settingsPath = '/admin/access/settings';
export const analyticsPath = '/admin/social/analytics';
export const invitePath = '/admin/invite';
export const login = '/admin/login';
/** The one-time token stays in the fragment, which browsers never send and email scanners cannot submit. */
export const inviteUrl = (origin: string, token: string, type: string) =>
  origin + invitePath + '#' + new URLSearchParams({ token, type });
export const editorPath = /^\/admin\/events\/([a-zA-Z0-9_-]{1,100})\/edit$/;
export const attendancePath = /^\/admin\/events\/([a-zA-Z0-9_-]{1,100})\/attendance$/;
export const subscriberPath = /^\/admin\/subscribers\/([a-f0-9]{32})$/;
/** The post editor, for a new post or an existing one. */
export const socialEditorPath = /^\/admin\/social\/(?:new|([a-zA-Z0-9_-]{1,100})\/edit)$/;
export const isAdminPath = (path: string) => /^\/admin(?:\/|$|\.html$)/.test(path);
export const templatePath = /^\/admin\/templates\/([a-zA-Z0-9_-]{1,100})\/edit$/;
export const isEditor = (path: string) =>
  path === '/admin/events/new' || editorPath.test(path) || path === '/admin/templates/new' || templatePath.test(path) || socialEditorPath.test(path);

export function adminRoute(path: string): {
  base: string; preview?: string; kind?: Directory; item?: string;
} | undefined {
  if (Object.values(paths).includes(path) || path === rolesPath || path === settingsPath || path === analyticsPath || isEditor(path) || attendancePath.test(path) || subscriberPath.test(path)) return {base:path};
  const child = /^(.*)\/(preview|(hosts|vendors|collaborators|venues|speakers)\/new)$/.exec(path);
  if (child && isEditor(child[1]) && !(child[3] && socialEditorPath.test(child[1])))
    return child[3] ? {base:child[1], kind:child[3] as Directory} : {base:child[1], preview:'editor'};
  const preview = /^\/admin\/events\/([a-zA-Z0-9_-]{1,100})\/preview$/.exec(path);
  if (preview) return {base:paths.events, preview:preview[1]};
  const post = /^\/admin\/social\/([a-zA-Z0-9_-]{1,100})\/preview$/.exec(path);
  if (post) return {base:paths.social, preview:post[1]};
  const directory = /^\/admin\/(hosts|vendors|collaborators|venues|speakers)\/(?:new|([a-zA-Z0-9_-]{1,100})\/edit)$/.exec(path);
  if (directory) return {base:'/admin/'+directory[1], kind:directory[1] as Directory, item:directory[2]};
}

export function tabFor(path: string) {
  const base = adminRoute(path)?.base;
  if (!base) return;
  if (attendancePath.test(base)) return 'events';
  if (subscriberPath.test(base)) return 'subscribers';
  if (base === rolesPath || base === settingsPath) return 'access';
  if (base === analyticsPath || socialEditorPath.test(base)) return 'social';
  if (isEditor(base)) return base.startsWith(paths.templates + '/') ? 'templates' : 'events';
  return (Object.keys(paths) as (keyof typeof paths)[]).find(key => paths[key] === base);
}

export function returnPath(search: string) {
  const target = new URLSearchParams(search).get('next');
  return target && adminRoute(target.split('?')[0]) ? target : paths.dashboard;
}

export function redirectAdmin(url: URL, signedIn: boolean) {
  const path = url.pathname.replace(/\/$/, '').replace(/^\/admin\.html$/, paths.dashboard);
  // Invitations open whether or not someone is already signed in on this device.
  if (path === invitePath) return null;
  if (path === login) return signedIn ? returnPath(url.search) : null;
  // Events could once be duplicated from a page of their own.
  if (/^\/admin\/events\/[^/]+\/duplicate(\/|$)/.test(path)) return signedIn ? paths.events : login + '?next=' + encodeURIComponent(paths.events);
  if (!signedIn)
    return login + (tabFor(path) && path !== paths.dashboard ? '?next=' + encodeURIComponent(path + url.search) : '');
  if (!tabFor(path)) return paths.dashboard;
  return path === url.pathname ? null : path + url.search;
}
