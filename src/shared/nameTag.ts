import { z } from 'zod';

const side = z.number().min(15).max(300);
export const fontSizes = { min: 4, max: 72 };
const points = z.number().min(fontSizes.min).max(fontSizes.max);

/** Sides are in millimeters and font sizes in points, both as printed. */
export const nameTagSchema = z.strictObject({
  short: side, long: side, orientation: z.enum(['landscape', 'portrait']),
  nameSize: points, roleSize: points, jobTitleSize: points, companySize: points,
}).refine(tag => tag.short <= tag.long, 'The short side can’t be longer than the long side.');
export type NameTagSettings = z.infer<typeof nameTagSchema>;

/** Used until the Owner saves other defaults. Keep in step with the name_tag_defaults migration. */
export const nameTagDefaults: NameTagSettings = {
  short: 60, long: 86, orientation: 'landscape', nameSize: 22, roleSize: 9.5, jobTitleSize: 9.5, companySize: 9.5,
};

/** Longer names start smaller so they fit, to the nearest half point. */
export function fittedNameSize(size: number, name: string) {
  const { length } = name.trim();
  const scale = length < 23 ? 1 : length < 48 ? .72 : .5;
  return Math.max(fontSizes.min, Math.round(size * scale * 2) / 2);
}
