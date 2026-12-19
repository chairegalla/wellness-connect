import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildArchive } from './export-archive.js';

const CONTENT = {
  createdAt: '2026-12-18T20:00:00.000Z',
  sections: [
    {
      title: '<b>Asha</b>: details',
      rows: [{ Name: '<script>alert("x")</script>', Email: null, Due: '2026-12-18T20:00:00.000Z' }],
    },
    { title: 'Payments', rows: [] },
  ],
};

describe('buildArchive', () => {
  const files = unzipSync(buildArchive(CONTENT));
  const page = strFromU8(files['your-data.html']!);

  it('holds the same data as JSON', () => {
    expect(JSON.parse(strFromU8(files['your-data.json']!))).toEqual(CONTENT);
  });

  it('never lets typed text become part of the page', () => {
    expect(page).not.toMatch(/<script|<b>/);
    expect(page).toContain('&#60;script&#62;alert(&#34;x&#34;)&#60;/script&#62;');
  });

  it('shows hospital time, and says when something is empty', () => {
    // 20:00 UTC is 1:30 the next day in India.
    expect(page).toMatch(/19 Dec 2026, 1:30/);
    expect(page).toContain('<dt>Email</dt><dd>–</dd>');
    expect(page).toContain('Nothing recorded.');
  });
});
