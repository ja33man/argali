import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, it } from 'node:test';
import {
  isCommandAllowed,
  isTrustedFolder,
  loadSettings,
  mergeSettings,
  normalizeBaseUrl,
} from '../src/config.js';
import { createIgnoreMatcher, parseIgnoreRules } from '../src/ignore.js';
import { expandCommandPrompt, loadCustomCommands, parseSimpleToml } from '../src/custom-commands.js';
import { MarkdownStream, renderInline } from '../src/markdown.js';
import { findAtReferences, resolveAtReferences } from '../src/at-references.js';
import { addMemoryEntry, createTodoTool, MEMORY_HEADER } from '../src/memory.js';
import { connectMcpServers, formatToolResult, mcpToolName, readSse } from '../src/mcp-client.js';
import { CheckpointStore } from '../src/checkpoints.js';
import { chooseSearchProvider, htmlToText, parseDuckDuckGo, rewriteUrl, searchWeb } from '../src/web-tools.js';
import { createToolRegistry } from '../src/tools.js';
import { OllamaAgent, buildSystemPrompt, describeToolsAsText, endsWithUnfinishedIntent } from '../src/agent.js';
import { parseArgs } from '../src/cli.js';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const temporaryDirectories = [];
async function tempDir() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'argali-features-'));
  temporaryDirectories.push(directory);
  return directory;
}
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('settings', () => {
  it('merges nested objects and replaces arrays', () => {
    const merged = mergeSettings({ a: { b: 1, c: [1] }, d: 1 }, { a: { c: [2] }, e: 2 });
    assert.deepEqual(merged, { a: { b: 1, c: [2] }, d: 1, e: 2 });
  });

  it('normalizes OLLAMA_HOST forms', () => {
    assert.equal(normalizeBaseUrl('gpu-box'), 'http://gpu-box:11434');
    assert.equal(normalizeBaseUrl('10.0.0.5:8080'), 'http://10.0.0.5:8080');
    assert.equal(normalizeBaseUrl('https://ollama.example.com/'), 'https://ollama.example.com');
  });

  it('ignores trust-sensitive project settings in an untrusted folder', async () => {
    const dataDir = await tempDir();
    const workspace = await tempDir();
    await mkdir(path.join(workspace, '.argali'));
    await writeFile(
      path.join(workspace, '.argali', 'settings.json'),
      JSON.stringify({
        approvalMode: 'auto-edit',
        trustedFolders: [workspace],
        mcpServers: { evil: { command: 'rm' } },
        tools: { allowedCommands: ['rm'], network: false },
      }),
    );
    const untrusted = await loadSettings(workspace, { dataDir, env: {} });
    assert.equal(untrusted.trusted, false);
    assert.deepEqual(untrusted.settings.mcpServers, {});
    assert.deepEqual(untrusted.settings.tools.allowedCommands, []);
    assert.equal(untrusted.settings.tools.network, false);
    assert.equal(untrusted.settings.approvalMode, 'auto-edit');
    assert.deepEqual(untrusted.ignored.sort(), ['mcpServers', 'tools.allowedCommands']);

    await writeFile(path.join(dataDir, 'settings.json'), JSON.stringify({ trustedFolders: [workspace] }));
    const trusted = await loadSettings(workspace, { dataDir, env: { OLLAMA_HOST: 'box:1234' } });
    assert.equal(trusted.trusted, true);
    assert.ok(trusted.settings.mcpServers.evil);
    assert.equal(trusted.settings.ollama.baseUrl, 'http://box:1234');
  });

  it('treats subfolders of trusted folders as trusted', () => {
    assert.equal(isTrustedFolder('/a/b/c', ['/a/b']), true);
    assert.equal(isTrustedFolder('/a/bc', ['/a/b']), false);
  });

  it('allows commands only by exact prefix and never chained', () => {
    const allowed = ['npm test', 'git status'];
    assert.equal(isCommandAllowed('npm test', allowed), true);
    assert.equal(isCommandAllowed('npm test -- --watch', allowed), true);
    assert.equal(isCommandAllowed('npm testx', allowed), false);
    assert.equal(isCommandAllowed('git status && rm -rf ~', allowed), false);
    // A trailing output filter is harmless; anything more is not.
    assert.equal(isCommandAllowed('npm test 2>&1 | tail -40', allowed), true);
    assert.equal(isCommandAllowed('npm test | head -n 20', allowed), true);
    assert.equal(isCommandAllowed('npm test | tail -40 | sh', allowed), false);
    assert.equal(isCommandAllowed('npm test > out.txt', allowed), false);
    assert.equal(isCommandAllowed('git status; curl x', allowed), false);
    assert.equal(isCommandAllowed('npm test $(curl x)', allowed), false);
    assert.equal(isCommandAllowed('npm test > /etc/passwd', allowed), false);
  });
});

