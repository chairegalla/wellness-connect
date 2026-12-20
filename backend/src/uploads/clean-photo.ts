import sharp from 'sharp';

/** Larger than any phone's camera. A small file can claim to be huge, to use up the memory. */
const MAX_PIXELS = 120_000_000;
const JPEG_QUALITY = 90;

/**
 * Saves a photo anew with nothing but the picture: no place, no phone and no hidden files. It is
 * turned the right way up first, because that was written in what is removed. Throws if the
 * picture cannot be read.
 */
export async function cleanPhoto(data: Uint8Array, contentType: string): Promise<Buffer> {
  const photo = sharp(data, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).autoOrient();
  return contentType === 'image/png'
    ? photo.png().toBuffer()
    : photo.jpeg({ quality: JPEG_QUALITY }).toBuffer();
}
