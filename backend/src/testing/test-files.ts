import sharp from 'sharp';

const image = () =>
  sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 200, g: 30, b: 30 } } });

export const JPEG = await image().jpeg().toBuffer();
export const PNG = await image().png().toBuffer();
export const PDF = Buffer.from('%PDF-1.7\nnew');

/** As a phone takes it: lying on its side, with the place and the phone in it. */
export const PHOTO_WITH_PLACE = await image()
  .withExif({
    IFD0: { Make: 'TestPhone', Model: 'TestPhone 9' },
    IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '17/1 26/1 0/1', GPSLongitudeRef: 'E' },
  })
  .withMetadata({ orientation: 6 })
  .jpeg()
  .toBuffer();

/**
 * The harmless text that every virus scanner reports. In two parts, or the scanner of a developer's
 * computer would remove this file.
 */
export const EICAR = [
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR',
  '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
].join('');
export const INFECTED_PDF = Buffer.from(`%PDF-1.7\n${EICAR}`);
