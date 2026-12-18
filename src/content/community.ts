export const photos = {
  'coffee-meetup': 'Four people laughing together over coffee by a café window',
  workshop: 'A facilitator sharing ideas with a small workshop group',
  'networking-night': 'Guests talking in small groups at an evening gathering',
  'career-chat': 'A relaxed conversation about careers',
  hackathon: 'A team working on a project together',
  'fireside-chat': 'Guests gathered for a fireside conversation',
  'cafe-friends': 'Friends catching up over coffee',
  'string-lights': 'An outdoor gathering under string lights',
  laughing: 'A guest laughing in the warm evening light',
  'evening-courtyard': 'People talking at tables in a courtyard',
  'friends-at-the-table': 'Friends sharing a table and a laugh',
  'coffee-and-laughs': 'A lively conversation in a café',
};

export type PhotoName = keyof typeof photos;

export const heroTitles = ['Students', 'Creators', 'Founders', 'Entrepreneurs', 'Professionals', 'Newcomers', 'Everyone'];

export const values = [
  ['Faith', 'moon'],
  ['Community', 'people'],
  ['Authenticity', 'heart'],
  ['Connection', 'link'],
  ['Belonging', 'house'],
  ['Personal Growth', 'seedling'],
  ['Collaboration', 'handshake'],
] as const;

export const audiences = [
  ['Students', 'book'],
  ['Graduates', 'graduation'],
  ['Professionals', 'briefcase'],
  ['Entrepreneurs', 'idea'],
  ['Founders', 'rocket'],
  ['Creators', 'camera'],
  ['Business Owners', 'store'],
  ['Community Builders', 'people'],
  ['Educators', 'teacher'],
  ['Mentors', 'comments'],
  ['Volunteers', 'helping'],
  ['Innovators', 'gears'],
  ['Newcomers', 'location'],
  ['Parents', 'family'],
  ['Lifelong Learners', 'books'],
  ['Everyone', 'globe'],
] as const;

export const mosaic = [
  'laughing', 'coffee-and-laughs', 'workshop', 'evening-courtyard', 'career-chat',
  'hackathon', 'string-lights', 'friends-at-the-table', 'networking-night', 'fireside-chat',
] as const satisfies readonly PhotoName[];

export const questions = [
  ['Can I come on my own?', 'Absolutely. Coming solo is a great way to meet someone new. Say hello to the host when you arrive and ask for an introduction.'],
  ['Who are these events for?', 'Anyone looking for good company across the DMV and PA. No particular job title or experience is needed. Check each listing for event-specific requirements.'],
  ['How do I save a spot?', 'Choose an upcoming event and follow its link to Luma. You’ll find the registration details, available tickets and any waitlist there.'],
  ['How much does it cost?', 'It depends on the event. The Luma listing tells you whether it’s free or ticketed and what’s included before you register.'],
  ['Where do we meet?', 'We gather across the DMV (Washington, DC, Maryland and Virginia) and Pennsylvania. Check the event listing for the location and directions. For access questions, contact us before the event.'],
  ['Can I host or support an event?', 'Yes. We’d love to hear about your venue, workshop idea or sponsorship. Tell us what you have in mind.'],
] as const;
