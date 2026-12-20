import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  mixin,
  PayloadTooLargeException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  type PipeTransform,
  type Type,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { defer, from, switchMap } from 'rxjs';
import { apiError } from '../config/api-error.js';
import { viewerOf } from '../records/record-access.service.js';
import { UploadSafetyService, type Upload } from './upload-safety.service.js';

export type { Upload } from './upload-safety.service.js';
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

type ReceivedFiles = Record<string, { buffer: Buffer }[] | undefined>;
type CheckedFiles = Partial<Record<string, Upload>>;

/**
 * Reads a multipart form with at most one file in each of these fields, and checks the files. They
 * stay in memory until then, so a harmful one is never stored where others are. Any other body is
 * left alone. Use it together with `requiredFiles` or `optionalFiles`, and `UploadsModule`.
 */
export function UploadInterceptor(...fields: string[]): Type<NestInterceptor> {
  const limits = {
    fileSize: MAX_FILE_BYTES,
    files: fields.length,
    fields: 20,
    fieldSize: 10_000,
  };
  const Base = FileFieldsInterceptor(
    fields.map((name) => ({ name, maxCount: 1 })),
    { limits },
  );
  class UploadMixin extends Base {
    @Inject(UploadSafetyService) private readonly safety!: UploadSafetyService;

    override async intercept(context: ExecutionContext, next: CallHandler) {
      const checkFirst: CallHandler = {
        handle: () => defer(() => from(this.check(context))).pipe(switchMap(() => next.handle())),
      };
      try {
        return await super.intercept(context, checkFirst);
      } catch (error) {
        if (error instanceof PayloadTooLargeException) throw tooLarge();
        if (error instanceof HttpException) throw invalidRequest([]);
        throw error;
      }
    }

    /** Replaces the files of the request with the checked ones. */
    private async check(context: ExecutionContext): Promise<void> {
      const request = context.switchToHttp().getRequest<{ files?: ReceivedFiles | CheckedFiles }>();
      const received = (request.files ?? {}) as ReceivedFiles;
      const files: CheckedFiles = {};
      request.files = files;
      for (const field of fields) {
        const data = received[field]?.[0]?.buffer;
        if (data) files[field] = await this.safety.check(field, data, viewerOf(context));
      }
    }
  }
  return mixin(UploadMixin);
}

/** Use it as `@UploadedFiles(requiredFiles('front', 'back'))`. */
export function requiredFiles<T extends string>(
  ...fields: T[]
): PipeTransform<CheckedFiles | undefined, Record<T, Upload>> {
  return {
    transform(files) {
      const missing = fields.filter((field) => !files?.[field]);
      if (missing.length > 0) throw invalidRequest(missing);
      return files as Record<T, Upload>;
    },
  };
}

export function optionalFiles<T extends string>(
  ..._fields: T[]
): PipeTransform<CheckedFiles | undefined, Partial<Record<T, Upload>>> {
  return { transform: (files) => (files ?? {}) as Partial<Record<T, Upload>> };
}

function tooLarge() {
  return apiError(
    HttpStatus.PAYLOAD_TOO_LARGE,
    'FILE_TOO_LARGE',
    'Choose a file of at most 10 MB.',
  );
}

/** The same answer as for a body that is not valid. */
function invalidRequest(fields: string[]) {
  return new BadRequestException({
    code: 'INVALID_REQUEST',
    message: 'Some fields are missing or not valid.',
    fields,
  });
}
