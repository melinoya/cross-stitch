// Node-only test helpers for loading fixture PDFs with pdf.js.
// `pdfjs-dist` resolves to the legacy build under vitest (see vitest.config.ts).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import { extractGlyphs, PDF_DOCUMENT_OPTIONS, type PageGlyph } from '../../src/core/pdf/glyphs';

const fixturesDir = fileURLToPath(new URL('../fixtures/', import.meta.url));

/** True when every listed fixture file is present on disk (skipped in CI where charts are absent). */
export function hasFixture(...names: string[]): boolean {
  return names.every((name) => existsSync(fixturesDir + name));
}

/** Fresh copy of a fixture's bytes (pdf.js may detach buffers it is given). */
export function bytes(name: string): ArrayBuffer {
  const buf = readFileSync(fixturesDir + name);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

const docs = new Map<string, Promise<PDFDocumentProxy>>();

/** Loads a fixture PDF once per test process. */
export function loadFixture(name: string): Promise<PDFDocumentProxy> {
  let doc = docs.get(name);
  if (!doc) {
    doc = getDocument({ data: new Uint8Array(bytes(name)), ...PDF_DOCUMENT_OPTIONS, verbosity: 0 }).promise;
    docs.set(name, doc);
  }
  return doc;
}

export async function glyphsOf(name: string, pageNumber: number): Promise<PageGlyph[]> {
  const doc = await loadFixture(name);
  return extractGlyphs(await doc.getPage(pageNumber));
}
