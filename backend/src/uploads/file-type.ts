/** The kinds of files that patients can upload, by the bytes they start with. */
const FILE_TYPES = [
  { contentType: 'image/jpeg', extension: 'jpg', start: [0xff, 0xd8, 0xff] },
  {
    contentType: 'image/png',
    extension: 'png',
    start: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  },
  { contentType: 'application/pdf', extension: 'pdf', start: [0x25, 0x50, 0x44, 0x46, 0x2d] },
];

export interface FileType {
  contentType: string;
  extension: string;
}

/** What a file really is, whatever its name or the phone says. Null when it is not allowed. */
export function fileTypeOf(data: Uint8Array): FileType | null {
  const type = FILE_TYPES.find(({ start }) => start.every((byte, index) => data[index] === byte));
  return type ? { contentType: type.contentType, extension: type.extension } : null;
}
