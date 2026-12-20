import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('links messages only to screens that the app opens', () => {
  const source = join(import.meta.dirname, '..');
  const links = globSync('**/*.ts', { cwd: source })
    .filter((file) => !file.endsWith('spec.ts') && !file.startsWith('generated'))
    .map((file) => readFileSync(join(source, file), 'utf8'))
    .filter((code) => code.includes('deepLink:'))
    .flatMap((code) => [...code.matchAll(/[`'](\/[a-z-]+)(?:\?id=[^`]*)?[`']/g)])
    .map(([, path]) => path!);
  const app = join(source, '../../mobile/src/features/notifications/screenOf.ts');
  const screens = [...readFileSync(app, 'utf8').matchAll(/'(\/[a-z-]+)'/g)].map(
    ([, path]) => path!,
  );

  expect(links.length).toBeGreaterThan(10);
  expect(links.filter((path) => !screens.includes(path))).toEqual([]);
});
