'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  os = require('node:os'),
  fs = require('node:fs/promises'),
  path = require('node:path');
const { readTheme, themeRules, PreviewProvider } = require('../src/preview');
const { textDocument } = require('./text-document');
function tokenLimitFixture(tokenize) {
  const provider = new PreviewProvider({ workspace: { asRelativePath: () => 'fixture.js' } });
  provider.load = async () => ({
    registry: {
      loadGrammar: async () => ({ tokenizeLine2: tokenize }),
      getColorMap: () => [undefined, '#000000', '#FF0000']
    },
    languages: new Map([['fixture', 'source.fixture']]), foundTheme: true
  });
  const result = { id: 'one', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 6 } } };
  const document = textDocument({ toString: () => 'file:///fixture.js' }, 'return\nnext',
    { fileName: '/fixture.js', languageId: 'fixture' });
  return { provider, result, document };
}

test('modal preview bounds the actual read after asynchronous loading without materializing huge source', async () => {
  const f = tokenLimitFixture(() => assert.fail('oversized source must not tokenize'));
  let reads = 0;
  Object.assign(f.document, {
    positionAt: () => ({ line: 0, character: 1000000000 }),
    offsetAt: position => position.character,
    getText() { reads++; throw new Error('UNBOUNDED_READ_REQUESTED'); }
  });
  await assert.rejects(() => f.provider.render(f.document, f.result, [f.result], { maxBytes: 2097152 }), /size limit/);
  assert.equal(reads, 0);
});

test('modal preview rechecks growth during theme loading and preserves bounded INVALID inspection', async () => {
  const f = tokenLimitFixture(() => ({ stoppedEarly: false, tokens: new Uint32Array([0, 0]), ruleStack: {} }));
  const load = f.provider.load;
  let length = 4, reads = 0, resume;
  f.provider.load = async () => { await new Promise(resolve => { resume = resolve; }); return load(); };
  Object.assign(f.document, { positionAt: () => ({ line: 0, character: length }),
    offsetAt: position => position.character, getText() { reads++; return 'cat!'; } });
  const rendering = f.provider.render(f.document, { ...f.result, invalid: true }, [], { maxBytes: 8 });
  length = 1000000000; resume();
  await assert.rejects(rendering, /size limit/);
  assert.equal(reads, 0);
  f.provider.load = load; length = 4;
  const preview = await f.provider.render(f.document, { ...f.result, invalid: true }, [], { maxBytes: 8 });
  assert.equal(preview.lines[0].tokens.map(token => token.text).join(''), 'cat!');
  assert.equal(reads, 1);
});
test('a stopped TextMate line retries its original stack before advancing to the next line', async () => {
  const calls = [], partial = {}, complete = {};
  const f = tokenLimitFixture((text, state, limit) => {
    calls.push({ text, state, limit });
    return calls.length === 1
      ? { stoppedEarly: true, ruleStack: partial, tokens: new Uint32Array([0, 0]) }
      : { stoppedEarly: false, ruleStack: complete, tokens: new Uint32Array([0, 2 << 15]) };
  });
  const output = await f.provider.render(f.document, f.result, [f.result]);
  assert.equal(calls[0].text, calls[1].text);
  assert.equal(calls[0].state, calls[1].state);
  assert.notEqual(calls[1].state, partial);
  assert.equal(calls[2].state, complete);
  assert.deepEqual(calls.map(call => call.limit), [20, 100, 20]);
  assert.equal(output.lines[1].tokens[0].color, '#FF0000');
  assert.equal(output.note, '');
  f.provider.dispose();
});
test('repeated TextMate timeout keeps remaining lines plain with matches and an explicit note', async () => {
  let calls = 0;
  const f = tokenLimitFixture(() => {
    calls++;
    return { stoppedEarly: true, ruleStack: {}, tokens: new Uint32Array([0, 2 << 15]) };
  });
  const output = await f.provider.render(f.document, f.result, [f.result]);
  assert.equal(calls, 2);
  assert.deepEqual(output.lines.map(line => line.tokens), [[{ text: 'return' }], [{ text: 'next' }]]);
  assert.deepEqual(output.lines[0].highlights, [{ start: 0, end: 6, selected: true }]);
  assert.match(output.note, /Syntax tokenization limit/);
  f.provider.dispose();
});
test('disposing a pending preview destroys its registry without starting another load', async () => {
  const provider = new PreviewProvider({});
  let release, created = 0, disposed = 0;
  provider.createRegistry = () => {
    created++;
    return new Promise(resolve => { release = () => resolve({ registry: { dispose() { disposed++; } } }); });
  };
  const pending = provider.load();
  provider.dispose();
  release();
  await assert.rejects(pending, /disposed/);
  assert.equal(created, 1);
  assert.equal(disposed, 1);
  assert.equal(provider.registry, undefined);
  await assert.rejects(provider.load(), /disposed/);
});
test('a stale registry error cannot clear a newer pending theme load', async () => {
  const provider = new PreviewProvider({});
  const loads = [];
  provider.createRegistry = () => new Promise((resolve, reject) => loads.push({ resolve, reject }));
  const first = provider.load();
  provider.invalidate();
  const current = provider.load();
  loads[0].reject(new Error('old load failed'));
  await assert.rejects(first, /old load failed/);
  const shared = provider.load();
  assert.equal(loads.length, 2);
  const registry = { dispose() {} };
  loads[1].resolve({ registry });
  assert.equal((await current).registry, registry);
  assert.equal((await shared).registry, registry);
  provider.dispose();
});
test('theme includes and user-specific rules override base tokens', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jb-theme-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(root, 'base.json'),
    '// jsonc theme\n{"tokenColors":[{"scope":"string","settings":{"foreground":"#ff0000"}}]}'
  );
  await fs.writeFile(
    path.join(root, 'child.json'),
    ' {"include":"./base.json","tokenColors":[{"scope":"keyword","settings":{"foreground":"#00ff00"}}]}'
  );
  assert.equal((await readTheme(path.join(root, 'child.json'))).length, 2);
  const rules = themeRules({ strings: '#111111', '[Custom]': { strings: '#222222' } }, 'Custom');
  assert.equal(rules.at(-1).settings.foreground, '#222222');
});

