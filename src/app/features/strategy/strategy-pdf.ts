import { PDF_WORKER_URL } from '../funding/pdf-preview';

/** A PDF's text, each page after a "[page N]" mark so the AI can cite pages. */
export interface PdfText {
  text: string;
  pages: number;
}

/**
 * Reads the text of a PDF in the browser with pdf.js (already used for the Fondeos preview), so
 * "Mi estrategia" keeps only text in Firestore and needs no file storage. Scanned PDFs (images
 * only) have no text: the result is then empty.
 */
export async function pdfText(bytes: Uint8Array): Promise<PdfText> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const parts: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const words = content.items
      .map((item) => ('str' in item ? `${item.str}${item.hasEOL ? '\n' : ''}` : ''))
      .join('')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (words) parts.push(`[page ${n}]\n${words}`);
  }
  return { text: parts.join('\n\n'), pages: pdf.numPages };
}
