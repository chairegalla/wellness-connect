import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { jwtVerify, SignJWT, type JWTVerifyGetKey } from 'jose';
import { listFromEnv, requireEnv } from '../config/env.js';
import type { SignedIn } from './session.service.js';

const ISSUER = 'wellness-connect';
const ALGORITHM = 'HS256';
const MIN_SECRET_LENGTH = 32;

/** What a token is for. One kind never passes for the other. */
export type TokenKind = 'wellness-app' | 'wellness-step-up';

/** Made from the secret, so that nobody has to choose and match names. It does not give it away. */
export const keyIdOf = (secret: string) =>
  createHash('sha256').update(`key-id|${secret}`).digest('base64url').slice(0, 12);

/**
 * Signs and checks short-lived tokens. New ones are signed with `JWT_SECRET`. Those signed with one
 * of `JWT_OTHER_SECRETS` are accepted too, so that the key can be changed without signing anyone
 * out. See "Changing the key for tokens" in `docs/security.md`.
 */
@Injectable()
export class TokenService {
  private readonly keys = new Map<string, Uint8Array>();
  private readonly currentKeyId: string;

  constructor() {
    const current = requireEnv('JWT_SECRET');
    for (const secret of [current, ...listFromEnv('JWT_OTHER_SECRETS', [])]) {
      if (secret.length < MIN_SECRET_LENGTH) {
        throw new Error(`Each JWT secret must have at least ${MIN_SECRET_LENGTH} characters.`);
      }
      this.keys.set(keyIdOf(secret), new TextEncoder().encode(secret));
    }
    this.currentKeyId = keyIdOf(current);
  }

  sign(kind: TokenKind, { accountId, sessionId }: SignedIn, seconds: number): Promise<string> {
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: ALGORITHM, kid: this.currentKeyId })
      .setSubject(accountId)
      .setIssuer(ISSUER)
      .setAudience(kind)
      .setIssuedAt()
      .setExpirationTime(`${seconds}s`)
      .sign(this.keys.get(this.currentKeyId)!);
  }

  /** Whom the token is for, or null for every reason why it does not work. */
  async verify(kind: TokenKind, token: string): Promise<SignedIn | null> {
    try {
      const { payload } = await jwtVerify(token, this.findKey, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
        audience: kind,
      });
      return { accountId: String(payload.sub), sessionId: String(payload.sid) };
    } catch {
      return null;
    }
  }

  private readonly findKey: JWTVerifyGetKey = ({ kid }) => {
    const key = this.keys.get(kid ?? '');
    if (!key) throw new Error('Unknown key');
    return key;
  };
}