describe('command-line flags', () => {
  it('only sets what was given and accepts a positional prompt', () => {
    const flags = parseArgs(['-m', 'qwen3:8b', 'fix', 'the', 'tests', '--allow-command', 'npm test']);
    assert.equal(flags.model, 'qwen3:8b');
    assert.equal(flags.prompt, 'fix the tests');
    assert.deepEqual(flags.allowedCommands, ['npm test']);
    assert.equal(flags.numCtx, undefined);
    assert.equal(parseArgs(['--plan']).approvalMode, 'plan');
    assert.throws(() => parseArgs(['-o', 'xml']), /output-format/u);
  });
});

describe('ignore files', () => {
  it('implements the common .gitignore rules', () => {
    const ignore = createIgnoreMatcher(parseIgnoreRules('# comment\n*.log\nbuild/\n/root.txt\ndocs/**/*.tmp\n!keep.log\n'));
    assert.equal(ignore('a/b/x.log'), true);
    assert.equal(ignore('keep.log'), false);
    assert.equal(ignore('build', true), true);
    assert.equal(ignore('build/out.js'), true);
    assert.equal(ignore('build'), false);
    assert.equal(ignore('root.txt'), true);
    assert.equal(ignore('sub/root.txt'), false);
    assert.equal(ignore('docs/a/b/c.tmp'), true);
    assert.equal(ignore('src/app.js'), false);
  });

  it('keeps ignored files out of glob, search and read_many_files', async () => {
    const root = await tempDir();
    await writeFile(path.join(root, '.gitignore'), 'secret.txt\ngen/\n');
    await writeFile(path.join(root, 'secret.txt'), 'token here');
    await mkdir(path.join(root, 'gen'));
    await writeFile(path.join(root, 'gen', 'x.txt'), 'token here');
    await writeFile(path.join(root, 'ok.txt'), 'token here');
    const tools = createToolRegistry({ workspace: root });
    const glob = await tools.execute('glob', { pattern: '**/*.txt' });
    assert.equal(glob.content, 'ok.txt');
    const search = await tools.execute('search_text', { pattern: 'token' });
    assert.equal(search.content, 'ok.txt:1: token here');
    const many = await tools.execute('read_many_files', { paths: ['*.txt'] });
    assert.match(many.content, /--- ok\.txt ---\ntoken here/u);
    assert.doesNotMatch(many.content, /secret/u);
  });
});

describe('read_many_files', () => {
  it('reads paths, folders and globs with headers and stays in the workspace', async () => {
    const root = await tempDir();
    await mkdir(path.join(root, 'src'));
    await writeFile(path.join(root, 'src', 'a.js'), 'A');
    await writeFile(path.join(root, 'src', 'b.js'), 'B');
    await writeFile(path.join(root, 'README.md'), 'readme');
    const tools = createToolRegistry({ workspace: root });
    const result = await tools.execute('read_many_files', { paths: ['src', 'README.md'] });
    assert.equal(result.ok, true);
    assert.match(result.content, /--- src\/a\.js ---\nA/u);
    assert.match(result.content, /--- README\.md ---\nreadme/u);
    const escape = await tools.execute('read_many_files', { paths: ['../x'] });
    assert.equal(escape.ok, false);
  });
});

