export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{60,700}$/.test(value);
}

export const topics = {
  event: 'Event or Registration Question',
  accessibility: 'Accessibility or Accommodations',
  suggestion: 'Suggest an Event',
  venue: 'Offer a Venue',
  partnership: 'Partnership Inquiry',
  host: 'Host an Event',
  collaboration: 'Collaborate on a Project',
  sponsorship: 'Sponsor a Gathering',
  press: 'Press or Media',
  general: 'General Inquiry',
};
export type Topic = keyof typeof topics;
export const proposals: Partial<Record<Topic, string>> = {
  partnership: 'partnership proposal',
  sponsorship: 'sponsorship inquiry',
  venue: 'venue offer',
  host: 'offer to host an event',
  collaboration: 'collaboration idea',
};
export type Inquiry = { email: string; name: string; organization: string; topic: Topic; message: string };

export function emailAddress(value: unknown) {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ? email : '';
}

export function readInquiry(data: Record<string, unknown>): Inquiry | null {
  const email = emailAddress(data.email);
  const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  const name = text(data.name);
  const organization = text(data.organization);
  const message = text(data.message);
  const topic = text(data.topic);
  if (!email || !name || name.length > 100 || organization.length > 150 || !message || message.length > 3000 ||
      /[\r\n]/.test(name + organization) || !Object.hasOwn(topics, topic)) return null;
  return { name, email, organization, message, topic: topic as Topic };
}
