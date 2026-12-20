import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { JSDOM } from 'jsdom';
import { vi } from 'vitest';

const SCRIPT = new URL('../video/doctor-page/page.js', import.meta.url);

/** The page of the doctor in a simulated browser, which talks to the running API. */
export async function openDoctorPage(app: INestApplication, hash: string) {
  const server = app.getHttpServer();
  if (!server.listening) await app.listen(0);
  const origin = `http://localhost:${(server.address() as AddressInfo).port}`;
  const answer = await fetch(`${origin}/doctor-visit`);
  const { window } = new JSDOM(await answer.text(), {
    url: `${origin}/doctor-visit${hash}`,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { document } = window;
  const requests: string[] = [];
  const callTab = {
    opener: {},
    location: { replace: vi.fn<(url: string) => void>() },
    close: vi.fn<() => void>(),
  };
  Object.assign(window, {
    AbortSignal,
    fetch: (path: string, init: RequestInit) => {
      requests.push(`${init.method} ${path}`);
      return fetch(new URL(path, origin), init);
    },
    open: vi.fn(() => callTab),
  });
  window.eval(readFileSync(SCRIPT, 'utf8'));

  const get = (id: string) => document.getElementById(id) as HTMLInputElement;
  const isShown = (id: string) => !get(id).closest('[hidden]');
  return {
    window,
    callTab,
    requests,
    headers: answer.headers,
    get,
    isShown,
    /** What the doctor can read in a part of the page. */
    text: (id: string) => (isShown(id) ? get(id).textContent!.replace(/\s+/g, ' ').trim() : ''),
    press: (button: string | HTMLElement) =>
      (typeof button === 'string' ? get(button) : button).click(),
    fill: (field: HTMLInputElement, value: string) => {
      field.value = value;
      field.dispatchEvent(new window.Event('change', { bubbles: true }));
    },
    submit: () => document.querySelector<HTMLButtonElement>('#form button[type=submit]')!.click(),
    until: (check: () => void) => vi.waitFor(check, { timeout: 5_000, interval: 20 }),
    close: () => window.close(),
  };
}
