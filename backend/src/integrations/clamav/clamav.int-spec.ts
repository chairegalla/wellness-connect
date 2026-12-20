import { createServer, type AddressInfo, type Server } from 'node:net';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EICAR } from '../../testing/test-files.js';
import { expectPortError } from '../contracts/helpers.js';
import { describeMalwareScannerContract } from '../contracts/malware-scanner.contract.js';
import { ClamAvMalwareScannerAdapter } from './clamav-malware-scanner.adapter.js';

// Knows this one threat only. The real list is over 100 MB, and takes over 1 GB of memory.
const SIGNATURES = `Eicar-Test:0:*:${Buffer.from(EICAR).toString('hex')}\n`;

describe('ClamAV', () => {
  let container: StartedTestContainer;
  let server: Server | undefined;

  beforeAll(async () => {
    container = await new GenericContainer('clamav/clamav:stable_base')
      .withCopyContentToContainer([{ content: SIGNATURES, target: '/var/lib/clamav/test.ndb' }])
      .withCommand(['clamd', '--foreground'])
      .withExposedPorts(3310)
      .withWaitStrategy(Wait.forListeningPorts())
      .start();
  }, 180_000);

  afterAll(() => container?.stop());
  afterEach(() => {
    server?.close();
    vi.unstubAllEnvs();
  });

  function adapterFor(host: string, port: number) {
    vi.stubEnv('CLAMAV_HOST', host);
    vi.stubEnv('CLAMAV_PORT', String(port));
    return new ClamAvMalwareScannerAdapter();
  }

  /** A daemon that only gives this answer. */
  async function answering(answer: string) {
    server = createServer((socket) => {
      socket.on('error', () => undefined);
      socket.end(answer);
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return adapterFor('127.0.0.1', (server.address() as AddressInfo).port);
  }

  describeMalwareScannerContract('ClamAV', () => ({
    adapter: adapterFor(container.getHost(), container.getMappedPort(3310)),
  }));

  it.each(['INSTREAM size limit exceeded. ERROR\0', 'stream: OK or not\0', ''])(
    'never takes "%s" for a clean file',
    async (answer) => {
      await expectPortError((await answering(answer)).scan(Buffer.from('x')), 'UNAVAILABLE');
    },
  );

  it('says so when it cannot be reached', async () => {
    await answering('');
    const { port } = server!.address() as AddressInfo;
    await new Promise((resolve) => server!.close(resolve));

    await expectPortError(adapterFor('127.0.0.1', port).scan(Buffer.from('x')), 'UNAVAILABLE');
    expect(server!.listening).toBe(false);
  });
});
