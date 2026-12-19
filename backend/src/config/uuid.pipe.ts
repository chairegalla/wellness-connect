import type { PipeTransform } from '@nestjs/common';
import { z } from 'zod';

const NO_ID = '00000000-0000-0000-0000-000000000000';

/** An ID that is not a UUID cannot exist, so it is looked up as one that does not exist either. */
export const uuidPipe: PipeTransform<string, string> = {
  transform: (id) => z.uuid().safeParse(id).data ?? NO_ID,
};
