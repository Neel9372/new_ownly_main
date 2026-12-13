/**
 * OWNLY AI — Phase 3 PDF ingestion tests
 *
 * Covers:
 *   - PDF extraction with page numbers, headings and Markdown tables
 *   - Empty/low-content PDF handling
 *   - Idempotent PDF ingestion (hash on raw bytes, no re-embed when unchanged)
 *   - Access control still enforced for PDF documents
 *   - Retrieval surfaces page provenance
 */

const { buildPdf, buildEmptyPdf } = require('../fixtures/pdfBuilder');
const { createKbFakeDb } = require('../fixtures/kbFakeDb');

const mockFakeDb = createKbFakeDb();
global.__kbPdfDb = mockFakeDb;

jest.mock('../../ai/rag/embedder', () => {
  function fakeEmbed(text, dim = 64) {
    const v = new Array(dim).fill(0);
    const tokens = String(text)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    for (const t of tokens) {
      let h = 2166136261;
      for (const ch of t) {
        h ^= ch.charCodeAt(0);
        h = Math.imul(h, 16777619);
      }
      v[Math.abs(h) % dim] += 1;
    }
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map(x => x / norm);
  }
  return {
    EMBEDDING_MODEL: 'fake-embedding-model',
    embedTexts: jest.fn(async texts => texts.map(t => fakeEmbed(t))),
    __fakeEmbed: fakeEmbed,
  };
});

jest.mock('../../db', () => mockFakeDb);

const { extractPdf, chunkPdfPages } = require('../../ai/rag/pdf');
const { ingestDocument, ingestAll } = require('../../ai/rag/ingest');
const store = require('../../ai/rag/store');
const embedder = require('../../ai/rag/embedder');

const dbFake = global.__kbPdfDb;
const silentLogger = { log: () => {}, warn: () => {}, error: () => {} };

beforeEach(() => {
  dbFake.__state.docs.length = 0;
  dbFake.__state.chunks.length = 0;
  dbFake.__state.nextDocId = 1;
  dbFake.__state.nextChunkId = 1;
  embedder.embedTexts.mockClear();
});

describe('PDF extraction', () => {
  it('extracts pages with headings and renders tables in place', async () => {
    const pdf = buildPdf([
      '# OWNLY Notes\n\nIntro paragraph for page one.\n\n| Aspect | Value |\n| --- | --- |\n| Model | Rental |\n| Region | India |',
      '# Chapter Two\n\nBody text continues here with enough words to form a paragraph.',
    ]);

    const { pages, pageCount, meta } = await extractPdf(pdf);
    expect(pageCount).toBe(2);
    expect(meta.total).toBe(2);
    expect(pages[0].num).toBe(1);
    expect(pages[0].text).toContain('Chapter Two');
    expect(pages[0].text).toContain('| Aspect | Value |');

    const chunks = chunkPdfPages(pages);
    expect(chunks.length).toBeGreaterThan(0);
    // Table cells must be present (rendered as Markdown table text)
    const all = chunks.map(c => c.content).join('\n');
    expect(all).toContain('Rental');
    // Every chunk must carry its page number
    for (const c of chunks) {
      expect(c.page).toBeGreaterThanOrEqual(1);
      expect(c.page).toBeLessThanOrEqual(2);
    }
    const sections = [...new Set(chunks.map(c => c.section))];
    expect(sections).toContain('OWNLY Notes');
  });

  it('handles an empty-text PDF without throwing and yields no chunks', async () => {
    const pdf = buildEmptyPdf();
    const { pages, pageCount } = await extractPdf(pdf);
    expect(pageCount).toBe(1);
    const chunks = chunkPdfPages(pages);
    expect(chunks).toEqual([]);
  });

  it('handles a PDF with whitespace-only pages', async () => {
    const pdf = buildPdf(['   \n  \n   ']);
    const { pages } = await extractPdf(pdf);
    const chunks = chunkPdfPages(pages);
    expect(Array.isArray(chunks)).toBe(true);
    expect(chunks.length).toBe(0);
  });
});

