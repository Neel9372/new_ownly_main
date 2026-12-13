/**
 * OWNLY RAG — Document Chunker
 *
 * Pure, deterministic text splitting. No I/O, no network — safe for unit tests.
 *
 * Strategy:
 *   1. Normalise line endings.
 *   2. Split into paragraph blocks; a Markdown heading line (`#`–`######`)
 *      starts its own block and sets the current `section` for following
 *      blocks (heading text becomes section metadata for source attribution).
 *   3. Any block larger than maxChars is window-split with controlled overlap
 *      (step = maxChars - overlapChars), with the final window aligned to the
 *      end of the block so no text is lost.
 *   4. Blocks are greedily merged into chunks of at most maxChars, but only
 *      when they belong to the same section (keeps section metadata exact).
 *      When a chunk is flushed mid-section, the last `overlapChars` of the
 *      previous chunk are prepended to the next one — provided the combined
 *      size still fits within maxChars (size is always hard-bounded).
 *
 * Guarantees:
 *   - every chunk length <= maxChars
 *   - no source text is dropped (overlap duplicates text, never replaces it)
 *   - deterministic output for identical input
 */

const DEFAULT_MAX_CHARS = 1500;
const DEFAULT_OVERLAP_CHARS = 150;

const HEADING_RE = /^#{1,6}\s+(.*)$/;

/**
 * Split normalised text into paragraph blocks carrying section metadata.
 * @returns {Array<{text: string, section: string|null}>}
 */
function splitBlocks(text) {
  const blocks = [];
  let section = null;
  let buffer = [];

  const flush = () => {
    const joined = buffer.join('\n').trim();
    if (joined) blocks.push({ text: joined, section });
    buffer = [];
  };

  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      flush();
      continue;
    }
    const heading = line.match(HEADING_RE);
    if (heading) {
      flush();
      section = heading[1].trim();
      // The heading itself is part of its own block so the section title
      // is embedded in the chunk text (helps retrieval quality).
      blocks.push({ text: line.trim(), section });
      continue;
    }
    buffer.push(line);
  }
  flush();
  return blocks;
}

/**
 * Window-split an oversized block into pieces of <= maxChars with overlap.
 * The final window is aligned to the block end so trailing text is covered.
 * @returns {string[]}
 */
function windowSplit(text, maxChars, overlapChars) {
  if (text.length <= maxChars) return [text];
  const step = Math.max(1, maxChars - overlapChars);

  const starts = [];
  let s = 0;
  for (;;) {
    if (s + maxChars >= text.length) {
      // Final window aligned to the end of the text. Its start is strictly
      // greater than the previous start (previous had start + max < len),
      // so it always extends coverage to the end without creating a gap.
      const finalStart = text.length - maxChars;
      if (finalStart > (starts[starts.length - 1] ?? -1)) starts.push(finalStart);
      break;
    }
    starts.push(s);
    s += step;
  }
  return starts.map(start => text.slice(start, start + maxChars));
}

/** Last n characters of `s`, cut just after a word boundary when possible. */
function tailWindow(s, n) {
  if (n <= 0 || s.length <= n) return '';
  let cut = s.length - n;
  const spaceIdx = s.indexOf(' ', cut);
  if (spaceIdx !== -1 && spaceIdx - cut < 20) cut = spaceIdx + 1;
  return s.slice(cut);
}

/**
 * Chunk a Markdown document.
 *
 * @param {string} text        Raw document text (Markdown).
 * @param {object} [options]
 * @param {number} [options.maxChars]       Max chunk size (default 1500).
 * @param {number} [options.overlapChars]   Overlap between consecutive
 *                                          same-section chunks (default 150).
 * @returns {Array<{chunk_index: number, content: string, section: string|null}>}
 */
function chunkText(text, options = {}) {
  const maxChars = Number.isInteger(options.maxChars) ? options.maxChars : DEFAULT_MAX_CHARS;
  const overlapChars = Number.isInteger(options.overlapChars)
    ? options.overlapChars
    : DEFAULT_OVERLAP_CHARS;

  if (maxChars < 100) throw new Error('chunkText: maxChars must be an integer >= 100');
  if (overlapChars < 0 || overlapChars >= maxChars) {
    throw new Error('chunkText: overlapChars must be an integer in [0, maxChars)');
  }
  if (typeof text !== 'string') return [];

  const normalised = text.replace(/\r\n/g, '\n');
  if (normalised.trim() === '') return [];

  // Step 2+3: blocks; oversized blocks window-split with overlap.
  const pieces = [];
  for (const block of splitBlocks(normalised)) {
    for (const piece of windowSplit(block.text, maxChars, overlapChars)) {
      pieces.push({ content: piece, section: block.section });
    }
  }

  // Step 4: greedy same-section merge with controlled overlap on flush.
  const chunks = [];
  let current = null;

  const flush = (next) => {
    chunks.push(current);
    if (next && next.section === current.section) {
      const tail = tailWindow(current.content, overlapChars);
      if (tail && tail.length + 2 + next.content.length <= maxChars) {
        return { content: `${tail}\n\n${next.content}`, section: next.section };
      }
    }
    return next;
  };

  for (const piece of pieces) {
    if (!current) {
      current = { ...piece };
      continue;
    }
    const fits =
      piece.section === current.section &&
      current.content.length + 2 + piece.content.length <= maxChars;

    if (fits) {
      current = { content: `${current.content}\n\n${piece.content}`, section: current.section };
    } else {
      current = flush(piece);
    }
  }
  if (current) chunks.push(current);

  return chunks
    .filter(c => c && typeof c.content === 'string' && c.content.trim().length > 0)
    .map((c, i) => ({ chunk_index: i, content: c.content.trim(), section: c.section }));
}

module.exports = { chunkText, splitBlocks, windowSplit };
