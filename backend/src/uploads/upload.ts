import {
  BadRequestException,
  HttpException,
  HttpStatus,
  mixin,
  PayloadTooLargeException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  type PipeTransform,
  type Type,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { apiError } from '../config/api-error.js';
import { fileTypeOf, type FileType } from './file-type.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** A file whose type was checked. Its original name is dropped: it can say something private. */
export interface Upload extends FileType {
  data: Uint8Array;
}

type ReceivedFiles = Record<string, { buffer: Buffer }[] | undefined>;

/**
 * Reads a multipart form with at most one file in each of these fields. The files stay in memory.
 * Any other body is left alone. Use it together with `requiredFiles` or `optionalFiles`.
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
    override async intercept(context: ExecutionContext, next: CallHandler) {
      try {
        return await super.intercept(context, next);
      } catch (error) {
        if (error instanceof PayloadTooLargeException) throw tooLarge();
        if (error instanceof HttpException) throw invalidRequest([]);
        throw error;
      }
    }
  }
  return mixin(UploadMixin);
}

/** Use it as `@UploadedFiles(requiredFiles('front', 'back'))`. */
export function requiredFiles<T extends string>(
  ...fields: T[]
): PipeTransform<ReceivedFiles | undefined, Record<T, Upload>> {
  return {
    transform(received) {
      const files = checked(fields, received);
      const missing = fields.filter((field) => !files[field]);
      if (missing.length > 0) throw invalidRequest(missing);
      return files as Record<T, Upload>;
    },
  };
}

export function optionalFiles<T extends string>(
  ...fields: T[]
): PipeTransform<ReceivedFiles | undefined, Partial<Record<T, Upload>>> {
  return { transform: (received) => checked(fields, received) };
}

function checked<T extends string>(
  fields: T[],
  received: ReceivedFiles | undefined,
): Partial<Record<T, Upload>> {
  const files: Partial<Record<T, Upload>> = {};
  for (const field of fields) {
    const data = received?.[field]?.[0]?.buffer;
    if (!data) continue;
    const type = fileTypeOf(data);
    if (!type) throw wrongType(field);
    files[field] = { ...type, data };
  }
  return files;
}

function tooLarge() {
  return apiError(
    HttpStatus.PAYLOAD_TOO_LARGE,
    'FILE_TOO_LARGE',
    'Choose a file of at most 10 MB.',
  );
}

function wrongType(field: string) {
  return apiError(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    'FILE_TYPE_NOT_ALLOWED',
    'Choose a JPEG, PNG or PDF file.',
    { fields: [field] },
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
