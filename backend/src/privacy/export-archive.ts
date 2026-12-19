import { strToU8, zipSync } from 'fflate';

/** One heading with its rows. Every row of a section has the same columns. */
export interface ExportSection {
  title: string;
  rows: Record<string, string | number | null>[];
}

export interface ExportContent {
  createdAt: string;
  sections: ExportSection[];
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/;
const TIME_FORMAT = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

/** A ZIP with the same data twice: a page to read, and a JSON file for other programs. */
export function buildArchive(content: ExportContent): Uint8Array {
  return zipSync({
    'your-data.html': strToU8(renderPage(content)),
    'your-data.json': strToU8(JSON.stringify(content, null, 2)),
  });
}

function renderPage({ createdAt, sections }: ExportContent): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Your Wellness Connect data</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; margin: 2rem auto; padding: 0 1rem; max-width: 60rem; color: #1f2328; }
dl { border-top: 1px solid #8b929c; margin: 0; padding: .75rem 0; display: grid; grid-template-columns: minmax(8rem, 14rem) 1fr; gap: .25rem 1rem; }
dt { color: #57606a; }
dd { margin: 0; overflow-wrap: anywhere; }
</style>
</head>
<body>
<h1>Your Wellness Connect data</h1>
<p>Created on ${display(createdAt)}. Times are in Indian Standard Time. This file holds health data: keep it safe.</p>
${sections.map(renderSection).join('\n')}
</body>
</html>
`;
}

function renderSection({ title, rows }: ExportSection): string {
  const items = rows.map(
    (row) =>
      `<dl>${Object.entries(row)
        .map(([name, value]) => `<dt>${escape(name)}</dt><dd>${display(value)}</dd>`)
        .join('')}</dl>`,
  );
  return `<h2>${escape(title)}</h2>\n${items.join('\n') || '<p>Nothing recorded.</p>'}`;
}

function display(value: string | number | null): string {
  if (value === null || value === '') return '–';
  const text = String(value);
  return escape(ISO_TIME.test(text) ? TIME_FORMAT.format(new Date(text)) : text);
}

/** The data was typed by people, so it may never be read as HTML. */
function escape(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}
