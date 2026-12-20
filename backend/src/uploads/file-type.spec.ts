import { describe, expect, it } from 'vitest';
import { fileTypeOf } from './file-type.js';

describe('fileTypeOf', () => {
  it.each([
    ['image/jpeg', 'jpg', [0xff, 0xd8, 0xff, 0xe0, 0]],
    ['image/png', 'png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]],
    ['application/pdf', 'pdf', [...Buffer.from('%PDF-1.7\n')]],
  ])('knows %s by its content', (contentType, extension, bytes) => {
    expect(fileTypeOf(Uint8Array.from(bytes))).toEqual({ contentType, extension });
  });

  it.each([
    ['an empty file', ''],
    ['a cut-off start', '%PDF'],
    ['a web page', '<html><script>alert(1)</script>'],
    ['a PDF that begins with something else', '<script>%PDF-1.7'],
  ])('refuses %s', (_name, text) => {
    expect(fileTypeOf(Buffer.from(text))).toBeNull();
  });
});
