import { promises as fs, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import { OllamaAgent, buildSystemPrompt } from './agent.js';
import { OllamaClient } from './ollama-client.js';
import { createToolRegistry } from './tools.js';
import { SessionStore, defaultDataDir } from './sessions.js';
import { describeEnvironment, loadProjectInstructions } from './project-context.js';
import { createUi } from './ui.js';
import { detectSandbox, passthroughEnv, runSandboxedCommand, sandboxHomeFor } from './sandbox.js';
import {
  APPROVAL_MODES,
  DEFAULT_MODEL,
  isCommandAllowed,
  loadSettings,
  normalizeBaseUrl,
  THINK_VALUES,
} from './config.js';
import { createWebTools } from './web-tools.js';
import { createMemoryTool, createTodoTool } from './memory.js';
import { CheckpointStore } from './checkpoints.js';
import { connectMcpServers } from './mcp-client.js';
import { loadCustomCommands, expandCommandPrompt } from './custom-commands.js';
import { resolveAtReferences } from './at-references.js';
import { MarkdownStream } from './markdown.js';
import { createSlashCommands } from './slash-commands.js';
import { summarizeArgs, summarizeResult } from './summaries.js';

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;


const OUTPUT_FORMATS = new Set(['text', 'json', 'stream-json']);
const MAX_SHELL_CONTEXT_CHARS = 6_000;

function positiveInteger(name, value) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

/**
 * Parses command-line flags. Only flags the user gave are set, so they can
 * be layered over settings files; see resolveOptions().
 */
export function parseArgs(args) {
  const options = { allowedCommands: [] };
  const flags = {
    '--help': () => (options.help = true),
    '-h': () => (options.help = true),
    '--version': () => (options.version = true),
    '-v': () => (options.version = true),
    '--list-models': () => (options.listModels = true),
    '--show-thinking': () => (options.showThinking = true),
    '--no-session': () => (options.saveSession = false),
    '--verbose': () => (options.verbose = true),
    '--no-network': () => (options.network = false),
    '--no-mcp': () => (options.mcp = false),
    '--no-markdown': () => (options.markdown = false),
    '--no-checkpointing': () => (options.checkpointing = false),
    '--plan': () => (options.approvalMode = 'plan'),
    '--setup': () => (options.setup = true),
    '--no-pull': () => (options.pull = false),
  };
  const positional = [];

  for (let index = 0; index < args.length; index += 1) {
    const option = args[index];
    if (Object.hasOwn(flags, option)) {
      flags[option]();
      continue;
    }
    if (option === '--resume' || option === '-r') {
      const next = args[index + 1];
      if (typeof next === 'string' && !next.startsWith('-')) {
        options.resume = next;
        index += 1;
      } else {
        options.resume = 'latest';
      }
      continue;
    }
    if (!option.startsWith('-')) {
      positional.push(option);
      continue;
    }
    const value = args[index + 1];
    if (typeof value !== 'string' || (value.startsWith('--') && option !== '--prompt' && option !== '-p')) {
      throw new Error(`Missing value for ${option}`);
    }
    switch (option) {
      case '--base-url':
      case '--host':
        options.baseUrl = value;
        break;
      case '--model':
      case '-m':
        options.model = value;
        break;
      case '--feedback-model':
        options.feedbackModel = value;
        break;
      case '--workspace':
      case '-w':
        options.workspace = path.resolve(value);
        break;
      case '--num-ctx':
        options.numCtx = positiveInteger(option, value);
        break;
      case '--timeout-ms':
        options.timeoutMs = positiveInteger(option, value);
        break;
      case '--command-timeout-ms':
        options.commandTimeoutMs = positiveInteger(option, value);
        break;
      case '--max-tool-rounds':
        options.maxToolRounds = positiveInteger(option, value);
        break;
      case '--temperature': {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2) throw new Error('--temperature must be between 0 and 2');
        options.temperature = parsed;
        break;
      }
      case '--prompt':
      case '-p':
        options.prompt = value;
        break;
      case '--prompt-interactive':
      case '-i':
        options.promptInteractive = value;
        break;
      case '--output-format':
      case '-o':
        if (!OUTPUT_FORMATS.has(value)) throw new Error(`--output-format must be one of: ${[...OUTPUT_FORMATS].join(', ')}`);
        options.outputFormat = value;
        break;
      case '--vram':
      case '--ram': {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${option} must be a number of GB`);
        options[option.slice(2)] = parsed;
        break;
      }
      case '--allow-command':
        options.allowedCommands.push(value);
        break;
      case '--approval-mode':
        if (!APPROVAL_MODES.includes(value)) {
          throw new Error(`--approval-mode must be one of: ${APPROVAL_MODES.join(', ')}`);
        }
        options.approvalMode = value;
        break;
      case '--think':
        if (!THINK_VALUES.has(value)) {
          throw new Error(`--think must be one of: ${[...THINK_VALUES.keys()].join(', ')}`);
        }
        options.think = THINK_VALUES.get(value);
        break;
      default:
        throw new Error(`Unknown option: ${option}. Run with --help to see options.`);
    }
    index += 1;
  }
  if (positional.length) {
    if (options.prompt !== undefined) throw new Error('Give the prompt either with -p or as an argument, not both');
    options.prompt = positional.join(' ');
  }
  return options;
}

export function usage() {
  return `argali ${VERSION} - a terminal coding agent for local Ollama models

Usage:
  argali [options]                 interactive session
  argali -p "prompt" [options]     run one request and exit
  argali "prompt"                  same as -p
  cat log.txt | argali -p "why does this fail?"

Model and server:
  --host, --base-url URL    Ollama server (env OLLAMA_HOST / OLLAMA_BASE_URL)
  -m, --model TAG           Exact Ollama model tag (env OLLAMA_MODEL)
  --num-ctx N               Context window in tokens (default: 16384, capped at the model's maximum)
  --think on|off|low|medium|high
                            Reasoning mode for thinking models
  --temperature N           Sampling temperature (default: model default)
  --feedback-model TAG      Small model that diagnoses failed commands
  --list-models             List installed models and exit

Behaviour:
  -w, --workspace PATH      Workspace root (default: current directory)
  --approval-mode MODE      default (ask before edits and commands),
                            auto-edit (auto-approve file edits) or
                            plan (read-only: investigate and propose a plan)
  --plan                    Same as --approval-mode plan
  --allow-command CMD       Auto-approve shell commands starting with CMD (repeatable)
  --no-network              Run shell commands without network (Linux bubblewrap)
  --no-mcp                  Do not start MCP servers from settings
  --no-checkpointing        Do not snapshot files before edits
  --max-tool-rounds N       Tool rounds per request (default: 40)
  --timeout-ms N            Model request timeout (default: 600000)
  --command-timeout-ms N    Shell command timeout (default: 120000)

Setup:
  --setup                   Detect hardware, recommend, download and test models,
                            and save the best ones to your settings
  --vram GB, --ram GB       Hardware of a remote Ollama server (for --setup)
  --no-pull                 Recommend models but do not download them

Sessions and output:
  -i, --prompt-interactive TEXT  Run TEXT first, then stay interactive
  -r, --resume [ID]         Resume the latest (or given) session of this workspace
  --no-session              Do not save the conversation
  -o, --output-format FMT   text (default), json or stream-json (for scripts)
  --show-thinking           Print model reasoning (dimmed)
  --no-markdown             Print answers as plain text
  --verbose                 Show token/latency stats after each answer
  -v, --version             Print the version
  -h, --help                Show this help

In a session: /help lists commands, @path attaches files or images,
!command runs a shell command, a trailing \\ continues the input on the
next line. Settings: ~/.argali/settings.json and .argali/settings.json.`;
}

/**
 * Reads piped input. With a prompt already given, an open but silent stdin
 * (CI runners, IDE tasks) must not block forever: give up if nothing
 * arrives within idleMs.
 */
function readStdin({ idleMs } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let timer;
    const finish = () => {
      clearTimeout(timer);
      stdin.removeAllListeners('data');
      stdin.removeAllListeners('end');
      stdin.pause();
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    if (idleMs) timer = setTimeout(finish, idleMs);
    stdin.on('data', (chunk) => {
      clearTimeout(timer);
      timer = undefined;
      chunks.push(chunk);
    });
    stdin.once('end', finish);
    stdin.once('error', reject);
  });
}

async function loadInputHistory(file) {
  try {
    return (await fs.readFile(file, 'utf8')).split('\n').filter(Boolean).reverse().slice(0, 1000);
  } catch {
    return [];
  }
}

/** Main entry point. */
export async function main(args = process.argv.slice(2)) {
  const flags = parseArgs(args);
  if (flags.help) {
    stdout.write(`${usage()}\n`);
    return;
  }
  if (flags.version) {
    stdout.write(`${VERSION}\n`);
    return;
  }

  const workspaceInput = flags.workspace ?? process.cwd();
  await fs.mkdir(workspaceInput, { recursive: true });
  const workspace = await fs.realpath(workspaceInput);
  const loaded = await loadSettings(workspace);
  const { settings } = loaded;
  const outputFormat = flags.outputFormat ?? 'text';
  const machineOutput = outputFormat !== 'text';
  // In json modes stdout carries only the result; everything else goes to stderr.
  const out = machineOutput ? stderr : stdout;
  const ui = createUi(out);

  let pipedInput = '';
  if (!stdin.isTTY && !flags.listModels) {
    pipedInput = (await readStdin({ idleMs: flags.prompt !== undefined ? 500 : undefined })).trim();
  }
  let initialPrompt = flags.prompt;
  if (pipedInput) {
    initialPrompt = initialPrompt ? `${initialPrompt}\n\n${pipedInput}` : pipedInput;
  }
  const headless = initialPrompt !== undefined;
  const interactiveTty = Boolean(stdin.isTTY);

  const options = {
    baseUrl: normalizeBaseUrl(flags.baseUrl ?? settings.ollama.baseUrl),
    model: flags.model ?? settings.ollama.model,
    modelExplicit: Boolean(flags.model) || settings.ollama.model !== DEFAULT_MODEL,
    numCtx: flags.numCtx ?? settings.ollama.numCtx,
    numCtxExplicit: flags.numCtx !== undefined,
    timeoutMs: flags.timeoutMs ?? settings.ollama.timeoutMs,
    think: flags.think ?? settings.ollama.think,
    temperature: flags.temperature ?? settings.ollama.temperature,
    keepAlive: settings.ollama.keepAlive,
    feedbackModel: flags.feedbackModel ?? settings.feedbackModel,
    commandTimeoutMs: flags.commandTimeoutMs ?? settings.tools.commandTimeoutMs,
    maxToolRounds: flags.maxToolRounds ?? settings.maxToolRounds,
    approvalMode: flags.approvalMode ?? settings.approvalMode,
    network: flags.network ?? settings.tools.network,
    allowedCommands: [...(settings.tools.allowedCommands ?? []), ...flags.allowedCommands],
    showThinking: flags.showThinking ?? settings.ui.showThinking,
    verbose: flags.verbose ?? settings.ui.verbose,
    markdown: flags.markdown ?? settings.ui.markdown,
    saveSession: flags.saveSession ?? true,
    checkpointing: (flags.checkpointing ?? settings.checkpointing?.enabled) !== false,
    mcp: flags.mcp ?? true,
  };
  if (!APPROVAL_MODES.includes(options.approvalMode)) {
    throw new Error(`approvalMode must be one of: ${APPROVAL_MODES.join(', ')}`);
  }

  const makeClient = (model, extra = {}) =>
    new OllamaClient({
      baseUrl: options.baseUrl,
      model,
      numCtx: options.numCtx,
      timeoutMs: options.timeoutMs,
      keepAlive: options.keepAlive ?? (options.feedbackModel ? '5m' : undefined),
      think: options.think,
      temperature: options.temperature,
      ...extra,
    });
  if (flags.setup) {
    const { runSetupCli } = await import('./setup/cli-setup.js');
    await runSetupCli({ flags, options, makeClient, ui, out, interactive: interactiveTty && !machineOutput });
    return;
  }

  const client = makeClient(options.model);
  let models;
  try {
    models = await client.listModels();
  } catch (error) {
    throw new Error(
      `Cannot reach Ollama at ${options.baseUrl}: ${error instanceof Error ? error.message : String(error)}\n` +
        'Start Ollama (ollama serve) or point to your server with --host, OLLAMA_HOST or "ollama.baseUrl" in ~/.argali/settings.json.\n' +
        'First time here? Run: argali --setup',
    );
  }
  if (flags.listModels) {
    stdout.write(`${models.length ? models.join('\n') : '(no models installed)'}\n`);
    return;
  }

  let app;
  const rl = interactiveTty
    ? createInterface({
        input: stdin,
        output: out,
        terminal: true,
        history: headless ? [] : await loadInputHistory(path.join(defaultDataDir(), 'input_history')),
        historySize: 1000,
        removeHistoryDuplicates: true,
        completer: (line) => (app?.complete ? app.complete(line) : [[], line]),
      })
    : undefined;

  const requireModel = (tag, label = 'Model') => {
    if (!models.includes(tag)) {
      throw new Error(
        `${label} tag "${tag}" is not installed on ${options.baseUrl}. Installed: ${models.join(', ') || '(none)'}\n` +
          `Install it with "ollama pull ${tag}", choose one with -m, or run "argali --setup" to pick and test models for your hardware.`,
      );
    }
  };
  if (!models.includes(options.model) && !options.modelExplicit && rl && !headless && models.length) {
    // First run without a configured model: let the user pick one instead of failing.
    out.write(`Default model ${options.model} is not installed. Choose a model:\n`);
    models.forEach((tag, index) => out.write(`  ${String(index + 1).padStart(2)}. ${tag}\n`));
    const answer = (await rl.question('Number (tip: save it as "ollama.model" in ~/.argali/settings.json): ')).trim();
    const picked = models[Number(answer) - 1];
    if (!picked) throw new Error('No model selected');
    options.model = picked;
    client.model = picked;
  }
  requireModel(options.model);
  if (options.feedbackModel) requireModel(options.feedbackModel, 'Feedback model');
  if (options.feedbackModel === options.model) {
    throw new Error('Feedback model must use a different exact tag than the main model');
  }

  const sandbox = await detectSandbox();
  const shellAvailable = sandbox.available;
  if (!options.network && shellAvailable && sandbox.kind !== 'bubblewrap') {
    throw new Error('--no-network is only supported with the Linux bubblewrap sandbox for now');
  }

  app = {
    version: VERSION,
    options,
    settings,
    settingsInfo: loaded,
    workspace,
    ui,
    out,
    rl,
    client,
    makeClient,
    models,
    sandbox,
    shellAvailable,
    approvalMode: options.approvalMode,
    alwaysAllowed: new Set(),
    lastAnswer: '',
    pendingContext: [],
    mcpClients: [],
    mcpTools: [],
    customCommands: new Map(),
    modelInfo: undefined,
    toolMode: 'native',
  };

  async function applyModel(tag) {
    let info;
    try {
      info = await client.showModel(tag);
    } catch {
      info = undefined;
    }
    app.modelInfo = info;
    client.model = tag;
    client.think = options.think ?? (info?.capabilities?.includes('thinking') ? false : undefined);
    app.toolMode = info?.capabilities && !info.capabilities.includes('tools') ? 'text' : 'native';
    let numCtx = options.numCtx;
    if (info?.contextLength && numCtx > info.contextLength) {
      if (options.numCtxExplicit) ui.warn(`--num-ctx ${numCtx} exceeds ${tag}'s maximum context (${info.contextLength}); using ${info.contextLength}.`);
      numCtx = info.contextLength;
    }
    client.numCtx = numCtx;
    if (app.agent) {
      app.agent.contextWindow = numCtx;
      app.agent.setToolMode(app.toolMode);
    }
    return info;
  }
  await applyModel(options.model);
  app.applyModel = applyModel;
  app.requireModel = requireModel;
  app.refreshModels = async () => {
    models = await client.listModels();
    app.models = models;
    return models;
  };

  async function askApproval(action, info = {}) {
    const kind = info.tool ?? 'write';
    if (app.approvalMode === 'plan' && kind !== 'web') {
      ui.dim(`Denied in plan mode: ${action}`);
      return false;
    }
    if (kind === 'write' && app.approvalMode === 'auto-edit') {
      if (info.details) ui.diff(info.details);
      ui.dim(`Auto-approved: ${action}`);
      return true;
    }
    if (kind === 'shell' && isCommandAllowed(info.command ?? '', options.allowedCommands)) {
      ui.dim(`Allowed by settings: ${action}`);
      return true;
    }
    const alwaysKey =
      kind === 'shell' ? `shell:${info.command}`
        : kind === 'web' ? `web:${info.host}`
          : kind === 'mcp' ? `mcp:${info.server}:${info.mcpTool}`
            : kind;
    if (app.alwaysAllowed.has(alwaysKey)) {
      if (info.details && kind === 'write') ui.diff(info.details);
      ui.dim(`Approved for this session: ${action}`);
      return true;
    }
    if (!rl) {
      out.write(`\nPermission denied (no interactive terminal): ${action}\n`);
      return false;
    }
    if (info.details && kind === 'write') ui.diff(info.details);
    const alwaysHint = {
      shell: 'a = always allow this exact command',
      write: 'a = allow all edits this session',
      web: `a = always allow ${info.host === 'web-search' ? 'web searches' : info.host}`,
      mcp: `a = always allow ${info.server}/${info.mcpTool}`,
      memory: 'a = always allow saving memories',
    }[kind] ?? 'a = always allow';
    app.spinner?.stop();
    const answer = await rl.question(
      `\n${ui.yellow('?')} Permission required: ${action}\nAllow? [y/N] (${alwaysHint}) `,
    );
    const choice = answer.trim().toLowerCase();
    if (choice === 'a' || choice === 'always') {
      app.alwaysAllowed.add(alwaysKey);
      return true;
    }
    return choice === 'y' || choice === 'yes' || choice === 'д' || choice === 'да';
  }
  app.askApproval = askApproval;

  const checkpoints = options.checkpointing ? new CheckpointStore(workspace) : undefined;
  app.checkpoints = checkpoints;
  const todoTool = createTodoTool({ onUpdate: (list) => ui.todos(list) });
  app.todoTool = todoTool;
  const excluded = new Set(settings.tools.exclude ?? []);
  const extraTools = [
    ...createWebTools({ webSearch: settings.tools.webSearch }),
    createMemoryTool({
      onSaved: async () => {
        await app.reloadInstructions();
      },
    }),
    todoTool,
  ].filter((tool) => !excluded.has(tool.schema.function.name));

  app.sandboxHome = sandboxHomeFor(workspace, defaultDataDir());
  app.commandEnv = passthroughEnv(settings.tools.env);
  const tools = createToolRegistry({
    workspace,
    sandboxHome: app.sandboxHome,
    commandEnv: app.commandEnv,
    approve: askApproval,
    timeoutMs: options.commandTimeoutMs,
    network: options.network,
    extraTools,
    beforeWrite: checkpoints
      ? async (paths) => {
          try {
            const entry = await checkpoints.beforeWrite(paths);
            if (entry) ui.dim(`[checkpoint ${entry.id} saved; /restore ${entry.id} undoes this request's changes]`);
          } catch (error) {
            ui.warn(`Checkpoint failed (${error instanceof Error ? error.message : String(error)}); continuing without one.`);
          }
        }
      : undefined,
  });
  app.tools = tools;

  app.activeSchemas = () =>
    tools.schemas.filter((schema) => {
      const name = schema.function.name;
      if (excluded.has(name)) return false;
      if (name === 'run_command' && !shellAvailable) return false;
      if (app.approvalMode === 'plan' && !tools.isReadOnly(name)) return false;
      return true;
    });

  app.connectMcp = async () => {
    for (const name of app.mcpTools.map((tool) => tool.schema.function.name)) tools.unregister(name);
    await Promise.all(app.mcpClients.map((mcpClient) => mcpClient.close?.()));
    app.mcpClients = [];
    app.mcpTools = [];
    const servers = settings.mcpServers ?? {};
    if (!options.mcp || Object.keys(servers).length === 0) return;
    const spinner = machineOutput ? { stop() {} } : ui.spinner('Connecting to MCP servers');
    try {
      const { clients, tools: mcpTools } = await connectMcpServers(servers, { workspace });
      app.mcpClients = clients;
      for (const tool of mcpTools) {
        if (excluded.has(tool.schema.function.name)) continue;
        tools.register(tool);
        app.mcpTools.push(tool);
      }
    } finally {
      spinner.stop();
    }
    for (const mcpClient of app.mcpClients) {
      if (mcpClient.status !== 'connected') ui.warn(`MCP server ${mcpClient.name} failed: ${mcpClient.error}`);
    }
  };
  await app.connectMcp();

  const environment = await describeEnvironment(workspace, { shellAvailable, network: options.network });
  app.environment = environment;
  app.instructions = await loadProjectInstructions(workspace, { fileNames: settings.context.fileNames });
  app.rebuildSystemPrompt = () => {
    const schemas = app.activeSchemas();
    const serverInstructions = app.mcpClients
      .filter((mcpClient) => mcpClient.status === 'connected' && mcpClient.instructions)
      .map((mcpClient) => `## ${mcpClient.name}\n${mcpClient.instructions.slice(0, 2_000)}`)
      .join('\n\n');
    const prompt = buildSystemPrompt({
      environment,
      projectInstructions: app.instructions.text,
      toolNames: schemas.map((schema) => schema.function.name),
      planMode: app.approvalMode === 'plan',
      serverInstructions,
    });
    if (app.agent) {
      app.agent.systemPrompt = prompt;
      app.agent.setToolSchemas(schemas);
    }
    return prompt;
  };
  app.reloadInstructions = async () => {
    app.instructions = await loadProjectInstructions(workspace, { fileNames: settings.context.fileNames });
    app.rebuildSystemPrompt();
    return app.instructions;
  };
  app.setApprovalMode = (mode) => {
    app.approvalMode = mode;
    app.rebuildSystemPrompt();
  };

  const feedbackClient = options.feedbackModel
    ? makeClient(options.feedbackModel, { numCtx: 4_096, numPredict: 512, keepAlive: 0 })
    : undefined;
  const agent = new OllamaAgent({
    client,
    tools,
    feedbackClient,
    maxToolRounds: options.maxToolRounds,
    contextWindow: client.numCtx,
    systemPrompt: app.rebuildSystemPrompt(),
    toolSchemas: app.activeSchemas(),
    toolMode: app.toolMode,
  });
  app.agent = agent;

  const store = new SessionStore();
  app.store = store;
  app.session = store.create({ workspace, model: client.model });
  if (flags.resume) {
    app.session = await store.load(flags.resume, { workspace });
    agent.setHistory(app.session.history);
  }
  app.persist = async () => {
    if (!options.saveSession) return;
    // Images are large and only needed for the request that carried them.
    app.session.history = agent.history.map((message) => {
      if (!message.images) return message;
      const { images, ...rest } = message;
      return { ...rest, content: `${rest.content}\n[${images.length} image(s) attached]` };
    });
    app.session.model = client.model;
    try {
      await store.save(app.session);
    } catch (error) {
      ui.warn(`Could not save session: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** Client for a build-mode role; settings.build.models.<role> may name another model. */
  app.buildClient = (role) => {
    const tag = settings.build?.models?.[role];
    // Code and JSON want little randomness: builds use build.temperature (default 0.2), not the model's default.
    const temperature = settings.build?.temperature ?? options.temperature;
    if (!tag || tag === client.model) {
      const same = Object.create(client);
      same.temperature = temperature;
      return same;
    }
    requireModel(tag, `Build ${role} model`);
    return makeClient(tag, { numCtx: client.numCtx, temperature });
  };

  app.loadCustomCommands = async () => {
    const { commands, errors } = await loadCustomCommands(workspace);
    app.customCommands = commands;
    for (const error of errors) ui.warn(`Custom command not loaded: ${error}`);
    return commands;
  };
  await app.loadCustomCommands();

  /** Runs a shell command the user typed (! mode or !{...} in a custom command). */
  app.runUserShell = async (command, { approve = false } = {}) => {
    if (!shellAvailable) throw new Error(`Shell commands are unavailable: ${sandbox.reason}`);
    if (approve && !(await askApproval(`Run command: ${command}`, { tool: 'shell', command }))) {
      throw new Error(`Command not approved: ${command}`);
    }
    return runSandboxedCommand(command, workspace, { timeoutMs: options.commandTimeoutMs, network: options.network, home: app.sandboxHome, env: app.commandEnv });
  };

  const jsonEvents = [];
  const emitJson = (event) => {
    if (outputFormat === 'stream-json') stdout.write(`${JSON.stringify(event)}\n`);
  };

  /** Sends one user request to the agent and renders the answer. */
  app.runPrompt = async (rawPrompt, { images: extraImages = [] } = {}) => {
    const controller = new AbortController();
    app.activeController = controller;
    const onSigint = () => controller.abort();
    if (!rl) process.once('SIGINT', onSigint);
    const started = Date.now();
    let streamedText = false;
    let lastStats;
    const toolEvents = [];
    const markdown = new MarkdownStream({
      write: (text) => stdout.write(text),
      color: ui.color && options.markdown && !machineOutput,
      width: stdout.columns ?? 80,
    });
    const writeAnswer = (text) => {
      if (machineOutput) {
        emitJson({ type: 'text', text });
        return;
      }
      markdown.push(text);
    };
    const spinner = machineOutput ? { start() {}, stop() {} } : ui.spinner('Thinking');
    app.spinner = spinner;
    let prompt = rawPrompt;
    let images = [...extraImages];
    try {
      const references = await resolveAtReferences(prompt, {
        tools,
        workspace,
        vision: Boolean(app.modelInfo?.capabilities?.includes('vision')),
        signal: controller.signal,
      });
      prompt = references.prompt;
      images = [...images, ...references.images];
      if (references.attached.length) {
        spinner.stop();
        ui.dim(`Attached: ${references.attached.join(', ')}`);
        spinner.start('Thinking');
      }
      for (const note of references.notes) ui.warn(note);
      if (app.pendingContext.length) {
        prompt = `${app.pendingContext.join('\n\n')}\n\n${prompt}`;
        app.pendingContext = [];
      }
      checkpoints?.beginTurn({ label: rawPrompt, history: agent.history });

      const answer = await agent.run(prompt, {
        signal: controller.signal,
        images: images.length ? images : undefined,
        getTodos: () => todoTool.todos,
        onText(text) {
          spinner.stop();
          streamedText = true;
          writeAnswer(text);
        },
        onThinking(text) {
          if (options.showThinking && !machineOutput) {
            spinner.stop();
            ui.thinking(text);
          }
        },
        onEvent(event) {
          emitJson(event);
          if (event.type === 'tool_call') {
            spinner.stop();
            if (streamedText) {
              markdown.end();
              stdout.write('\n');
            }
            streamedText = false;
            ui.toolCall(event.name, summarizeArgs(event.name, event.args));
          } else if (event.type === 'tool_result') {
            toolEvents.push({ name: event.name, ok: event.ok });
            ui.toolResult(event.ok, summarizeResult(event.name, event));
            spinner.start('Thinking');
          } else if (event.type === 'stats') {
            lastStats = event;
          } else if (event.type === 'compacted') {
            ui.dim(`[context compacted: ~${event.before} -> ~${event.after} tokens]`);
          } else if (event.type === 'loop_warning') {
            ui.warn(`Blocked repeated ${event.name} call (${event.repeats}x)`);
          } else if (event.type === 'stopped') {
            spinner.stop();
            ui.warn(event.reason);
          } else if (event.type === 'feedback') {
            ui.dim(`[asking ${event.model} for diagnostics]`);
          } else if (event.type === 'format_correction') {
            ui.dim('[model wrote a tool call as text; asking it to call the tool properly]');
          } else if (event.type === 'context_overflow') {
            ui.warn(`Prompt used ${event.promptTokens}/${event.contextWindow} tokens; Ollama may have cut earlier context. Try /compress or a larger --num-ctx.`);
          } else if (event.type === 'continue') {
            ui.dim('[model described a step without doing it; asking it to continue]');
            spinner.start('Thinking');
          } else if (event.type === 'retry') {
            ui.dim(`[retrying: ${event.reason}]`);
          }
        },
      });
      spinner.stop();
      if (!streamedText && answer) writeAnswer(answer);
      markdown.end();
      if (!machineOutput) stdout.write('\n');
      app.lastAnswer = answer;
      jsonEvents.push({ answer, stats: lastStats, tools: toolEvents });
      if (!machineOutput && !headless) {
        ui.footer({
          model: client.model,
          promptTokens: lastStats?.promptTokens,
          contextWindow: client.numCtx,
          approvalMode: app.approvalMode,
          durationMs: Date.now() - started,
        });
      }
      if (options.verbose && lastStats) ui.stats(lastStats);
      return answer;
    } finally {
      spinner.stop();
      markdown.end();
      app.spinner = undefined;
      process.removeListener('SIGINT', onSigint);
      app.activeController = undefined;
      await app.persist();
    }
  };

  /** Expands and runs a custom command; returns false when the name is unknown. */
  app.runCustomCommand = async (name, argument) => {
    const command = app.customCommands.get(name);
    if (!command) return false;
    const prompt = await expandCommandPrompt(command.prompt, argument, {
      runShell: async (shellCommand) => {
        const result = await app.runUserShell(shellCommand, { approve: true });
        return result.output?.trim() ?? '';
      },
      readFile: async (filePath) => {
        const result = await tools.execute('read_many_files', { paths: [filePath] });
        if (!result.ok) throw new Error(result.content);
        return result.content;
      },
    });
    await app.runPrompt(prompt);
    return true;
  };

  /** "!command": runs it in the sandbox and keeps the output as context for the next request. */
  app.runShellLine = async (command) => {
    if (!command.trim()) return;
    const result = await app.runUserShell(command);
    const output = result.output ?? '';
    out.write(output.endsWith('\n') || !output ? output : `${output}\n`);
    const status = result.timedOut ? 'timed out' : `exit code ${result.exitCode}`;
    ui.dim(`[${status}; output will be included with your next message]`);
    const kept = output.length > MAX_SHELL_CONTEXT_CHARS
      ? `${output.slice(0, 2_000)}\n...[omitted]...\n${output.slice(-(MAX_SHELL_CONTEXT_CHARS - 2_000))}`
      : output;
    app.pendingContext.push(`[I ran a shell command in the workspace]\n$ ${command}\n(${status})\n${kept}`);
  };

  const slash = createSlashCommands(app);
  app.slash = slash;

  /** Tab completion for /commands and @paths. */
  app.complete = (line) => {
    if (/^\/\S*$/u.test(line)) {
      const names = [...slash.names(), ...[...app.customCommands.keys()].map((name) => `/${name}`)];
      const hits = names.filter((name) => name.startsWith(line));
      return [hits.length ? hits : names, line];
    }
    const at = /(?:^|\s)@(\S*)$/u.exec(line);
    if (at) {
      const partial = at[1];
      const directory = partial.includes('/') ? partial.slice(0, partial.lastIndexOf('/') + 1) : '';
      const prefix = partial.slice(directory.length);
      try {
        const absolute = path.resolve(workspace, directory);
        if (!absolute.startsWith(workspace)) return [[], partial];
        const entries = readdirSyncSafe(absolute)
          .filter((entry) => entry.name.startsWith(prefix) && entry.name !== '.git' && entry.name !== 'node_modules')
          .map((entry) => `@${directory}${entry.name}${entry.isDirectory() ? '/' : ''}`);
        return [entries, `@${partial}`];
      } catch {
        return [[], `@${partial}`];
      }
    }
    return [[], line];
  };

  if (!shellAvailable && !machineOutput) ui.warn(`Shell commands disabled: ${sandbox.reason}`);
  if (loaded.ignored.length) {
    ui.warn(`This folder is not trusted, so these project settings were ignored: ${loaded.ignored.join(', ')}. Run /trust to trust it.`);
  }

  if (headless) {
    let answer;
    let failure;
    try {
      answer = await app.runPrompt(initialPrompt);
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    } finally {
      rl?.close();
      await Promise.all(app.mcpClients.map((mcpClient) => mcpClient.close?.()));
    }
    if (outputFormat === 'json') {
      const last = jsonEvents.at(-1);
      stdout.write(
        `${JSON.stringify(
          {
            response: answer ?? null,
            ...(failure ? { error: failure } : {}),
            model: client.model,
            session: options.saveSession ? app.session.id : undefined,
            stats: {
              ...agent.usage,
              ...(last?.stats ? { lastDurationMs: last.stats.totalDurationMs } : {}),
            },
            tools: last?.tools ?? [],
          },
          null,
          2,
        )}\n`,
      );
    } else if (outputFormat === 'stream-json') {
      emitJson(failure ? { type: 'error', error: failure } : { type: 'done', response: answer, stats: agent.usage });
    }
    if (failure) {
      if (outputFormat === 'text') throw new Error(failure);
      process.exitCode = 1;
    }
    return;
  }

  if (!rl) throw new Error('No prompt given and stdin is not a terminal. Use -p "..." or pipe input.');

  ui.banner({
    model: client.model,
    workspace,
    instructions: app.instructions.sources,
    resumed: flags.resume ? app.session : undefined,
    approvalMode: app.approvalMode,
    modelInfo: app.modelInfo,
    mcp: app.mcpClients,
    toolMode: app.toolMode,
    version: VERSION,
  });

  let lastInterrupt = 0;
  rl.on('SIGINT', () => {
    if (app.activeController && !app.activeController.signal.aborted) {
      app.activeController.abort();
      return;
    }
    const now = Date.now();
    if (now - lastInterrupt < 2_000) {
      out.write('\n');
      rl.close();
      return;
    }
    lastInterrupt = now;
    rl.write(null, { ctrl: true, name: 'u' });
    out.write(`\n${ui.dimText('(press Ctrl+C again to exit)')}\n${promptLabel()}`);
  });

  const historyFile = path.join(defaultDataDir(), 'input_history');
  const appendHistory = async (line) => {
    try {
      await fs.mkdir(path.dirname(historyFile), { recursive: true, mode: 0o700 });
      await fs.appendFile(historyFile, `${line.replace(/\n/gu, ' ')}\n`, { mode: 0o600 });
    } catch {
      // history is best effort
    }
  };
  const promptLabel = () => (app.approvalMode === 'plan' ? `${ui.yellow('plan')} ${ui.cyan('>')} ` : app.approvalMode === 'auto-edit' ? `${ui.dimText('auto-edit')} ${ui.cyan('>')} ` : `${ui.cyan('>')} `);

  async function readInput() {
    let text = await rl.question(`\n${promptLabel()}`);
    // A trailing backslash continues the input on the next line.
    while (text.endsWith('\\')) {
      text = `${text.slice(0, -1)}\n${await rl.question(`${ui.dimText('…')} `)}`;
    }
    return text.trim();
  }

  try {
    let queued = flags.promptInteractive;
    while (true) {
      let input;
      if (queued !== undefined) {
        input = queued;
        queued = undefined;
      } else {
        try {
          input = await readInput();
        } catch {
          break;
        }
      }
      if (!input) continue;
      await appendHistory(input);
      try {
        if (input.startsWith('/') && !input.startsWith('//')) {
          const [name] = input.slice(1).split(/\s+/u);
          const argument = input.slice(1 + name.length).trim();
          if (slash.has(name)) {
            if ((await slash.run(name, argument)) === 'exit') break;
          } else if (!(await app.runCustomCommand(name, argument))) {
            ui.warn(`Unknown command /${name}. Type /help for commands.`);
          }
        } else if (input.startsWith('!')) {
          await app.runShellLine(input.slice(1));
        } else {
          await app.runPrompt(input.startsWith('//') ? input.slice(1) : input);
        }
      } catch (error) {
        if (error?.name === 'AbortError' || /cancel/iu.test(error?.message ?? '')) {
          ui.warn('Request cancelled.');
        } else {
          ui.error(error instanceof Error ? error.message : String(error));
        }
      }
    }
  } finally {
    rl.close();
    await Promise.all(app.mcpClients.map((mcpClient) => mcpClient.close?.()));
  }
}

function readdirSyncSafe(directory) {
  try {
    // Completion callbacks are synchronous.
    return readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}
