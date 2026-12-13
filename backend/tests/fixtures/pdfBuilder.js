/**
 * Minimal PDF generator for tests.
 *
 * Builds small, structurally valid PDF 1.4 files (correct xref offsets) so the
 * PDF ingestion path can be tested without shipping binary fixtures.
 *
 * The text is written with the standard Helvetica Type1 font, which PDF.js
 * resolves without any embedded font program.
 */

/** Escape a string for use inside a PDF literal string. */
function escapePdfString(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Build a PDF whose pages contain the given plain-text lines.
 *
 * @param {string[]} pageTexts — one entry per page; an empty string yields a
 *                              page with no text at all (empty PDF case)
 * @param {object}   [opts]
 * @param {string}   [opts.title] — optional /Title in the info dictionary
 * @returns {Buffer}
 */
function buildPdf(pageTexts, opts = {}) {
  const catalogId = 1;
  const pagesId = 2;
  const fontId = 3;

  const bodies = [];
  bodies[catalogId] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  bodies[pagesId] = null; // filled in once the page ids are known
  bodies[fontId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  let nextId = 4;
  const pageIds = [];
  for (const text of pageTexts) {
    const pageId = nextId++;
    const contentId = nextId++;

    const lines = String(text == null ? '' : text).split('\n');
    const content = [
      'BT',
      '/F1 12 Tf',
      '14 TL',
      '72 720 Td',
      ...lines.map(line => `(${escapePdfString(line)}) Tj T*`),
      'ET',
    ].join('\n');

    bodies[pageId] =
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`;
    bodies[contentId] =
      `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
    pageIds.push(pageId);
  }

  bodies[pagesId] =
    `<< /Type /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const infoId = nextId++;
  bodies[infoId] = opts.title
    ? `<< /Title (${escapePdfString(opts.title)}) /Producer (ownly-test) >>`
    : '<< /Producer (ownly-test) >>';

  const maxId = nextId - 1;

  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let id = 1; id <= maxId; id++) {
    offsets[id] = Buffer.byteLength(out, 'latin1');
    out += `${id} 0 obj\n${bodies[id]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id++) {
    out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  out +=
    `trailer\n<< /Size ${maxId + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(out, 'latin1');
}

/** A PDF with a single page that contains no text at all. */
function buildEmptyPdf() {
  return buildPdf(['']);
}

module.exports = { buildPdf, buildEmptyPdf, escapePdfString };
