import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';

const PAGE: [number, number] = [595, 842]; // A4
const MARGIN = 50;
const WIDTH = PAGE[0] - 2 * MARGIN;
const CELL_GAP = 6;
const SIZE = 10;
const LINE = 1.5;

/** A column of a row: its share of the page's width, and the side its text is on. */
export interface Column {
  share: number;
  align?: 'right';
}

/** Writes simple documents from top to bottom, with new pages as needed. */
export class PdfWriter {
  private page!: PDFPage;
  private y = 0;

  private constructor(
    private readonly document: PDFDocument,
    private readonly regular: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.addPage();
  }

  static async create(title: string): Promise<PdfWriter> {
    const document = await PDFDocument.create();
    document.setTitle(title);
    const regular = await document.embedFont(StandardFonts.Helvetica);
    return new PdfWriter(document, regular, await document.embedFont(StandardFonts.HelveticaBold));
  }

  text(text: string, options: { size?: number; bold?: boolean } = {}): void {
    this.row([text], [{ share: 1 }], options);
  }

  gap(): void {
    this.y -= SIZE;
  }

  rule(): void {
    this.makeRoom(SIZE);
    this.y -= SIZE / 2;
    const { y } = this;
    const end = { x: MARGIN + WIDTH, y };
    this.page.drawLine({ start: { x: MARGIN, y }, end, thickness: 0.5 });
    this.y -= SIZE / 2;
  }

  /** One row of cells. A text too long for its column goes on below. */
  row(cells: string[], columns: Column[], { size = SIZE, bold = false } = {}): void {
    const font = bold ? this.bold : this.regular;
    const widths = columns.map(({ share }) => share * WIDTH);
    const wrapped = cells.map((cell, index) => wrap(cell, font, size, widths[index]! - CELL_GAP));
    for (let line = 0; line < Math.max(...wrapped.map(({ length }) => length)); line += 1) {
      this.makeRoom(size * LINE);
      this.y -= size * LINE;
      let x = MARGIN;
      for (const [index, lines] of wrapped.entries()) {
        const text = lines[line] ?? '';
        const width = widths[index]!;
        const isRight = columns[index]!.align === 'right';
        const indent = isRight ? width - font.widthOfTextAtSize(text, size) : 0;
        if (text) this.page.drawText(text, { x: x + indent, y: this.y, size, font });
        x += width;
      }
    }
  }

  save(): Promise<Uint8Array> {
    return this.document.save();
  }

  private makeRoom(height: number): void {
    if (this.y - height < MARGIN) this.addPage();
  }

  private addPage(): void {
    this.page = this.document.addPage(PAGE);
    this.y = PAGE[1] - MARGIN;
  }
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const fits = (line: string) => font.widthOfTextAtSize(line, size) <= width;
  const lines: string[] = [];
  let line = '';
  for (const word of drawable(text, font).split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (fits(longer)) {
      line = longer;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const letter of word) {
      if (!fits(line + letter)) {
        lines.push(line);
        line = '';
      }
      line += letter;
    }
  }
  return [...lines, line];
}

/** The built-in fonts only have Latin letters. A "?" is better than no document at all. */
function drawable(text: string, font: PDFFont): string {
  const known = new Set(font.getCharacterSet());
  return [...text.replace(/\s+/g, ' ')]
    .map((letter) => (known.has(letter.codePointAt(0)!) ? letter : '?'))
    .join('');
}
