import { S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { requireEnv } from '../../config/env.js';
import { PortError } from '../ports/common.js';

/** The keys come from the role of the server, or from the usual AWS settings. */
export function createS3Client(): S3Client {
  const endpoint = process.env.S3_ENDPOINT?.trim();
  return new S3Client({
    region: requireEnv('AWS_REGION'),
    // Only for a stand-in, such as the one in the tests.
    ...(endpoint && { endpoint, forcePathStyle: true }),
  });
}

/** Runs a request to S3 and turns its errors into ours. */
export async function callS3<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    const status = error instanceof S3ServiceException && error.$metadata.httpStatusCode;
    if (status === 404) throw new PortError('NOT_FOUND', 'File not found', { cause: error });
    throw new PortError('UNAVAILABLE', 'S3 did not do what was asked', { cause: error });
  }
}
