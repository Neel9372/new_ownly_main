/**
 * OWNLY RAG — PDF Text Extraction & Page-Aware Chunking
 *
 * Adds PDF support to the knowledge pipeline without changing the shape of
 * the existing architecture: the registry still describes documents, the
 * chunker still does the splitting, the embedder still embeds and the vector
 * store still persists. This module only adds the PDF-specific parts:
 *
 *   extractPdf(buffer)   → { pageCount, pages: [{number, text, tables}], meta }
 *   chunkPdfPages(pages) → [{chunk_index, content, section, page}]
 *
 * Design notes:
 *   - Page numbers are preserved end-to-end. Every chunk records the page it
 *     came from, so an answer can cite "Page 4" of a PDF document.
 *   - Document metadata (title, author, producer, page count, fingerprint) is
 *     captured and stored alongside the indexed document.
 *   - Structure is recovered — headings, bullets, ordered lists, paragraphs and
 *     tables — so chunks are meaningful units rather than fixed-size slices.
 *   - Detected tables are rendered as Markdown instead of being flattened into
 *     prose, and their rows are excluded from heading detection so table cells
 *     never masquerade as section titles.
 *   - Repeated running headers/footers ("OWNLY — … | Project draft Page 3")
 *     are detected across pages and stripped so they do not pollute chunks.
 *   - Everything here is deterministic: the same PDF always produces the same
 *     blocks, the same Markdown and therefore the same chunk content hashes.
 *
 * Only text-based PDFs are supported (no OCR). An image-only/scanned PDF
 * yields no text and is reported as empty by the ingestion pipeline.
 */

const { PDFParse } = require('pdf-parse');
const { chunkText } = require('./chunker');

/** Refuse absurdly large files — knowledge documents are never this big. */
const MAX_PDF_BYTES = 25 * 1024 * 1024;
/** Upper bound on pages parsed from a single document. */
const DEFAULT_MAX_PAGES = 300;

/** A heading line is short — longer lines are body text. */
const HEADING_MAX_CHARS = 80;
/** A line shorter than this share of the widest line ended a block early. */
const EARLY_END_RATIO = 0.8;

const BULLET_RE = /^[•▪◦‣●○·]\s+/;
/** "1. Section title" — a numbered section heading. */
const NUMBERED_SECTION_RE = /^\d{1,2}\.\s+/;
/** "1 Item text" — an ordered list item (no dot after the number). */
const ORDERED_ITEM_RE = /^\d{1,2}\s+\S/;
/** Trailing running page number, e.g. "… | Project draft Page 3". */
const TRAILING_PAGE_RE = /\s*Page\s+\d+(\s+of\s+\d+)?\s*$/i;
/** A line that is only a page number, e.g. "Page 3". */
const PAGE_ONLY_RE = /^page\s+\d+(\s+of\s+\d+)?$/i;
/** Ends a sentence. */
const TERMINAL_RE = /[.!?"”)\]]$/;

// ── Extraction ───────────────────────────────────────────────────────────────

/**
 * Extract per-page text, tables and document metadata from a PDF buffer.
 *
 * @param {Buffer|Uint8Array} buffer raw PDF bytes
 * @param {object} [opts]
 * @param {number} [opts.maxPages] maximum number of pages to read
 * @returns {Promise<{pageCount:number, pages:Array<{number:number,text:string,tables:Array}>, meta:object}>}
 */
async function extractPdf(buffer, opts = {}) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);

  if (data.length === 0) {
    throw new Error('PDF extraction failed: the file is empty.');
  }
  if (data.length > MAX_PDF_BYTES) {
    throw new Error(
      `PDF extraction failed: file exceeds the ${MAX_PDF_BYTES} byte limit.`
    );
  }

  const maxPages = Number.isInteger(opts.maxPages) ? opts.maxPages : DEFAULT_MAX_PAGES;
  let parser = null;

  try {
    parser = new PDFParse({ data: new Uint8Array(data) });

    // Sequential on purpose: pdf.js transfers the source buffer to its worker,
    // so issuing these concurrently makes the later calls fail with
    // "Cannot transfer object of unsupported type".
    const textResult = await parser.getText();
    const tableResult = await parser.getTable().catch(() => null);
    const info = await parser.getInfo();

    const rawPages = Array.isArray(textResult.pages) ? textResult.pages : [];
    const tablesByPage = new Map();
    for (const page of (tableResult && tableResult.pages) || []) {
      if (page && Array.isArray(page.tables) && page.tables.length > 0) {
        tablesByPage.set(Number(page.num), page.tables);
      }
    }

    const pages = rawPages.slice(0, maxPages).map((p, i) => ({
      number: Number(p.num) || i + 1,
      text: typeof p.text === 'string' ? p.text : '',
      tables: tablesByPage.get(Number(p.num) || i + 1) || [],
    }));

    return {
      pageCount: pages.length,
      pages,
      meta: buildMeta(info, pages.length),
    };
  } catch (err) {
    throw new Error(`PDF extraction failed: ${err.message}`);
  } finally {
    if (parser) {
      try {
        await parser.destroy();
      } catch {
        /* the parser is already gone — nothing to clean up */
      }
    }
  }
}

