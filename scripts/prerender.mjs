import { readFile, writeFile } from 'node:fs/promises';
import site from '../src/content/site.json' with { type: 'json' };

const preview = process.argv.includes('--preview');
const root = preview ? 'dist/preview' : 'dist';
const { pages, renderPage } = await import(`../${root}/server/entry-server.js`);
const out = `${root}/client`;
const template = await readFile(`${out}/index.html`, 'utf8');
const token = !preview && process.env.THIRD_SPAECE_ANALYTICS_TOKEN?.trim();
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const urls = [];

for (const [path, [title, description]] of Object.entries(pages)) {
  const { html, hydration } = renderPage(path);
  const canonical = new URL(path, site.url).href;
  const noindex = preview || path === '/404' || path === '/confirm' || path === '/event-detail';
  const org = {
    '@context': 'https://schema.org', '@type': 'Organization', name: site.name,
    url: site.url, email: site.email, logo: site.url + '/apple-touch-icon.png',
    areaServed: ['Washington, DC', 'Maryland', 'Virginia'],
    sameAs: site.socials.map(social => social.url),
  };
  const head = [
    `<meta name="description" content="${escape(description)}">`,
    `<link rel="canonical" href="${canonical}">`,
    `<link rel="preload" href="/fonts/Amenti-${path === '/' ? 'Bold' : 'Medium'}.ttf" as="font" type="font/ttf" crossorigin>`,
    noindex && '<meta name="robots" content="noindex, nofollow">',
    path === '/event-detail' && '<script type="application/json" id="event-page-data"></script>',
    '<meta property="og:type" content="website">',
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:url" content="${canonical}">`,
    `<meta property="og:image" content="${site.url}/images/share.jpg">`,
    '<meta name="twitter:card" content="summary_large_image">',
    path === '/' && `<script type="application/ld+json">${JSON.stringify(org).replaceAll('<', '\\u003c')}</script>`,
    token && !noindex && `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon="${escape(JSON.stringify({ token }))}"></script>`,
  ].filter(Boolean).join('\n');
  const page = template.replace(/<title>.*?<\/title>/, () => `<title>${escape(title)}</title>`)
    .replace('<!--page-head-->', () => head)
    .replace('<!--hydration-script-->', () => hydration)
    .replace('<!--app-html-->', () => html);
  await writeFile(`${out}${path === '/' ? '/index' : path}.html`, page);
  if (!noindex) urls.push(canonical);
}
await writeFile(`${out}/robots.txt`, preview ? 'User-agent: *\nDisallow: /\n' :
  `User-agent: *\nDisallow: /api/\nSitemap: ${site.url}/sitemap.xml\n`);
await writeFile(`${out}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url => `<url><loc>${url}</loc></url>`).join('')}</urlset>\n`);