test('token color customizations use VS Code scopes, wildcard selectors and precedence', () => {
  const rules = themeRules(
    {
      keywords: '#111111',
      '[*Dark*]': {
        textMateRules: [{ scope: 'keyword.control', settings: { foreground: '#333333' } }]
      },
      '[Default*][Other Theme]': {
        keywords: '#222222',
        comments: { foreground: '#444444', fontStyle: 'italic' }
      },
      '[*Light]': { numbers: '#555555' }
    },
    'Default Dark Modern'
  );
  assert.deepEqual(
    rules.filter((rule) => rule.scope === 'keyword.control').map((rule) => rule.settings.foreground),
    ['#111111', '#222222', '#333333']
  );
  assert.ok(
    rules.some((rule) => rule.scope === 'storage.type' && rule.settings.foreground === '#222222')
  );
  assert.ok(
    rules.some(
      (rule) => rule.scope === 'punctuation.definition.comment' && rule.settings.fontStyle === 'italic'
    )
  );
  assert.ok(!rules.some((rule) => rule.settings.foreground === '#555555'));
});
test('preview tokenizes grammar, retains exact match ranges and treats HTML as text', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jb-grammar-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(root, 'grammar.json'),
    JSON.stringify({
      scopeName: 'source.fixture',
      patterns: [
        { name: 'string.quoted', match: '"[^"\\n]*"' },
        { name: 'keyword.control', match: '\\bconst\\b' }
      ]
    })
  );
  await fs.writeFile(
    path.join(root, 'theme.json'),
    JSON.stringify({
      tokenColors: [
        { scope: 'keyword', settings: { foreground: '#FF0000' } },
        { scope: 'string', settings: { foreground: '#00FF00' } }
      ]
    })
  );
  const v = {
    workspace: {
      getConfiguration(section) {
        return {
          get(key, fallback) {
            return section === 'workbench' ? 'Custom' : fallback;
          }
        };
      },
      asRelativePath() {
        return 'a.js';
      }
    },
    extensions: {
      all: [
        {
          extensionPath: root,
          packageJSON: {
            contributes: {
              grammars: [
                { scopeName: 'source.fixture', language: 'javascript', path: 'grammar.json' }
              ],
              themes: [{ id: 'Custom', path: 'theme.json' }]
            }
          }
        }
      ]
    }
  };
  const provider = new PreviewProvider(v);
  t.after(() => provider.dispose());
  const result = {
    id: 'one',
    range: { start: { line: 0, character: 7 }, end: { line: 0, character: 10 } }
  };
  const output = await provider.render(
    textDocument({ toString: () => 'file:///a.js' }, 'const x = "<script>";',
      { fileName: '/a.js', languageId: 'javascript' }),
    result,
    [result]
  );
  assert.ok(output.lines[0].tokens.some((token) => token.color === '#FF0000'));
  assert.equal(output.lines[0].tokens.map((token) => token.text).join(''), 'const x = "<script>";');
  assert.equal(output.lines[0].highlights[0].start, 7);
});

