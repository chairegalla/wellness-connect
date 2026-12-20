import { decodeProtectedHeader } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TokenService } from './token.service.js';

const OLD = 'the-old-secret-that-is-long-enough-000';
const NEW = 'the-new-secret-that-is-long-enough-111';
const USER = { accountId: 'account', sessionId: 'session' };

/** A server that signs with the first secret, and accepts the others too. */
function server(secret: string, ...others: string[]) {
  vi.stubEnv('JWT_SECRET', secret);
  vi.stubEnv('JWT_OTHER_SECRETS', others.join(','));
  return new TokenService();
}

describe('the key for tokens', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('can be changed without signing anyone out, while old and new servers run side by side', async () => {
    // Each step is a deployment, during which servers of both steps answer requests.
    const steps = [server(OLD), server(OLD, NEW), server(NEW, OLD), server(NEW)];

    for (const [index, before] of steps.slice(0, -1).entries()) {
      const after = steps[index + 1]!;
      for (const [signer, checker] of [
        [before, before],
        [before, after],
        [after, before],
        [after, after],
      ] as const) {
        // After the last step the old key is gone: by then its tokens have expired.
        if (index === 2 && signer === before && checker === after) continue;
        const token = await signer.sign('wellness-app', USER, 60);
        await expect(checker.verify('wellness-app', token)).resolves.toEqual(USER);
      }
    }
  });

  it('no longer works once it is taken out', async () => {
    const token = await server(OLD).sign('wellness-app', USER, 60);

    await expect(server(NEW).verify('wellness-app', token)).resolves.toBeNull();
  });

  it('is named in the token without giving it away', async () => {
    const header = decodeProtectedHeader(await server(OLD).sign('wellness-app', USER, 60));

    expect(header.kid).toMatch(/^[\w-]{12}$/);
    expect(OLD).not.toContain(header.kid!);
  });

  it('keeps the two kinds of tokens apart', async () => {
    const tokens = server(OLD);
    const token = await tokens.sign('wellness-step-up', USER, 60);

    await expect(tokens.verify('wellness-app', token)).resolves.toBeNull();
    await expect(tokens.verify('wellness-step-up', token)).resolves.toEqual(USER);
  });

  it('must be long enough, also when it only checks', () => {
    expect(() => server('short')).toThrow('at least 32');
    expect(() => server(NEW, 'short')).toThrow('at least 32');
  });
});
