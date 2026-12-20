import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib';

/** The text that `PdfWriter` wrote into a document, with a line for each piece. */
export async function pdfText(data: Uint8Array): Promise<string> {
  const document = await PDFDocument.load(data);
  const pieces: string[] = [];
  for (const page of document.getPages()) {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
    for (const item of streams) {
      const stream = item && document.context.lookup(item);
      if (!(stream instanceof PDFRawStream)) continue;
      const code = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
      for (const [, hex] of code.matchAll(/<([0-9A-F]*)> Tj/gi)) {
        pieces.push(Buffer.from(hex!, 'hex').toString('latin1'));
      }
    }
  }
  return pieces.join('\n');
}
