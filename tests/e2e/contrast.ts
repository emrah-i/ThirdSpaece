import type { Locator } from '@playwright/test';

/** The WCAG contrast ratio between two computed colors, from 1 (identical) to 21. */
export async function contrast(a: Locator, first: string, b: Locator, second: string) {
  const read = (target: Locator, property: string) =>
    target.evaluate((el, name) => getComputedStyle(el).getPropertyValue(name).match(/[\d.]+/g)!.slice(0, 3).map(Number), property);
  const light = (rgb: number[]) => rgb.map(value => value / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
  const [x, y] = [light(await read(a, first)), light(await read(b, second))].sort((m, n) => n - m);
  return (x + .05) / (y + .05);
}
