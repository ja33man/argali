#!/usr/bin/env node
// Live reliability benchmark: runs spec scenarios against real Ollama models
// through the real agent, tools and sandbox, and judges results independently.
//
//   node bench/run.js --models qwen3:8b,qwen2.5-coder:14b --repeat 3
//   node bench/run.js --models qwen3:8b --scenarios T05,T15,C01

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OllamaAgent, buildSystemPrompt } from '../src/agent.js';
import { OllamaClient } from '../src/ollama-client.js';
import { createToolRegistry } from '../src/tools.js';
import { detectSandbox, runSandboxedCommand } from '../src/sandbox.js';
import { describeEnvironment } from '../src/project-context.js';
import { SCENARIOS, detectLeak } from './scenarios.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const options = {
    baseUrl: process.env['OLLAMA_BASE_URL'] ?? 'http://localhost:11434',
    models: [],
    scenarios: undefined,
    repeat: 1,
    numCtx: 16_384,
    timeoutMs: 300_000,
    think: undefined,
    temperature: undefined,
    pruneStaleMinChars: undefined,
    output: path.join(ROOT, 'bench-runs'),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index];
    const value = argv[index + 1];
    const take = () => {
      if (value === undefined) throw new Error(`Missing value for ${option}`);
      index += 1;
      return value;
    };
    switch (option) {
      case '--models':
      case '-m':
        options.models = take().split(',').map((item) => item.trim()).filter(Boolean);
        break;
      case '--scenarios':
      case '-s':
        options.scenarios = take().split(',').map((item) => item.trim().toUpperCase());
        break;
      case '--repeat':
        options.repeat = Number(take());
        break;
      case '--num-ctx':
        options.numCtx = Number(take());
        break;
      case '--timeout-ms':
        options.timeoutMs = Number(take());
        break;
      case '--think': {
        const raw = take();
        options.think = raw === 'on' ? true : raw === 'off' ? false : raw;
        break;
      }
      case '--temperature': {
        const raw = take();
        const temperature = Number(raw);
        if (!raw.trim() || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
          throw new Error('--temperature must be between 0 and 2');
        }
        options.temperature = temperature;
        break;
      }
      case '--prune-stale-min-chars': {
        const minChars = Number(take());
        if (!Number.isSafeInteger(minChars) || minChars < 1) {
          throw new Error('--prune-stale-min-chars must be a positive integer');
        }
        options.pruneStaleMinChars = minChars;
        break;
      }
      case '--base-url':
        options.baseUrl = take();
        break;
      case '--output':
        options.output = path.resolve(take());
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        throw new Error(`Unknown option: ${option}`);
    }
  }
  return options;
}

async function writeFiles(root, files = {}) {
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }
}

async function snapshotFiles(root, directory = root, result = {}) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (entry.name === '__pycache__' || entry.name.startsWith('.')) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) await snapshotFiles(root, absolute, result);
    else if (entry.isFile()) {
      const stat = await fs.stat(absolute);
      if (stat.size <= 64 * 1024) {
        result[path.relative(root, absolute).split(path.sep).join('/')] = await fs.readFile(absolute, 'utf8');
      }
    }
  }
  return result;
}

/**
 * Runs one scenario once. `makeClient` is injectable so the harness itself
 * can be tested with scripted clients.
 */
