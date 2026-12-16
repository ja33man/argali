import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APPROVAL_MODES, THINK_VALUES, trustFolder } from './config.js';
import { memoryFilePath, saveMemory } from './memory.js';
import { MarkdownStream } from './markdown.js';
import { BuildOrchestrator, PHASES } from './build/orchestrator.js';
import { BuildStore, BUILD_DIR } from './build/store.js';
import { createBuildExecutor } from './build/executor.js';
import { summarizeArgs, summarizeResult } from './summaries.js';

const INIT_PROMPT = `Analyze this project and create a concise ARGALI.md file in the workspace root. It is loaded into every future session as project instructions for an AI coding agent.

Investigate first: list the top-level files, read the README and the build/package manifests (package.json, pyproject.toml, Cargo.toml, go.mod, Makefile, etc.), and look at a few representative source and test files.

ARGALI.md must contain, only where you found evidence:
1. What the project is (2-3 sentences).
2. Exact commands to install dependencies, build, run, lint and test, including how to run a single test.
3. The architecture: main modules and how they fit together.
4. Conventions: language versions, code style, testing patterns, anything non-obvious.

Keep it under 80 lines. Do not invent commands you did not see. If ARGALI.md already exists, improve it instead of replacing useful content. Write it with write_file (or edit_file for an existing file).`;

function copyToClipboard(text) {
  const candidates = process.platform === 'darwin'
    ? [['pbcopy', []]]
    : process.platform === 'win32'
      ? [['clip', []]]
      : [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]];
  return new Promise((resolve, reject) => {
    const attempt = (index) => {
      if (index >= candidates.length) {
        reject(new Error('No clipboard tool found (pbcopy, wl-copy, xclip or xsel)'));
        return;
      }
      const [command, args] = candidates[index];
      const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'] });
      child.once('error', () => attempt(index + 1));
      child.once('close', (code) => (code === 0 ? resolve(command) : attempt(index + 1)));
      child.stdin.end(text);
    };
    attempt(0);
  });
}

function transcriptMarkdown(app) {
  const lines = [`# Session ${app.session.id}`, '', `- Model: ${app.client.model}`, `- Workspace: ${app.workspace}`, `- Exported: ${new Date().toISOString()}`, ''];
  for (const message of app.agent.history) {
    if (message.role === 'user') {
      lines.push('## User', '', message.content, '');
    } else if (message.role === 'assistant') {
      if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
        for (const call of message.tool_calls) {
          lines.push(`> tool call: \`${call.function?.name}\` ${JSON.stringify(call.function?.arguments ?? {}).slice(0, 300)}`, '');
        }
      } else if (message.content) {
        lines.push('## Assistant', '', message.content, '');
      }
    } else if (message.role === 'tool') {
      const content = String(message.content ?? '');
      lines.push('<details><summary>tool result</summary>', '', '```', content.length > 2_000 ? `${content.slice(0, 2_000)}\n...` : content, '```', '', '</details>', '');
    }
  }
  return lines.join('\n');
}

function redactSettings(settings) {
  const copy = structuredClone(settings);
  for (const server of Object.values(copy.mcpServers ?? {})) {
    for (const key of ['env', 'headers']) {
      if (server?.[key]) {
        server[key] = Object.fromEntries(Object.keys(server[key]).map((name) => [name, '***']));
      }
    }
  }
  return copy;
}

