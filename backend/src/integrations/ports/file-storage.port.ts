import type { DocumentFile } from './common.js';

/**
 * Private files, such as data exports and insurance cards. They are encrypted where they are
 * stored, and nobody outside the backend can read one without a link from `createLink`.
 */
export abstract class FileStorage {
  /** Saves a file under a key, replacing any earlier one. */
  abstract save(key: string, file: DocumentFile): Promise<void>;

  /** The file itself, for the backend to pass on. Throws `NOT_FOUND` if there is none. */
  abstract read(key: string): Promise<DocumentFile>;

  /** A link that downloads the file without signing in. Keep its life short. */
  abstract createLink(key: string, expiresInSeconds: number): Promise<string>;

  /** Deletes a file. Does nothing if there is none. */
  abstract delete(key: string): Promise<void>;
}