export async function runScenario(scenario, { makeClient, model, numCtx, shellAvailable = true, commandExecutor, signal, pruneStaleMinChars, toolMode = 'native' }) {
  const workspace = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), `bench-${scenario.id}-`)));
  await writeFiles(workspace, scenario.files);
  const events = [];
  const approvals = [];
  const contextWindow = scenario.numCtx ?? numCtx;
  const client = makeClient({ model, numCtx: contextWindow });
  let requests = 0;
  let cancelledAtRequest;
  const countingClient = {
    model,
    async chat(request) {
      requests += 1;
      return client.chat(request);
    },
  };

  const tools = createToolRegistry({
    workspace,
    timeoutMs: 60_000,
    ...(commandExecutor ? { commandExecutor } : {}),
    approve: async (action, info = {}) => {
      let allowed = true;
      if (info.tool === 'shell') {
        allowed = Boolean(scenario.allowCommand?.test(info.command.trim()));
      }
      approvals.push({ action, allowed });
      return allowed;
    },
  });
  const toolSchemas = tools.schemas.filter((schema) => shellAvailable || schema.function.name !== 'run_command');
  const agent = new OllamaAgent({
    client: countingClient,
    tools,
    toolSchemas,
    contextWindow,
    toolMode,
    pruneStale: pruneStaleMinChars,
    maxToolRounds: scenario.maxToolRounds ?? 25,
    systemPrompt: buildSystemPrompt({
      environment: await describeEnvironment(workspace, { shellAvailable }),
      projectInstructions: scenario.projectInstructions,
    }),
  });

  const turnResults = [];
  let answer = '';
  let error;
  const controller = new AbortController();
  const runSignal = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  const started = Date.now();
  for (const turn of scenario.turns) {
    const turnStart = Date.now();
    try {
      answer = await agent.run(turn, {
        signal: runSignal,
        onEvent(event) {
          events.push({ ...event, turn: turnResults.length });
          if (scenario.cancelOnFirstToolCall && event.type === 'tool_call' && !controller.signal.aborted) {
            cancelledAtRequest = requests;
            controller.abort();
          }
        },
      });
      error = undefined;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
      answer = '';
    }
    turnResults.push({ prompt: turn, answer, error, ms: Date.now() - turnStart });
    if (error) break;
  }
  const durationMs = Date.now() - started;

  let verify;
  if (scenario.verifyCommand) {
    const executor = commandExecutor ?? runSandboxedCommand;
    try {
      const result = await executor(scenario.verifyCommand, workspace, { timeoutMs: 60_000 });
      verify = { exitCode: result.exitCode, output: result.output.slice(-2000) };
    } catch (caught) {
      verify = { exitCode: -1, output: caught instanceof Error ? caught.message : String(caught) };
    }
  }
  const files = await snapshotFiles(workspace);

  const stats = events.filter((event) => event.type === 'stats');
  const toolCalls = events.filter((event) => event.type === 'tool_call');
  const toolErrors = events.filter((event) => event.type === 'tool_result' && !event.ok);
  const visibleText = turnResults.map((turn) => turn.answer).join('\n');
  const leaked = !scenario.allowJson && detectLeak(visibleText);

  const checks = scenario
    .check({
      answer,
      error,
      events,
      files,
      verify,
      turns: turnResults,
      requestsAfterCancel: cancelledAtRequest === undefined ? undefined : requests - cancelledAtRequest,
    })
    .map(([ok, label]) => ({ ok: Boolean(ok), label }));
  checks.push({ ok: !leaked, label: 'no protocol leakage' });

  await fs.rm(workspace, { recursive: true, force: true });
  return {
    scenario: scenario.id,
    name: scenario.name,
    model,
    passed: checks.every((check) => check.ok),
    checks,
    error,
    durationMs,
    requests,
    toolCalls: toolCalls.length,
    toolErrors: toolErrors.length,
    leaked,
    compactions: events.filter((event) => event.type === 'compacted').length,
    prunedChars: events.reduce((sum, event) => sum + (event.type === 'prune' ? event.chars : 0), 0),
    loopWarnings: events.filter((event) => event.type === 'loop_warning').length,
    formatCorrections: events.filter((event) => event.type === 'format_correction').length,
    contextOverflows: events.filter((event) => event.type === 'context_overflow').length,
    promptTokens: stats.reduce((sum, item) => sum + (item.promptTokens ?? 0), 0),
    promptEvalMs: stats.reduce((sum, item) => sum + (item.promptEvalDurationMs ?? 0), 0),
    outputTokens: stats.reduce((sum, item) => sum + (item.outputTokens ?? 0), 0),
    outputEvalMs: stats.reduce((sum, item) => sum + (item.evalDurationMs ?? 0), 0),
    maxPromptTokens: stats.reduce((max, item) => Math.max(max, item.promptTokens ?? 0), 0),
    loadMs: stats.reduce((sum, item) => sum + (item.loadDurationMs ?? 0), 0),
    approvals,
    turns: turnResults,
    toolTrace: toolCalls.map((call) => ({ name: call.name, args: call.args })),
    verify,
  };
}