describe('PDF ingestion', () => {
  it('ingests a PDF document with page_start/page_end and source_format', async () => {
    const pdf = buildPdf([
      '# Policy\n\nTokens can exit during April and October windows.',
    ]);
    const doc = {
      key: 'test-pdf',
      title: 'Test PDF',
      file: 'documents/test.pdf',
      version: '1.0',
      effectiveDate: '2026-10-19',
      accessClass: 'PUBLIC',
      approvalStatus: 'APPROVED',
    };

    const readFile = async () => pdf;
    const result = await ingestDocument(doc, { dbLike: dbFake, readFile, logger: silentLogger });
    expect(result.status).toBe('ingested');
    expect(result.chunks).toBeGreaterThan(0);
    expect(embedder.embedTexts).toHaveBeenCalled();

    const storedDoc = dbFake.__state.docs.find(d => d.key === 'test-pdf');
    expect(storedDoc.source_format).toBe('PDF');
    expect(storedDoc.source_path).toBe('knowledge/documents/test.pdf');

    const chunks = dbFake.__state.chunks.filter(c => c.document_id === storedDoc.id);
    expect(chunks.length).toBe(result.chunks);
    for (const c of chunks) {
      expect(c.page_start).toBe(1);
      expect(c.page_end).toBe(1);
    }
  });

  it('is idempotent on re-run when PDF bytes unchanged (no re-embed)', async () => {
    const pdf = buildPdf(['# Notes\n\nContent that must only be embedded once.']);
    const doc = {
      key: 'pdf-idem',
      title: 'PDF Idem',
      file: 'documents/idem.pdf',
      version: '1.0',
      effectiveDate: '2026-10-19',
      accessClass: 'PUBLIC',
      approvalStatus: 'APPROVED',
    };
    const readFile = async () => pdf;

    const first = await ingestDocument(doc, { dbLike: dbFake, readFile, logger: silentLogger });
    const embedCalls = embedder.embedTexts.mock.calls.length;
    const chunkCount = dbFake.__state.chunks.length;

    const second = await ingestDocument(doc, { dbLike: dbFake, readFile, logger: silentLogger });
    expect(second.status).toBe('skipped');
    expect(embedder.embedTexts.mock.calls.length).toBe(embedCalls);
    expect(dbFake.__state.chunks.length).toBe(chunkCount);
  });

  it('replaces chunks when PDF content changes (hash on raw bytes)', async () => {
    let pdf = buildPdf(['# Notes\n\nFirst version of the content.']);
    const doc = {
      key: 'pdf-change',
      title: 'PDF Change',
      file: 'documents/change.pdf',
      version: '1.0',
      effectiveDate: '2026-10-19',
      accessClass: 'PUBLIC',
      approvalStatus: 'APPROVED',
    };

    await ingestDocument(doc, { dbLike: dbFake, readFile: async () => pdf, logger: silentLogger });
    const before = dbFake.__state.chunks.length;
    expect(before).toBeGreaterThan(0);

    pdf = buildPdf(['# Notes\n\nSecond version of the content with different text.']);
    const result = await ingestDocument(doc, { dbLike: dbFake, readFile: async () => pdf, logger: silentLogger });
    expect(result.status).toBe('ingested');
    // Replaced atomically — no duplicate chunks
    const pairs = dbFake.__state.chunks.map(c => `${c.document_id}:${c.chunk_index}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(dbFake.__state.chunks.some(c => c.content.includes('Second version'))).toBe(true);
  });

  it('access control and retrieval still work for PDF documents', async () => {
    const pdf = buildPdf(['# Investor Info\n\nQuarterly distributions are explained here.']);
    const doc = {
      key: 'pdf-investor',
      title: 'PDF Investor',
      file: 'documents/investor.pdf',
      version: '1.0',
      effectiveDate: null,
      accessClass: 'INVESTOR',
      approvalStatus: 'APPROVED',
    };
    await ingestDocument(doc, { dbLike: dbFake, readFile: async () => pdf, logger: silentLogger });

    const [qv] = await embedder.embedTexts(['quarterly distributions']);
    const visitor = await store.searchChunks({ queryEmbedding: qv, role: 'VISITOR', minScore: 0 }, dbFake);
    expect(visitor.map(r => r.docKey)).not.toContain('pdf-investor');

    const investor = await store.searchChunks({ queryEmbedding: qv, role: 'INVESTOR', minScore: 0 }, dbFake);
    expect(investor.map(r => r.docKey)).toContain('pdf-investor');
    expect(investor[0].sourceFormat).toBe('PDF');
    expect(investor[0].pageStart).toBe(1);
  });

  it('does not index an empty PDF (produces no chunks)', async () => {
    const doc = {
      key: 'pdf-empty',
      title: 'PDF Empty',
      file: 'documents/empty.pdf',
      version: '1.0',
      effectiveDate: null,
      accessClass: 'PUBLIC',
      approvalStatus: 'APPROVED',
    };
    const result = await ingestDocument(doc, { dbLike: dbFake, readFile: async () => buildEmptyPdf(), logger: silentLogger });
    expect(result.status).toBe('empty');
    expect(result.chunks).toBe(0);
    expect(dbFake.__state.docs.find(d => d.key === 'pdf-empty')).toBeUndefined();
  });

  it('ingestAll can process a mixed registry (md + pdf)', async () => {
    const pdf = buildPdf(['# Mixed\n\nPDF content for mixed registry test.']);
    const registryDocs = [
      {
        key: 'md-doc',
        title: 'MD Doc',
        file: 'documents/platform-faq.md',
        version: '1.0',
        effectiveDate: '2026-10-19',
        accessClass: 'PUBLIC',
        approvalStatus: 'APPROVED',
      },
      {
        key: 'pdf-mixed',
        title: 'PDF Mixed',
        file: 'documents/mixed.pdf',
        version: '1.0',
        effectiveDate: '2026-10-19',
        accessClass: 'PUBLIC',
        approvalStatus: 'APPROVED',
      },
    ];
    const readFile = jest.fn(async p => {
      if (String(p).endsWith('.pdf')) return pdf;
      // Read real files from repo for md fixtures
      const fs = require('fs/promises');
      return fs.readFile(p);
    });

    const summary = await ingestAll({ registryDocs, dbLike: dbFake, readFile, logger: silentLogger });
    expect(summary.ingested).toBe(2);
    expect(dbFake.__state.docs.find(d => d.key === 'pdf-mixed').source_format).toBe('PDF');
  });
});
