import { OllamaAgent, buildSystemPrompt } from '../agent.js';
import { isConnectionError } from '../ollama-client.js';
import { createToolRegistry } from '../tools.js';
import { isCommandAllowed } from '../config.js';
import { runSandboxedCommand } from '../sandbox.js';
import { CheckpointStore } from '../checkpoints.js';
import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Executes build tasks for the orchestrator: a coding agent with a fresh
 * context per task, sandboxed verification commands and git snapshots.
 *
 * Approval policy inside a build: file writes are allowed (each task is
 * snapshotted, /build can roll it back), the project's own build and test
 * commands are allowed, and anything else goes to `approve` (the user), or is
 * denied when the build runs unattended.
 */

/** How long after the attempt deadline the watchdog ends an attempt that ignored the abort. */
export const ATTEMPT_WATCHDOG_GRACE_MS = 30_000;

/** How long a build waits for an unreachable Ollama server before it stops (progress is kept). */
export const SERVER_WAIT_MS = 10 * 60_000;

/** The Ollama server could not be reached: not the model's failure; the build stops and can resume. */
export class ServerUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ServerUnavailableError';
    this.serverUnavailable = true;
  }
}

/** Polls the server until it answers or `waitMs` passes. */
async function waitForServer(client, waitMs, signal) {
  const started = Date.now();
  while (Date.now() - started < waitMs) {
    if (signal?.aborted) return false;
    try {
      await client.version({ signal: AbortSignal.timeout(10_000) });
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 30_000));
    }
  }
  return false;
}

/** Command prefixes a build may always run for a given stack. */
export function buildCommandAllowlist(stack = {}) {
  const commands = [stack.test_command, stack.run_command, stack.install_command, stack.deploy_command].filter(Boolean);
  // Read-only look-arounds models reach for even when list_directory exists.
  commands.push('ls', 'pwd');
  const language = String(stack.language ?? '').toLowerCase();
  if (/python/u.test(language)) commands.push('python -m pytest', 'python3 -m pytest', 'pytest', 'python -m unittest', 'python3 -m unittest', 'python -m py_compile', 'python3 -m py_compile');
  if (/kotlin|java|android/u.test(language) || commands.some((item) => item.includes('gradlew'))) commands.push('./gradlew', 'sh gradlew');
  if (/android/iu.test(`${language} ${(stack.frameworks ?? []).join(' ')}`) || commands.some((item) => /installDebug|adb /u.test(item))) {
    // Device checks: install, start, read the screen, tap. No shell access beyond these.
    commands.push('adb devices', 'adb install', 'adb shell am start', 'adb shell am force-stop', 'adb shell uiautomator dump', 'adb shell cat /sdcard/window_dump.xml', 'adb shell input tap', 'adb shell input keyevent', 'adb shell dumpsys gfxinfo', 'adb logcat -d');
  }
  if (/javascript|typescript|node/u.test(language)) commands.push('npm test', 'npm run', 'node --test', 'npx tsc');
  if (/go\b|golang/u.test(language)) commands.push('go test', 'go build', 'go vet');
  if (/rust/u.test(language)) commands.push('cargo test', 'cargo build', 'cargo check');
  return [...new Set(commands)];
}

/**
 * The same client with another reasoning setting. Coding against a fixed
 * contract and tests needs little reasoning, and hidden reasoning tokens cost
 * as much time as visible ones. `undefined` keeps the client's own setting.
 */
export function withThink(client, think) {
  if (!client || think === undefined || client.think === think) return client;
  const copy = Object.create(client);
  copy.think = think;
  return copy;
}

