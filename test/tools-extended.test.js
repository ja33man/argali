import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createToolRegistry, globToRegExp } from '../src/tools.js';

const temporaryDirectories = [];

async function workspace(files = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'argali-ext-'));
  temporaryDirectories.push(directory);
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(directory, name)), { recursive: true });
    await writeFile(path.join(directory, name), content);
  }
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

const allow = async () => true;

describe('globToRegExp', () => {
  it('supports globstar, braces, and character classes', () => {
    assert.ok(globToRegExp('**/*.py').test('a/b/c.py'));
    assert.ok(globToRegExp('**/*.py').test('c.py'));
    assert.ok(!globToRegExp('*.py').test('a/c.py'));
    assert.ok(globToRegExp('src/**/*.{js,ts}').test('src/x/y.ts'));
    assert.ok(globToRegExp('test_[ab].py').test('test_a.py'));
    assert.ok(!globToRegExp('test_[ab].py').test('test_c.py'));
  });
});

describe('glob and search_text tools', () => {
  it('finds files recursively and skips ignored directories', async () => {
    const root = await workspace({
      'src/app.py': 'x',
      'src/pkg/util.py': 'y',
      'node_modules/dep/index.py': 'z',
      'README.md': 'r',
    });
    const tools = createToolRegistry({ workspace: root });

    const result = await tools.execute('glob', { pattern: '*.py' });

    assert.equal(result.ok, true);
    assert.deepEqual(result.content.split('\n'), ['src/app.py', 'src/pkg/util.py']);
  });

  it('searches file contents with path:line output and include filter', async () => {
    const root = await workspace({
      'a.py': 'def add(a, b):\n    return a + b\n',
      'b.js': 'function add(a, b) { return a + b; }\n',
    });
    const tools = createToolRegistry({ workspace: root });

    const all = await tools.execute('search_text', { pattern: 'add\\(' });
    const filtered = await tools.execute('search_text', { pattern: 'add', include: '*.py' });
    const none = await tools.execute('search_text', { pattern: 'missing_symbol' });
    const invalid = await tools.execute('search_text', { pattern: '(' });

    assert.match(all.content, /^a\.py:1: def add/mu);
    assert.match(all.content, /^b\.js:1: function add/mu);
    assert.doesNotMatch(filtered.content, /b\.js/u);
    assert.match(none.content, /No matches/u);
    assert.equal(invalid.ok, false);
  });
});