if (preview) {
  // Frame the local community photos as portraits for fictional preview speakers.
  const speaker = (name, bio, photo, focus, zoom) => ({
    name, bio, portrait: '/images/' + photo + '-560.webp', focus, zoom,
  });
  const maya = speaker('Maya Ellis', 'Neighborhood organizer who hosts coffee walks and welcome tables for new arrivals.', 'coffee-meetup', '22% 23%', 3);
  const sam = speaker('Sam Noor', 'Software engineer and mentor who helps first-time builders turn sketches into working demos.', 'coffee-meetup', '76% 24%', 3.4);
  const nina = speaker('Nina Brooks', 'Product designer who runs hands-on critiques for students and independent creatives.', 'workshop', '30% 23%', 4);
  const theo = speaker('Theo Lane', 'Founder of a community studio bringing small teams together through collaborative games.', 'friends-at-the-table', '67% 30%', 2.8);
  const imani = speaker('Imani Reed', 'Career coach helping people navigate interviews and changes of direction.', 'career-chat', '78% 30%', 3);
  const claire = speaker('Claire West', 'Photographer and writer documenting everyday life around the DMV.', 'laughing', '49% 25%', 2.2);
  const instagram = 'https://www.instagram.com/';
  function people(host, venue, vendor, speakers) {
    return {
      hosts: [{ name: 'Third Spæce', socialUrl: instagram }, { name: host, socialUrl: 'https://www.linkedin.com/' }],
      vendors: [{ name: venue, socialUrl: instagram }, { name: vendor, socialUrl: 'https://www.tiktok.com/' }],
      speakers,
    };
  }
  const events = [
    {
      title: 'Coffee meetup', location: 'Elm Café, Washington, DC', hour: 10, photo: 'cafe-friends',
      ...people('Porchlight Club', 'Elm Café', 'Daybreak Coffee', [maya, claire]),
      summary: 'Start the day with coffee and a table of neighbors you haven’t met yet.',
      agenda: [[0, 'Coffee and arrivals'], [15, 'Table introductions', 'Share a place you love in the neighborhood.'], [45, 'Build a local guide']],
      description: 'Bring one recommendation for a favorite local spot. We’ll trade stories over coffee and put together a map of bookshops, parks and cafés worth visiting. The idea is to leave with a new place to try and someone to try it with.',
    },
    {
      title: 'Networking night', location: 'Northline Commons, Arlington, VA', hour: 18, photo: 'networking-night',
      ...people('Next Step DMV', 'Northline Commons', 'Cider & Co', [imani, theo]),
      summary: 'An evening for meeting people across industries in small groups.',
      agenda: [[0, 'Welcome'], [20, 'Career roundtables'], [60, 'Introductions and follow-ups']],
      description: 'Bring a question about your next career move. We’ll rotate through small groups, compare experiences and make introductions. Each table will finish by pairing people who can help each other take a concrete next step.',
    },
    {
      title: 'Design hackathon', location: 'Canal Studio, Bethesda, MD', hour: 14, photo: 'hackathon',
      ...people('Build Guild', 'Canal Studio', 'Byte Bites', [nina, sam]),
      summary: 'Team up to make it easier for new neighbors to find their first local event.',
      agenda: [[0, 'Form teams'], [30, 'Prototype sprint'], [150, 'Demos and feedback']],
      description: 'We’ll start with stories from people who recently moved to the area. Teams will sketch a solution, build a simple prototype and test it with another group. Designers, developers and first-time participants can all contribute.',
    },
    {
      title: 'Fireside chat', location: 'Lantern House, Silver Spring, MD', hour: 17, photo: 'fireside-chat',
      ...people('Ink Circle', 'Lantern House', 'Paper Finch', [claire, nina]),
      registrationClosed: true,
      summary: 'Two local creatives share the unfinished work behind their favorite projects.',
      agenda: [[0, 'Doors open'], [15, 'Conversation with the speakers'], [55, 'Audience questions']],
      description: 'Our guests will bring early drafts and talk through the decisions that shaped their work. We’ll explore how to ask for useful feedback and make time for personal projects. Bring a question or a draft of your own.',
    },
  ];
  const past = [
    {
      title: 'Neighborhood Coffee Meetup', location: 'Juniper Reading Room, Washington, DC', hour: 10,
      summary: 'A morning meetup over coffee for neighbors to swap local recommendations and meet someone new.',
      photo: 'cafe-friends', ...people('Porchlight Club', 'Juniper Reading Room', 'Daybreak Coffee', [maya, sam]),
      agenda: [[0, 'Coffee and arrivals'], [15, 'Neighborhood introductions'], [45, 'Local favorites swap']],
      recap: 'Neighbors pulled chairs up around one table and traded recommendations for bookshops, bakeries, and places to meet up. The group left with a shared neighborhood list and plans to keep the conversation going.',
    },
    {
      title: 'Portfolio Feedback Workshop', location: 'Canal Studio, Bethesda, MD', hour: 13,
      summary: 'Attendees brought a work in progress and traded practical feedback in small groups.',
      photo: 'workshop', ...people('Open Sketch', 'Canal Studio', 'Paper Finch', [nina, theo]),
      agenda: [[0, 'Project introductions'], [20, 'Small-group reviews'], [65, 'Revision plans']],
      recap: 'Designers, writers, and students took turns explaining a project they were still working on. Each person picked one change to make and shared how they would test it before the next review.',
    },
    {
      title: 'Career Conversations', location: 'Northline Commons, Arlington, VA', hour: 18,
      summary: 'A casual evening for comparing notes on career changes, interviews, and working in the DMV.',
      photo: 'career-chat', ...people('Next Step DMV', 'Northline Commons', 'Cider & Co', [imani, sam]),
      agenda: [[0, 'Welcome and introductions'], [20, 'Career-change roundtables'], [60, 'Resource exchange']],
      recap: 'The conversation covered first interviews, career pivots, and ways to ask for an introduction. Attendees compared local resources and shared next steps with someone at their table.',
    },
    {
      title: 'Community Game Night', location: 'Lantern House, Silver Spring, MD', hour: 19,
      summary: 'People brought their favorite board games and moved between tables throughout the evening.',
      photo: 'friends-at-the-table', ...people('Table Twelve', 'Lantern House', 'Juniper Snacks', [theo, maya]),
      agenda: [[0, 'Pick a table'], [15, 'Quick games and rules'], [50, 'Table switch and second round']],
      recap: 'The evening began with short games so people could arrive at their own pace. Later, the group swapped tables for a second round and made a list of games to bring next time.',
    },
    {
      title: 'Design Hackathon', location: 'Stack Workshop, Alexandria, VA', hour: 11,
      summary: 'Small teams spent an afternoon prototyping ways to help people find local gatherings.',
      photo: 'hackathon', ...people('Build Guild', 'Stack Workshop', 'Byte Bites', [sam, nina]),
      agenda: [[0, 'Challenge and team formation'], [30, 'Prototype sprint'], [150, 'Team demos']],
      recap: 'Teams explored how someone new to the area might find an event that feels right for them. They ended the session by demonstrating prototypes and comparing what they had learned from one another.',
    },
    {
      title: 'Fireside Chat on Creative Work', location: 'Rowhouse Studio, Washington, DC', hour: 17,
      summary: 'Local creatives talked about how they make time for side projects and share unfinished work.',
      photo: 'fireside-chat', ...people('Ink Circle', 'Rowhouse Studio', 'Paper Finch', [claire, nina]),
      agenda: [[0, 'Welcome and introductions'], [15, 'Moderated conversation'], [55, 'Audience questions']],
      recap: 'The conversation moved from finding time for creative work to deciding when to share it. Attendees then asked about getting feedback and keeping a small project moving alongside a day job.',
    },
    {
      title: 'Founders Networking Night', location: 'Maple Hall, Rockville, MD', hour: 18,
      summary: 'A gathering for people starting something to exchange ideas, questions, and introductions.',
      photo: 'networking-night', ...people('First Draft', 'Maple Hall', 'Daybreak Coffee', [imani, theo]),
      agenda: [[0, 'Founder introductions'], [25, 'Small-group conversations'], [65, 'Requests and offers']],
      recap: 'People shared what they were building and one problem they wanted help with. The last round paired those requests with offers of feedback, practical advice, or an introduction.',
    },
    {
      title: 'Outdoor Community Social', location: 'Garden Court, Falls Church, VA', hour: 16,
      summary: 'An informal afternoon of conversation and lawn games with neighbors from around the DMV.',
      photo: 'evening-courtyard', ...people('Parkside Club', 'Garden Court', 'Juniper Snacks', [maya, claire]),
      agenda: [[0, 'Open arrival in the courtyard'], [25, 'Lawn games'], [65, 'Conversation at the picnic tables']],
      recap: 'Neighbors spent the afternoon between the lawn and the picnic tables. The hosts closed by gathering ideas for future outdoor meetups and places the group could visit together.',
    },
  ];
  const previewListing = ({ hour, ...event }, weeks, dayOffset = 0) => {
    const start = new Date();
    start.setDate(start.getDate() + weeks * 7 + dayOffset);
    start.setHours(hour, 0, 0, 0);
    const id = 'sample-' + (weeks > 0 ? 'upcoming-' : 'past-') + Math.abs(weeks);
    const end = new Date(start.getTime() + (event.agenda.at(-1)[0] + 30) * 60000);
    return { url: '', end: end.toISOString(), ...event, id, timeZone: 'America/New_York', start: start.toISOString(), allDay: false };
  };
  const upcoming = events.map((event, i) => previewListing({ ...event, url: 'https://luma.com/' }, i + 1));
  const pastEvents = past.map((event, i) => previewListing(event, -(i + 1), i % 4));
  await writeFile(out + '/preview-events.json', JSON.stringify({ events: upcoming, pastEvents }));
}
