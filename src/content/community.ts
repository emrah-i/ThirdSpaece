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

export const formats = [
  ['coffee-meetup', 'Coffee meetups'],
  ['networking', 'Networking nights'],
  ['workshop', 'Workshops'],
  ['career-fair', 'Career events'],
  ['hackathon', 'Hackathons'],
  ['conversation', 'Conversations'],
] as const;

export const questions = [
  ['Can I come on my own?', 'Absolutely. Coming solo is a great way to meet someone new. Say hello to the host when you arrive and ask for an introduction.'],
  ['Who are these events for?', 'Anyone looking for good company across DC, Maryland and Virginia. No particular job title or experience is needed. Check each listing for event-specific requirements.'],
  ['How do I save a spot?', 'Choose an upcoming event and follow its link to Luma. You’ll find the registration details, available tickets and any waitlist there. Signing up for our emails doesn’t reserve a spot.'],
  ['How much does it cost?', 'It depends on the event. The Luma listing tells you whether it’s free or ticketed and what’s included before you register.'],
  ['Where do we meet?', 'We gather across Washington, DC, Maryland and Virginia. Check the event listing for the location and directions. For access questions, contact us before the event.'],
  ['Can I host or support an event?', 'Yes. We’d love to hear about your venue, workshop idea or sponsorship. Tell us what you have in mind.'],
] as const;