export function createBuildExecutor({
  workspace,
  client,
  fallbackClient,
  testAuthorClient,
  contextWindow,
  toolMode = 'native',
  approve,
  unattended = false,
  shellAvailable = true,
  network = true,
  sandboxHome,
  commandEnv,
  commandTimeoutMs = 600_000,
  attemptTimeoutMs = 480_000,
  watchdogGraceMs = ATTEMPT_WATCHDOG_GRACE_MS,
  serverWaitMs = SERVER_WAIT_MS,
  maxToolRounds = 40,
  environment,
  dataDir,
  onAgentEvent,
  onAgentText,
  coderThink,
  pruneStale = true,
}) {
  const checkpoints = new CheckpointStore(workspace, dataDir ? { dataDir } : {});
  let allowed = [];
  let locked = new Set();
  // The files of the task being worked on; null when any file may change (e.g. integration).
  let scope = null;
  // Tool mode per model once a run found that only the text protocol works for it.
  const toolModes = new Map();
  // Files that belong to other tasks of the plan, and files this task created (those stay editable).
  let foreign = new Set();
  let created = new Set();

  const policy = async (action, info = {}) => {
    const kind = info.tool ?? 'write';
    if (kind === 'write') {
      // Tests written by the test author are not the coder's to change.
      if (info.path && locked.has(info.path)) {
        return {
          allowed: false,
          reason: `Refused: ${info.path} is a locked test file written by the test author; you cannot change it, by any tool or command. Make the implementation pass these tests. If the test file itself is broken (for example a missing import or an impossible expectation), stop trying and explain the problem in your final answer: the build sends it back to the test author.`,
        };
      }
      // An existing file outside the task (build configuration, another task's code) is not the
      // coder's to change: one wrong edit there breaks the whole project. New files are fine.
      if (scope && info.path && !scope.has(info.path) && !created.has(info.path)) {
        const owned = foreign.has(info.path);
        if (owned || existsSync(path.join(workspace, info.path))) {
          return {
            allowed: false,
            reason: `Refused: ${info.path} is not one of this task's files (${[...scope].join(', ')})${owned ? '; another task of the plan writes it' : ''}. Change only the task's files; you may add new helper files. If the task cannot be done without changing ${info.path}, stop and explain why in your final answer.`,
          };
        }
        // A new helper file: this task owns it from now on.
        created.add(info.path);
      }
      return true;
    }
    if (kind === 'shell' && isCommandAllowed(info.command ?? '', allowed)) return true;
    if (unattended || !approve) {
      return kind === 'shell'
        ? { allowed: false, reason: `Refused: in a build only these commands run: ${allowed.join(', ') || 'none'}. Change files with the file tools (read_file, edit_file, write_file), not with shell commands.` }
        : false;
    }
    return approve(action, info);
  };

  const tools = createToolRegistry({
    workspace,
    approve: policy,
    timeoutMs: commandTimeoutMs,
    network,
    sandboxHome,
    commandEnv,
  });
  const schemas = tools.schemas.filter((schema) => shellAvailable || schema.function.name !== 'run_command');

  return {
    setAllowedCommands(commands) {
      allowed = commands;
    },

    /** Files the coding agent may not change (the task's tests, once written). */
    lockFiles(paths) {
      locked = new Set(paths);
    },

    /**
     * Limits writes to the task's files (`paths`) and new helper files; the files
     * of other tasks (`others`) and existing files are refused. null lifts it.
     */
    setScope(paths, others = []) {
      scope = paths ? new Set(paths) : null;
      foreign = new Set(others.filter((file) => !scope?.has(file)));
      created = new Set();
    },

    /** The model that writes the tests: build.models.testAuthor, else the fallback coder. */
    testAuthorModel: (testAuthorClient ?? fallbackClient)?.model && (testAuthorClient ?? fallbackClient).model !== client.model ? (testAuthorClient ?? fallbackClient).model : testAuthorClient?.model,

    /** The model used when the main coder is stuck, if one is configured. */
    fallbackModel: fallbackClient && fallbackClient.model !== client.model ? fallbackClient.model : undefined,
    coderModel: client.model,
    fallbackClient: fallbackClient && fallbackClient.model !== client.model ? fallbackClient : undefined,

    /** Statistics of the last runAgent call (model time, tokens, tool calls), for the build log. */
    lastRun: undefined,

    /** Runs one coding agent with a fresh context. Returns its final answer. */
    async runAgent(prompt, { signal, fallback = false, testAuthor = false, serverRetried = false } = {}) {
      // The test author is its own role when configured; otherwise the fallback coder writes the tests.
      const authorClient = testAuthorClient ?? fallbackClient;
      const model = withThink(testAuthor && authorClient ? authorClient : fallback && fallbackClient ? fallbackClient : client, coderThink);
      const stats = { model: model.model, toolMode: toolModes.get(model.model) ?? toolMode, calls: 0, promptTokens: 0, promptMs: 0, outputTokens: 0, outputMs: 0, loadMs: 0, thinkingChars: 0, toolCalls: 0, refused: 0 };
      const started = Date.now();
      let switchedToText = false;
      this.lastRun = stats;
      const onEvent = (event) => {
        if (event.type === 'stats') {
          stats.calls += 1;
          stats.promptTokens += event.promptTokens ?? 0;
          stats.promptMs += event.promptEvalDurationMs ?? 0;
          stats.outputTokens += event.outputTokens ?? 0;
          stats.outputMs += event.evalDurationMs ?? 0;
          stats.loadMs += event.loadDurationMs ?? 0;
          stats.thinkingChars += event.thinkingChars ?? 0;
        } else if (event.type === 'tool_call') {
          stats.toolCalls += 1;
          // The text protocol worked for this model where the native one did not: keep it for later runs.
          if (switchedToText) toolModes.set(model.model, 'text');
        } else if (event.type === 'prune') {
          stats.prunedChars = (stats.prunedChars ?? 0) + event.chars;
        } else if (event.type === 'tool_result') {
          // Where the context goes: result size per tool.
          stats.toolChars ??= {};
          stats.toolChars[event.name] = (stats.toolChars[event.name] ?? 0) + String(event.content ?? '').length;
          if (!event.ok && /^Refused|^User denied/u.test(String(event.content))) stats.refused += 1;
        } else if (event.type === 'tool_mode') {
          switchedToText = event.mode === 'text';
          stats.toolMode = event.mode;
        }
        stats.wallMs = Date.now() - started;
        onAgentEvent?.(event);
      };
      // After the deadline this run may touch nothing, even if some part of it
      // ignored the abort and is still going.
      let expired = false;
      const runTools = Object.create(tools);
      runTools.execute = (name, args, context) => expired
        ? Promise.resolve({ ok: false, denied: true, content: 'Refused: the attempt time limit was reached.' })
        : tools.execute(name, args, context);
      const agent = new OllamaAgent({
        client: model,
        tools: runTools,
        requireToolUse: true,
        pruneStale: pruneStale,
        maxToolRounds,
        contextWindow,
        toolMode: toolModes.get(model.model) ?? toolMode,
        toolSchemas: schemas,
        systemPrompt: buildSystemPrompt({ environment, toolNames: schemas.map((schema) => schema.function.name) }),
      });
      // One attempt gets a time budget; a model that loops for a quarter of an
      // hour is better stopped and checked than waited for.
      const budget = new AbortController();
      const combined = signal ? AbortSignal.any([signal, budget.signal]) : budget.signal;
      const limitText = `[agent stopped: attempt time limit of ${Math.round(attemptTimeoutMs / 60_000)} min reached]`;
      let abortTimer;
      let watchdog;
      // The watchdog does not rely on every request and command honouring the
      // abort: a little after the deadline the attempt ends regardless.
      const deadline = new Promise((resolve) => {
        abortTimer = setTimeout(() => budget.abort(new Error('attempt time limit')), attemptTimeoutMs);
        watchdog = setTimeout(() => resolve('watchdog'), attemptTimeoutMs + watchdogGraceMs);
      });
      const userAborted = new Promise((resolve) => {
        if (signal?.aborted) resolve('user');
        signal?.addEventListener('abort', () => resolve('user'), { once: true });
      });
      const running = agent.run(prompt, { signal: combined, onEvent, onText: onAgentText }).then(
        (answer) => ({ answer }),
        (error) => ({ error }),
      );
      try {
        const outcome = await Promise.race([running, deadline, userAborted]);
        if (outcome === 'user') throw new Error('Request cancelled');
        if (outcome === 'watchdog') {
          stats.watchdog = true;
          return limitText;
        }
        if (!('error' in outcome)) return outcome.answer;
        if (signal?.aborted) throw outcome.error;
        if (isConnectionError(outcome.error)) {
          // The server is down, not the model wrong: wait for it, retry once, else stop the build.
          if (!serverRetried && (await waitForServer(model, serverWaitMs, signal))) {
            return this.runAgent(prompt, { signal, fallback, testAuthor, serverRetried: true });
          }
          throw new ServerUnavailableError(`The Ollama server is not reachable (${outcome.error.message}).`);
        }
        if (budget.signal.aborted) return limitText;
        // A failed agent run is a failed attempt, not a crashed build.
        return `[agent stopped: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}]`;
      } finally {
        expired = true;
        budget.abort(new Error('attempt finished'));
        clearTimeout(abortTimer);
        clearTimeout(watchdog);
        stats.wallMs = Date.now() - started;
      }
    },

    async runCommand(command, { signal, timeoutMs = commandTimeoutMs } = {}) {
      if (!shellAvailable) return { exitCode: 1, output: 'Shell commands are unavailable on this system', timedOut: false };
      return runSandboxedCommand(command, workspace, { timeoutMs, signal, network, home: sandboxHome, env: commandEnv });
    },

    snapshot: (label) => checkpoints.snapshot(label),
    diff: (commit) => checkpoints.diffFrom(commit),
    changedFiles: (commit) => checkpoints.changedFiles(commit),
    resetTo: (commit) => checkpoints.resetTo(commit),
    readFile: async (filePath) => {
      const result = await tools.execute('read_file', { path: filePath });
      return result.ok ? result.content : undefined;
    },
  };
}