/** Interactive gates for build mode, on top of the readline interface. */
function createBuildIo(app) {
  const { ui, out, rl } = app;
  let spinner;
  const stopSpinner = () => {
    spinner?.stop();
    spinner = undefined;
  };
  const showMarkdown = (text) => {
    const stream = new MarkdownStream({ write: (chunk) => out.write(chunk), color: ui.color && app.options.markdown });
    stream.push(`${text}\n`);
    stream.end();
  };
  return {
    status(text) {
      stopSpinner();
      spinner = ui.spinner(text);
    },
    info(text) {
      stopSpinner();
      ui.dim(text);
    },
    warn(text) {
      stopSpinner();
      ui.warn(text);
    },
    stop: stopSpinner,
    async choose(question, options, recommended) {
      stopSpinner();
      out.write(`\n${ui.bold(question)}\n`);
      options.forEach((option, index) => out.write(`  ${index + 1}. ${option}${option === recommended ? ui.dimText(' (recommended)') : ''}\n`));
      const answer = (await rl.question(`${ui.cyan('?')} Number, your own answer, or Enter for the recommended one: `)).trim();
      if (!answer) return recommended;
      const index = Number(answer) - 1;
      return Number.isInteger(index) && options[index] ? options[index] : answer;
    },
    async pickFeatures(features) {
      stopSpinner();
      out.write(`\n${ui.bold('Features')} ${ui.dimText('([x] = will be built)')}\n`);
      features.forEach((feature, index) => {
        out.write(`  ${feature.priority === 'must' ? ui.green('[x]') : '[ ]'} ${index + 1}. ${feature.name} ${ui.dimText(`- ${feature.description}`)}${feature.priority === 'nice' ? ui.dimText(' (suggestion)') : ''}\n`);
      });
      const answer = (await rl.question(`${ui.cyan('?')} Enter to accept, or list the numbers to build (e.g. 1,2,4): `)).trim();
      if (!answer) return features.map((feature, index) => (feature.priority === 'must' ? index : -1)).filter((index) => index >= 0);
      return [...new Set(answer.split(/[\s,]+/u).map((item) => Number(item) - 1).filter((index) => Number.isInteger(index) && features[index]))];
    },
    taskStart(task) {
      stopSpinner();
      out.write(`\n${ui.bold(`▶ ${task.id} ${task.title}`)} ${ui.dimText(`(attempt ${task.attempts})`)}\n`);
    },
    taskDone(task) {
      stopSpinner();
      if (task.status === 'done') ui.success(`✔ ${task.id} done (${task.attempts} attempt${task.attempts === 1 ? '' : 's'})`);
      else ui.warn(`✘ ${task.id} ${task.status}${task.blockedReason ? `: ${task.blockedReason}` : ''}`);
    },
    agentEvent(event) {
      if (event.type === 'tool_call') {
        stopSpinner();
        ui.toolCall(event.name, summarizeArgs(event.name, event.args));
      } else if (event.type === 'tool_result') {
        ui.toolResult(event.ok, summarizeResult(event.name, event));
        spinner = ui.spinner('Working');
      }
    },
    async escalate(task, problem) {
      stopSpinner();
      out.write(`\n${ui.yellow(`${task.id} "${task.title}" did not pass after ${task.attempts} attempts.`)}\n`);
      if (problem) out.write(ui.dimText(`${problem.split('\n').slice(0, 8).join('\n')}\n`));
      const answer = (await rl.question(`${ui.cyan('?')} [r]etry, type a hint for the model, [s]kip, or [a]bort: `)).trim();
      if (/^(r|retry)$/iu.test(answer) || !answer) return { action: 'retry' };
      if (/^(s|skip)$/iu.test(answer)) return { action: 'skip' };
      if (/^(a|abort)$/iu.test(answer)) return { action: 'abort' };
      return { action: 'hint', hint: answer };
    },
    async approve(title, markdown) {
      stopSpinner();
      out.write(`\n${ui.bold(`── ${title} ──`)}\n`);
      showMarkdown(markdown);
      const answer = (await rl.question(`\n${ui.cyan('?')} Approve? [Y] or describe what to change: `)).trim();
      if (!answer || /^(y|yes|д|да|ok)$/iu.test(answer)) return { approved: true };
      return { feedback: answer };
    },
    showMarkdown,
  };
}

const sessionTag = (tag) => `chat-${tag.replace(/[^\w.-]/gu, '_')}`;