/** Collect the document-level metadata worth preserving with the index. */
function buildMeta(info, pageCount) {
  const i = (info && info.info) || {};
  const xmp = (key) => {
    try {
      return info && info.metadata && info.metadata.get ? info.metadata.get(key) : null;
    } catch {
      return null;
    }
  };
  const fingerprints = (info && info.fingerprints) || [];

  return {
    title: i.Title || xmp('dc:title') || null,
    author: i.Author || xmp('dc:creator') || null,
    subject: i.Subject || xmp('dc:description') || null,
    creator: i.Creator || null,
    producer: i.Producer || null,
    creationDate: i.CreationDate || null,
    modificationDate: i.ModDate || null,
    pdfFormatVersion: i.PDFFormatVersion || null,
    pageCount,
    fingerprint: fingerprints[0] || null,
  };
}

// ── Text helpers (pure) ──────────────────────────────────────────────────────

/** Collapse whitespace and lowercase — used to match text against tables. */
function foldText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Collapse whitespace but keep the original casing. */
function squashText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

/** Normalise a line so repeated running headers compare equal. */
function normaliseForMatch(line) {
  return foldText(line).replace(/\d+/g, '#');
}

/** Strip the running page number from a line. */
function cleanLine(raw) {
  return String(raw).replace(TRAILING_PAGE_RE, '').trim();
}

// ── Table handling (pure) ────────────────────────────────────────────────────

/**
 * Align a page's lines against the detected table so we know which lines
 * belong to the table. Walks both sequences in order, which works because a
 * table is rendered in reading order.
 *
 * @returns {Set<number>} indices of the lines that belong to a table
 */
function alignTableLines(lines, tableRows) {
  const flat = tableRows
    .flat()
    .map(foldText)
    .filter(Boolean)
    .join(' ');

  const marked = new Set();
  if (!flat) return marked;

  let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    const key = foldText(lines[i]);
    if (!key) continue;
    const idx = flat.indexOf(key, pos);
    if (idx === -1) continue;
    marked.add(i);
    pos = idx + key.length;
  }
  return marked;
}

/** Is every table cell present in the matched page lines? (no content loss) */
function tableRegionComplete(lines, marked, tableRows) {
  const pageText = foldText([...marked].sort((a, b) => a - b).map(i => lines[i]).join(' '));
  return tableRows.every(row =>
    row.every(cell => {
      const text = foldText(cell);
      return text === '' || pageText.includes(text);
    })
  );
}

/**
 * Render detected table rows as Markdown-friendly blocks.
 * Two-column tables become definition bullets; wider tables become pipe rows.
 */
function renderTableBlocks(tableRows) {
  const rows = tableRows.map(row => row.map(cell => squashText(cell)));
  if (rows.length === 0) return [];

  const columnCount = Math.max(...rows.map(r => r.length));

  if (columnCount <= 2) {
    return rows.map(row => ({
      type: 'bullet',
      level: 0,
      text: row[0] ? `**${row[0]}**: ${row[1] || ''}`.trim() : '',
    })).filter(b => b.text);
  }

  return rows.map(row => ({
    type: 'paragraph',
    level: 0,
    text: `| ${row.join(' | ')} |`,
  }));
}

// ── Structure recovery (pure) ────────────────────────────────────────────────

/**
 * Find lines that repeat across many pages — running headers and footers.
 * @param {Array<{number:number,text:string}>} pages
 * @returns {Set<string>} normalised line keys to drop
 */
