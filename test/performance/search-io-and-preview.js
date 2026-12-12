'use strict';

// Optional benchmark. Run with node test/performance/search-io-and-preview.js [source-root].
// A separate baseline checkout must be able to resolve the runtime dependencies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { textDocument } = require('../text-document');
const root = path.resolve(process.argv[2] || path.join(__dirname, '../..'));
const { SearchEngine } = require(path.join(root, 'src/search'));
const { SearchController } = require(path.join(root, 'src/controller'));
const { PreviewProvider } = require(path.join(root, 'src/preview'));

async function disk() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-search-benchmark-'));
  const engine = new SearchEngine();
  try {
    for (let i = 0; i < 10000; i++)
      fs.writeFileSync(path.join(directory, i + '.js'), 'const val = "needle";\n');
    const documents = [0, 1, 2].map(index => {
      const fsPath = path.join(directory, index + '.js');
      return { uri: pathToFileURL(fsPath).href, fsPath, version: 1, isDirty: false };
    });
    for (const kind of ['openEditors', 'workspace']) {
      const open = kind === 'openEditors';
      const samples = [];
      for (let iteration = 0; iteration < 6; iteration++) {
        const start = performance.now();
        const result = await engine.search({
          roots: [{ path: directory }], documents, scope: { kind },
          sourcePolicy: 'disk-clean-buffers-dirty', query: open ? 'needle' : 'absent',
          respectExcludes: true, timeoutMs: 60000
        });
        const elapsed = Math.round(performance.now() - start);
        assert.equal(result.stats.filesScanned, open ? 3 : 10000);
        assert.equal(result.truncated, false);
        assert.equal(result.results.length, open ? 3 : 0);
        if (iteration) samples.push(elapsed);
      }
      console.log(kind, { samples, medianMs: [...samples].sort((a, b) => a - b)[2] });
    }
  } finally {
    engine.dispose();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function occurrence(line) {
  return { id: String(line), uri: 'file:///fixture.js', label: 'fixture.js', lineText: 'needle',
    range: { start: { line, character: 0 }, end: { line, character: 6 } } };
}

function modal() {
  const bytes = [];
  const panel = { webview: { postMessage(message) {
    bytes.push(Buffer.byteLength(JSON.stringify(message)));
    return Promise.resolve(true);
  } } };
  const controller = Object.create(SearchController.prototype);
  controller.configuration = () => ({ get: (_key, fallback) => fallback });
  controller.modalDeliveries = new WeakMap([[panel, { clientId: 'client', sequence: 0 }]]);
  const session = { id: 'search', layout: 'modal', mode: 'find', query: 'needle', generation: 1,
    panels: new Set([panel]), selectedId: '0', results: Array.from({ length: 5000 }, (_, i) => occurrence(i)) };
  controller.notify(session);
  session.selectedId = '1';
  controller.notify(session);
  console.log('modal JSON bytes', { initial: bytes[0], selection: bytes[1] });
}

async function preview() {
  const provider = new PreviewProvider({ workspace: { asRelativePath: () => 'fixture.js' } });
  let calls = 0;
  const grammar = { tokenizeLine2() {
    calls++;
    return { stoppedEarly: false, tokens: new Uint32Array([0, 0]), ruleStack: {} };
  } };
  const registry = { loadGrammar: async () => grammar, getColorMap: () => [] };
  provider.load = async () => ({ registry, languages: new Map([['fixture', 'source.fixture']]), foundTheme: true });
  const document = textDocument({ toString: () => 'file:///fixture.js' }, 'needle\n'.repeat(500),
    { fileName: '/fixture.js', languageId: 'fixture' });
  for (let line = 100; line < 120; line++) {
    const row = occurrence(line);
    const output = await provider.render(document, row, [row]);
    assert.equal(output.note, '');
    assert.equal(output.lines.find(entry => entry.selected).highlights[0].selected, true);
  }
  provider.dispose();
  console.log('tokenizeLine2 calls for 20 adjacent selections', calls);
}

async function main() {
  modal();
  await preview();
  await disk();
}

main().catch(error => { console.error(error); process.exitCode = 1; });
