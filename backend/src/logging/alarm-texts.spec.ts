import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SOURCE = fileURLToPath(new URL('..', import.meta.url));
const ALARMS = new URL('../../../infra/app/modules/monitoring/main.tf', import.meta.url);

/** An alarm in the cloud waits for the exact text of a line in the log. */
describe('the texts that raise an alarm', () => {
  const alarms = [...readFileSync(ALARMS, 'utf8').matchAll(/ text += "([^"]+)"/g)].map(
    ([, text]) => text!,
  );
  const code = globSync('**/*.ts', { cwd: SOURCE })
    .filter((file) => !file.endsWith('spec.ts'))
    .map((file) => readFileSync(`${SOURCE}/${file}`, 'utf8'))
    .join('\n');

  it('are written like that in the code', () => {
    expect(alarms.length).toBeGreaterThan(9);
    expect(alarms.filter((text) => !code.includes(`'${text}'`))).toEqual([]);
  });

  it('include every line that is about security', () => {
    const lines = [...code.matchAll(/['"`](Security: .+?)['"`][,)]/g)].map(([, text]) => text!);
    expect(lines.length).toBeGreaterThan(8);
    expect(lines.filter((text) => !alarms.includes(text))).toEqual([]);
  });
});