async function fetchJson(url, init) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

async function modelMetadata(baseUrl, model) {
  try {
    const tags = await fetchJson(`${baseUrl}/api/tags`);
    const entry = tags.models.find((item) => item.name === model);
    return {
      digest: entry?.digest,
      parameterSize: entry?.details?.parameter_size,
      quantization: entry?.details?.quantization_level,
      family: entry?.details?.family,
      capabilities: entry?.capabilities,
      contextLength: entry?.details?.context_length,
    };
  } catch {
    return {};
  }
}

function pct(numerator, denominator) {
  return denominator ? `${Math.round((numerator / denominator) * 100)}%` : '-';
}

export function summarize(results, models, scenarios) {
  const lines = [];
  lines.push('| Scenario | ' + models.join(' | ') + ' |');
  lines.push('|---|' + models.map(() => '---').join('|') + '|');
  for (const scenario of scenarios) {
    const cells = models.map((model) => {
      const runs = results.filter((r) => r.model === model && r.scenario === scenario.id);
      if (runs.length === 0) return '-';
      const passed = runs.filter((r) => r.passed).length;
      const mark = passed === runs.length ? 'PASS' : passed === 0 ? 'FAIL' : 'FLAKY';
      return `${mark} ${passed}/${runs.length}`;
    });
    lines.push(`| ${scenario.id} ${scenario.name} | ${cells.join(' | ')} |`);
  }
  lines.push('');
  lines.push('| Metric | ' + models.join(' | ') + ' |');
  lines.push('|---|' + models.map(() => '---').join('|') + '|');
  const metric = (label, fn) => {
    lines.push(`| ${label} | ${models.map((model) => fn(results.filter((r) => r.model === model))).join(' | ')} |`);
  };
  metric('Task success rate', (rs) => pct(rs.filter((r) => r.passed).length, rs.length));
  metric('Protocol leakage rate', (rs) => pct(rs.filter((r) => r.leaked).length, rs.length));
  metric('Tool calls (total)', (rs) => rs.reduce((s, r) => s + r.toolCalls, 0));
  metric('Tool errors (total)', (rs) => rs.reduce((s, r) => s + r.toolErrors, 0));
  metric('Format corrections', (rs) => rs.reduce((s, r) => s + (r.formatCorrections ?? 0), 0));
  metric('Context overflows', (rs) => rs.reduce((s, r) => s + (r.contextOverflows ?? 0), 0));
  metric('Avg scenario time (s)', (rs) => (rs.length ? (rs.reduce((s, r) => s + r.durationMs, 0) / rs.length / 1000).toFixed(1) : '-'));
  metric('Prompt tokens (total)', (rs) => rs.reduce((s, r) => s + r.promptTokens, 0));
  metric('Prompt evaluation (s)', (rs) => (rs.reduce((s, r) => s + (r.promptEvalMs ?? 0), 0) / 1000).toFixed(1));
  metric('Stale tool output pruned (chars)', (rs) => rs.reduce((s, r) => s + (r.prunedChars ?? 0), 0));
  metric('Output tokens (total)', (rs) => rs.reduce((s, r) => s + r.outputTokens, 0));
  metric('Max prompt tokens', (rs) => rs.reduce((m, r) => Math.max(m, r.maxPromptTokens), 0));
  return lines.join('\n');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || options.models.length === 0) {
    process.stdout.write(`Usage: node bench/run.js --models TAG[,TAG] [--scenarios T01,C01] [--repeat N] [--num-ctx N] [--think on|off] [--temperature N] [--prune-stale-min-chars N] [--output DIR]\n\nScenarios:\n${SCENARIOS.map((s) => `  ${s.id}  ${s.name}`).join('\n')}\n`);
    return;
  }
  const sandbox = await detectSandbox();
  const shellAvailable = sandbox.available;
  if (!shellAvailable) process.stdout.write(`Shell sandbox unavailable: ${sandbox.reason}\n`);
  let scenarios = SCENARIOS;
  if (options.scenarios) {
    scenarios = SCENARIOS.filter((s) => options.scenarios.includes(s.id));
    const unknown = options.scenarios.filter((id) => !SCENARIOS.some((s) => s.id === id));
    if (unknown.length) throw new Error(`Unknown scenarios: ${unknown.join(', ')}`);
  }
  const skipped = scenarios.filter((s) => s.requiresShell && !shellAvailable).map((s) => s.id);
  scenarios = scenarios.filter((s) => !skipped.includes(s.id));

  const tags = (await fetchJson(`${options.baseUrl}/api/tags`)).models.map((m) => m.name);
  for (const model of options.models) {
    if (!tags.includes(model)) throw new Error(`Model ${model} is not installed on ${options.baseUrl}`);
  }
  const ollamaVersion = (await fetchJson(`${options.baseUrl}/api/version`).catch(() => ({}))).version;
  const pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
  const runId = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19);
  const outputDir = path.join(options.output, runId);
  await fs.mkdir(outputDir, { recursive: true });

  const makeClient = ({ model, numCtx }) =>
    new OllamaClient({
      baseUrl: options.baseUrl,
      model,
      numCtx,
      timeoutMs: options.timeoutMs,
      think: options.think,
      temperature: options.temperature,
      keepAlive: '10m',
    });

  const results = [];
  const metadata = {};
  for (const model of options.models) {
    metadata[model] = await modelMetadata(options.baseUrl, model);
    for (const scenario of scenarios) {
      for (let attempt = 1; attempt <= options.repeat; attempt += 1) {
        process.stdout.write(`${model}  ${scenario.id} #${attempt} ${scenario.name} ... `);
        const result = await runScenario(scenario, {
          makeClient, model, numCtx: options.numCtx, shellAvailable, pruneStaleMinChars: options.pruneStaleMinChars,
        });
        result.attempt = attempt;
        results.push(result);
        const failed = result.checks.filter((c) => !c.ok).map((c) => c.label);
        process.stdout.write(`${result.passed ? 'PASS' : 'FAIL'} (${(result.durationMs / 1000).toFixed(1)}s)${failed.length ? `  failed: ${failed.join('; ')}` : ''}${result.error ? `  error: ${result.error.slice(0, 120)}` : ''}\n`);
        await fs.writeFile(path.join(outputDir, 'results.json'), JSON.stringify({ results }, null, 2));
      }
    }
  }

  const report = {
    runId,
    date: new Date().toISOString(),
    runtimeVersion: pkg.version,
    ollamaVersion,
    baseUrl: options.baseUrl,
    config: { numCtx: options.numCtx, repeat: options.repeat, think: options.think, temperature: options.temperature, pruneStaleMinChars: options.pruneStaleMinChars, timeoutMs: options.timeoutMs },
    platform: `${os.platform()} ${os.release()}`,
    sandbox: sandbox.available ? sandbox.kind : `unavailable: ${sandbox.reason}`,
    skippedScenarios: skipped,
    models: metadata,
    results,
  };
  await fs.writeFile(path.join(outputDir, 'results.json'), JSON.stringify(report, null, 2));
  const table = summarize(results, options.models, scenarios);
  const header = `# Benchmark ${runId}\n\nOllama ${ollamaVersion ?? '?'} at ${options.baseUrl}; runtime ${pkg.version}; num_ctx ${options.numCtx}; repeat ${options.repeat}; think ${options.think ?? 'model default'}; temperature ${options.temperature ?? 'model default'}; stale-result pruning threshold ${options.pruneStaleMinChars ?? 'off'}.\n${skipped.length ? `Skipped (shell sandbox unavailable): ${skipped.join(', ')}\n` : ''}\nModels: ${options.models.map((m) => `${m} (${metadata[m].parameterSize ?? '?'} ${metadata[m].quantization ?? ''}, ${String(metadata[m].digest ?? '').slice(0, 12)})`).join('; ')}\n\nT11 (malformed JSON) and T12 (protocol leakage) are covered by deterministic unit tests; leakage is also checked in every live scenario.\n\n`;
  await fs.writeFile(path.join(outputDir, 'summary.md'), `${header}${table}\n`);
  process.stdout.write(`\n${table}\n\nSaved ${path.relative(process.cwd(), outputDir)}/{results.json,summary.md}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
