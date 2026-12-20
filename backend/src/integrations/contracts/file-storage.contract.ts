import { beforeEach, describe, expect, it } from 'vitest';
import type { DocumentFile } from '../ports/common.js';
import type { FileStorage } from '../ports/file-storage.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface FileStorageContractSetup {
  adapter: FileStorage;
  /** Follows a link. Returns null if it does not lead to a file. */
  download: (link: string) => Promise<Uint8Array | null>;
}

export function describeFileStorageContract(
  label: string,
  setup: Setup<FileStorageContractSetup>,
): void {
  describe(`FileStorage contract: ${label}`, () => {
    const KEY = 'contract-test/file.txt';
    const file = (text: string): DocumentFile => ({
      fileName: 'file.txt',
      contentType: 'text/plain',
      data: new TextEncoder().encode(text),
    });
    let ctx: FileStorageContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    it('gives a link to the latest version of a file', async () => {
      await ctx.adapter.save(KEY, file('first'));
      await ctx.adapter.save(KEY, file('second'));

      const data = await ctx.download(await ctx.adapter.createLink(KEY, 60));

      expect(new TextDecoder().decode(data!)).toBe('second');
    });

    it('gives back a file as it was saved, until it is deleted', async () => {
      await ctx.adapter.save(KEY, file('text'));

      await expect(ctx.adapter.read(KEY)).resolves.toEqual(file('text'));

      await ctx.adapter.delete(KEY);
      await expectPortError(ctx.adapter.read(KEY), 'NOT_FOUND');
    });

    it('stops a link from working once the file is deleted', async () => {
      await ctx.adapter.save(KEY, file('text'));
      const link = await ctx.adapter.createLink(KEY, 60);
      await ctx.adapter.delete(KEY);

      await expect(ctx.download(link)).resolves.toBeNull();
    });

    it('accepts deleting a file that does not exist', async () => {
      await expect(ctx.adapter.delete('contract-test/none')).resolves.toBeUndefined();
    });
  });
}