test('legacy default theme ids and localized manifest labels resolve to their theme files', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jb-theme-alias-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(root, 'theme.json'),
    JSON.stringify({ tokenColors: [{ scope: 'keyword', settings: { foreground: '#00ff00' } }] })
  );
  await fs.writeFile(
    path.join(root, 'package.nls.json'),
    JSON.stringify({ themeLabel: 'Localized Theme' })
  );
  let selected = 'Default Light Modern';
  const v = {
    workspace: {
      getConfiguration(section) {
        return {
          get(key, fallback) {
            return section === 'workbench' ? selected : fallback;
          }
        };
      }
    },
    extensions: {
      all: [
        {
          extensionPath: root,
          packageJSON: {
            contributes: {
              themes: [
                { id: 'Light Modern', path: 'theme.json' },
                { label: '%themeLabel%', path: 'theme.json' }
              ]
            }
          }
        }
      ]
    }
  };
  const provider = new PreviewProvider(v);
  t.after(() => provider.dispose());
  assert.equal((await provider.load()).foundTheme, true);
  provider.invalidate();
  selected = 'Localized Theme';
  assert.equal((await provider.load()).foundTheme, true);
});

test('grammar injections target descendants and match highlights survive missing theme colors', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jb-injection-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(root, 'grammar.json'),
    JSON.stringify({ scopeName: 'source.fixture.embedded', patterns: [] })
  );
  await fs.writeFile(
    path.join(root, 'injection.json'),
    JSON.stringify({
      scopeName: 'injection.fixture',
      injectionSelector: 'L:source.fixture.embedded',
      patterns: [{ name: 'keyword.control', match: 'INJECT' }]
    })
  );
  const v = {
    workspace: {
      getConfiguration(section) {
        return {
          get(key, fallback) {
            if (section === 'workbench') return 'Client Theme';
            if (key === 'tokenColorCustomizations') return { keywords: '#FF0000' };
            return fallback;
          }
        };
      },
      asRelativePath() {
        return 'a.fixture';
      }
    },
    extensions: {
      all: [
        {
          extensionPath: root,
          packageJSON: {
            contributes: {
              grammars: [
                { scopeName: 'source.fixture.embedded', language: 'fixture', path: 'grammar.json' },
                { scopeName: 'injection.fixture', injectTo: ['source.fixture'], path: 'injection.json' }
              ]
            }
          }
        }
      ]
    }
  };
  const provider = new PreviewProvider(v);
  t.after(() => provider.dispose());
  const result = {
    id: 'one',
    range: { start: { line: 0, character: 1 }, end: { line: 0, character: 4 } }
  };
  const output = await provider.render(
    textDocument({ toString: () => 'file:///a.fixture' }, 'INJECT',
      { fileName: '/a.fixture', languageId: 'fixture' }),
    result,
    [result]
  );
  assert.equal(output.lines[0].tokens[0].color, '#FF0000');
  assert.deepEqual(output.lines[0].highlights, [{ start: 1, end: 4, selected: true }]);
  assert.match(output.note, /Active theme unavailable/);
});

