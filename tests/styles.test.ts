import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const sources = (readdirSync('src', { recursive: true }) as string[]).map(file => 'src/' + file.replaceAll('\\', '/'));
const read = (file: string) => readFileSync(file, 'utf8');
const sheets = sources.filter(file => file.endsWith('.css'));

/** Colors that may differ from the shared red and green, and why. */
const exceptions: Record<string, string> = {
  '#df0000': 'text of the form error tooltip, which the shared red would leave too faint on pink',
  '#ffebf1': 'fill of the form error tooltip',
  '#4ae3a7': 'Publish on a gray button, which needs a lighter green',
};
const tokens = { '--danger': '#ff4d4f', '--danger-hover': '#ff5b5d', '--success': '#10b981' };

function hue(hex: string) {
  const full = hex.length < 6 ? hex.slice(1).split('').map(c => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255);
  const top = Math.max(r, g, b);
  const range = top - Math.min(r, g, b);
  const light = top - range / 2;
  if (range / (1 - Math.abs(2 * light - 1) || 1) < .35 || light < .15) return;
  return (60 * (top === r ? (g - b) / range : top === g ? 2 + (b - r) / range : 4 + (r - g) / range) + 360) % 360;
}
const name = (hex: string) => {
  const angle = hue(hex);
  return angle === undefined ? undefined : angle < 15 || angle > 335 ? 'red' : angle > 95 && angle < 175 ? 'green' : undefined;
};

it('takes every red and green from the shared tokens', () => {
  const found: string[] = [];
  for (const file of sheets) read(file).split('\n').forEach((line, index) => {
    // Network previews copy another app, so they keep its colors.
    if (/^\s*(\.sp-|\.social-stage|> \.sp-)/.test(line)) return;
    for (const [hex] of line.replace(/%23/g, '#').matchAll(/#[0-9a-f]{3,8}\b/gi)) {
      const color = hex.toLowerCase();
      if (!name(color) || color in exceptions) continue;
      const shared = Object.entries(tokens).find(([, value]) => value === color)?.[0];
      // An image inside CSS can't read a token, so it may only repeat the token's value.
      if (shared && (line.includes(shared + ':') || line.includes('data:image/svg+xml'))) continue;
      found.push(`${file}:${index + 1} ${name(color)} ${hex}`);
    }
  });
  expect(found).toEqual([]);
});

it('defines each shared color once, where every page can use it', () => {
  for (const [token, value] of Object.entries(tokens)) {
    const defined = sheets.flatMap(file => [...read(file).matchAll(new RegExp(token + ':\\s*([^;]+);', 'g'))].map(match => [file, match[1].trim()]));
    expect(defined, token).toEqual([['src/styles.css', value]]);
  }
});

it('uses no custom property that nothing defines', () => {
  const code = sources.filter(file => /\.(css|tsx?)$/.test(file)).map(read).join('\n');
  const defined = new Set([...code.matchAll(/(--[\w-]+)['"]?\s*:/g)].map(match => match[1]));
  for (const [, property] of code.matchAll(/setProperty\(['"](--[\w-]+)/g)) defined.add(property);
  // A second value inside var() is a deliberate default.
  const used = new Set([...code.matchAll(/var\((--[\w-]+)\)/g)].map(match => match[1]));
  expect([...used].filter(property => !defined.has(property) && !property.startsWith('--tw-'))).toEqual([]);
});

it('never opens the browser’s own pop-ups', () => {
  const calls = sources.filter(file => /\.tsx?$/.test(file)).flatMap(file => [...read(file).matchAll(/(?<![\w.])(?:window\.)?(?:confirm|alert|prompt)\(/g)].map(() => file));
  // Shows the address when a browser blocks copying, so there is still a way to copy it.
  expect(calls).toEqual(['src/components/EventLink.tsx']);
});
