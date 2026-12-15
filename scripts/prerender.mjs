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
  const events = [
    ['Coffee meetup', 'Washington, DC', 10],
    ['Networking night', 'Arlington, VA', 18],
    ['Design hackathon', 'Bethesda, MD', 14],
    ['Fireside chat', 'Silver Spring, MD', 17],
  ];
  const past = [
    {
      title: 'Neighborhood Coffee Meetup', location: 'Juniper Reading Room, Washington, DC', hour: 10,
      description: 'A morning meetup over coffee for neighbors to swap local recommendations and meet someone new.',
      sampleDetails: {
        photo: 'cafe-friends', host: 'Third Spæce Coffee Hosts', partner: 'Juniper Reading Room',
        agenda: [[0, 'Coffee and arrivals'], [15, 'Neighborhood introductions'], [45, 'Local favorites swap']],
        recap: 'Neighbors pulled chairs up around one table and traded recommendations for bookshops, bakeries, and places to meet up. The group left with a shared neighborhood list and plans to keep the conversation going.',
      },
    },
    {
      title: 'Portfolio Feedback Workshop', location: 'Canal Studio, Bethesda, MD', hour: 13,
      description: 'Attendees brought a work in progress and traded practical feedback in small groups.',
      sampleDetails: {
        photo: 'workshop', host: 'Third Spæce Design Mentors', partner: 'Canal Studio',
        agenda: [[0, 'Project introductions'], [20, 'Small-group reviews'], [65, 'Revision plans']],
        recap: 'Designers, writers, and students took turns explaining a project they were still working on. Each person picked one change to make and shared how they would test it before the next review.',
      },
    },
    {
      title: 'Career Conversations', location: 'Northline Commons, Arlington, VA', hour: 18,
      description: 'A casual evening for comparing notes on career changes, interviews, and working in the DMV.',
      sampleDetails: {
        photo: 'career-chat', host: 'Third Spæce Career Hosts', partner: 'Northline Commons',
        agenda: [[0, 'Welcome and introductions'], [20, 'Career-change roundtables'], [60, 'Resource exchange']],
        recap: 'The conversation covered first interviews, career pivots, and ways to ask for an introduction. Attendees compared local resources and shared next steps with someone at their table.',
      },
    },
    {
      title: 'Community Game Night', location: 'Lantern House, Silver Spring, MD', hour: 19,
      description: 'People brought their favorite board games and moved between tables throughout the evening.',
      sampleDetails: {
        photo: 'friends-at-the-table', host: 'Third Spæce Game Table Hosts', partner: 'Lantern House',
        agenda: [[0, 'Pick a table'], [15, 'Quick games and rules'], [50, 'Table switch and second round']],
        recap: 'The evening began with short games so people could arrive at their own pace. Later, the group swapped tables for a second round and made a list of games to bring next time.',
      },
    },
    {
      title: 'Design Hackathon', location: 'Stack Workshop, Alexandria, VA', hour: 11,
      description: 'Small teams spent an afternoon prototyping ways to help people find local gatherings.',
      sampleDetails: {
        photo: 'hackathon', host: 'Third Spæce Hackathon Facilitators', partner: 'Stack Workshop',
        agenda: [[0, 'Challenge and team formation'], [30, 'Prototype sprint'], [150, 'Team demos']],
        recap: 'Teams explored how someone new to the area might find an event that feels right for them. They ended the session by demonstrating prototypes and comparing what they had learned from one another.',
      },
    },
    {
      title: 'Fireside Chat on Creative Work', location: 'Rowhouse Studio, Washington, DC', hour: 17,
      description: 'Local creatives talked about how they make time for side projects and share unfinished work.',
      sampleDetails: {
        photo: 'fireside-chat', host: 'Third Spæce Creative Conversation Hosts', partner: 'Rowhouse Studio',
        agenda: [[0, 'Welcome and introductions'], [15, 'Moderated conversation'], [55, 'Audience questions']],
        recap: 'The conversation moved from finding time for creative work to deciding when to share it. Attendees then asked about getting feedback and keeping a small project moving alongside a day job.',
      },
    },
    {
      title: 'Founders Networking Night', location: 'Maple Hall, Rockville, MD', hour: 18,
      description: 'A gathering for people starting something to exchange ideas, questions, and introductions.',
      sampleDetails: {
        photo: 'networking-night', host: 'Third Spæce Founder Meetup Hosts', partner: 'Maple Hall',
        agenda: [[0, 'Founder introductions'], [25, 'Small-group conversations'], [65, 'Requests and offers']],
        recap: 'People shared what they were building and one problem they wanted help with. The last round paired those requests with offers of feedback, practical advice, or an introduction.',
      },
    },
    {
      title: 'Outdoor Community Social', location: 'Garden Court, Falls Church, VA', hour: 16,
      description: 'An informal afternoon of conversation and lawn games with neighbors from around the DMV.',
      sampleDetails: {
        photo: 'evening-courtyard', host: 'Third Spæce Community Hosts', partner: 'Garden Court',
        agenda: [[0, 'Open arrival in the courtyard'], [25, 'Lawn games'], [65, 'Conversation at the picnic tables']],
        recap: 'Neighbors spent the afternoon between the lawn and the picnic tables. The hosts closed by gathering ideas for future outdoor meetups and places the group could visit together.',
      },
    },
  ];
  const previewListing = ({ hour, ...event }, weeks, dayOffset = 0) => {
    const start = new Date();
    start.setDate(start.getDate() + weeks * 7 + dayOffset);
    start.setHours(hour, 0, 0, 0);
    const id = 'sample-' + (weeks > 0 ? 'upcoming-' : 'past-') + Math.abs(weeks);
    return { ...event, id, url: '', timeZone: 'America/New_York', start: start.toISOString(), allDay: false };
  };
  const upcoming = events.map(([title, location, hour], i) => previewListing({ title, location, hour }, i + 1));
  const pastEvents = past.map((event, i) => previewListing(event, -(i + 1), i % 4));
  await writeFile(out + '/preview-events.json', JSON.stringify({ events: upcoming, pastEvents }));
}