function detectBoilerplate(pages, opts = {}) {
  const minShare = typeof opts.minShare === 'number' ? opts.minShare : 0.6;
  const minPages = typeof opts.minPages === 'number' ? opts.minPages : 2;

  const counts = new Map();
  for (const page of pages) {
    const seenOnPage = new Set();
    for (const raw of String(page.text || '').split('\n')) {
      const line = cleanLine(raw);
      if (!line) continue;
      const key = normaliseForMatch(line);
      if (seenOnPage.has(key)) continue;
      seenOnPage.add(key);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  const threshold = Math.max(minPages, Math.ceil(pages.length * minShare));
  const drop = new Set();
  for (const [key, count] of counts) {
    if (count >= threshold) drop.add(key);
  }
  return drop;
}

/** Widest line in the document — used to spot lines that end a block early. */
function computeMaxWidth(pages) {
  let max = 0;
  for (const page of pages) {
    for (const raw of String(page.text || '').split('\n')) {
      const len = raw.trim().length;
      if (len > max) max = len;
    }
  }
  return Math.min(Math.max(max, 40), 200);
}

/**
 * Is this line a heading rather than wrapped body text?
 *
 * A heading is short, does not end a sentence, is not a label followed by a
 * colon, and — the strongest signal — is not followed by a line starting in
 * lower case (which would mean the line was merely wrapped).
 */
function isHeadingLike(line, nextLine) {
  const text = String(line).trim();
  if (!text) return false;
  if (text.length > HEADING_MAX_CHARS) return false;
  if (BULLET_RE.test(text)) return false;
  if (TERMINAL_RE.test(text)) return false;
  if (/:$/.test(text)) return false;                 // run-in label, e.g. "Purpose:"
  if (/[—–-]$/.test(text)) return false;              // wrapped mid-sentence
  const next = String(nextLine || '').trim();
  if (next && /^[a-z]/.test(next)) return false;      // wrapped continuation
  return true;
}

/** Did the previous line end a block early (i.e. was it the last line of a paragraph)? */
function isEarlyEnd(lineLength, maxWidth) {
  return lineLength < maxWidth * EARLY_END_RATIO;
}

/**
 * Convert one page of raw PDF text into structured blocks.
 *
 * @param {string} text raw page text
 * @param {object} ctx shared conversion context ({maxWidth, boilerplate, firstHeading})
 * @param {Array} [tables] detected tables for this page (each table is a list of rows)
 * @returns {Array<{type:'heading'|'paragraph'|'bullet'|'list', level:number, text:string}>}
 */
function pageToBlocks(text, ctx, tables = []) {
  const lines = [];
  for (const raw of String(text || '').split('\n')) {
    const line = cleanLine(raw);
    if (!line) continue;
    if (PAGE_ONLY_RE.test(line)) continue;
    if (ctx.boilerplate.has(normaliseForMatch(line))) continue;
    lines.push(line);
  }

  // ── Table regions ────────────────────────────────────────────────────────
  // Table cells are never headings, and tables are rendered as Markdown in
  // the position where they appear on the page.
  const tableLines = new Set();
  const tableBlocksAt = new Map();
  for (const table of Array.isArray(tables) ? tables : []) {
    const rows = Array.isArray(table) ? table : [];
    if (rows.length === 0) continue;

    const marked = alignTableLines(lines, rows);
    if (marked.size === 0) continue;
    for (const idx of marked) tableLines.add(idx);

    const start = Math.min(...marked);
    if (tableRegionComplete(lines, marked, rows)) {
      tableBlocksAt.set(start, renderTableBlocks(rows));
    }
  }

  const blocks = [];
  let current = null;

  const flush = () => {
    if (current) blocks.push(current);
    current = null;
  };

  for (let i = 0; i < lines.length; i++) {
    if (tableBlocksAt.has(i)) {
      flush();
      blocks.push(...tableBlocksAt.get(i));
      continue;
    }
    if (tableLines.has(i)) continue; // rendered from the table instead

    const line = lines[i];
    const next = findNextContentLine(lines, i, tableLines);

    // ── Heading ────────────────────────────────────────────────────────────
    if (
      !BULLET_RE.test(line) &&
      !ORDERED_ITEM_RE.test(line) &&
      isHeadingLike(line, next)
    ) {
      flush();
      const isNumberedSection = NUMBERED_SECTION_RE.test(line);
      const level = isNumberedSection ? 2 : (ctx.firstHeading ? 1 : 3);
      if (ctx.firstHeading) ctx.firstHeading = false;
      blocks.push({ type: 'heading', level, text: line });
      continue;
    }

    // ── Bullet / ordered list item ─────────────────────────────────────────
    // Each list item starts a new block. Only the *wrapped continuation* of
    // an item (a plain line that follows it) is folded back into it.
    if (BULLET_RE.test(line) || ORDERED_ITEM_RE.test(line)) {
      const type = BULLET_RE.test(line) ? 'bullet' : 'list';
      const itemText = type === 'bullet' ? line.replace(BULLET_RE, '') : line;
      flush();
      current = { type, level: 0, text: itemText, lastLength: itemText.length };
      continue;
    }

    // ── Paragraph text (or the wrapped tail of a list item) ───────────────
    if (
      current &&
      (current.type === 'paragraph' || current.type === 'bullet' || current.type === 'list') &&
      !isEarlyEnd(current.lastLength, ctx.maxWidth)
    ) {
      current.text += ` ${line}`;
      current.lastLength = line.length;
    } else {
      flush();
      current = { type: 'paragraph', level: 0, text: line, lastLength: line.length };
    }
  }

  flush();

  return blocks.map(({ type, level, text }) => ({ type, level, text }));
}

/** The next line that is not part of a table (used for the wrap heuristic). */
function findNextContentLine(lines, from, tableLines) {
  for (let i = from + 1; i < lines.length; i++) {
    if (!tableLines.has(i)) return lines[i];
  }
  return '';
}

/** Render recovered blocks as Markdown so the existing chunker can split them. */
function blocksToMarkdown(blocks) {
  const out = [];
  let listCounter = 0;

  for (const block of blocks) {
    if (block.type === 'heading') {
      out.push(`${'#'.repeat(Math.min(Math.max(block.level, 1), 6))} ${block.text}`);
      listCounter = 0;
    } else if (block.type === 'bullet') {
      out.push(`- ${block.text}`);
      listCounter = 0;
    } else if (block.type === 'list') {
      listCounter += 1;
      out.push(`${listCounter}. ${block.text.replace(/^\d{1,2}\s+/, '')}`);
    } else {
      out.push(block.text);
      listCounter = 0;
    }
  }

  return out.join('\n\n');
}

// ── Page-aware chunking ──────────────────────────────────────────────────────

/**
 * Chunk a PDF into retrieval-ready chunks that remember their page.
 *
 * Chunks never span pages: a chunk always belongs to exactly one page, which
 * keeps "Page N" citations exact. When a section continues across a page
 * boundary the carried-over section name is kept as the chunk's `section`.
 *
 * @param {Array<{number:number,text:string,tables?:Array}>} pages
 * @param {object} [options] forwarded to chunkText (maxChars, overlapChars)
 * @returns {Array<{chunk_index:number, content:string, section:string|null, page:number}>}
 */
function chunkPdfPages(pages, options = {}) {
  const list = Array.isArray(pages) ? pages : [];
  if (list.length === 0) return [];

  const ctx = {
    maxWidth: computeMaxWidth(list),
    boilerplate: detectBoilerplate(list),
    firstHeading: true,
  };

  const chunks = [];
  let carriedSection = null;

  for (const page of list) {
    const pageNumber = Number(page.number) || 0;
    const blocks = pageToBlocks(page.text, ctx, page.tables || []);
    const markdown = blocksToMarkdown(blocks);
    if (!markdown.trim()) continue;

    for (const chunk of chunkText(markdown, options)) {
      if (chunk.section) carriedSection = chunk.section;
      chunks.push({
        chunk_index: chunks.length,
        content: chunk.content,
        section: chunk.section || carriedSection || null,
        page: pageNumber,
      });
    }
  }

  return chunks;
}

module.exports = {
  extractPdf,
  chunkPdfPages,
  pageToBlocks,
  blocksToMarkdown,
  detectBoilerplate,
  alignTableLines,
  renderTableBlocks,
  buildMeta,
  normaliseForMatch,
  foldText,
  cleanLine,
  MAX_PDF_BYTES,
  DEFAULT_MAX_PAGES,
};