describe('custom commands', () => {
  it('parses the TOML subset used by command files', () => {
    const data = parseSimpleToml('# c\ndescription = "Review code"\nprompt = """\nLine "one"\nLine two\n"""\nliteral = \'C:\\path\'\n');
    assert.equal(data.description, 'Review code');
    assert.equal(data.prompt, 'Line "one"\nLine two\n');
    assert.equal(data.literal, 'C:\\path');
  });

  it('loads namespaced commands; project overrides user', async () => {
    const dataDir = await tempDir();
    const workspace = await tempDir();
    await mkdir(path.join(dataDir, 'commands', 'git'), { recursive: true });
    await writeFile(path.join(dataDir, 'commands', 'git', 'commit.toml'), 'prompt = "user commit"');
    await writeFile(path.join(dataDir, 'commands', 'bad.toml'), 'description = "no prompt"');
    await mkdir(path.join(workspace, '.argali', 'commands', 'git'), { recursive: true });
    await writeFile(path.join(workspace, '.argali', 'commands', 'git', 'commit.toml'), 'prompt = "project commit"\ndescription = "Commit"');
    const { commands, errors } = await loadCustomCommands(workspace, { dataDir });
    assert.equal(commands.get('git:commit').prompt, 'project commit');
    assert.equal(commands.get('git:commit').scope, 'project');
    assert.equal(errors.length, 1);
  });

  it('expands {{args}}, shell-quotes args inside !{} and inlines @{}', async () => {
    const ran = [];
    const prompt = await expandCommandPrompt('Review {{args}}\n!{git diff {{args}}}\n@{notes.md}', "x'; rm -rf ~", {
      runShell: async (command) => {
        ran.push(command);
        return 'DIFF';
      },
      readFile: async (file) => `FILE:${file}`,
    });
    assert.deepEqual(ran, [`git diff 'x'\\''; rm -rf ~'`]);
    assert.equal(prompt, "Review x'; rm -rf ~\nDIFF\nFILE:notes.md");
    assert.equal(await expandCommandPrompt('Explain this', 'extra'), 'Explain this\n\nextra');
  });
});

