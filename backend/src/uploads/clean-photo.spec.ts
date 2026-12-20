import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { JPEG, PHOTO_WITH_PLACE, PNG } from '../testing/test-files.js';
import { cleanPhoto } from './clean-photo.js';

describe('cleaning a photo', () => {
  it('removes the place and the phone, and turns it the right way up', async () => {
    const before = await sharp(PHOTO_WITH_PLACE).metadata();
    expect(before.exif!.includes('TestPhone')).toBe(true);
    expect(before).toMatchObject({ width: 40, height: 20, orientation: 6 });

    const cleaned = await cleanPhoto(PHOTO_WITH_PLACE, 'image/jpeg');

    const after = await sharp(cleaned).metadata();
    expect(after).toMatchObject({ format: 'jpeg', width: 20, height: 40 });
    expect(after.exif).toBeUndefined();
    expect(after.orientation).toBeUndefined();
    expect(cleaned.includes('TestPhone')).toBe(false);
  });

  it('leaves out what was hidden behind the picture', async () => {
    const cleaned = await cleanPhoto(Buffer.concat([JPEG, Buffer.from('<script>')]), 'image/jpeg');

    expect(cleaned.includes('<script>')).toBe(false);
  });

  it('keeps a PNG a PNG', async () => {
    const { format } = await sharp(await cleanPhoto(PNG, 'image/png')).metadata();

    expect(format).toBe('png');
  });

  it('refuses a file that only starts like a photo', async () => {
    await expect(cleanPhoto(JPEG.subarray(0, 20), 'image/jpeg')).rejects.toThrow();
  });
});
