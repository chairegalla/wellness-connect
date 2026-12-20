import { Module } from '@nestjs/common';
import { UploadSafetyService } from './upload-safety.service.js';

/** Every module with a route that takes files needs this for its `UploadInterceptor`. */
@Module({ providers: [UploadSafetyService], exports: [UploadSafetyService] })
export class UploadsModule {}
