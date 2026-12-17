export const paths = {
  dashboard: '/admin',
  events: '/admin/events',
  archived: '/admin/events/archived',
  hosts: '/admin/hosts',
  vendors: '/admin/vendors',
  venues: '/admin/venues',
  speakers: '/admin/speakers',
};
export const login = '/admin/login';
export const editorPath = /^\/admin\/events\/([a-zA-Z0-9_-]{1,100})\/(edit|duplicate)$/;
export const isAdminPath = (path: string) => /^\/admin(?:\/|$|\.html$)/.test(path);
export const isEditor = (path: string) => path === '/admin/events/new' || editorPath.test(path);

export function tabFor(path: string) {
  if (isEditor(path)) return 'events';
  return (Object.keys(paths) as (keyof typeof paths)[]).find((key) => paths[key] === path);
}

export function returnPath(search: string) {
  const target = new URLSearchParams(search).get('next');
  return target && tabFor(target) ? target : paths.dashboard;
}

export function redirectAdmin(url: URL, signedIn: boolean) {
  const path = url.pathname.replace(/\/$/, '').replace(/^\/admin\.html$/, paths.dashboard);
  if (path === login) return signedIn ? returnPath(url.search) : null;
  if (!signedIn)
    return login + (tabFor(path) && path !== paths.dashboard ? '?next=' + encodeURIComponent(path) : '');
  if (!tabFor(path)) return paths.dashboard;
  return path === url.pathname ? null : path;
}
