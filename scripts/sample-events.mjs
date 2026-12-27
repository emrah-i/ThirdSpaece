export function sampleEvents() {
  process.env.TZ = 'America/New_York';
  const speaker = (name, bio, photo, focus, zoom) => ({
    name, bio, portrait: '/images/' + photo + '-560.webp', focus, zoom,
  });
  const maya = speaker('Maya Ellis', 'Neighborhood organizer who hosts coffee walks and welcome tables for new arrivals.', 'coffee-meetup', '22% 23%', 3);
  maya.socialLinks = [
    { platform: 'instagram', url: 'https://www.instagram.com/' },
    { platform: 'linkedin', url: 'https://www.linkedin.com/' },
  ];
  const sam = speaker('Sam Noor', 'Software engineer and mentor who helps first-time builders turn sketches into working demos.', 'coffee-meetup', '76% 24%', 3.4);
  const nina = speaker('Nina Brooks', 'Product designer who runs hands-on critiques for students and independent creatives.', 'workshop', '30% 23%', 4);
  const theo = speaker('Theo Lane', 'Founder of a community studio bringing small teams together through collaborative games.', 'friends-at-the-table', '67% 30%', 2.8);
  const imani = speaker('Imani Reed', 'Career coach helping people navigate interviews and changes of direction.', 'career-chat', '78% 30%', 3);
  const claire = speaker('Claire West', 'Photographer and writer documenting everyday life around the DMV.', 'laughing', '49% 25%', 2.2);
  const instagram = 'https://www.instagram.com/';
  const community = [
    { platform: 'instagram', url: instagram },
    { platform: 'tiktok', url: 'https://www.tiktok.com/' },
    { platform: 'website', url: 'https://luma.com/' },
  ];
  const hostBios = {
    'Third Spæce': 'Community group in the DMV and PA that brings people together through coffee meetups, career nights, workshops and hackathons.',
    'Build Guild': 'Community of designers and developers in the DMV area that runs hackathons and team design sprints.',
    'First Draft': 'Founder community in the DMV area where people starting something new trade ideas, feedback and introductions.',
    'Ink Circle': 'Creative community in the DMV area that hosts talks with writers, photographers and designers.',
    'Next Step DMV': 'Career community in the DMV area that hosts networking nights, roundtables and mentoring conversations.',
    'Open Sketch': 'Design community in the DMV area that runs portfolio reviews and hands-on creative workshops.',
    'Parkside Club': 'Outdoor social club in the DMV area that organizes lawn games, picnics and park meetups.',
    'Porchlight Club': 'Neighborhood club in the DMV area that hosts coffee mornings and welcomes new arrivals.',
    'Table Twelve': 'Tabletop gaming group in the DMV area that hosts game nights and teaches new players.',
  };
  const vendorBios = {
    'Byte Bites': 'Snack vendor in the DMV area serving finger food and drinks at hackathons and workshops.',
    'Canal Studio': 'Creative studio in Bethesda, MD that provides workspace and equipment for workshops and hackathons.',
    'Cider & Co': 'Drinks vendor in the DMV area serving hot and cold sweet cider at evening events.',
    'Daybreak Coffee': 'Coffee vendor in the DMV area serving espresso, pour-overs and cold brew at events.',
    'Elm Café': 'Neighborhood café in Washington, DC serving coffee, tea and light breakfast.',
    'Garden Court': 'Courtyard space in Falls Church, VA that provides outdoor seating and lawn games for gatherings.',
    'Juniper Reading Room': 'Reading room in Washington, DC that provides a quiet space for coffee mornings and small groups.',
    'Juniper Snacks': 'Snack vendor in the DMV area serving small bites, sweets and cold drinks at community events.',
    'Lantern House': 'Gathering space in Silver Spring, MD that provides rooms for talks and game nights.',
    'Maple Hall': 'Event hall in Rockville, MD that provides space and seating for networking nights.',
    'Northline Commons': 'Shared workspace in Arlington, VA that provides rooms for career events and networking.',
    'Paper Finch': 'Stationery vendor in the DMV area offering notebooks, prints and paper goods.',
    'Rowhouse Studio': 'Creative studio in Washington, DC that provides space for talks and small exhibitions.',
    'Stack Workshop': 'Maker space in Alexandria, VA that provides worktables and tools for team projects.',
  };
  function people(host, venue, vendor, speakers) {
    return {
      hosts: [{ name: 'Third Spæce', bio: hostBios['Third Spæce'], socialUrl: instagram, socialLinks: community }, { name: host, bio: hostBios[host], socialUrl: 'https://www.linkedin.com/' }],
      vendors: [{ name: venue, bio: vendorBios[venue], socialUrl: instagram }, { name: vendor, bio: vendorBios[vendor], socialUrl: 'https://www.tiktok.com/' }],
      speakers,
    };
  }
  const events = [
    {
      title: 'Coffee meetup', location: 'Elm Café, Washington, DC', hour: 10, photo: 'cafe-friends',
      ...people('Porchlight Club', 'Elm Café', 'Daybreak Coffee', [maya, claire]),
      summary: 'Start the day with coffee and a table of neighbors you haven’t met yet.',
      agenda: [[0, 'Coffee and arrivals'], [15, 'Table introductions', 'Share a place you love in the neighborhood.'], [45, 'Build a local guide']],
      description: `Where would you take a friend who had one free morning in DC? Maybe you’d start at the bakery that sells out by ten, or walk the long way to a bookstore so you could pass a favorite mural. Bring that route to Elm Café for a morning with Third Spæce and Porchlight Club.

Once everyone has had a chance to get coffee, Maya Ellis will introduce you to a few people at your table. We’ll start with the places we keep going back to and the stories behind them. If you’ve just moved here, bring a question instead. Someone at the table may know exactly where to find a quiet patio or a good pickup game.

For the last half hour, photographer Claire West will help us turn those recommendations into a neighborhood guide. We’ll mark each stop on a shared map and add the details a visitor might miss, like which entrance leads to the garden. Everyone will get a copy to use on their next free morning.`,
    },
    {
      title: 'Networking night', location: 'Northline Commons, Arlington, VA', hour: 18, photo: 'networking-night',
      ...people('Next Step DMV', 'Northline Commons', 'Cider & Co', [imani, theo]),
      summary: 'An evening for meeting people across industries in small groups.',
      agenda: [[0, 'Welcome'], [20, 'Career roundtables'], [60, 'Introductions and follow-ups']],
      description: `It’s easy to find a job description. It’s harder to find someone who’ll tell you what they actually did at work last Tuesday. At Northline Commons in Arlington, Third Spæce and Next Step DMV are bringing people from different fields together to have that conversation.

Career coach Imani Reed will open the evening with a short exercise. Think of a decision you’re weighing, then turn it into a question someone at your table could answer from experience. You might be wondering how to get your first project management assignment or whether to take a job on a team that’s still hiring its first few people.

During the roundtables, Theo Lane will help connect guests who have tackled similar decisions in different industries. We’ll save the final half hour for introductions and follow-ups. If someone offers to review a portfolio or put you in touch with a colleague, you’ll have time to exchange details and agree on a next step before heading home.`,
    },
    {
      title: 'Design hackathon', location: 'Canal Studio, Bethesda, MD', hour: 14, photo: 'hackathon',
      ...people('Build Guild', 'Canal Studio', 'Byte Bites', [nina, sam]),
      summary: 'Team up to make it easier for new neighbors to find their first local event.',
      agenda: [[0, 'Form teams'], [30, 'Prototype sprint'], [150, 'Demos and feedback']],
      description: `Imagine you’ve found a neighborhood event that sounds promising. You’re going alone, the venue has three entrances, and the invitation says very little about what happens when you arrive. What would make you comfortable enough to go?

Join Third Spæce and Build Guild at Canal Studio in Bethesda for a three-hour design challenge. We’ll spend the first half hour forming teams and listening to stories from people who recently moved to the area. Each team will choose one moment between discovering an event and walking through the door.

During the two-hour sprint, product designer Nina Brooks will help teams sketch a first version. Software engineer Sam Noor will work with anyone who wants to build a clickable demo. A paper sketch works just as well, especially if you want to try several ideas with another team before settling on one.

We’ll finish with short demonstrations. Show us what a first-time visitor tried, where they hesitated, and the change you’d make with another hour. Come on your own or with a teammate. No coding experience is required.`,
    },
    {
      title: 'Fireside chat', location: 'Lantern House, Silver Spring, MD', hour: 17, photo: 'fireside-chat',
      ...people('Ink Circle', 'Lantern House', 'Paper Finch', [claire, nina]),
      registrationClosed: true,
      summary: 'Two local creatives share the unfinished work behind their favorite projects.',
      agenda: [[0, 'Doors open'], [15, 'Conversation with the speakers'], [55, 'Audience questions']],
      description: `What makes a photographer leave a favorite image out of a series? How does a designer decide when to give up on a layout that took days to build? At Lantern House in Silver Spring, Claire West and Nina Brooks will bring early versions of their work to a conversation hosted by Third Spæce and Ink Circle.

Claire will walk us through a photo essay, from the first contact sheet to the sequence she chose to share. Nina will put two versions of a design side by side and explain how a short conversation with a user changed her mind about the project.

The discussion will also cover the parts of creative work that rarely make it into a portfolio, including how to return to a stalled project after a busy week and who gets to see a rough draft.

We’ll open the floor for questions in the final half hour. If you’re working on something of your own, think of one decision you’re still turning over. You’re welcome to ask about it without showing the work.`,
    },
  ];
  const past = [
    {
      title: 'Neighborhood Coffee Meetup', location: 'Juniper Reading Room, Washington, DC', hour: 10,
      summary: 'A morning meetup over coffee for neighbors to swap local recommendations and meet someone new.',
      photo: 'cafe-friends', ...people('Porchlight Club', 'Juniper Reading Room', 'Daybreak Coffee', [maya, sam]),
      agenda: [[0, 'Coffee and arrivals'], [15, 'Neighborhood introductions'], [45, 'Local favorites swap']],
      description: `The first recommendation at Juniper Reading Room came with a condition. If you wanted a seat by the window at a certain neighborhood bakery, you had to get there before the weekend running group finished its route. By the time the coffee made its way around the table, three people had added their own advice about that block.

Maya Ellis from the morning’s hosting team asked everyone to introduce themselves through a place they knew well. One neighbor described the library branch where she’d spent her first summer in DC. A recent arrival was looking for somewhere to read after work without having to order dinner.

Sam Noor kept a running list as the group compared notes. During the final exchange, guests sorted the suggestions by the kind of day they had in mind, from a rainy afternoon with children to an hour between appointments downtown.

The list went home with everyone. A few guests took the shortest suggestion straight away and walked together to a secondhand bookshop nearby.`,
    },
    {
      title: 'Portfolio Feedback Workshop', location: 'Canal Studio, Bethesda, MD', hour: 13,
      summary: 'Attendees brought a work in progress and traded practical feedback in small groups.',
      photo: 'workshop', ...people('Open Sketch', 'Canal Studio', 'Paper Finch', [nina, theo]),
      agenda: [[0, 'Project introductions'], [20, 'Small-group reviews'], [65, 'Revision plans']],
      description: `At Canal Studio in Bethesda, one of the first portfolios on the table opened with a polished photograph of a finished product. After a minute of looking through the project, the reviewers could describe the product in detail. Nobody could tell which part of it the designer had worked on.

That gap gave Nina Brooks a starting point for the afternoon’s workshop with Open Sketch. In small groups, designers, writers and students handed over a piece of work and listened while a partner described what they understood from the opening page. The person who made it waited until the end of the first pass to explain their choices.

Theo Lane helped each group turn those observations into a revision they could try that afternoon. One writer moved a reporting sample ahead of a long biography. The designer paired the opening photograph with an annotated sketch and a sentence about the decision behind it.

For the last round, participants exchanged seats and tested their revised openings with someone who hadn’t seen the first version.`,
    },
    {
      title: 'Career Conversations', location: 'Northline Commons, Arlington, VA', hour: 18,
      summary: 'A casual evening for comparing notes on career changes, interviews, and working in the DMV.',
      photo: 'career-chat', ...people('Next Step DMV', 'Northline Commons', 'Cider & Co', [imani, sam]),
      agenda: [[0, 'Welcome and introductions'], [20, 'Career-change roundtables'], [60, 'Resource exchange']],
      description: `A question about changing careers brought two tables together at Northline Commons in Arlington. How do you explain years of experience when the job you want has a title you’ve never held? Guests at Third Spæce and Next Step DMV’s evening session worked through that question using examples from their own jobs.

Imani Reed invited one participant to talk through a difficult week coordinating shifts at a busy store. As the story unfolded, the group picked out moments when the participant had negotiated coverage, trained a colleague and made a decision with incomplete information. Those details became the outline of an interview answer for an operations role.

Across the room, Sam Noor worked with guests considering a move into software. They compared the kinds of project notes that helped a hiring team understand how someone had approached a technical problem.

The evening ended with a resource exchange. Guests shared local practice groups and upcoming workshops, and several paired up to rehearse an interview answer before their next application.`,
    },
    {
      title: 'Community Game Night', location: 'Lantern House, Silver Spring, MD', hour: 19,
      summary: 'People brought their favorite board games and moved between tables throughout the evening.',
      photo: 'friends-at-the-table', ...people('Table Twelve', 'Lantern House', 'Juniper Snacks', [theo, maya]),
      agenda: [[0, 'Pick a table'], [15, 'Quick games and rules'], [50, 'Table switch and second round']],
      description: `The busiest seat at Lantern House was the spare chair beside the card table. Throughout the evening, someone would pull it up to watch a hand, ask a question about the rules and find themselves dealing the next round.

Third Spæce and Table Twelve opened the gathering in Silver Spring with a choice of quick card games, a cooperative guessing game and a longer strategy game. Theo Lane taught the first round with everyone’s cards face up. Seeing a few turns played out made it easier for newcomers to join a table where several people already knew the game.

When it was time to switch, Maya Ellis asked one person at each table to stay behind and teach the next group. A guest who had spent the opening round watching took over the guessing game and introduced a timer to keep the clues moving.

Before packing up, players wrote down how long each game had actually taken. Those notes gave the hosts a useful starting point for choosing games for the next gathering.`,
    },
    {
      title: 'Design Hackathon', location: 'Stack Workshop, Alexandria, VA', hour: 11,
      summary: 'Small teams spent an afternoon prototyping ways to help people find local gatherings.',
      photo: 'hackathon', ...people('Build Guild', 'Stack Workshop', 'Byte Bites', [sam, nina]),
      agenda: [[0, 'Challenge and team formation'], [30, 'Prototype sprint'], [150, 'Team demos']],
      description: `A team at Stack Workshop in Alexandria spent most of its first half hour drawing a map of nearby events. By the afternoon demos, the map had disappeared. In its place was a short list of gatherings someone could reach by bus and still get home from before the last departure.

The change came during a design sprint hosted by Third Spæce and Build Guild. Sam Noor asked teams to choose a specific person to design for and describe the decision that person needed to make. One group focused on a student without a car. Another worked on helping a parent find an activity that would fit between school pickup and dinner.

Nina Brooks had teams trade prototypes halfway through the sprint. The designers watched quietly as their guests tried to choose an event and explain why it fit their plans.

At the closing demonstrations, each team showed an early sketch alongside its final version. The transit team saved its biggest discovery for last. The return trip was the first thing its testers wanted to check.`,
    },
    {
      title: 'Fireside Chat on Creative Work', location: 'Rowhouse Studio, Washington, DC', hour: 17,
      summary: 'Local creatives talked about how they make time for side projects and share unfinished work.',
      photo: 'fireside-chat', ...people('Ink Circle', 'Rowhouse Studio', 'Paper Finch', [claire, nina]),
      agenda: [[0, 'Welcome and introductions'], [15, 'Moderated conversation'], [55, 'Audience questions']],
      description: `Claire West spread a set of photographs across a table at Rowhouse Studio and asked the audience to choose an opening image. Some picked a wide shot that established the neighborhood. Others went straight to a close-up of two hands folding a paper bag at a shop counter.

The exercise opened an evening with Ink Circle about how creative projects take shape alongside paid work. Claire explained how she had built the series on short walks in DC, often returning to the same corner between assignments. Nina Brooks described a different routine. At the end of each design session, she left herself a note naming the first thing to try when she came back.

During audience questions, a writer asked how early to show a draft to friends. The speakers suggested giving a reader one question they could answer after a single pass.

Claire returned to the photographs before the evening ended. This time she asked which image made people curious about the next one. Several hands moved to a different print.`,
    },
    {
      title: 'Founders Networking Night', location: 'Maple Hall, Rockville, MD', hour: 18,
      summary: 'A gathering for people starting something to exchange ideas, questions, and introductions.',
      photo: 'networking-night', ...people('First Draft', 'Maple Hall', 'Daybreak Coffee', [imani, theo]),
      agenda: [[0, 'Founder introductions'], [25, 'Small-group conversations'], [65, 'Requests and offers']],
      description: `By the end of introductions at Maple Hall in Rockville, a founder testing a meal delivery service had a very specific request. She wanted to talk to someone who had managed a lunch order for an entire office. Two people at her table had done it that week.

That exchange set the pace for the evening with First Draft. Imani Reed asked founders to describe the last conversation they’d had with a potential customer and the question they still needed to answer. Guests working on everything from tutoring services to scheduling software compared how they had found their first customers.

Theo Lane brought the groups back together for a final round of requests and offers. One founder needed a fresh pair of eyes on a sign-up form. Another offered to walk through the spreadsheet he used to estimate the cost of a small pilot.

Before leaving, each pair agreed on what to send and when to follow up. The meal delivery founder left with two interviews on her calendar.`,
    },
    {
      title: 'Outdoor Community Social', location: 'Garden Court, Falls Church, VA', hour: 16,
      summary: 'An informal afternoon of conversation and lawn games with neighbors from around the DMV.',
      photo: 'evening-courtyard', ...people('Parkside Club', 'Garden Court', 'Juniper Snacks', [maya, claire]),
      agenda: [[0, 'Open arrival in the courtyard'], [25, 'Lawn games'], [65, 'Conversation at the picnic tables']],
      description: `The first game of cornhole at Garden Court took nearly half an hour. Every few turns, someone stopped to welcome a new arrival, explain the scoring or pull another chair into the shade. By the second game, the people keeping score had started a conversation about their favorite walking trails around Falls Church.

Maya Ellis and the Parkside Club team set up the courtyard so guests could move easily between the lawn and the picnic tables. Some neighbors came with friends, while others joined a game on their own. A few stayed at the tables all afternoon, trading ideas for weekend outings close to home.

For the last part of the gathering, Claire West invited each table to suggest a place they’d like to explore together. A short photo walk drew particular interest once someone proposed pairing experienced photographers with neighbors who knew the history of the streets along the route.

The hosts collected the suggested stops and marked a few shaded places where the group could pause along the way.`,
    },
  ];
  const sampleListing = ({ hour, ...event }, weeks, dayOffset = 0) => {
    const start = new Date();
    start.setDate(start.getDate() + weeks * 7 + dayOffset);
    start.setHours(hour, 0, 0, 0);
    const id = 'sample-' + (weeks > 0 ? 'upcoming-' : 'past-') + Math.abs(weeks);
    const end = new Date(start.getTime() + (event.agenda.at(-1)[0] + 30) * 60000);
    return { seed_key: id, registrationClosed: false, url: '', end: end.toISOString(), ...event, id,
      description: 'SAMPLE — ' + event.description, timeZone: 'America/New_York', start: start.toISOString(), allDay: false };
  };
  const upcoming = events.map((event, i) => sampleListing({ ...event, url: 'https://luma.com/' }, i + 1));
  const pastEvents = past.map((event, i) => sampleListing(event, -(i + 1), i % 4));
  return [...upcoming, ...pastEvents];
}