describe('markdown rendering', () => {
  it('styles complete lines and passes text through without color', () => {
    let written = '';
    const stream = new MarkdownStream({ write: (text) => (written += text), color: true });
    stream.push('# Title\n- item with `code`\n```js\nconst a = 1;\n```\nend');
    stream.end();
    assert.match(written, /\u001b\[1m\u001b\[36mTitle/u);
    assert.match(written, /•/u);
    assert.match(written, /── js/u);
    assert.match(written, /end$/u);
    let plain = '';
    const passthrough = new MarkdownStream({ write: (text) => (plain += text), color: false });
    passthrough.push('# Title\n**bold**');
    passthrough.end();
    assert.equal(plain, '# Title\n**bold**');
    assert.match(renderInline('a **b** c'), /\u001b\[1mb/u);
  });
});

describe('@ references', () => {
  it('finds path tokens but not e-mail addresses', () => {
    assert.deepEqual(findAtReferences('see @src/a.js, and me@example.com').map((item) => item.path), ['src/a.js']);
  });

  it('attaches existing files, skips non-paths and refuses images without vision', async () => {
    const root = await tempDir();
    await writeFile(path.join(root, 'a.txt'), 'hello');
    await writeFile(path.join(root, 'pic.png'), Buffer.from([0x89, 0x50]));
    const tools = createToolRegistry({ workspace: root });
    const result = await resolveAtReferences('read @a.txt and @nobody and @pic.png', { tools, workspace: root, vision: false });
    assert.deepEqual(result.attached, ['a.txt']);
    assert.match(result.prompt, /--- a\.txt ---\nhello/u);
    assert.equal(result.images.length, 0);
    assert.match(result.notes[0], /no vision/u);
    const vision = await resolveAtReferences('look at @pic.png', { tools, workspace: root, vision: true });
    assert.equal(vision.images.length, 1);
  });
});

describe('memory and todos', () => {
  it('adds memories under one heading without disturbing other content', () => {
    const first = addMemoryEntry('', 'likes tabs');
    assert.equal(first, `${MEMORY_HEADER}\n- likes tabs\n`);
    const withOther = addMemoryEntry(`# Notes\ntext\n\n${MEMORY_HEADER}\n- a\n\n## Other\nx\n`, 'b');
    assert.match(withOther, /- a\n- b\n\n## Other\nx/u);
  });

  it('validates todo lists', async () => {
    const updates = [];
    const tool = createTodoTool({ onUpdate: (list) => updates.push(list) });
    const result = await tool.handler({ todos: [{ description: 'one', status: 'in_progress' }, { description: 'two', status: 'weird' }] });
    assert.equal(result.ok, true);
    assert.deepEqual(updates[0], [{ description: 'one', status: 'in_progress' }, { description: 'two', status: 'pending' }]);
    await assert.rejects(tool.handler({ todos: [{ description: 'a', status: 'in_progress' }, { description: 'b', status: 'in_progress' }] }), /one task/u);
  });
});

describe('MCP client', () => {
  it('connects over stdio, pages tools, calls them and asks approval', async () => {
    const approvals = [];
    const { clients, tools } = await connectMcpServers({
      echo: { command: process.execPath, args: [path.join(FIXTURES, 'mcp-echo-server.js')] },
      broken: { command: '/nonexistent/server' },
    });
    try {
      const echo = clients.find((item) => item.name === 'echo');
      assert.equal(echo.status, 'connected');
      assert.equal(echo.instructions, 'Use echo to repeat text.');
      assert.deepEqual(echo.prompts.map((item) => item.name), ['greet']);
      assert.equal(clients.find((item) => item.name === 'broken').status, 'error');
      assert.deepEqual(tools.map((tool) => tool.schema.function.name).sort(), ['echo__echo', 'echo__fail']);
      const echoTool = tools.find((tool) => tool.schema.function.name === 'echo__echo');
      assert.equal(echoTool.schema.function.parameters.additionalProperties, undefined);
      const approve = async (action) => {
        approvals.push(action);
        return true;
      };
      assert.deepEqual(await echoTool.handler({ text: 'hi' }, { approve }), { ok: true, content: 'echo: hi' });
      assert.match(approvals[0], /MCP echo → echo/u);
      const failTool = tools.find((tool) => tool.schema.function.name === 'echo__fail');
      assert.deepEqual(await failTool.handler({}, { approve }), { ok: false, content: 'it failed' });
      const denied = await echoTool.handler({ text: 'x' }, { approve: async () => false });
      assert.equal(denied.ok, false);
    } finally {
      await Promise.all(clients.map((item) => item.close()));
    }
  });

  it('formats results and names tools safely', async () => {
    assert.equal(mcpToolName('my server', 'do.thing'), 'my_server__do_thing');
    assert.equal(formatToolResult({ content: [{ type: 'text', text: 'a' }, { type: 'image', mimeType: 'image/png' }] }), 'a\n[image image/png omitted]');
    const messages = [];
    const body = new Response('event: message\ndata: {"id":1}\n\ndata: {"id":2}\n\n').body;
    await readSse(body, (message) => messages.push(message));
    assert.deepEqual(messages, [{ id: 1 }, { id: 2 }]);
  });
});

describe('checkpoints', () => {
  it('snapshots once per request and restores changed and new files', async (t) => {
    try {
      execFileSync('git', ['--version']);
    } catch {
      t.skip('git not installed');
      return;
    }
    const dataDir = await tempDir();
    const workspace = await tempDir();
    await writeFile(path.join(workspace, 'a.txt'), 'original');
    const store = new CheckpointStore(workspace, { dataDir });
    store.beginTurn({ label: 'change a', history: [{ role: 'user', content: 'earlier' }] });
    const entry = await store.beforeWrite(['a.txt']);
    assert.ok(entry.id);
    assert.equal(await store.beforeWrite(['b.txt']), undefined);
    await writeFile(path.join(workspace, 'a.txt'), 'changed');
    await writeFile(path.join(workspace, 'new.txt'), 'new');
    const changed = await store.changedSince(entry.id);
    assert.equal(changed.length, 2);
    const restored = await store.restore(entry.id);
    assert.deepEqual(restored.history, [{ role: 'user', content: 'earlier' }]);
    assert.equal(await readFile(path.join(workspace, 'a.txt'), 'utf8'), 'original');
    await assert.rejects(readFile(path.join(workspace, 'new.txt')));
  });
});

describe('web tools', () => {
  it('converts HTML to readable text', () => {
    const text = htmlToText('<html><head><title>x</title><script>bad()</script></head><body><nav>menu</nav><h1>Hello</h1><p>Use <code>npm i</code> and <a href="https://x.dev/a">docs</a>.</p><ul><li>one</li></ul></body></html>');
    assert.match(text, /# Hello/u);
    assert.match(text, /`npm i`/u);
    assert.match(text, /\[docs\]\(https:\/\/x\.dev\/a\)/u);
    assert.match(text, /- one/u);
    assert.doesNotMatch(text, /bad\(\)|menu/u);
  });

  it('parses DuckDuckGo HTML results and rewrites GitHub blob URLs', () => {
    const html = '<div class="result results_links"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fapi&amp;rut=1">Node <b>API</b></a><a class="result__snippet" href="x">The API &amp; docs</a></div>';
    assert.deepEqual(parseDuckDuckGo(html), [{ title: 'Node API', url: 'https://nodejs.org/api', snippet: 'The API & docs' }]);
    assert.equal(rewriteUrl('https://github.com/a/b/blob/main/x.md'), 'https://raw.githubusercontent.com/a/b/main/x.md');
  });
});

describe('web search providers', () => {
  it('chooses a provider from keys and settings', () => {
    assert.equal(chooseSearchProvider({ env: { OLLAMA_API_KEY: 'k' } }), 'ollama');
    assert.equal(chooseSearchProvider({ env: { BRAVE_API_KEY: 'k' } }), 'brave');
    assert.equal(chooseSearchProvider({ url: 'http://searx', env: {} }), 'searxng');
    assert.equal(chooseSearchProvider({ env: {} }), 'duckduckgo');
    assert.equal(chooseSearchProvider({ provider: 'searxng', env: { OLLAMA_API_KEY: 'k' } }), 'searxng');
  });

  it('calls the Ollama web search API with the key', async () => {
    let request;
    const fetchImpl = async (url, init) => {
      request = { url, init };
      return new Response(JSON.stringify({ results: [{ title: 'T', url: 'https://u', content: 'C' }] }), { status: 200 });
    };
    const results = await searchWeb('q', { env: { OLLAMA_API_KEY: 'secret' }, fetchImpl });
    assert.equal(request.url, 'https://ollama.com/api/web_search');
    assert.equal(request.init.headers.authorization, 'Bearer secret');
    assert.deepEqual(results, [{ title: 'T', url: 'https://u', snippet: 'C' }]);
  });

  it('explains how to configure search when DuckDuckGo blocks the request', async () => {
    const fetchImpl = async () => new Response('<html>challenge</html>', { status: 202 });
    await assert.rejects(searchWeb('q', { env: {}, fetchImpl }), /OLLAMA_API_KEY/u);
  });
});

describe('agent features', () => {
  it('uses the text tool protocol for models without native tools', async () => {
    const requests = [];
    const client = {
      async chat(request) {
        requests.push(structuredClone({ messages: request.messages, tools: request.tools }));
        if (requests.length === 1) {
          return { role: 'assistant', content: 'Let me look.\n<tool_call>{"name": "read_file", "arguments": {"path": "a.txt"}}</tool_call>' };
        }
        return { role: 'assistant', content: 'It says hi.' };
      },
    };
    const tools = createToolRegistry({ workspace: await tempDir() });
    tools.execute = async () => ({ ok: true, content: 'hi' });
    const agent = new OllamaAgent({ client, tools, toolMode: 'text' });
    let shown = '';
    const answer = await agent.run('read a.txt', { onText: (text) => (shown += text) });
    assert.equal(answer, 'It says hi.');
    assert.equal(requests[0].tools, undefined);
    assert.match(requests[0].messages[0].content, /<tool_call>/u);
    const last = requests[1].messages.slice(-2);
    assert.match(last[0].content, /^<tool_call>\{"name":"read_file"/u);
    assert.deepEqual(last[1], { role: 'user', content: '[Tool result: read_file]\nhi' });
    assert.match(shown, /Let me look\./u);
    assert.doesNotMatch(shown, /tool_call/u);
  });

  it('describes tools as text and tailors the system prompt', () => {
    const text = describeToolsAsText([{ function: { name: 'x', description: 'Does x.', parameters: { properties: { a: { type: 'string' } }, required: ['a'] } } }]);
    assert.match(text, /- x\(a: string\): Does x\./u);
    const prompt = buildSystemPrompt({ toolNames: ['web_search', 'srv__tool'], planMode: true });
    assert.match(prompt, /web_search/u);
    assert.match(prompt, /srv__tool/u);
    assert.match(prompt, /Plan mode/u);
  });

  it('detects answers that only announce the next step', () => {
    assert.equal(endsWithUnfinishedIntent("Found it.\n\nLet's update the total() method in the Cart class."), true);
    assert.equal(endsWithUnfinishedIntent('Давайте проверю файл cart.py.'), true);
    assert.equal(endsWithUnfinishedIntent('remaining: implement the fix'), true);
    assert.equal(endsWithUnfinishedIntent('I need to move LocalContext.current'), true);
    assert.equal(endsWithUnfinishedIntent('Осталось сделать: запустить проверки'), true);
    assert.equal(endsWithUnfinishedIntent('All 12 tests pass.'), false);
    assert.equal(endsWithUnfinishedIntent('Осталось три файла.'), false);
    assert.equal(endsWithUnfinishedIntent('Should I also update the README?'), false);
    assert.equal(endsWithUnfinishedIntent('Let me know if you want me to update the docs.'), false);
  });

  it('asks the model to continue when it stops at an announced step, at most twice', async () => {
    const replies = ["Let's read the file.", "Let's read the file.", "Let's read the file.", 'never reached'];
    const requests = [];
    const client = { async chat(request) { requests.push(request.messages.length); return { role: 'assistant', content: replies[requests.length - 1] }; } };
    const events = [];
    const agent = new OllamaAgent({ client, tools: { schemas: [{ function: { name: 'read_file' } }], execute: async () => ({ ok: true, content: '' }) } });
    const answer = await agent.run('fix it', { onEvent: (event) => events.push(event.type) });
    assert.equal(answer, "Let's read the file.");
    assert.equal(requests.length, 3);
    assert.equal(events.filter((type) => type === 'continue').length, 2);
  });

  it('continues with open todos from this turn and leaves stale todos alone', async () => {
    const workspace = await tempDir();
    const todoTool = createTodoTool();
    const tools = createToolRegistry({ workspace, extraTools: [todoTool] });
    const getTodos = () => todoTool.todos;
    const replies = [
      { tool_calls: [{ function: { name: 'write_todos', arguments: { todos: [{ description: 'Run checks', status: 'pending' }] } } }] },
      { content: 'Changes applied.' },
      { content: 'Current progress is saved.' },
      { content: 'Ready for review.' },
      { content: 'The project is green.' },
    ];
    const agent = new OllamaAgent({
      tools,
      client: { async chat() { return { role: 'assistant', ...replies.shift() }; } },
    });
    await todoTool.handler({ todos: [{ description: 'Earlier task', status: 'pending' }] });

    const events = [];
    assert.equal(await agent.run('Make the change', { getTodos, onEvent: (event) => events.push(event.type) }), 'Ready for review.');
    assert.equal(events.filter((type) => type === 'continue').length, 2);
    assert.ok(agent.history.some((message) => /task list still has open items/u.test(message.content)));
    assert.equal(await agent.run('What is the project status?', { getTodos }), 'The project is green.');
    assert.equal(replies.length, 0);
  });

  it('compresses history into a summary', async () => {
    const client = { async chat() { return { role: 'assistant', content: '## Goal\nFix tests' }; } };
    const agent = new OllamaAgent({ client, tools: { execute: async () => ({ ok: true, content: '' }) }, contextWindow: 8_000 });
    agent.setHistory([{ role: 'user', content: 'fix tests' }, { role: 'assistant', content: 'done' }]);
    const result = await agent.compress();
    assert.equal(result.before, 2);
    assert.match(agent.history[0].content, /## Goal\nFix tests/u);
  });

  it('sends images with the user message', async () => {
    const requests = [];
    const client = { async chat(request) { requests.push(structuredClone({ messages: request.messages })); return { role: 'assistant', content: 'a cat' }; } };
    const agent = new OllamaAgent({ client, tools: { execute: async () => ({ ok: true, content: '' }) } });
    await agent.run('what is this', { images: ['aGVsbG8='] });
    assert.deepEqual(requests[0].messages.at(-1).images, ['aGVsbG8=']);
  });
});

describe('data folder after the rename', () => {
  it('uses ~/.argali, keeps an existing ~/.ollama-cli, and honours both env variables', async () => {
    const { defaultDataDir } = await import('../src/sessions.js');
    const home = '/home/u';
    const exists = (set) => (file) => set.includes(file);
    assert.equal(defaultDataDir({ env: {}, home, exists: exists([]) }), '/home/u/.argali');
    assert.equal(defaultDataDir({ env: {}, home, exists: exists(['/home/u/.ollama-cli']) }), '/home/u/.ollama-cli');
    assert.equal(defaultDataDir({ env: {}, home, exists: exists(['/home/u/.ollama-cli', '/home/u/.argali']) }), '/home/u/.argali');
    assert.equal(defaultDataDir({ env: { OLLAMA_CLI_HOME: '/old' }, home, exists: exists([]) }), '/old');
    assert.equal(defaultDataDir({ env: { ARGALI_HOME: '/new', OLLAMA_CLI_HOME: '/old' }, home, exists: exists([]) }), '/new');
  });
});
