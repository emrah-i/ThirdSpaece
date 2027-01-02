import assert from 'node:assert/strict';
const url = new URL(process.env.THIRD_SPAECE_TEST_URL || 'http://127.0.0.1:8787');
assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
const get = path => fetch(new URL(path, url));
assert.deepEqual(await (await get('/api/health')).json(), { ok: true });
for (const path of ['/', '/about', '/events', '/contact', '/terms', '/privacy', '/confirm', '/qr-code', '/check-in', '/missing']) {
  const res = await get(path);
  assert.equal(res.status, path === '/missing' ? 404 : 200, path);
  assert.match(res.headers.get('x-robots-tag') || '', /noindex/);
  const html = await res.text();
  assert.match(html, /<h1/);
  assert.match(html, /Third Spæce/);
}
const redirect = await fetch(new URL('/partners?ref=legacy', url), { redirect: 'manual' });
assert.equal(redirect.status, 308);
assert.equal(redirect.headers.get('location'), '/contact?ref=legacy');
const post = await fetch(new URL('/api/subscribe', url), {
  method: 'POST', headers: { Origin: url.origin, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'preview@example.com' }),
});
assert.equal(post.status, 202);
assert.equal((await post.json()).preview, true);
console.log('Local Worker routes, prerendered pages, 404 and preview signup passed.');