test('overlapping previews reuse only completed TextMate work and rebuild highlights', async () => {
  const calls = [];
  const f = tokenLimitFixture((text, state) => {
    calls.push(text);
    return { tokens: new Uint32Array([0, 2 << 15]), ruleStack: { text } };
  });
  const resources = await f.provider.load();
  const grammar = await resources.registry.loadGrammar();
  resources.registry.loadGrammar = async () => grammar;
  f.provider.load = async () => resources;
  f.document.text = Array.from({ length: 200 }, (_, i) => 'line ' + i).join('\n');
  const row = line => ({ id: String(line), range: {
    start: { line, character: 0 }, end: { line, character: 4 }
  } });
  const rows = [row(50), row(51)];
  await f.provider.render(f.document, rows[0], rows);
  assert.equal(calls.length, 85);
  const output = await f.provider.render(f.document, rows[1], rows);
  assert.equal(calls.length, 86);
  assert.equal(output.lines.find(line => line.number === 51).highlights[0].selected, false);
  assert.equal(output.lines.find(line => line.number === 52).highlights[0].selected, true);
  f.document.version++;
  await f.provider.render(f.document, rows[0], rows);
  assert.equal(calls.length, 171);
  f.provider.invalidate();
  await f.provider.render(f.document, rows[0], rows);
  assert.equal(calls.length, 256);
  f.document.text = 'different';
  const edited = await f.provider.render(f.document, row(0), []);
  assert.equal(calls.at(-1), 'different');
  assert.equal(edited.lines[0].tokens[0].text, 'different');
  f.provider.dispose();
  assert.equal(f.provider.syntax, undefined);
});

test('a timed-out parse is retried on the next render without reusing its incomplete state', async () => {
  let attempts = 0;
  const partial = {};
  const f = tokenLimitFixture((text, state) => {
    assert.notEqual(state, partial);
    attempts++;
    return { stoppedEarly: attempts < 3, ruleStack: attempts < 3 ? partial : {}, tokens: new Uint32Array([0, 0]) };
  });
  const resources = await f.provider.load(), grammar = await resources.registry.loadGrammar();
  resources.registry.loadGrammar = async () => grammar;
  f.provider.load = async () => resources;
  assert.equal((await f.provider.render(f.document, f.result)).retrySyntax, true);
  assert.equal((await f.provider.render(f.document, f.result)).retrySyntax, false);
  assert.equal(attempts, 4);
  f.provider.dispose();
});

test('syntax cache caps line count and bytes, and long lines stay plain without a retry', async () => {
  const f = tokenLimitFixture(() => ({ stoppedEarly: false, tokens: new Uint32Array([0, 0]), ruleStack: {} }));
  const resources = await f.provider.load(), grammar = await resources.registry.loadGrammar();
  resources.registry.loadGrammar = async () => grammar;
  f.provider.load = async () => resources;
  f.document.text = 'short\n'.repeat(300);
  const row = { ...f.result, range: { start: { line: 250, character: 0 }, end: { line: 250, character: 2 } } };
  await f.provider.render(f.document, row);
  assert.equal(f.provider.syntax.entries.size, 128);
  grammar.tokenizeLine2 = () => ({ stoppedEarly: false, tokens: new Uint32Array(4096), ruleStack: {} });
  f.document.version++;
  await f.provider.render(f.document, row);
  assert.ok(f.provider.syntax.entries.size <= 16);
  assert.ok(f.provider.syntax.bytes <= 256 * 1024);
  f.document.text = 'x'.repeat(20000);
  const plain = await f.provider.render(f.document, f.result);
  assert.equal(plain.retrySyntax, false);
  assert.match(plain.note, /tokenization limit/);
  f.provider.dispose();
});

test('a modal retries timed-out syntax once and drops obsolete retries', async t => {
  const { SearchController } = require('../src/controller');
  for (const obsolete of [false, true]) {
    await t.test(obsolete ? 'document changed' : 'still selected', async () => {
      const controller = Object.create(SearchController.prototype);
      const document = { version: 1 }, sent = [], first = Promise.withResolvers();
      const match = { id: 'match', uri: 'file:///sample.js', source: 'snapshot' };
      const session = { id: 's', generation: 4, previewRevision: 0, results: [match],
        panels: new Set([{ webview: { postMessage(message) {
          sent.push(message);
          first.resolve();
        } } }]) };
      Object.assign(controller, {
        sessions: new Map([[session.id, session]]),
        v: { Uri: { parse: uri => uri } },
        openDocument: async () => document,
        notify() {}, snapshotLimit: () => 4096,
        preview: { render: async () => ({ retrySyntax: true, lines: [] }) }
      });
      const selecting = controller.select(session, 'match');
      await first.promise;
      if (obsolete) document.version++;
      await selecting;
      assert.equal(sent.length, obsolete ? 1 : 2);
      if (!obsolete) assert.equal(sent[1].preview.preserveScroll, true);
    });
  }
});