/** Archived events and templates, which only appear in the admin portal. */
export function sampleAdminRecords() {
  const past = sampleEvents().filter(event => event.id.startsWith('sample-past-'));
  const archive = (n, source, daysAgo, was_published, changes) => {
    const start = new Date(past[source].start);
    start.setDate(start.getDate() - daysAgo);
    const length = Date.parse(past[source].end) - Date.parse(past[source].start);
    const id = 'sample-archived-' + n;
    return { ...past[source], ...changes, id, seed_key: id, was_published,
      start: start.toISOString(), end: new Date(start.getTime() + length).toISOString() };
  };
  const template = (name, templateSummary, source, reminders, address) => {
    const { title, summary, description, photo, agenda } = past[source];
    const clock = (value) => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' });
    // Templates keep times without dates.
    const days = [{ date: '', start: clock(past[source].start), end: clock(past[source].end) }];
    return { name, summary: templateSummary, event: {
      title, summary, description, whatToExpect: '', photo, crop: null, timeZone: 'America/New_York', allDay: false, agenda, reminders,
      locationHidden: false, area: false, label: '', address, venue_id: null,
      hosts: [], vendors: [], collaborators: [], collaboratorRoles: {}, speakers: [],
      start: null, end: null, days, url: '', registrationClosed: false, published: false, recap: '', gallery: [],
    } };
  };
  return {
    archived: [
      archive(1, 7, 90, true, { title: 'Neighborhood Lawn Games', summary: 'Neighbors met for lawn games and a picnic in the shade.' }),
      archive(2, 0, 120, true, { title: 'Rooftop Coffee Morning', summary: 'A quiet morning for trading neighborhood recommendations.' }),
      archive(3, 1, 60, false, { title: 'Poster Design Night', summary: 'A workshop that was planned but never announced.' }),
    ],
    templates: [
      template('Monthly Coffee Meetup', 'Casual morning meetups at a café or reading room.', 0, [1440, 60], { name: 'Juniper Reading Room', city: 'Washington', state: 'DC' }),
      template('Portfolio Workshop', 'Small-group feedback sessions for works in progress.', 1, [1440], { name: 'Canal Studio', city: 'Bethesda', state: 'MD' }),
      template('Community Game Night', 'Relaxed evenings with several game tables.', 3, [1440, 60], { name: 'Lantern House', city: 'Silver Spring', state: 'MD' }),
    ],
  };
}
