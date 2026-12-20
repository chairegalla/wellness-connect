import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { requireEnv } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Stands before each value, so that another key or algorithm can be told apart later. */
const VERSION = 'v1';

/**
 * Encrypts policy numbers for the database. The ID of the policy is part of the check, so a value
 * that was changed, or copied to another policy, is refused.
 */
@Injectable()
export class PolicyNumberCipher {
  private readonly key = readKey(requireEnv('POLICY_NUMBER_KEY'));

  encrypt(policyNumber: string, policyId: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(policyId));
    const text = Buffer.concat([cipher.update(policyNumber, 'utf8'), cipher.final()]);
    const value = Buffer.concat([iv, cipher.getAuthTag(), text]).toString('base64url');
    return `${VERSION}.${value}`;
  }

  decrypt(encrypted: string, policyId: string): string {
    const [version, value = ''] = encrypted.split('.');
    if (version !== VERSION) throw new Error('Unknown encryption of a policy number');
    const bytes = Buffer.from(value, 'base64url');
    const iv = bytes.subarray(0, IV_BYTES);
    const decipher = createDecipheriv(ALGORITHM, this.key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(policyId));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const text = [decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()];
    return Buffer.concat(text).toString('utf8');
  }
}

/** The last 4 characters, or fewer of a short number, so that at least half of it stays hidden. */
export function policyNumberEnding(policyNumber: string): string {
  const length = Math.min(4, Math.floor(policyNumber.length / 2));
  return policyNumber.slice(policyNumber.length - length);
}

/** Stops the backend at startup when the key cannot be used. */
function readKey(value: string): Buffer {
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error('POLICY_NUMBER_KEY must be 32 bytes in base64.');
  return key;
}
