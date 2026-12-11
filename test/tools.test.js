import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createToolRegistry } from '../src/tools.js';

const temporaryDirectories = [];

async function workspace() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'argali-test-'));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe('workspace tools', () => {
  it('lists and reads only files inside the selected workspace', async () => {
    const root = await workspace();
    await writeFile(path.join(root, 'notes.txt'), 'private note');
    const tools = createToolRegistry({ workspace: root });

    const listing = await tools.execute('list_files', {});
    const read = await tools.execute('read_file', { path: 'notes.txt' });

    assert.equal(listing.ok, true);
    assert.match(listing.content, /notes\.txt/u);
    assert.deepEqual(read, { ok: true, content: 'private note' });
  });

  it('blocks traversal and symlink escapes', async () => {
    const root = await workspace();
    const outside = await workspace();
    await writeFile(path.join(outside, 'secret.txt'), 'outside secret');
    await symlink(outside, path.join(root, 'external'));
    const tools = createToolRegistry({ workspace: root });

    const traversal = await tools.execute('read_file', { path: '../secret.txt' });
    const symlinkEscape = await tools.execute('read_file', {
      path: 'external/secret.txt',
    });

    assert.equal(traversal.ok, false);
    assert.match(traversal.content, /inside the selected workspace/u);
    assert.equal(symlinkEscape.ok, false);
    assert.match(symlinkEscape.content, /outside the selected workspace/u);
  });

  it('does not create directories when file-write permission is denied', async () => {
    const root = await workspace();
    const tools = createToolRegistry({
      workspace: root,
      approve: async () => false,
    });

    const result = await tools.execute('write_file', {
      path: 'new/nested/file.txt',
      content: 'no',
    });

    assert.equal(result.ok, false);
    await assert.rejects(readFile(path.join(root, 'new')));
  });

  it('writes files only after explicit approval', async () => {
    const root = await workspace();
    const actions = [];
    const tools = createToolRegistry({
      workspace: root,
      approve: async (action) => {
        actions.push(action);
        return true;
      },
    });

    const result = await tools.execute('write_file', {
      path: 'src/main.py',
      content: 'print("ok")\n',
    });

    assert.equal(result.ok, true);
    assert.equal(await readFile(path.join(root, 'src/main.py'), 'utf8'), 'print("ok")\n');
    assert.deepEqual(actions, ['Write src/main.py']);
  });

  it('reports malformed arguments and unknown tool names', async () => {
    const root = await workspace();
    const tools = createToolRegistry({ workspace: root });

    const malformed = await tools.execute('read_file', '{"path":');
    const unknown = await tools.execute('web_fetch', {});

    assert.equal(malformed.ok, false);
    assert.match(malformed.content, /not valid JSON/u);
    assert.deepEqual(unknown, { ok: false, content: 'Unknown tool: web_fetch' });
  });

  it('requires permission before invoking the shell command executor', async () => {
    const root = await workspace();
    let invoked = false;
    const tools = createToolRegistry({
      workspace: root,
      approve: async () => false,
      commandExecutor: async () => {
        invoked = true;
        return { exitCode: 0, output: 'unsafe' };
      },
    });

    const result = await tools.execute('run_command', {
      command: 'touch should-not-run',
    });

    assert.equal(result.ok, false);
    assert.match(result.content, /denied/u);
    assert.equal(invoked, false);
  });

  it('requires shell approval and reports the sandbox command result', async () => {
    const root = await workspace();
    const actions = [];
    let executed;
    const tools = createToolRegistry({
      workspace: root,
      approve: async (action) => {
        actions.push(action);
        return true;
      },
      commandExecutor: async (command, workspacePath) => {
        executed = { command, workspacePath };
        return {
          exitCode: 0,
          output: '2 passed',
          timedOut: false,
          outputLimitExceeded: false,
        };
      },
    });

    const result = await tools.execute('run_command', { command: 'pytest -q' });

    assert.equal(result.ok, true);
    assert.match(result.content, /2 passed/u);
    assert.deepEqual(actions, ['Run command: pytest -q']);
    assert.deepEqual(executed, { command: 'pytest -q', workspacePath: root });
  });
});
