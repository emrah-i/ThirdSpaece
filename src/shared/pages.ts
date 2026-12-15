export const pages = {
  '/': ['Third Spæce | Community events in DC, Maryland and Virginia', 'Find coffee meetups, workshops and networking events across DC, Maryland and Virginia. Meet new people and get updates from Third Spæce.'],
  '/events': ['Events | Third Spæce', 'Explore coffee meetups, networking nights, workshops and more across the DMV. See upcoming dates and browse past events.'],
  '/event-detail': ['Event Details | Third Spæce', 'Find details for a Third Spæce gathering in the DMV.'],
  '/about': ['About Us | Third Spæce', 'Meet the community making room between home and work for good conversations and new friendships in the DMV.'],
  '/contact': ['Contact | Third Spæce', 'Ask about an event, share an idea or get in touch with Third Spæce.'],
  '/privacy': ['Privacy | Third Spæce', 'How Third Spæce handles event updates, contact messages and website data.'],
  '/terms': ['Terms of Use | Third Spæce', 'Terms for using the Third Spæce website and registering for events through Luma.'],
  '/confirm': ['Confirm Your Email | Third Spæce', 'Confirm your email to receive Third Spæce event announcements.'],
  '/404': ['Page Not Found | Third Spæce', 'Find your way back to Third Spæce events and community.'],
} as const;
export type Route = keyof typeof pages;

export function routeFor(path: string): Route {
  const route = path.replace(/\/$/, '') || '/';
  return Object.hasOwn(pages, route) ? route as Route : '/404';
}