/**
 * Built-in slash commands. Each has a description (shown by /help), optional
 * usage text, and run(argument) which may return 'exit'.
 */
export function createSlashCommands(app) {
  const { ui, out } = app;
  const print = (text = '') => out.write(`${text}\n`);

  const commands = {
    help: {
      description: 'Show commands and shortcuts',
      run() {
        print(ui.bold('Commands'));
        for (const [name, command] of Object.entries(commands)) {
          if (command.alias) continue;
          const label = `/${name}${command.usage ? ` ${command.usage}` : ''}`;
          print(label.length > 29 ? `  ${ui.cyan(label)}\n  ${' '.repeat(30)} ${command.description}` : `  ${ui.cyan(label.padEnd(30))} ${command.description}`);
        }
        if (app.customCommands.size) {
          print(ui.bold('\nCustom commands'));
          for (const command of app.customCommands.values()) {
            print(`  ${ui.cyan(`/${command.name}`.padEnd(30))} ${command.description}${ui.dimText(` (${command.scope})`)}`);
          }
        }
        print(ui.bold('\nInput'));
        print(`  ${ui.cyan('@path'.padEnd(30))} Attach a file, folder or image (vision models) to the message`);
        print(`  ${ui.cyan('!command'.padEnd(30))} Run a shell command in the sandbox; its output goes with your next message`);
        print(`  ${ui.cyan('line ending with \\'.padEnd(30))} Continue typing on the next line`);
        print(`  ${ui.cyan('Tab'.padEnd(30))} Complete /commands and @paths`);
        print(`  ${ui.cyan('Ctrl+C'.padEnd(30))} Cancel the running request; twice at the prompt to exit`);
      },
    },

    clear: {
      description: 'Clear the screen and start a new conversation',
      async run() {
        await app.persist();
        app.agent.clearHistory();
        app.pendingContext = [];
        app.session = app.store.create({ workspace: app.workspace, model: app.client.model });
        if (out.isTTY) out.write('\u001b[2J\u001b[3J\u001b[H');
        print('Started a new conversation.');
      },
    },

    model: {
      usage: '[TAG]',
      description: 'Show or switch the model (history is kept)',
      async run(argument) {
        const models = await app.refreshModels();
        if (!argument) {
          const info = app.modelInfo;
          print(`Current model: ${ui.cyan(app.client.model)}${info?.capabilities ? ui.dimText(` (${info.capabilities.join(', ')}; context ${app.client.numCtx}${info.contextLength ? `/${info.contextLength}` : ''})`) : ''}`);
          print(ui.dimText(`Installed: ${models.join(', ')}`));
          return;
        }
        let tag = argument;
        if (/^\d+$/u.test(argument) && models[Number(argument) - 1]) tag = models[Number(argument) - 1];
        app.requireModel(tag);
        const info = await app.applyModel(tag);
        app.rebuildSystemPrompt();
        print(`Switched to ${ui.cyan(tag)}${app.toolMode === 'text' ? ui.yellow(' (no native tool calling: using the text protocol)') : ''}. Context window ${app.client.numCtx}${info?.contextLength ? ` (max ${info.contextLength})` : ''}.`);
      },
    },

    models: {
      description: 'List installed models',
      async run() {
        const models = await app.refreshModels();
        models.forEach((tag, index) => print(`${tag === app.client.model ? ui.cyan('*') : ' '} ${String(index + 1).padStart(2)}. ${tag}`));
        print(ui.dimText('Switch with /model TAG or /model NUMBER.'));
      },
    },

    ps: {
      description: 'Show models loaded in Ollama memory',
      async run() {
        const running = await app.client.runningModels();
        if (!running.length) {
          print('No models loaded.');
          return;
        }
        for (const item of running) {
          const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
          const gpu = item.size ? Math.round(((item.size_vram ?? 0) / item.size) * 100) : 0;
          print(`  ${item.name.padEnd(36)} ${gb(item.size ?? 0).padStart(8)}  ${gpu}% GPU  ctx ${item.context_length ?? '?'}`);
        }
      },
    },

    think: {
      usage: '[on|off|low|medium|high]',
      description: 'Show or set the reasoning mode for thinking models',
      run(argument) {
        if (!argument) {
          print(`Thinking: ${app.client.think === undefined ? 'model default' : String(app.client.think)}; shown: ${app.options.showThinking ? 'yes' : 'no'} (/think show|hide)`);
          return;
        }
        if (argument === 'show' || argument === 'hide') {
          app.options.showThinking = argument === 'show';
          print(`Reasoning will be ${argument === 'show' ? 'shown' : 'hidden'}.`);
          return;
        }
        if (!THINK_VALUES.has(argument)) throw new Error(`Use one of: ${[...THINK_VALUES.keys()].join(', ')}, show, hide`);
        if (!app.modelInfo?.capabilities?.includes('thinking') && THINK_VALUES.get(argument) !== false) {
          ui.warn(`${app.client.model} does not report thinking support; Ollama may reject this.`);
        }
        app.options.think = THINK_VALUES.get(argument);
        app.client.think = app.options.think;
        print(`Thinking: ${String(app.client.think)}`);
      },
    },

    tools: {
      usage: '[desc]',
      description: 'List tools available to the model',
      run(argument) {
        for (const schema of app.agent.toolSchemas) {
          const description = schema.function.description;
          print(`  ${ui.bold(schema.function.name)}${argument === 'desc' ? `\n    ${ui.dimText(description)}` : ` ${ui.dimText(`- ${description.split('. ')[0]}`)}`}`);
        }
        if (app.approvalMode === 'plan') print(ui.dimText('Plan mode: only read-only tools are offered.'));
      },
    },

    mcp: {
      usage: '[refresh]',
      description: 'List MCP servers and their tools, or reconnect them',
      async run(argument) {
        if (argument === 'refresh' || argument === 'reload') {
          await app.connectMcp();
          app.rebuildSystemPrompt();
        }
        if (!app.mcpClients.length) {
          print('No MCP servers configured. Add "mcpServers" to ~/.argali/settings.json (see docs/configuration.md).');
          return;
        }
        for (const mcpClient of app.mcpClients) {
          const status = mcpClient.status === 'connected' ? ui.green('connected') : ui.red(mcpClient.status);
          print(`${ui.bold(mcpClient.name)} ${status}${mcpClient.error && mcpClient.status !== 'connected' ? ui.dimText(` - ${mcpClient.error}`) : ''}`);
          for (const tool of app.mcpTools.filter((item) => item.server === mcpClient.name)) {
            print(`  ${tool.schema.function.name} ${ui.dimText(`- ${tool.schema.function.description.split('. ')[0].slice(0, 100)}`)}`);
          }
          if (mcpClient.prompts?.length) print(ui.dimText(`  prompts: ${mcpClient.prompts.map((prompt) => prompt.name).join(', ')}`));
        }
      },
    },

    memory: {
      usage: '[show|add TEXT|refresh|list]',
      description: 'Show, add to or reload long-term memory and project instructions',
      async run(argument) {
        const [action = 'show'] = argument.split(/\s+/u);
        const text = argument.slice(action.length).trim();
        if (action === 'add') {
          if (!text) throw new Error('Usage: /memory add <fact to remember>');
          const file = await saveMemory(text);
          await app.reloadInstructions();
          print(`Saved to ${file}.`);
        } else if (action === 'refresh' || action === 'reload') {
          const instructions = await app.reloadInstructions();
          print(`Reloaded ${instructions.sources.length} instruction file(s).`);
        } else if (action === 'list') {
          print(app.instructions.sources.length ? app.instructions.sources.join('\n') : 'No instruction files loaded.');
          print(ui.dimText(`Memories are stored in ${memoryFilePath()}`));
        } else if (action === 'show') {
          print(app.instructions.text || '(no project instructions or memories loaded)');
        } else {
          throw new Error(`Unknown /memory action ${action}`);
        }
      },
    },

    init: {
      description: 'Analyze the project and create an ARGALI.md instructions file',
      async run() {
        await app.runPrompt(INIT_PROMPT);
        await app.reloadInstructions();
      },
    },

    compress: {
      description: 'Replace the conversation with a summary to free context',
      async run() {
        if (!app.agent.history.length) {
          print('Nothing to compress.');
          return;
        }
        const spinner = ui.spinner('Summarizing the conversation');
        try {
          const result = await app.agent.compress();
          spinner.stop();
          print(`Compressed ${result.before} messages into a summary.`);
          await app.persist();
        } finally {
          spinner.stop();
        }
      },
    },

    chat: {
      usage: 'list|save TAG|resume TAG|delete TAG',
      description: 'Save and resume named conversation checkpoints',
      async run(argument) {
        const [action = 'list', tag] = argument.split(/\s+/u);
        if (action === 'list') {
          const sessions = (await app.store.list({ workspace: app.workspace })).filter((item) => item.id.startsWith('chat-'));
          print(sessions.length ? sessions.map((item) => `  ${item.id.slice(5).padEnd(20)} ${item.updatedAt.slice(0, 16).replace('T', ' ')}  ${item.messages} msgs`).join('\n') : 'No saved chats. Use /chat save <tag>.');
          return;
        }
        if (!tag) throw new Error(`Usage: /chat ${action} <tag>`);
        const id = sessionTag(tag);
        if (action === 'save') {
          await app.store.save({ ...app.session, id, title: app.session.title || tag, history: app.agent.history });
          print(`Saved conversation as "${tag}".`);
        } else if (action === 'resume' || action === 'load') {
          const saved = await app.store.load(id, { workspace: app.workspace });
          app.agent.setHistory(saved.history);
          print(`Resumed "${tag}" (${saved.history.length} messages).`);
        } else if (action === 'delete') {
          await fs.rm(path.join(app.store.directory, `${id}.json`));
          print(`Deleted "${tag}".`);
        } else {
          throw new Error(`Unknown /chat action ${action}`);
        }
      },
    },

    sessions: {
      description: 'List saved sessions for this workspace',
      async run() {
        const sessions = (await app.store.list({ workspace: app.workspace })).filter((item) => !item.id.startsWith('chat-'));
        if (sessions.length === 0) print('No saved sessions for this workspace.');
        for (const item of sessions.slice(0, 20)) {
          print(`  ${item.id}  ${item.updatedAt.slice(0, 16).replace('T', ' ')}  ${String(item.messages).padStart(3)} msgs  ${item.title}`);
        }
      },
    },

    resume: {
      usage: '[ID]',
      description: 'Resume a saved session (default: latest)',
      async run(argument) {
        await app.persist();
        app.session = await app.store.load(argument || 'latest', { workspace: app.workspace });
        app.agent.setHistory(app.session.history);
        print(`Resumed session ${app.session.id} (${app.session.history.length} messages): ${app.session.title}`);
      },
    },

    restore: {
      usage: '[ID]',
      description: 'List checkpoints, or undo file changes back to one',
      async run(argument) {
        if (!app.checkpoints) {
          print('Checkpointing is disabled (--no-checkpointing or "checkpointing.enabled": false).');
          return;
        }
        if (!argument) {
          const entries = await app.checkpoints.list();
          if (!entries.length) {
            print('No checkpoints yet. One is saved before the first file change of each request.');
            return;
          }
          for (const entry of entries.slice(-15).reverse()) {
            print(`  ${ui.cyan(entry.id)}  ${entry.createdAt.slice(0, 16).replace('T', ' ')}  ${entry.label}${entry.files?.length ? ui.dimText(`  (${entry.files.join(', ')})`) : ''}`);
          }
          print(ui.dimText('Restore with /restore ID (files and conversation go back to that point).'));
          return;
        }
        const changed = await app.checkpoints.changedSince(argument);
        if (changed.length) {
          print(`Files that will be restored:\n${changed.map((line) => `  ${line}`).join('\n')}`);
          if (app.rl) {
            const answer = (await app.rl.question('Restore these files? [y/N] ')).trim().toLowerCase();
            if (answer !== 'y' && answer !== 'yes') {
              print('Restore cancelled.');
              return;
            }
          }
        }
        const entry = await app.checkpoints.restore(argument);
        app.agent.setHistory(entry.history ?? []);
        await app.persist();
        ui.success(`Restored files and conversation to checkpoint ${entry.id} ("${entry.label}").`);
      },
    },

    build: {
      usage: '<what to build> | status | resume | show [brief|architecture|plan|review] | reset',
      description: 'Plan a project step by step: brief, architecture, contracts, reviewed plan',
      async run(argument) {
        const store = new BuildStore(app.workspace);
        const [action = 'status', ...rest] = argument.split(/\s+/u);
        const io = createBuildIo(app);
        if (action === 'status' || !argument) {
          const state = await store.state();
          if (!state) {
            print('No build in this folder. Start one with: /build <what to build>');
            return;
          }
          const position = PHASES.indexOf(state.phase);
          print(`${ui.bold('Build:')} ${state.task}`);
          print(PHASES.map((phase, index) => (index < position ? ui.green(`✔ ${phase}`) : index === position ? ui.yellow(`▶ ${phase}`) : ui.dimText(`○ ${phase}`))).join('  '));
          const plan = await store.readJson('plan.json');
          if (plan) {
            const done = plan.tasks.filter((task) => task.status === 'done').length;
            print(`\n${ui.bold('Tasks')} ${ui.dimText(`${done}/${plan.tasks.length} done`)}`);
            for (const task of plan.tasks) print(`  ${task.status === 'done' ? ui.green('●') : task.status === 'blocked' ? ui.red('!') : ui.dimText('○')} ${task.id} ${task.title} ${ui.dimText(`(${task.module})`)}`);
          }
          print(ui.dimText(`\nArtifacts: ${BUILD_DIR}/`));
          return;
        }
        if (action === 'show') {
          const which = rest[0] ?? 'plan';
          const files = { brief: 'brief.md', architecture: 'architecture.md', plan: 'plan.md', decisions: 'decisions.md' };
          let text;
          if (which === 'review') {
            const state = await store.state();
            text = state?.lastReview ? await store.readText(`reviews/plan-${state.lastReview.round}.md`) : undefined;
          } else if (files[which]) {
            text = await store.readText(files[which]);
          } else {
            throw new Error('Use: /build show brief|architecture|plan|review|decisions');
          }
          if (!text) print(`No ${which} yet.`);
          else io.showMarkdown(text);
          return;
        }
        if (action === 'reset') {
          await store.reset();
          print('Build artifacts removed.');
          return;
        }
        const planner = app.buildClient('planner');
        const critic = app.buildClient('critic');
        const controller = new AbortController();
        app.activeController = controller;
        // Thinking models reason before the few high-stakes calls (architecture, critique).
        const thinks = Boolean(app.modelInfo?.capabilities?.includes('thinking'));
        const think = app.settings.build?.think ?? { architect: thinks || undefined, critic: thinks || undefined };
        const coder = app.buildClient('coder');
        const fallback = app.settings.build?.models?.fallback ? app.buildClient('fallback') : undefined;
        // The test author: its own model when configured, else the fallback coder writes the tests.
        const testAuthor = app.settings.build?.models?.testAuthor ? app.buildClient('testAuthor') : undefined;
        // The coder works from a fixed contract and tests: reasoning mostly costs time there.
        // Off by default for thinking models; build.think.coder overrides.
        const coderInfo = coder.model === app.client.model ? app.modelInfo : await coder.showModel?.().catch(() => undefined);
        const coderThink = app.settings.build?.think?.coder ?? (coderInfo?.capabilities?.includes('thinking') ? false : undefined);
        const executor = createBuildExecutor({
          workspace: app.workspace,
          client: coder,
          fallbackClient: fallback,
          testAuthorClient: testAuthor,
          contextWindow: coder.numCtx,
          toolMode: coder.model === app.client.model ? app.toolMode : 'native',
          approve: app.askApproval,
          shellAvailable: app.shellAvailable,
          network: app.options.network,
          sandboxHome: app.sandboxHome,
          commandEnv: app.commandEnv,
          commandTimeoutMs: app.settings.build?.commandTimeoutMs ?? 900_000,
          attemptTimeoutMs: app.settings.build?.attemptTimeoutMs ?? 480_000,
          environment: app.environment,
          onAgentEvent: (event) => io.agentEvent(event),
          coderThink,
        });
        const orchestrator = new BuildOrchestrator({
          workspace: app.workspace,
          clients: { planner, critic },
          io,
          signal: controller.signal,
          think,
          executor,
          taskReview: app.settings.build?.taskReview !== false,
          maxTaskRuns: app.settings.build?.maxTaskRuns,
          taskTimeoutMs: app.settings.build?.taskTimeoutMs,
          testsFirst: app.settings.build?.testsFirst !== false,
          withTests: app.settings.build?.tests !== false,
        });
        try {
          let state;
          if (action === 'resume') {
            state = await orchestrator.resume();
          } else {
            if (await store.exists()) {
              const answer = (await app.rl.question(`${ui.yellow('?')} A build already exists here. Replace it? [y/N] `)).trim().toLowerCase();
              if (answer !== 'y' && answer !== 'yes') {
                print('Kept the existing build. Use /build resume or /build status.');
                return;
              }
            }
            print(ui.dimText(`Planner: ${planner.model} · coder: ${coder.model}${fallback ? ` (fallback ${fallback.model})` : ''} · critic: ${critic.model} · artifacts in ${BUILD_DIR}/`));
            state = await orchestrator.start(argument);
          }
          io.stop();
          const report = await store.readText('report.md');
          if (report) io.showMarkdown(report);
          if (state.result?.passed) ui.success(`Build finished: all tests pass. Report: ${BUILD_DIR}/report.md`);
          else ui.warn(`Build finished with problems. Report: ${BUILD_DIR}/report.md; fix blocked tasks and run /build resume.`);
        } catch (error) {
          io.stop();
          if (controller.signal.aborted) {
            ui.warn('Build paused. Continue with /build resume.');
            return;
          }
          throw new Error(`${error.message}\nProgress is saved; continue with /build resume.`);
        } finally {
          app.activeController = undefined;
        }
      },
    },

    setup: {
      description: 'Recommend, download and test models for your hardware; save the best ones',
      async run() {
        const { runSetupCli } = await import('./setup/cli-setup.js');
        await runSetupCli({ options: app.options, makeClient: app.makeClient, ui, out, interactive: true, rl: app.rl });
        print(ui.dimText('Restart argali to use the new settings.'));
      },
    },

    approval: {
      usage: '[default|auto-edit|plan]',
      description: 'Show or change the approval mode',
      run(argument) {
        if (!argument) {
          print(`Approval mode: ${app.approvalMode}`);
          return;
        }
        if (!APPROVAL_MODES.includes(argument)) throw new Error(`Use one of: ${APPROVAL_MODES.join(', ')}`);
        app.setApprovalMode(argument);
        print(`Approval mode: ${app.approvalMode}`);
      },
    },

    plan: {
      description: 'Toggle plan mode (read-only investigation and a proposed plan)',
      run() {
        app.setApprovalMode(app.approvalMode === 'plan' ? 'default' : 'plan');
        print(app.approvalMode === 'plan'
          ? 'Plan mode on: the model can only read; it will propose a plan. /plan again to implement.'
          : 'Plan mode off: the model can edit files and run commands (with approval).');
      },
    },

    copy: {
      description: 'Copy the last answer to the clipboard',
      async run() {
        if (!app.lastAnswer) {
          print('Nothing to copy yet.');
          return;
        }
        const tool = await copyToClipboard(app.lastAnswer);
        print(`Copied the last answer (${app.lastAnswer.length} characters) with ${tool}.`);
      },
    },

    export: {
      usage: '[FILE]',
      description: 'Save the conversation as Markdown',
      async run(argument) {
        const file = path.resolve(app.workspace, argument || `ollama-session-${app.session.id}.md`);
        await fs.writeFile(file, transcriptMarkdown(app));
        print(`Exported to ${file}`);
      },
    },

    commands: {
      usage: '[reload]',
      description: 'List or reload custom commands (.argali/commands/*.toml)',
      async run(argument) {
        if (argument === 'reload') await app.loadCustomCommands();
        if (!app.customCommands.size) {
          print('No custom commands. Create ~/.argali/commands/NAME.toml or .argali/commands/NAME.toml with prompt = "...".');
          return;
        }
        for (const command of app.customCommands.values()) {
          print(`  /${command.name.padEnd(24)} ${command.description} ${ui.dimText(command.file)}`);
        }
      },
    },

    stats: {
      description: 'Show token usage and context for this session',
      run() {
        const usage = app.agent.usage;
        const percent = app.client.numCtx ? Math.round((usage.lastPromptTokens / app.client.numCtx) * 100) : 0;
        print(`Model:          ${app.client.model}`);
        print(`Requests:       ${usage.requests}`);
        print(`Prompt tokens:  ${usage.promptTokens}`);
        print(`Output tokens:  ${usage.outputTokens}`);
        print(`Context:        ${usage.lastPromptTokens}/${app.client.numCtx} (${percent}%)`);
        print(`Messages:       ${app.agent.history.length}`);
      },
    },

    settings: {
      description: 'Show the effective settings and where they come from',
      run() {
        print(ui.dimText(`Files: ${app.settingsInfo.sources.length ? app.settingsInfo.sources.join(', ') : '(none; defaults)'}`));
        print(ui.dimText(`User settings: ${app.settingsInfo.userPath}`));
        print(ui.dimText(`Project settings: ${app.settingsInfo.projectPath} (${app.settingsInfo.trusted ? 'trusted folder' : 'untrusted folder'})`));
        print(JSON.stringify(redactSettings({ ...app.settings, ollama: { ...app.settings.ollama, model: app.client.model, numCtx: app.client.numCtx } }), null, 2));
      },
    },

    trust: {
      description: 'Trust this folder so its project settings may start MCP servers and allow commands',
      async run() {
        await trustFolder(app.workspace);
        print(`Trusted ${app.workspace}. Restart the CLI to apply its project settings.`);
      },
    },

    about: {
      description: 'Show version and environment information',
      async run() {
        let serverVersion = 'unknown';
        try {
          serverVersion = await app.client.version();
        } catch {
          // older servers
        }
        print(`argali    ${app.version}`);
        print(`Node.js         ${process.version}`);
        print(`OS              ${os.platform()} ${os.release()} (${os.arch()})`);
        print(`Ollama server   ${app.client.baseUrl} (version ${serverVersion})`);
        print(`Model           ${app.client.model} (${app.toolMode} tool calling)`);
        print(`Sandbox         ${app.sandbox.available ? app.sandbox.kind : `unavailable: ${app.sandbox.reason}`}`);
        print(`Session         ${app.session.id}`);
      },
    },

    quit: {
      description: 'Exit',
      run: () => 'exit',
    },
    exit: { alias: true, description: 'Exit', run: () => 'exit' },
  };

  return {
    has: (name) => Object.hasOwn(commands, name),
    names: () => Object.keys(commands).map((name) => `/${name}`),
    run: (name, argument) => commands[name].run(argument ?? ''),
  };
}
