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
  const noindex = preview || path === '/404' || path === '/confirm' || path === '/qr-code' || path === '/check-in' || path === '/event-detail';
  const org = {
    '@context': 'https://schema.org', '@type': 'Organization', name: site.name,
    url: site.url, email: site.email, logo: site.url + '/apple-touch-icon.png',
    areaServed: ['Washington, DC', 'Maryland', 'Virginia'],
    sameAs: Object.values(site.socials).map(social => social.url),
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
const admin = template.replace(/<title>.*?<\/title>/, '<title>Admin | Third Spæce</title>')
  .replace('<!--page-head-->', '<meta name="robots" content="noindex, nofollow">');
await writeFile(out + '/admin.html', admin);
await writeFile(`${out}/robots.txt`, preview ? 'User-agent: *\nDisallow: /\n' :
  `User-agent: *\nDisallow: /api/\nSitemap: ${site.url}/sitemap.xml\n`);
await writeFile(`${out}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url => `<url><loc>${url}</loc></url>`).join('')}</urlset>\n`);
