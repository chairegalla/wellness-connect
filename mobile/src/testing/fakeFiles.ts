/** Stands in for the phone's files: `jest.mock('expo-file-system', ...)`. Maps paths to text. */
export const files = new Map<string, string>();

const join = (parts: (string | { uri: string })[]) =>
  parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');

export const Paths = { cache: { uri: 'file:///cache' } };

export class Directory {
  uri: string;
  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(parts);
  }
  get exists() {
    return [...files.keys()].some((path) => path.startsWith(`${this.uri}/`));
  }
  create() {}
  delete() {
    for (const path of files.keys()) if (path.startsWith(`${this.uri}/`)) files.delete(path);
  }
}

export class File {
  uri: string;
  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(parts);
  }
  get contentUri() {
    return this.uri.replace('file:', 'content:');
  }
  get size() {
    return files.get(this.uri)?.length ?? 0;
  }
  create() {
    files.set(this.uri, '');
  }
  delete() {
    files.delete(this.uri);
  }
  async bytes() {
    return new TextEncoder().encode(files.get(this.uri));
  }
  async write(bytes: Uint8Array) {
    files.set(this.uri, new TextDecoder().decode(bytes));
  }
}
