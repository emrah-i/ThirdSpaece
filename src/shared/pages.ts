export const pages = {
  '/': ['Third Spæce | Community events in the DMV and PA', 'Find coffee meetups, workshops and networking events across the DMV and PA. Meet new people at a Third Spæce gathering.'],
  '/events': ['Events | Third Spæce', 'Explore coffee meetups, networking nights, workshops and more across the DMV and PA. See upcoming dates and browse past events.'],
  '/event-detail': ['Event Details | Third Spæce', 'Find details for a Third Spæce gathering in the DMV and PA.'],
  '/about': ['About Third Spæce | Community in the DMV and PA', 'Third Spæce is a welcoming third place in the DMV and PA. See why we host coffee meetups, career nights and workshops, and how our values shape them.'],
  '/contact': ['Contact | Third Spæce', 'Ask about an event, share an idea or get in touch with Third Spæce.'],
  '/privacy': ['Privacy | Third Spæce', 'How Third Spæce handles event updates, contact messages and website data.'],
  '/terms': ['Terms of Use | Third Spæce', 'Terms for using the Third Spæce website and registering for events through Luma.'],
  '/confirm': ['Confirm Your Email | Third Spæce', 'Confirm your email to receive Third Spæce event announcements.'],
  '/qr-code': ['QR Code | Third Spæce', 'Scanned a Third Spæce QR code? You’re in the right place.'],
  '/check-in': ['Event Check-In | Third Spæce', 'Check in to a Third Spæce event and get your name tag.'],
  '/404': ['Page Not Found | Third Spæce', 'Find your way back to Third Spæce events and community.'],
} as const;
export type Route = keyof typeof pages;

export function routeFor(path: string): Route {
  const route = path.replace(/\/$/, '') || '/';
  return Object.hasOwn(pages, route) ? route as Route : '/404';
}
