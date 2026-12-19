import { Controller, Get, Header, NotFoundException, Param, StreamableFile } from '@nestjs/common';
import { Public } from '../../auth/public.decorator.js';
import { MockFileStorageAdapter } from './mock-file-storage.adapter.js';

/** Stands in for the storage service's own download links. Only there when the mock is used. */
@Controller('mock-files')
export class MockFilesController {
  constructor(private readonly storage: MockFileStorageAdapter) {}

  @Public()
  @Get(':token')
  @Header('Cache-Control', 'no-store')
  download(@Param('token') token: string): StreamableFile {
    const file = this.storage.open(token);
    if (!file) throw new NotFoundException();
    return new StreamableFile(file.data, {
      type: file.contentType,
      disposition: `attachment; filename="${file.fileName}"`,
    });
  }
}