describe('read_file paging', () => {
  it('pages large files and accepts numeric strings for offset/limit', async () => {
    const lines = Array.from({ length: 1000 }, (_, i) => `line ${i + 1}`).join('\n');
    const root = await workspace({ 'big.txt': lines });
    const tools = createToolRegistry({ workspace: root });

    const first = await tools.execute('read_file', { path: 'big.txt' });
    const page = await tools.execute('read_file', { path: 'big.txt', offset: '500', limit: '2' });

    assert.match(first.content, /^\[Showing lines 1-400 of 1000/u);
    const tail = await tools.execute('read_file', { path: 'big.txt', offset: -2 });
    assert.equal(tail.content, '[Showing lines 999-1000 of 1000. Use offset/limit to read more.]\nline 999\nline 1000');
    assert.equal(page.content, '[Showing lines 500-501 of 1000. Use offset/limit to read more.]\nline 500\nline 501');
  });
});

describe('edit_file', () => {
  it('replaces a unique snippet after approval with a diff preview', async () => {
    const root = await workspace({ 'm.py': 'def f():\n    return 1\n' });
    const approvals = [];
    const tools = createToolRegistry({
      workspace: root,
      approve: async (summary, info) => {
        approvals.push({ summary, info });
        return true;
      },
    });

    const result = await tools.execute('edit_file', {
      path: 'm.py',
      old_string: '    return 1',
      new_string: '    return 2',
    });

    assert.equal(result.ok, true);
    assert.equal(await readFile(path.join(root, 'm.py'), 'utf8'), 'def f():\n    return 2\n');
    assert.equal(approvals[0].summary, 'Write m.py');
    assert.match(approvals[0].info.details, /^-    return 1$/mu);
    assert.match(approvals[0].info.details, /^\+    return 2$/mu);
  });

  it('rejects ambiguous and missing snippets without writing', async () => {
    const root = await workspace({ 'm.py': 'x = 1\nx = 1\n' });
    const tools = createToolRegistry({ workspace: root, approve: allow });

    const ambiguous = await tools.execute('edit_file', { path: 'm.py', old_string: 'x = 1', new_string: 'x = 2' });
    const missing = await tools.execute('edit_file', { path: 'm.py', old_string: 'y = 1', new_string: 'y = 2' });
    const both = await tools.execute('edit_file', {
      path: 'm.py', old_string: 'x = 1', new_string: 'x = 2', expected_replacements: 2,
    });

    assert.equal(ambiguous.ok, false);
    assert.match(ambiguous.content, /found 2/u);
    assert.equal(missing.ok, false);
    assert.match(missing.content, /not found/u);
    assert.equal(both.ok, true);
    assert.equal(await readFile(path.join(root, 'm.py'), 'utf8'), 'x = 2\nx = 2\n');
  });

  it('tolerates indentation drift when exactly one line window matches', async () => {
    const root = await workspace({
      'm.py': 'class A:\n    def f(self):\n        return 1\n',
    });
    const tools = createToolRegistry({ workspace: root, approve: allow });

    const result = await tools.execute('edit_file', {
      path: 'm.py',
      old_string: 'def f(self):\n    return 1',
      new_string: 'def f(self):\n    return 42',
    });

    assert.equal(result.ok, true, result.content);
    assert.match(result.content, /ignoring whitespace/u);
    assert.equal(
      await readFile(path.join(root, 'm.py'), 'utf8'),
      'class A:\n    def f(self):\n        return 42\n',
    );
  });

  it('does not modify the file when the edit is denied', async () => {
    const root = await workspace({ 'm.py': 'a = 1\n' });
    const tools = createToolRegistry({ workspace: root, approve: async () => false });

    const result = await tools.execute('edit_file', { path: 'm.py', old_string: 'a = 1', new_string: 'a = 2' });

    assert.equal(result.ok, false);
    assert.match(result.content, /denied/u);
    assert.equal(await readFile(path.join(root, 'm.py'), 'utf8'), 'a = 1\n');
  });

  it('creates a new file only with an empty old_string', async () => {
    const root = await workspace();
    const tools = createToolRegistry({ workspace: root, approve: allow });

    const missing = await tools.execute('edit_file', { path: 'n.py', old_string: 'x', new_string: 'y' });
    const created = await tools.execute('edit_file', { path: 'n.py', old_string: '', new_string: 'print(1)\n' });

    assert.equal(missing.ok, false);
    assert.equal(created.ok, true);
    assert.equal(await readFile(path.join(root, 'n.py'), 'utf8'), 'print(1)\n');
  });
});

describe('run_command result bounding', () => {
  it('keeps the head and tail of long output for the model', async () => {
    const root = await workspace();
    const output = `START\n${'x'.repeat(50_000)}\nEND`;
    const tools = createToolRegistry({
      workspace: root,
      approve: allow,
      commandExecutor: async () => ({ exitCode: 1, output, timedOut: false, outputLimitExceeded: false }),
    });

    const result = await tools.execute('run_command', { command: 'pytest' });

    assert.equal(result.ok, false);
    assert.ok(result.content.length < 13_000);
    assert.match(result.content, /START/u);
    assert.match(result.content, /END$/u);
    assert.match(result.content, /omitted/u);
  });

  it('refuses to write context-compaction placeholders into files', async () => {
    const root = await workspace();
    const tools = createToolRegistry({ workspace: root, approve: async () => true });
    const result = await tools.execute('write_file', { path: 'GameTest.kt', content: '...[3400 characters omitted]...' });
    assert.equal(result.ok, false);
    assert.match(result.content, /shortened conversation history/u);
    const fine = await tools.execute('write_file', { path: 'Notes.md', content: 'real text' });
    assert.equal(fine.ok, true);
  });
});

describe('approval with a reason', () => {
  it('passes a policy refusal reason to the model', async () => {
    const root = await workspace({ 'a.txt': 'old' });
    const approve = async () => ({ allowed: false, reason: 'Refused: a.txt is locked.' });
    const tools = createToolRegistry({ workspace: root, approve });
    const write = await tools.execute('write_file', { path: 'a.txt', content: 'new' });
    assert.equal(write.ok, false);
    assert.equal(write.content, 'Refused: a.txt is locked.');
    assert.equal(await readFile(path.join(root, 'a.txt'), 'utf8'), 'old');
    const shell = await tools.execute('run_command', { command: 'echo hi' });
    assert.equal(shell.content, 'Refused: a.txt is locked.');
  });

  it('accepts { allowed: true }', async () => {
    const root = await workspace();
    const tools = createToolRegistry({ workspace: root, approve: async () => ({ allowed: true }) });
    const write = await tools.execute('write_file', { path: 'b.txt', content: 'x' });
    assert.equal(write.ok, true);
  });
});

describe('unusable paths', () => {
  it('refuses a path with a newline or backtick (markdown leaked into the argument) and suggests the clean one', async () => {
    const root = await workspace();
    const tools = createToolRegistry({ workspace: root, approve: allow });
    const result = await tools.execute('write_file', { path: 'src/FooTest.kt`)\n', content: 'x' });
    assert.equal(result.ok, false);
    assert.match(result.content, /control characters or backticks[\s\S]*"src\/FooTest\.kt"/u);
  });
});
