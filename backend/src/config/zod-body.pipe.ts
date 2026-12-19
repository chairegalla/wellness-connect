import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodError, ZodType } from 'zod';

/** Checks a request body against a schema. Use it as `@Body(new ZodBodyPipe(schema))`. */
export class ZodBodyPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new BadRequestException({
      code: 'INVALID_REQUEST',
      message: 'Some fields are missing or not valid.',
      // Names the fields only: the values may be personal data.
      fields: [...new Set(result.error.issues.flatMap(fieldNames))],
    });
  }
}

/** An unexpected field is reported on the object that holds it, so its own name is added here. */
function fieldNames(issue: ZodError['issues'][number]): string[] {
  if (issue.code !== 'unrecognized_keys') return [issue.path.join('.')];
  return issue.keys.map((key) => [...issue.path, key].join('.'));
}
