import { createHash } from 'node:crypto';
import { isConnectionError } from '../ollama-client.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { structuredCall } from './structured.js';
import {
  ARCHITECTURE_SCHEMA,
  BRIEF_SCHEMA,
  CONTRACT_SCHEMA,
  CRITIQUE_SCHEMA,
  INTAKE_SCHEMA,
  PLAN_CHECKLIST,
  TASKS_SCHEMA,
  TASK_CHECKLIST,
  TASK_REVIEW_SCHEMA,
  BRIEF_CHECK_SCHEMA,
  TEST_ARBITRATION_SCHEMA,
  TEST_REVIEW_SCHEMA,
  CONTRACT_CHECK_SCHEMA,
} from './schemas.js';
import { buildCommandAllowlist } from './executor.js';
import { applyTemplate, chooseTemplate, fillPlaceholders, listTemplates, misplacedFiles, packageNameFor, placeInTemplate, templateGotchas } from './templates.js';
import { detectToolchains, hasExecutable } from '../project-context.js';
import { formatFailures, readJUnitFailures } from './junit.js';
import { gotchasFor, learnErrors, learnedFor, parseGotchas, renderGotchas } from './gotchas.js';
import { addMissingTestImports, fixKotlinBacktickNames, fixKotlinNullableUse, removeShadowingDeclarations, projectDeclarations, qualifyProjectImports, removeTestCasesUsing, removeUnresolvedImports, unresolvedImportLocations } from './autofix.js';
import { checkArchitecture, checkTasks, ensureModuleTests, ensureTaskTests, isTestFile, topologicalOrder, countTestCases } from './checks.js';
import { BuildStore, renderArchitecture, renderBrief, renderContract, renderPlan } from './store.js';

/**
 * Build mode, planning half (milestone M1): a state machine in code drives
 * narrow, structured model calls and keeps all state in files.
 *
 *   intake -> brief (human gate) -> architecture -> contracts
 *          -> review (critique loop) -> plan gate (human) -> decompose -> ready
 *
 * Every step gets a fresh, small context assembled from the artifacts, so
 * the project can be larger than the model's context window and a build can
 * be resumed at any phase.
 */

export const PHASES = ['intake', 'brief', 'architecture', 'contracts', 'review', 'plan_gate', 'decompose', 'implement', 'integrate', 'done'];
const MAX_REVIEW_ROUNDS = 3;
const MAX_TASK_ATTEMPTS = 3;
/** Deterministic import fixes per task run before they count as an attempt (a model can keep adding bad imports). */
const MAX_IMPORT_FIXES = 3;
const MAX_ARBITRATIONS = 3;
/** Hard limits per task and session: every model run counts and the count never goes down, so no path can loop forever. */
const DEFAULT_MAX_TASK_RUNS = 12;
const DEFAULT_TASK_TIMEOUT_MS = 60 * 60_000;
/** Phase transitions in one session; the plan review and user revisions loop back, but never this often. */
const MAX_PHASE_STEPS = 60;
/** Effective prompt tokens per second below which a model is assumed to re-read its whole prompt every step. */
const SLOW_PROMPT_RATE = 1_000;
/** Source text of the task's files put straight into the coder's prompt. */
const TASK_FILES_PROMPT_CHARS = 16_000;
const TASK_FILE_PROMPT_CHARS = 6_000;

/**
 * Names of failing test cases in a test run's output: JUnit reports
 * ("- Class.method: ..."), pytest ("FAILED path::name"), go ("--- FAIL: Name"),
 * Gradle console ("Class > method FAILED").
 */
export function failingTestNames(output) {
  const names = new Set();
  const text = String(output ?? '');
  for (const match of text.matchAll(/^- [\w$.]+\.([\w$]+): /gmu)) names.add(match[1]);
  for (const match of text.matchAll(/FAILED [^\s:]+::([\w$]+)/gu)) names.add(match[1]);
  for (const match of text.matchAll(/--- FAIL: ([\w$/]+)/gu)) names.add(match[1]);
  for (const match of text.matchAll(/^\s*[\w$.]+ > ([\w$]+)(?:\(\))? FAILED/gmu)) names.add(match[1]);
  return [...names];
}

/** Thrown when a task has used up its run or time budget. */
class BudgetExceeded extends Error {}

/** A model's final answer that blames the tests (any language). */
export function claimsTestWrong(answer) {
  return /\b(the |this |that |a )?tests?\b[^.\n]{0,80}\b(is|are|seems?|looks?)\s+(wrong|incorrect|invalid|broken|buggy|inconsistent)|\b(wrong|incorrect|invalid|buggy|impossible)\s+(test|expectation|assertion)s?\b|\btests?\b[^.\n]{0,60}\bcontradicts?\b/iu.test(String(answer ?? ''));
}

/**
 * Per-task budget. `spend` is called before every model run; it throws
 * BudgetExceeded instead of starting a run that is over the limit.
 */
export class TaskBudget {
  constructor({ maxRuns = DEFAULT_MAX_TASK_RUNS, maxMs = DEFAULT_TASK_TIMEOUT_MS, now = Date.now } = {}) {
    this.maxRuns = maxRuns;
    this.maxMs = maxMs;
    this.now = now;
    this.started = now();
    this.runs = [];
  }

  spend(kind) {
    if (this.runs.length >= this.maxRuns) throw new BudgetExceeded(`used all ${this.maxRuns} model runs for this task (${this.summary()})`);
    const elapsed = this.now() - this.started;
    if (elapsed >= this.maxMs) throw new BudgetExceeded(`used the task time limit of ${Math.round(this.maxMs / 60_000)} min (${this.summary()})`);
    this.runs.push(kind);
  }

  summary() {
    const counts = {};
    for (const kind of this.runs) counts[kind] = (counts[kind] ?? 0) + 1;
    return Object.entries(counts).map(([kind, count]) => `${count} ${kind}`).join(', ') || 'no runs';
  }
}
const MAX_INTEGRATION_ATTEMPTS = 2;
const OUTPUT_TAIL_CHARS = 4_000;
const PLACEHOLDER_PATTERNS = [
  [/raise NotImplementedError/u, 'raise NotImplementedError'],
  [/\bTODO\(\)/u, 'TODO()'],
  [/#\s*TODO:?\s*implement|\/\/\s*TODO:?\s*implement/iu, 'TODO implement'],
  [/throw new Error\(['"`]not implemented/iu, 'not implemented'],
  [/^\s*(def [^\n]+:\s*\n\s*)pass\s*$/mu, 'function body is only "pass"'],
];
const MAX_CONTEXT_CHARS = 14_000;

const PLANNER_SYSTEM = `You are a senior software architect. You plan projects that a small local coding model will implement one small task at a time, so plans must be explicit, simple and concrete.
Principles:
- Build what was asked; keep scope tight. Prefer the standard library and few, well-known dependencies. Everything must run locally.
- Small modules with one responsibility each (1-3 files), clear interfaces, no circular dependencies.
- Every requirement must be verifiable by a test or a command.
- Use the user's language for prose fields (Russian or English); keep identifiers, file names and commands in English.`;

const CRITIC_SYSTEM = `You are a strict reviewer of software project plans. You check a plan against a checklist and report only real, concrete problems with a precise fix. Do not praise. Do not invent requirements that the brief does not contain. A problem is a "blocker" if the project cannot work as planned, "major" if a requirement would be missed or the design will clearly cause failures, "minor" otherwise.`;

const ERROR_LINE = /^(- \w+\.\w+: |e: |error[:\s]|.*\berror:|.*Error:|.*Exception\b|.*FAILED\b|.*AssertionError|.*expected[:<]|E\s{2,}|FAIL:|ERROR:|Traceback|.*Unresolved reference|.*Type mismatch|.*Missing return)/u;

/** The lines of a build/test log that carry the actual errors (compilers and test runners). */
export function extractErrorLines(output, max = 25) {
  const lines = [];
  for (const raw of String(output).split('\n')) {
    const line = raw.replace(/file:\/\/\/\S*\/([^/\s]+:\d+:\d+)/u, '$1').trimEnd();
    if (!line.trim() || /^(\* Try:|> Run with|> Get more help|BUILD FAILED|FAILURE: Build failed|Picked up JAVA_TOOL_OPTIONS)/u.test(line.trim())) continue;
    if (ERROR_LINE.test(line.trim()) && !lines.includes(line)) lines.push(line);
    if (lines.length >= max) break;
  }
  // Compiler diagnostics ("e: ...", "error: ...") say more than "Task ... FAILED".
  const specific = (line) => /^(e: |error[:\s])|\berror:/u.test(line.trim());
  return [...lines.filter(specific), ...lines.filter((line) => !specific(line))];
}

/** A stable fingerprint of a failure, to notice the same error coming back. */
export function errorSignature(verification) {
  const lastLine = String(verification.output).split('\n').map((line) => line.trim()).filter((line) => line && !/^(BUILD FAILED|\* Try|> )/u.test(line)).at(-1) ?? '';
  const first = extractErrorLines(verification.output, 3).join(' | ') || `${verification.problems.join(' | ')} | ${lastLine}`;
  return first.replace(/:\d+(:\d+)?/gu, '').replace(/\d+(\.\d+)?\s*(ms|s)\b/gu, '').replace(/\s+/gu, ' ').trim().slice(0, 300);
}

/**
 * Compile errors that the test author must fix, not the coder: an unresolved
 * name inside one of the (locked) test files that no contract promises, such
 * as a missing import of `assertThrows`. A name the contracts define is the
 * code's to provide.
 */
/**
 * Names the files of other unfinished tasks define, by file base name
 * (`GameState.kt` -> `GameState`): a test of this task may not use them,
 * because the coder of this task may not write those files.
 */
export function laterTaskNames(plan, task) {
  const names = new Set();
  for (const other of plan?.tasks ?? []) {
    if (other.id === task.id || other.status === 'done') continue;
    for (const file of other.files ?? []) {
      if (isTestFile(file)) continue;
      const base = path.basename(file).replace(/\.[^.]+$/u, '');
      if (/^[A-Za-z_]\w*$/u.test(base)) names.add(base);
    }
  }
  for (const file of task.files ?? []) names.delete(path.basename(file).replace(/\.[^.]+$/u, ''));
  return names;
}

export function testOwnedCompileErrors(errorLines, testFiles, contractText = '', testContents = {}, laterNames = new Set()) {
  const testNames = new Set(testFiles.map((file) => path.basename(file)));
  const contents = Object.fromEntries(Object.entries(testContents).map(([file, text]) => [path.basename(file), text]));
  const owned = [];
  for (const line of errorLines) {
    const match = /([\w.-]+\.\w+):\d+(?::\d+)?:? *Unresolved reference:? *'?`?([\w$]+)/u.exec(line);
    if (match && testNames.has(match[1])) {
      const name = match[2];
      // A name of a later task is the test's mistake even when the module's contract defines it.
      if (laterNames.has(name) || !new RegExp(`\\b${name.replace(/\$/gu, '\\$')}\\b`, 'u').test(contractText)) owned.push(line.trim());
      continue;
    }
    // A syntax error inside a test file is always the test's.
    const syntax = /([\w.-]+\.\w+):\d+(?::\d+)?:?\s*(Syntax error|Expecting|Name contains illegal characters|Unclosed|Unexpected tokens|Missing '\)'|Missing '\}')/u.exec(line);
    if (syntax && testNames.has(syntax[1])) {
      owned.push(line.trim());
      continue;
    }
    // A call to a helper the test file defines itself, used wrongly: only the test can be fixed.
    const at = /([\w.-]+\.\w+):(\d+):(\d+)/u.exec(line);
    if (!at || !testNames.has(at[1]) || !contents[at[1]]) continue;
    const source = contents[at[1]];
    const callee = enclosingCall(source.split('\n')[Number(at[2]) - 1] ?? '', Number(at[3]));
    if (callee && definesFunction(source, callee) && !new RegExp(`\\b${callee}\\b`, 'u').test(contractText)) owned.push(line.trim());
  }
  return owned;
}

/** The name of the function whose argument list contains 1-based `column` on `text`, if any. */
function enclosingCall(text, column) {
  let depth = 0;
  for (let index = Math.min(column - 2, text.length - 1); index >= 0; index -= 1) {
    const char = text[index];
    if (char === ')') depth += 1;
    else if (char === '(') {
      if (depth === 0) return /([A-Za-z_$][\w$]*)\s*$/u.exec(text.slice(0, index))?.[1];
      depth -= 1;
    }
  }
  return undefined;
}

/** Whether `source` declares a function called `name` (Kotlin, Java, Python, JS/TS, Go, Rust, Swift). */
function definesFunction(source, name) {
  return new RegExp(`(\\b(fun|def|function|func|fn)\\s+(<[^>]*>\\s*)?${name}\\s*[(<])|(\\b(void|boolean|int|static|private|public|protected)\\s+[\\w<>\\[\\], ]*\\b${name}\\s*\\()`, 'u').test(source);
}

/**
 * Model and JSON failures may be tolerated where a check is optional, but a
 * programming error must never be swallowed as "no problems found".
 */
function rethrowBugs(error) {
  if (error instanceof ReferenceError || error instanceof TypeError || error instanceof SyntaxError && !/JSON/u.test(error.message)) throw error;
  // An unreachable server is not "no problems found" either: stop, so nothing is decided on a missing answer.
  if (error?.serverUnavailable || isConnectionError(error)) throw serverDown(error);
}

function serverDown(error) {
  if (error?.serverUnavailable) return error;
  const wrapped = new Error(`The Ollama server is not reachable (${error?.message ?? error}).`);
  wrapped.serverUnavailable = true;
  return wrapped;
}

/** Whether a failure is a failing check a reviewer can judge (not a compile error, not an environment problem). */
export function isArbitrable(verification, testFiles = []) {
  const failing = extractErrorLines(verification.output, 8);
  const compileErrors = failing.filter((line) => /^(e: |error[:\s])|\berror: /u.test(line.trim()));
  if (compileErrors.length) return compileErrors.every((line) => inTestFile(line, testFiles));
  return failing.some((line) => /expected|Assertion|assert|Exception|^- \w+\.\w+: /u.test(line.trim()));
}

/**
 * A compile error located in one of the (locked) test files: it may be the
 * test using something the contract never promised, which only a reviewer
 * can tell apart from code that does not match its contract.
 */
function inTestFile(line, testFiles) {
  const names = new Set(testFiles.map((file) => path.basename(file)));
  const at = /([\w.-]+\.\w+):\d+/u.exec(line);
  return Boolean(at && names.has(at[1]));
}

/** Folders never searched for project files. */
const SKIPPED_DIRS = new Set(['.git', '.argali', '.gradle', '.kotlin', '.idea', 'build', 'node_modules', '__pycache__', '.venv', 'venv', 'target', 'dist']);

/** Workspace-relative paths of files with one of the given base names. */
async function findFilesNamed(workspace, names, { maxDepth = 12 } = {}) {
  const found = [];
  const walk = async (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = await fs.readdir(path.join(workspace, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relative = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) await walk(relative, depth + 1);
      } else if (names.has(entry.name)) {
        found.push(relative);
      }
    }
  };
  await walk('', 0);
  return found;
}

function dependentsOf(plan, id) {
  const result = new Set();
  const visit = (target) => {
    for (const task of plan.tasks) {
      if (task.depends_on.includes(target) && !result.has(task.id)) {
        result.add(task.id);
        visit(task.id);
      }
    }
  };
  visit(id);
  return [...result];
}

function clip(text, maxChars = MAX_CONTEXT_CHARS) {
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n...[truncated]` : text;
}

async function workspaceSummary(workspace) {
  let entries = [];
  try {
    entries = (await fs.readdir(workspace, { withFileTypes: true }))
      .filter((entry) => !entry.name.startsWith('.') && entry.name !== 'node_modules')
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name));
  } catch {
    // empty or unreadable workspace
  }
  const tools = await detectToolchains();
  const toolLine = `\nInstalled tools on this machine: ${tools.join(', ') || 'unknown'}. Use only these in commands (e.g. "python3", not "python", if only python3 is listed).`;
  if (entries.length === 0) return `The project folder is empty: this is a new project.${toolLine}`;
  let readme = '';
  for (const name of ['README.md', 'README', 'readme.md']) {
    try {
      readme = (await fs.readFile(path.join(workspace, name), 'utf8')).split('\n').slice(0, 40).join('\n');
      break;
    } catch {
      // no readme
    }
  }
  return `The project folder already contains: ${entries.slice(0, 60).join(', ')}${readme ? `\n\nREADME (start):\n${readme}` : ''}\nPlan changes that fit the existing code and conventions.${toolLine}`;
}

/** Guidance for the chosen template, with this project's names filled in. */
function templateGuidance(template, brief) {
  if (!template) return '';
  const values = { appName: brief.title, packageName: packageNameFor(brief.title) };
  const roots = (template.rules.sourceRoots ?? []).map((root) => fillPlaceholders(root, values));
  return `\n## Project template (already chosen: ${template.name})\nThe project starts from this known-good template; its files already exist. Set "template" to "${template.name}".\n${fillPlaceholders(template.description, values)}\nEvery source file you plan MUST be inside one of: ${roots.join(', ')}. Tests go in ${fillPlaceholders(template.rules.testRoot ?? roots[1] ?? roots[0], values)}.\n`;
}

function renderIssues(issues) {
  return issues.map((item) => `- [${item.severity}] ${item.where}: ${item.problem}. Fix: ${item.fix}`).join('\n');
}

function contractDigest(contract) {
  return `${contract.module}: ${contract.interface.map((item) => item.signature).join('; ')}`;
}

/**
 * io: { status(text), info(text), warn(text), show(markdown),
 *       choose(question, options, recommended) -> answer,
 *       pickFeatures(features) -> indices of selected features,
 *       approve(title, markdown) -> { approved: true } | { feedback } }
 * With autoApprove (benchmarks, headless) the recommended answers and all
 * "must" features are taken and every gate is approved.
 */
export class BuildOrchestrator {
  /**
   * think: per-role reasoning switch for thinking models, e.g.
   * { critic: true, architect: true }. Few calls benefit a lot from it.
   */
  constructor({ workspace, clients, io, autoApprove = false, signal, think = {}, executor, taskReview = true, maxTaskRuns = DEFAULT_MAX_TASK_RUNS, taskTimeoutMs = DEFAULT_TASK_TIMEOUT_MS, frozenTests = false, testsFirst = true, withTests = true }) {
    this.maxTaskRuns = maxTaskRuns;
    this.taskTimeoutMs = taskTimeoutMs;
    this.think = think;
    this.executor = executor;
    this.taskReview = taskReview;
    this.workspace = workspace;
    this.store = new BuildStore(workspace);
    this.planner = clients.planner;
    this.critic = clients.critic ?? clients.planner;
    this.io = io;
    this.autoApprove = autoApprove;
    this.signal = signal;
    // Benchmarks: the given tests are the fixed yardstick; nobody may rewrite or dispute them.
    this.frozenTests = frozenTests;
    // false: the coder writes the code first, then the test author writes tests against it and the contract.
    this.testsFirst = testsFirst;
    // false (MVP): no tests at all; each step must only build (stack.run_command), like a first working version.
    this.withTests = withTests;
  }

  async start(task) {
    await this.store.reset();
    const state = {
      version: 1,
      task,
      phase: 'intake',
      createdAt: new Date().toISOString(),
      models: { planner: this.planner.model, critic: this.critic.model },
      reviewRound: 0,
      feedback: [],
    };
    await this.store.saveState(state);
    await this.store.decision(`Build started: ${task}`);
    return this.resume();
  }

  /** Runs phases from the saved state until the plan is ready (or a phase throws). */
  async resume() {
    let state = await this.store.state();
    if (!state) throw new Error('No build in this folder. Start one with /build <what to build>.');
    let steps = 0;
    while (state.phase !== 'done') {
      steps += 1;
      if (steps > MAX_PHASE_STEPS) throw new Error(`The build went through ${MAX_PHASE_STEPS} phases without finishing (now at "${state.phase}"); stopping to avoid a loop. See .argali/build/decisions.md, then run /build resume.`);
      // Without an executor (planning only) stop once the plan is ready.
      if (state.phase === 'implement' && !this.executor) break;
      const handler = this[`_${state.phase}`];
      if (!handler) throw new Error(`Unknown build phase ${state.phase}`);
      this.io.status?.(`Build: ${state.phase.replace('_', ' ')}`);
      const next = await handler.call(this, state);
      state.phase = next;
      await this.store.saveState(state);
    }
    return state;
  }

  async _call(phase, client, options) {
    const started = Date.now();
    try {
      const result = await structuredCall(client, {
        signal: this.signal,
        ...options,
        onAttempt: (attempt) => {
          if (attempt > 1) this.io.status?.(`Build: ${phase} (retry ${attempt})`);
        },
        onDegenerate: (reason) => this.io.info?.(`[${phase}: ${reason}; retrying]`),
        onWait: (reason) => this.io.status?.(`Build: ${phase} (${reason})`),
      });
      await this.store.log({ phase, model: client.model, ok: true, attempts: result.attempts, ...result.stats, wallMs: Date.now() - started });
      return result.value;
    } catch (error) {
      await this.store.log({ phase, model: client.model, ok: false, error: error.message, ...(error.stats ?? {}), wallMs: Date.now() - started });
      throw error;
    }
  }

  async _intake(state) {
    const context = await workspaceSummary(this.workspace);
    const intake = await this._call('intake', this.planner, {
      system: PLANNER_SYSTEM,
      schema: INTAKE_SCHEMA,
      user: `Task from the user:\n${state.task}\n\n${context}\n\nDo this:
1. summary: restate what will be built in 2-3 sentences.
2. project_type: e.g. "Python CLI app", "REST API", "static web page".
3. assumptions: what you assume where the task is silent.
4. questions: at most 5, only where the answer changes the design (stack, storage, interface, platform). Each with 2-4 short options and the option you recommend. Ask nothing you can reasonably assume.
5. proposed_features: "must" for everything the task needs; "nice" for at most 4 genuinely useful additions the user did not ask for.`,
    });
    const answers = [];
    for (const question of intake.questions) {
      const recommended = question.recommended && question.options.includes(question.recommended) ? question.recommended : question.options[0];
      const answer = this.autoApprove || !this.io.choose
        ? recommended
        : await this.io.choose(question.question, question.options, recommended);
      answers.push({ question: question.question, answer: answer || recommended });
    }
    let selected = intake.proposed_features.filter((feature) => feature.priority === 'must');
    if (!this.autoApprove && this.io.pickFeatures) {
      const indices = await this.io.pickFeatures(intake.proposed_features);
      selected = indices.map((index) => intake.proposed_features[index]).filter(Boolean);
    }
    const rejected = intake.proposed_features.filter((feature) => !selected.includes(feature));
    state.intake = { ...intake, answers, selected, rejected };
    await this.store.writeJson('intake.json', state.intake);
    return 'brief';
  }

  async _brief(state) {
    const { intake } = state;
    const feedback = state.feedback.filter((item) => item.phase === 'brief').map((item) => item.text);
    const brief = await this._call('brief', this.planner, {
      system: PLANNER_SYSTEM,
      schema: BRIEF_SCHEMA,
      user: `Write the project brief.

Task: ${state.task}
Understanding: ${intake.summary} (${intake.project_type})
Assumptions:\n${intake.assumptions.map((item) => `- ${item}`).join('\n') || '- none'}
Decisions by the user:\n${intake.answers.map((item) => `- ${item.question} -> ${item.answer}`).join('\n') || '- none'}
Features to build:\n${intake.selected.map((item) => `- ${item.name}: ${item.description}`).join('\n')}
Features the user declined (out of scope):\n${intake.rejected.map((item) => `- ${item.name}`).join('\n') || '- none'}
${feedback.length ? `\nThe user reviewed an earlier version and asked:\n${feedback.map((item) => `- ${item}`).join('\n')}\n` : ''}
Rules: feature ids F1, F2, ...; acceptance criterion ids AC1, AC2, .... out_of_scope lists only things that are truly not needed: if a declined item is required for a selected feature to work (for example reading saved data back so it can be listed), keep it in scope as part of that feature instead. Every acceptance criterion must be objectively checkable; "verify" says exactly how (a test or a command and its expected result). Put stack and platform decisions into constraints.`,
    });
    if (!state.briefChecked) {
      state.briefChecked = true;
      const problems = await this._checkBrief(brief);
      if (problems.length) {
        this.io.info?.(`Brief check: ${problems.length} problem(s); revising the brief`);
        state.feedback.push({ phase: 'brief', text: `Fix these problems in the brief: ${problems.join(' | ')}` });
        await this.store.writeJson('reviews/brief.json', { problems });
        await this.store.saveBrief(brief);
        return 'brief';
      }
    }
    await this.store.saveBrief(brief);
    if (!state.template) {
      const template = await chooseTemplate(`${state.task}\n${brief.title}\n${brief.summary}\n${brief.constraints.join('\n')}`);
      if (template) {
        state.template = template.name;
        await this.store.decision(`Template chosen: ${template.name}`);
      }
    }
    if (this.autoApprove) return 'architecture';
    const verdict = await this.io.approve('Project brief', renderBrief(brief));
    if (verdict.approved) {
      await this.store.decision('Brief approved by the user');
      return 'architecture';
    }
    state.feedback.push({ phase: 'brief', text: verdict.feedback });
    await this.store.decision(`Brief revision requested: ${verdict.feedback}`);
    return 'brief';
  }

  async _template(state) {
    return (await listTemplates()).find((item) => item.name === state.template);
  }

  /** Finds places in a contract that a tester and a developer could read differently. */
  async _checkContract(contract, contracts, architecture) {
    try {
      const module = architecture.modules.find((item) => item.name === contract.module);
      const others = (module?.depends_on ?? []).map((name) => contracts[name]).filter(Boolean);
      const result = await this._call(`contract-check:${contract.module}`, this.critic, {
        think: this.think.critic,
        system: CRITIC_SYSTEM,
        schema: CONTRACT_CHECK_SCHEMA,
        user: `One developer will write tests from this contract and another will write the code, without talking to each other. Find every point where they could reasonably make different assumptions.

${clip(renderContract(contract), 6_000)}
${others.length ? `\nContracts it builds on:\n${clip(others.map(renderContract).join('\n'), 3_000)}` : ''}
Language: ${architecture.stack.language}

Check: how each call changes state (whose turn, counters, flags) and the initial state; types used consistently between signatures and examples; constructors/factories in examples match the declarations; results for edge cases (invalid input, game or process already finished); examples have concrete expected results. Report only real gaps, each with a concrete fix. Return an empty list if the contract is unambiguous.`,
      });
      return result.problems.map((item) => `${item.where}: ${item.problem} (fix: ${item.fix})`);
    } catch (error) {
      rethrowBugs(error);
      return [];
    }
  }

  /** Finds contradictions in a brief (e.g. a needed capability marked out of scope). */
  async _checkBrief(brief) {
    try {
      const result = await this._call('brief-check', this.critic, {
        system: CRITIC_SYSTEM,
        schema: BRIEF_CHECK_SCHEMA,
        user: `Check this project brief for internal problems only.

${clip(renderBrief(brief), 6_000)}

Report a problem only if:
- something in "Out of scope" or "Constraints" is required for a feature or acceptance criterion to work (for example listing saved data needs loading it back), or
- an acceptance criterion cannot be checked objectively, or
- two items contradict each other.
Return an empty list when there is no such problem.`,
      });
      return result.problems.map((item) => `${item.where}: ${item.problem} (fix: ${item.fix})`);
    } catch (error) {
      rethrowBugs(error);
      return [];
    }
  }

  async _architecture(state, { issues = [] } = {}) {
    const brief = await this.store.readJson('brief.json');
    const previous = await this.store.readJson('architecture.json');
    const human = state.feedback.filter((item) => item.phase === 'plan' && !item.applied);
    const allIssues = [...issues, ...human.map((item) => ({ severity: 'major', where: 'user feedback', problem: item.text, fix: 'Change the plan as the user asks' }))];
    const revising = previous && allIssues.length > 0;
    const architecture = await this._call(revising ? 'architecture-revision' : 'architecture', this.planner, {
      think: this.think.architect,
      system: PLANNER_SYSTEM,
      schema: ARCHITECTURE_SCHEMA,
      user: `${revising ? 'Revise the architecture to fix the listed problems. Keep everything else unchanged.' : 'Design the architecture for this brief.'}

${clip(renderBrief(brief))}
${await workspaceSummary(this.workspace)}
${templateGuidance(state.template ? await this._template(state) : undefined, brief)}
${revising ? `\nCurrent architecture (JSON):\n${clip(JSON.stringify(previous), 8_000)}\n\nProblems to fix:\n${renderIssues(allIssues)}\n` : ''}
Rules:
- modules[].name in snake_case; each module 1-3 files with project-relative paths; tests live in the module they test (e.g. tests/test_storage.py belongs to storage).
- modules[].covers lists the feature (F#) and acceptance criterion (AC#) ids the module implements; together the modules must cover every id in the brief.
- depends_on lists module names only; no cycles.
- stack.test_command and stack.run_command are exact shell commands for the project root.`,
      check: async (value) => {
        const errors = checkArchitecture(brief, value).filter((item) => item.severity === 'blocker').map((item) => `${item.where}: ${item.problem}`);
        const template = state.template ? await this._template(state) : undefined;
        if (template) {
          const values = { appName: brief.title, packageName: packageNameFor(brief.title) };
          // Fix the predictable mistakes (bare file names, no tests) instead of asking again.
          for (const module of value.modules) module.files = placeInTemplate(module.files, template.rules, values);
          ensureModuleTests(value, { testRoot: template.rules.testRoot ? fillPlaceholders(template.rules.testRoot, values) : undefined });
          const wrong = misplacedFiles(value.modules.flatMap((module) => module.files), template.rules, values);
          if (wrong.length) errors.push(`These files are outside the template's source folders (${(template.rules.sourceRoots ?? []).map((root) => fillPlaceholders(root, values)).join(', ')}): ${wrong.join(', ')}`);
        } else {
          ensureModuleTests(value);
        }
        return errors;
      },
    });
    if (state.template) architecture.template = state.template;
    for (const item of human) item.applied = true;
    await this.store.saveArchitecture(architecture);
    state.changedModules = previous
      ? architecture.modules
          .filter((module) => {
            const old = previous.modules.find((item) => item.name === module.name);
            return !old || JSON.stringify(old) !== JSON.stringify(module);
          })
          .map((module) => module.name)
      : architecture.modules.map((module) => module.name);
    return 'contracts';
  }

  async _contracts(state) {
    const contractProblems = state.contractProblems ?? {};
    const feedbackFor = (name) => (contractProblems[name]?.length ? `\n\nA reviewer found these problems in the previous version of this contract; fix all of them:\n${contractProblems[name].map((item) => `- ${item}`).join('\n')}` : '');
    const brief = await this.store.readJson('brief.json');
    const architecture = await this.store.readJson('architecture.json');
    const existing = await this.store.contracts(architecture);
    const changed = new Set(state.changedModules ?? architecture.modules.map((module) => module.name));
    const ordered = topologicalOrder(architecture.modules, (module) => module.name, (module) => module.depends_on);
    const contracts = { ...existing };
    for (const module of ordered) {
      const dependencyChanged = module.depends_on.some((dep) => changed.has(dep));
      if (contracts[module.name] && !changed.has(module.name) && !dependencyChanged) continue;
      this.io.status?.(`Build: contract for ${module.name}`);
      const dependencies = module.depends_on.map((dep) => contracts[dep]).filter(Boolean);
      const contract = await this._call(`contract:${module.name}`, this.planner, {
        system: PLANNER_SYSTEM,
        schema: CONTRACT_SCHEMA,
        user: `Write the interface contract for module "${module.name}".

Project: ${brief.title} - ${brief.summary}
Stack: ${architecture.stack.language} (${architecture.stack.frameworks.join(', ') || 'standard library'}), tests with ${architecture.stack.test_framework}
Module: ${module.name} - ${module.responsibility}
Files: ${module.files.join(', ')}
Covers: ${module.covers.map((id) => {
          const item = [...brief.features, ...brief.acceptance_criteria].find((entry) => entry.id === id);
          return item ? `${id} ${item.name ?? item.text}` : id;
        }).join('; ') || '(none)'}
${dependencies.length ? `\nContracts of modules it depends on:\n${clip(dependencies.map(renderContract).join('\n'), 6_000)}` : ''}

Rules:
- "module" must be "${module.name}". List every public class, function, method, endpoint or command that other modules, tests or users rely on, with an exact signature in ${architecture.stack.language} syntax (parameter and return types), what it does, and the errors it raises.
- For anything with state, say exactly how each call changes it (for example "after a valid move the turn passes from X to O"), and what the initial state is.
- Keep types consistent: the same value has the same type in every signature and example (do not mix e.g. String and Char).
- Constructors and factory functions in examples must match the declared ones.
- Give 2-4 examples with concrete inputs AND the exact expected results (e.g. "after makeMove(0), makeMove(3), makeMove(1), makeMove(4), makeMove(2): checkWin() returns 'X'").${feedbackFor(module.name)}`,
        check: (value) => (value.module !== module.name ? [`module must be "${module.name}"`] : []),
      });
      contracts[module.name] = contract;
      changed.add(module.name);
      await this.store.saveContract(contract);
    }
    // Ambiguous contracts make the test author and the coder disagree; check
    // each new contract once and rewrite it if a reviewer finds such gaps.
    const toCheck = [...changed].filter((name) => contracts[name] && !(state.contractsChecked ?? []).includes(name));
    const rewrite = {};
    for (const name of toCheck) {
      this.io.status?.(`Build: checking contract ${name}`);
      const problems = await this._checkContract(contracts[name], contracts, architecture);
      state.contractsChecked = [...(state.contractsChecked ?? []), name];
      if (problems.length) rewrite[name] = problems;
    }
    if (Object.keys(rewrite).length) {
      state.contractProblems = rewrite;
      state.changedModules = Object.keys(rewrite);
      this.io.info?.(`Contract check: rewriting ${Object.keys(rewrite).join(', ')}`);
      await this.store.writeJson('reviews/contracts.json', rewrite);
      return 'contracts';
    }
    state.contractProblems = {};
    state.changedModules = [];
    return 'review';
  }

  async _review(state) {
    const brief = await this.store.readJson('brief.json');
    const architecture = await this.store.readJson('architecture.json');
    const contracts = await this.store.contracts(architecture);
    state.reviewRound += 1;
    const automatic = checkArchitecture(brief, architecture, contracts);
    const critique = await this._call(`review:${state.reviewRound}`, this.critic, {
      think: this.think.critic,
      system: CRITIC_SYSTEM,
      schema: CRITIQUE_SCHEMA,
      user: `Review this plan.

${clip(renderBrief(brief), 5_000)}
${clip(renderArchitecture(architecture), 6_000)}
## Contract signatures
${clip(Object.values(contracts).map(contractDigest).join('\n'), 4_000)}

## Automatic checks already found
${automatic.length ? renderIssues(automatic) : '- nothing'}

## Checklist (answer every item in "checks", in this order, with concrete evidence)
${PLAN_CHECKLIST.map(([id, text]) => `${id}. ${text}`).join('\n')}

Also look for: dependencies pointing the wrong way (storage or core logic depending on the user interface), contradictions inside the brief (something required that is also out of scope), and stated constraints that make the acceptance criteria hard to test.
Report each problem once in "issues" with the exact place and fix. verdict is "pass" only if there is no blocker or major issue.`,
    });
    const issues = [...automatic, ...critique.issues.map((item) => ({ ...item, source: 'critic' }))];
    const blocking = issues.filter((item) => item.severity === 'blocker' || item.severity === 'major');
    const review = { round: state.reviewRound, checks: critique.checks, issues, verdict: blocking.length ? 'revise' : 'pass', model: this.critic.model };
    await this.store.saveReview(review);
    this.io.info?.(`Plan review round ${review.round}: ${review.verdict === 'pass' ? 'passed' : `${blocking.length} blocking issue(s)`}${issues.length - blocking.length ? `, ${issues.length - blocking.length} minor` : ''}`);
    if (review.verdict === 'revise' && state.reviewRound < MAX_REVIEW_ROUNDS) {
      await this._architecture(state, { issues: blocking });
      return 'contracts';
    }
    state.lastReview = { round: review.round, verdict: review.verdict, open: blocking.length };
    return 'plan_gate';
  }

  async _plan_gate(state) {
    const architecture = await this.store.readJson('architecture.json');
    const contracts = await this.store.contracts(architecture);
    const review = state.lastReview;
    const summary = [
      renderArchitecture(architecture),
      '## Contracts',
      ...Object.values(contracts).map((contract) => `- ${contractDigest(contract)}`),
      '',
      `## Review: ${review.verdict === 'pass' ? `passed in round ${review.round}` : `${review.open} blocking issue(s) remain after ${review.round} rounds (see .argali/build/reviews/)`}`,
    ].join('\n');
    if (this.autoApprove) return 'decompose';
    const verdict = await this.io.approve('Architecture and plan', summary);
    if (verdict.approved) {
      await this.store.decision(`Plan approved by the user (review: ${review.verdict}, round ${review.round})`);
      return 'decompose';
    }
    state.feedback.push({ phase: 'plan', text: verdict.feedback, applied: false });
    await this.store.decision(`Plan revision requested: ${verdict.feedback}`);
    state.reviewRound = Math.max(0, MAX_REVIEW_ROUNDS - 1); // one more review round after the revision
    await this._architecture(state);
    return 'contracts';
  }

  async _decompose(state) {
    const brief = await this.store.readJson('brief.json');
    const architecture = await this.store.readJson('architecture.json');
    const contracts = await this.store.contracts(architecture);
    const result = await this._call('decompose', this.planner, {
      system: PLANNER_SYSTEM,
      schema: TASKS_SCHEMA,
      user: `Break the approved plan into implementation tasks for a small coding model.

${clip(renderArchitecture(architecture), 7_000)}
## Contract signatures
${clip(Object.values(contracts).map(contractDigest).join('\n'), 4_000)}
## Acceptance criteria
${brief.acceptance_criteria.map((item) => `- ${item.id}: ${item.text}`).join('\n')}

Rules:
- ids T1, T2, ...; order tasks so dependencies come first; depends_on lists task ids.
- Foundations first: modules nobody depends on last (usually the CLI/UI and wiring), modules with no dependencies (data model, storage, core logic) first. A task may depend only on tasks of the same module or of modules its module depends on.
- Each task implements real behaviour in 1-3 files of ONE module AND the tests for it: list the test file in files. A module may need several tasks.
- No tasks that only create empty files or folders. Put setup (package layout, config) into the first real task that needs it.
- done_when is objective, e.g. "\`${architecture.stack.test_command}\` passes the tests in tests/test_storage.py".
- Every module gets at least one task.${state.feedback.filter((item) => item.phase === 'tasks').map((item) => `\n- The user asked: ${item.text}`).join('')}`,
      check: async (value) => {
        const template = state.template ? await this._template(state) : undefined;
        if (template) {
          const values = { appName: brief.title, packageName: packageNameFor(brief.title) };
          for (const task of value.tasks) task.files = placeInTemplate(task.files, template.rules, values);
        }
        ensureTaskTests(value.tasks, architecture);
        return checkTasks(value.tasks, architecture);
      },
    });
    // Foundations first: order by the module dependency graph, then by the
    // model's order, while keeping every task after its dependencies.
    const moduleOrder = topologicalOrder(architecture.modules, (module) => module.name, (module) => module.depends_on).map((module) => module.name);
    const rank = (task) => {
      const index = moduleOrder.indexOf(task.module);
      return index === -1 ? moduleOrder.length : index;
    };
    const prioritized = result.tasks.map((task, index) => ({ task, index })).sort((left, right) => rank(left.task) - rank(right.task) || left.index - right.index).map((item) => item.task);
    const ordered = topologicalOrder(prioritized, (task) => task.id, (task) => task.depends_on);
    const plan = {
      createdAt: new Date().toISOString(),
      testCommand: architecture.stack.test_command,
      tasks: ordered.map((task) => ({ ...task, status: 'pending', attempts: 0 })),
    };
    await this.store.savePlan(plan);
    await this.store.decision(`Plan decomposed into ${plan.tasks.length} tasks`);
    return 'implement';
  }

  // ---------------------------------------------------------------- build loop

  async _projectContext() {
    const brief = await this.store.readJson('brief.json');
    const architecture = await this.store.readJson('architecture.json');
    const contracts = await this.store.contracts(architecture);
    this.executor.setAllowedCommands?.(buildCommandAllowlist(architecture.stack));
    return { brief, architecture, contracts };
  }

  /**
   * Makes sure the stack's commands exist before spending attempts on them.
   * "python" without a python binary becomes "python3" when that exists.
   */
  async _preflight(architecture, plan) {
    const stack = architecture.stack;
    const problems = [];
    let changed = false;
    // Python test discovery from the project root needs tests/ to be a package.
    const plannedFiles = [...(plan?.tasks ?? []).flatMap((task) => task.files), ...architecture.modules.flatMap((module) => module.files)];
    if (/python/iu.test(stack.language) && plannedFiles.some((file) => /^tests?\/test_[^/]+\.py$/u.test(file))) {
      const folder = plannedFiles.find((file) => /^tests?\//u.test(file)).split('/')[0];
      const marker = path.join(this.workspace, folder, '__init__.py');
      try {
        await fs.access(marker);
      } catch {
        await fs.mkdir(path.dirname(marker), { recursive: true });
        await fs.writeFile(marker, '');
        await this.store.decision(`Created ${folder}/__init__.py so the test runner finds the tests`);
      }
    }
    for (const key of ['test_command', 'run_command', 'install_command', 'deploy_command']) {
      const command = stack[key]?.trim();
      if (!command) continue;
      const executable = command.replace(/^(\w+=\S+\s+)+/u, '').split(/\s+/u)[0];
      if (executable.startsWith('./') || executable.startsWith('/')) continue; // project-local scripts appear with the template or tasks
      if (await hasExecutable(executable)) continue;
      if (executable === 'python' && (await hasExecutable('python3'))) {
        stack[key] = command.replace(/^((?:\w+=\S+\s+)*)python\b/u, '$1python3');
        changed = true;
        continue;
      }
      if (executable === 'pip' && (await hasExecutable('pip3'))) {
        stack[key] = command.replace(/^((?:\w+=\S+\s+)*)pip\b/u, '$1pip3');
        changed = true;
        continue;
      }
      problems.push(`${key} \`${command}\` needs "${executable}", which is not installed`);
    }
    if (changed) {
      await this.store.saveArchitecture(architecture);
      await this.store.decision(`Adjusted stack commands to installed tools: test \`${stack.test_command}\``);
      this.io.info?.(`Using \`${stack.test_command}\` (adjusted to the installed tools)`);
    }
    return problems;
  }

  async _implement(state) {
    const context = await this._projectContext();
    const missing = await this._preflight(context.architecture, await this.store.readJson('plan.json'));
    // A resumed build gives blocked tasks a fresh set of attempts.
    const before = await this.store.readJson('plan.json');
    if (before.tasks.some((task) => task.status === 'blocked' || task.status === 'in_progress')) {
      for (const task of before.tasks) {
        if (task.status === 'blocked' || task.status === 'in_progress') {
          task.status = 'pending';
          task.testFixes = 0; // a resume gives the test author its fixes again, like the coder its attempts
          task.attempts = 0;
          task.reviewed = false;
          delete task.blockedReason;
        }
      }
      await this.store.savePlan(before);
    }
    if (missing.length) {
      throw new Error(`The build environment is missing tools: ${missing.join('; ')}. Install them (or change the stack in ${'.argali/build/architecture.json'}) and run /build resume.`);
    }
    this.executor.setAllowedCommands?.(buildCommandAllowlist(context.architecture.stack));
    // Conditional pitfalls: the template's GOTCHAS.md plus mistakes that came back in this build.
    this._gotchaSections = parseGotchas(await templateGotchas((state.template ?? context.architecture.template)?.trim()));
    this._learned = (await this.store.readJson('gotchas.json')) ?? {};
    const plan = await this.store.readJson('plan.json');
    const template = (state.template ?? context.architecture.template)?.trim();
    if (template && !state.templateApplied) {
      const known = (await listTemplates()).some((item) => item.name === template);
      if (known) {
        const written = await applyTemplate(template, this.workspace, { appName: context.brief.title, packageName: packageNameFor(context.brief.title) });
        await this.store.decision(`Applied template ${template} (${written.length} files)`);
        this.io.info?.(`Created the project from template ${template} (${written.length} files)`);
      } else {
        await this.store.decision(`Unknown template "${template}" ignored`);
      }
      state.templateApplied = true;
      await this.store.saveState(state);
    }
    if (!this.autoApprove && !state.tasksApproved && this.io.approve) {
      const verdict = await this.io.approve('Tasks to build', renderPlan(plan));
      if (!verdict.approved) {
        state.feedback.push({ phase: 'tasks', text: verdict.feedback });
        await this.store.decision(`Task list revision requested: ${verdict.feedback}`);
        return 'decompose';
      }
      state.tasksApproved = true;
      await this.store.saveState(state);
    }
    for (const task of plan.tasks) {
      if (['done', 'skipped', 'blocked'].includes(task.status)) continue;
      const stuck = task.depends_on.find((dep) => ['blocked', 'skipped'].includes(plan.tasks.find((item) => item.id === dep)?.status));
      if (stuck) {
        task.status = 'blocked';
        task.blockedReason = `depends on ${stuck}, which was not completed`;
        await this.store.savePlan(plan);
        continue;
      }
      await this._runTask(task, plan, context);
      if (task.status === 'blocked' || task.status === 'skipped') {
        const dependents = dependentsOf(plan, task.id);
        if (task.status === 'blocked' && dependents.length && (this.autoApprove || !this.io.escalate)) {
          // Nothing useful can be built on top of a missing foundation.
          await this.store.decision(`Build stopped: ${task.id} is blocked and ${dependents.length} task(s) depend on it (${dependents.join(', ')})`);
          this.io.warn?.(`Build stopped: ${task.id} "${task.title}" is blocked and ${dependents.length} task(s) depend on it.`);
          const error = new Error(`Build stopped at ${task.id} "${task.title}": ${task.blockedReason ?? 'it did not pass'}. ${dependents.length} task(s) depend on it. Give a hint or a stronger model (build.models.fallback) and run /build resume.`);
          error.buildStopped = true;
          throw error;
        }
      }
    }
    return 'integrate';
  }

  /** The pitfalls section for a prompt about `files`, for 'code' (coder) or 'tests' (test author). */
  _gotchas(files, role) {
    return renderGotchas([...gotchasFor(this._gotchaSections ?? [], files, role), ...learnedFor(this._learned, files)]);
  }

  _taskPrompt(task, plan, { brief, architecture, contracts }, feedback, filesText) {
    const module = architecture.modules.find((item) => item.name === task.module);
    const contract = contracts[task.module];
    const dependencies = (module?.depends_on ?? []).map((name) => contracts[name]).filter(Boolean);
    const done = plan.tasks.filter((item) => item.status === 'done');
    const stack = architecture.stack;
    return `You are implementing ONE task of a planned project. Work only on this task.

# Project
${brief.title}: ${brief.summary}
Stack: ${stack.language}${stack.frameworks.length ? ` (${stack.frameworks.join(', ')})` : ''}; tests: ${stack.test_framework}
Test command: \`${stack.test_command}\`
Constraints: ${brief.constraints.join('; ') || 'none'}

# Task ${task.id}: ${task.title}
${task.description}
Files to create or change: ${task.files.join(', ')}
Done when: ${task.done_when}

${contract ? clip(renderContract(contract), 5_000) : `(no contract for module ${task.module})`}
${dependencies.length ? `
# Contracts you may call
${clip(dependencies.map(renderContract).join('\n'), 4_000)}` : ''}
${done.length ? `
# Already done (files exist; read them before changing anything they define)
${done.map((item) => `- ${item.id} ${item.title}: ${item.files.join(', ')}`).join('\n')}` : ''}

${filesText ? `
# Current content of this task's files
These are the files as they are right now; do not read them again unless you changed them.
${filesText}
` : ''}
${this._gotchas(task.files.filter((file) => !isTestFile(file)), 'code')}
# How to work
1. ${filesText ? 'The task\'s files are shown above. Read' : 'Read any of the listed files that already exist, and'} the files of modules you call${filesText ? ' when you need more than their contracts' : ''}.
2. ${task.testsWritten ? `The tests (${task.files.filter(isTestFile).join(', ')}) are already written and locked: you cannot change them. Write the implementation that makes them pass. If you are sure a test is wrong, stop and start your final answer with "The test is wrong:" and the reason; the build sends it back to the test author.` : !this.withTests ? `This build has no tests yet (a first working version): write the implementation only, do not write tests, and run \`${stack.run_command || stack.test_command}\` until it succeeds.` : this.testsFirst ? 'Write the tests for this task in its test file, then the implementation.' : `Write the implementation only; the test author writes the tests (${task.files.filter(isTestFile).join(', ') || 'none'}) after your code builds. Make it compile; run \`${stack.test_command}\` to check that the project builds and the existing tests still pass.`} Follow the contract exactly: names, signatures, return values, errors.
3. Run \`${stack.test_command}\` with run_command. Read the output, fix the code (or a wrong test), and run it again until it passes.
   For a file you created in this task, rewrite it completely with write_file instead of many edit_file calls. Make one change per reply and check its result before the next.
4. No placeholders (TODO, pass, NotImplementedError), no hard-coded answers. Do not edit other modules' files unless this task cannot work otherwise.
5. End with two sentences: what you implemented and the final test result.${feedback ? `

# Previous attempt was rejected
${feedback}
Fix exactly these problems first.` : ''}`;
  }

  async _verifyTask(task, { architecture }, { codePhase = false } = {}) {
    const problems = [];
    for (const file of task.files) {
      // Code first: the task's tests are written after the code, so they may not exist yet.
      if (codePhase && isTestFile(file)) continue;
      const content = await this.executor.readFile(file);
      if (content === undefined) {
        problems.push(`${file} does not exist`);
        continue;
      }
      for (const [pattern, label] of PLACEHOLDER_PATTERNS) {
        if (pattern.test(content)) problems.push(`${file} still contains a placeholder (${label})`);
      }
    }
    // MVP: the step only has to build.
    const command = this.withTests ? architecture.stack.test_command : (architecture.stack.run_command || architecture.stack.test_command);
    if (!this.withTests) codePhase = true;
    const startedAt = Date.now() - 1_000;
    const result = await this.executor.runCommand(command, { signal: this.signal });
    const output = String(result.output ?? '');
    let tail = output.length > OUTPUT_TAIL_CHARS ? `...\n${output.slice(-OUTPUT_TAIL_CHARS)}` : output;
    if (result.exitCode !== 0 && !result.timedOut) {
      // Gradle/Maven hide assertion messages in XML reports; put them first.
      const failures = await readJUnitFailures(this.workspace, { since: startedAt });
      if (failures.length) tail = `Failed tests (from the JUnit reports):\n${formatFailures(failures)}\n\n${tail}`;
    }
    // Problems no code change can fix: missing tools, or the sandbox refusing access.
    const environmentError = result.exitCode === 127 || /command not found|No such file or directory: '?\.\/gradlew|Operation not permitted/u.test(output);
    if (result.timedOut) problems.push(`\`${command}\` timed out`);
    else if (!codePhase && /NO TESTS RAN|Ran 0 tests|collected 0 items|no tests ran|No tests found/u.test(output)) {
      problems.push(`\`${command}\` found no tests. Check that the test files are named like the runner expects (e.g. tests/test_*.py), contain test classes/functions, and (Python) that the tests folder has an __init__.py`);
    } else if (result.exitCode !== 0) problems.push(`\`${command}\` failed with exit code ${result.exitCode}`);
    return { ok: problems.length === 0, problems, output: tail, command, environmentError: !result.timedOut && result.exitCode !== 0 && environmentError };
  }

  async _reviewTask(task, diff, verification, { architecture, contracts }) {
    const contract = contracts[task.module];
    const review = await this._call(`task-review:${task.id}`, this.critic, {
      think: this.think.critic,
      system: CRITIC_SYSTEM.replace('project plans', 'code changes').replace('Do not invent requirements that the brief does not contain.', 'Judge only this task; later tasks will add other features.'),
      schema: TASK_REVIEW_SCHEMA,
      user: `Review the change made for task ${task.id}: ${task.title}
${task.description}
Done when: ${task.done_when}
Language: ${architecture.stack.language}

${contract ? clip(renderContract(contract), 4_000) : ''}

## Diff
${clip(diff, 12_000)}

## Test output (\`${verification.command}\`, passed)
${clip(verification.output, 2_000)}

## Checklist
${TASK_CHECKLIST.map((item, index) => `${index + 1}. ${item}`).join('\n')}

Report only real problems in this diff, each with the file and a concrete fix. verdict is "pass" when there is no blocker or major issue.`,
    });
    return review;
  }

  /**
   * When the same check keeps failing, small models assume the test is right
   * and bend the code to it, even when the test's expectation is wrong. A
   * reviewer with a fresh context decides which side is wrong.
   */
  async _arbitrateTest(task, verification, { architecture, contracts }) {
    // Only a failing check, or a test that does not compile, can be "wrong".
    const testFiles = task.files.filter(isTestFile);
    if (!isArbitrable(verification, testFiles)) return undefined;
    const failing = extractErrorLines(verification.output, 8);
    const compiling = failing.some((line) => inTestFile(line, testFiles));
    const files = [];
    for (const file of task.files) {
      const content = await this.executor.readFile(file);
      if (content) files.push(`--- ${file} ---\n${clip(content, 4_000)}`);
    }
    try {
      // A model shares its own blind spots: if the critic is the model that
      // wrote the test and code, let the fallback model judge instead.
      const arbiter = this._arbiter();
      const result = await this._call(`test-arbitration:${task.id}`, arbiter, {
        think: this.think.critic,
        system: compiling
          ? 'You are a careful reviewer. The locked unit tests do not compile, and the errors are inside the test files. Decide whether the tests use something the contract does not define (test_wrong), or the code does not provide what the contract defines (code_wrong). Compare the failing test lines with the contract signatures; do not assume the test is right.'
          : 'You are a careful reviewer. A test keeps failing after several fix attempts. Decide whether the test expectation, the code, or both are wrong. Work it out step by step from the code (simulate the calls, track the state); do not assume the test is right.',
        schema: TEST_ARBITRATION_SCHEMA,
        user: `Task ${task.id}: ${task.title}
${task.description}
Language: ${architecture.stack.language}

${contracts[task.module] ? clip(renderContract(contracts[task.module]), 3_000) : ''}

Failing checks:
${failing.join('\n')}

${clip(files.join('\n\n'), 10_000)}

The contract's examples are always right: if the failing test checks the same situation as a contract example and expects the same result, the test is right and the code is wrong (code_wrong), whatever the code returns.
verdict: test_wrong if the test expects something the contract or the game rules do not imply; code_wrong if the code breaks the contract; both_wrong; or unsure. reasoning: the concrete evidence (e.g. the state after each call). fix: exactly what to change.`,
      });
      await this.store.writeJson(`reviews/${task.id}-test-arbitration.json`, result);
      return result;
    } catch (error) {
      // A model or JSON failure leaves the dispute undecided; a bug in this code must not be hidden.
      rethrowBugs(error);
      return undefined;
    }
  }

  /** Contracts of the task's module and its dependencies, as plain text. */
  _contractText(task, { architecture, contracts }) {
    const names = [task.module, ...(architecture.modules.find((item) => item.name === task.module)?.depends_on ?? [])];
    return names.map((name) => contracts[name]).filter(Boolean).map(renderContract).join('\n');
  }

  /**
   * Test-first with separate roles: a stronger model writes only the tests
   * from the contract; the coder then implements against them and may not
   * change them. Used when a fallback model is configured.
   */
  /**
   * Has the test author write (or fix) the task's tests, then checks every
   * version against the contract before the coder works on it. Problems the
   * check finds go back to the author once; that fix is not re-checked, so a
   * disagreement between author and reviewer cannot loop.
   */
  async _writeTests(task, plan, context, reason, budget) {
    if (!(await this._authorTests(task, plan, context, reason, budget))) return false;
    if (!budget) return true;
    await this._checkTests(task, plan, context, budget);
    return true;
  }

  /** Reviews the current version of the tests once; problems go back to the author once. */
  async _checkTests(task, plan, context, budget) {
    task.testsReviewedRevision = task.testRevision ?? 0;
    budget.spend('test review');
    const problems = await this._reviewTests(task, context);
    if (problems.length) {
      this.io.info?.(`${task.id}: test review found ${problems.length} problem(s) before coding; the author fixes them`);
      await this.store.decision(`${task.id}: test review found ${problems.length} problem(s)`);
      await this._authorTests(task, plan, context, `A reviewer checked the tests against the contract and found:\n${problems.map((item) => `- ${item.test}: ${item.problem}. Fix: ${item.fix}`).join('\n')}`, budget);
      task.testsReviewedRevision = task.testRevision;
    }
    await this.store.savePlan(plan);
  }

  async _authorTests(task, plan, context, reason, budget, options = {}) {
    const written = await this._authorTestsOnce(task, plan, context, reason, budget, options);
    if (!written) return written;
    // An empty or missing test file must never be locked as the yardstick: retry once, then stop the task.
    let empty = await this._testFilesWithoutCases(task);
    if (empty.length) {
      this.io.info?.(`${task.id}: the test author left ${empty.join(', ')} without test cases; asking again`);
      await this.store.decision(`${task.id}: test file(s) without test cases: ${empty.join(', ')}`);
      await this._authorTestsOnce(task, plan, context, `${reason ? `${reason}\n\n` : ''}These test files are missing or contain no test case: ${empty.join(', ')}. Write complete test files with write_file: the package line, imports and test cases.`, budget, {});
      empty = await this._testFilesWithoutCases(task);
      if (empty.length) throw new BudgetExceeded(`the test author wrote no test cases in ${empty.join(', ')}`);
    }
    await this._removeShadowingDeclarations(task, plan);
    await this._removeLaterNameTests(task, plan, context, budget);
    return written;
  }

  /**
   * A test file may not declare its own copy of project code (a fake `class Board` in a test
   * shadows the real one for every test in the package, so the tests test the fake). Such
   * declarations are cut out without a model.
   */
  async _removeShadowingDeclarations(task, plan) {
    const projectFiles = [...new Set(plan.tasks.flatMap((item) => item.files))].filter((file) => !isTestFile(file));
    const names = new Set(projectFiles.map((file) => path.basename(file).replace(/\.[^.]+$/u, '')).filter((name) => /^[A-Za-z_]\w*$/u.test(name)));
    const sources = [];
    for (const file of projectFiles) {
      const content = await this.executor.readFile(file).catch(() => undefined);
      if (content !== undefined) sources.push({ content });
    }
    for (const name of Object.keys(projectDeclarations(sources))) names.add(name);
    const removed = [];
    for (const file of task.files.filter(isTestFile)) {
      const content = await this.executor.readFile(file).catch(() => undefined);
      if (content === undefined) continue;
      const result = removeShadowingDeclarations(file, content, names);
      if (!result.removed.length) continue;
      await fs.writeFile(path.join(this.workspace, file), result.content);
      removed.push(...result.removed.map((name) => `${path.basename(file)}: ${name}`));
    }
    if (removed.length) {
      task.testRevision = (task.testRevision ?? 0) + 1;
      this.io.info?.(`${task.id}: removed copies of project code from the tests (${removed.join(', ')})`);
      await this.store.decision(`${task.id}: tests declared their own copies of project code; removed: ${removed.join(', ')}`);
    }
    return removed;
  }

  /** Tests may not use what a later task writes: the coder of this task could never make them compile. */
  async _removeLaterNameTests(task, plan, context, budget) {
    let later = await this._testsUsingLaterNames(task, plan);
    if (later.length) {
      // First without a model: cut the cases out, the way an IDE would.
      const removed = [];
      for (const { file, names } of later) {
        const content = await this.executor.readFile(file);
        const result = removeTestCasesUsing(file, content, names);
        if (!result.removed.length || countTestCases(file, result.content) === 0) continue;
        await fs.writeFile(path.join(this.workspace, file), result.content);
        removed.push(...result.removed);
      }
      if (removed.length) {
        task.removedTests = [...new Set([...(task.removedTests ?? []), ...removed])];
        task.testRevision = (task.testRevision ?? 0) + 1;
        this.io.info?.(`${task.id}: removed test case(s) that use a later task's code: ${removed.join(', ')}`);
        await this.store.decision(`${task.id}: removed test case(s) using later-task names: ${removed.join(', ')}`);
        later = await this._testsUsingLaterNames(task, plan);
      }
    }
    if (later.length) {
      const names = [...new Set(later.flatMap((item) => item.names))];
      this.io.info?.(`${task.id}: the tests use ${names.join(', ')}, which a later task writes; the author removes those cases`);
      await this.store.decision(`${task.id}: tests used later-task names ${names.join(', ')}; removing those cases`);
      await this._authorTestsOnce(task, plan, context, `These names are written by later tasks, not by this one: ${names.join(', ')}. Delete every test case (and helper) in ${later.map((item) => item.file).join(', ')} that uses any of them; keep all other test cases unchanged.`, budget, { targeted: true });
      later = await this._testsUsingLaterNames(task, plan);
      if (later.length) throw new BudgetExceeded(`the tests still use names a later task writes (${[...new Set(later.flatMap((item) => item.names))].join(', ')})`);
    }
  }

  /** Test files of the task that use a name a later task writes, with those names (comments ignored). */
  async _testsUsingLaterNames(task, plan) {
    const names = laterTaskNames(plan, task);
    if (!names.size) return [];
    const found = [];
    for (const file of task.files.filter(isTestFile)) {
      const content = (await this.executor.readFile(file).catch(() => undefined)) ?? '';
      const code = content.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/(^|[^:])\/\/.*$/gmu, '$1').replace(/^\s*#.*$/gmu, '');
      const used = [...names].filter((name) => new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, 'u').test(code));
      if (used.length) found.push({ file, names: used });
    }
    return found;
  }

  /** Test files of the task that are missing, empty or have no test case. */
  async _testFilesWithoutCases(task) {
    const empty = [];
    for (const file of task.files.filter(isTestFile)) {
      const content = (await this.executor.readFile(file).catch(() => undefined)) ?? '';
      if (countTestCases(file, content) === 0) empty.push(file);
    }
    return empty;
  }

  async _authorTestsOnce(task, plan, context, reason, budget, { targeted = false } = {}) {
    const tests = task.files.filter(isTestFile);
    const author = this.executor.testAuthorModel ?? this.executor.fallbackModel;
    if (!tests.length || !author) return false;
    budget?.spend('test author');
    // A new revision of the tests: earlier failures say nothing about it.
    task.testRevision = (task.testRevision ?? 0) + 1;
    if (targeted) {
      // Rewriting a whole test file brings new mistakes each time; edit only the disputed cases.
      this.io.status?.(`Build: ${task.id} tests corrected by ${author}`);
      this.executor.lockFiles?.([]);
      const contract = context.contracts[task.module];
      await this.executor.runAgent(`Correct the existing unit tests of task ${task.id}: ${task.title} (files: ${tests.join(', ')}). Do not implement code and do not run the tests.

${reason}

${contract ? clip(renderContract(contract), 4_000) : ''}
${this._gotchas(tests, 'tests')}
Rules:
- Change ONLY the test cases named above, with edit_file. Every other test stays exactly as it is.
- When a test case must be deleted, remove the whole test function including its annotation and comments.
- For a corrected case, make the data match its comment and the contract; work out the expected value by hand.
- Never change an expected value that a contract example states for the same situation, whatever a reviewer or the code says: the example is right. If such a case is disputed, leave it unchanged.
- End with one sentence saying what you changed.`, { signal: this.signal, testAuthor: true });
      await this.store.decision(`${task.id}: tests corrected by ${author}`);
      await this._fixTestImports(task);
      return true;
    }
    const { architecture, contracts } = context;
    const contract = contracts[task.module];
    const dependencies = (architecture.modules.find((item) => item.name === task.module)?.depends_on ?? []).map((name) => contracts[name]).filter(Boolean);
    this.io.status?.(`Build: ${task.id} tests written by ${author}`);
    this.executor.lockFiles?.([]);
    await this.executor.runAgent(`Write ONLY the unit tests for task ${task.id}: ${task.title}. Another developer will write the implementation afterwards; do not implement it.

${task.description}
Done when: ${task.done_when}
Test files to write: ${tests.join(', ')}
Language: ${architecture.stack.language}; test framework: ${architecture.stack.test_framework}

${contract ? clip(renderContract(contract), 5_000) : ''}
${dependencies.length ? `\n# Contracts of code the tests may use\n${clip(dependencies.map(renderContract).join('\n'), 3_000)}` : ''}
${reason ? `\n# Why the tests are being (re)written\n${reason}\n` : ''}${this._gotchas(tests, 'tests')}
Rules:
- Test only behaviour stated in the contract and the task. Use exactly the contract's names and signatures. Do not invent expectations for situations the contract does not describe.
- Make the data match the comment: if a comment says which positions or values are used, build exactly those.
- For every assertion, work out the expected value by hand from the rules and write that reasoning as a short comment (e.g. the board after each move). Do not guess.
- Prefer small, independent test cases (one behaviour each), including at least one error case from the contract.
${this.testsFirst ? '- Read existing implementation files only to see what already exists; the code for this task may not exist yet, so the tests may not compile until it is written. Do not run the tests.' : '- The implementation of this task already exists and builds. Read it for the exact names, types and nullability, so the tests compile. But take every expected value from the contract and its examples, worked out by hand, never from what the code does: the code may be wrong, and a test that copies it proves nothing. Do not run the tests.'}${(() => { const later = [...laterTaskNames(plan, task)]; return later.length ? `\n- Use only code this task writes or that already exists. Later tasks write ${later.join(', ')}: do not use them in these tests, even if the contract describes them.` : ''; })()}
- Write the test files with write_file and end with one sentence listing the test cases.`, { signal: this.signal, testAuthor: true });
    task.testsAuthoredBy = author;
    await this.store.decision(`${task.id}: tests written by ${author}${reason ? ' (rewrite after arbitration)' : ''}`);
    await this._fixTestImports(task);
    return true;
  }

  /** Adds imports the task's test files use but forgot. Returns the lines added. */
  /**
   * Import lines a compiler could not resolve, in this task's files: an
   * unused one is deleted, one naming a type the project declares in a single
   * package gets that package. Returns what was changed.
   */
  async _fixUnresolvedImports(task, plan, output) {
    const locations = unresolvedImportLocations(output);
    if (!locations.length) return [];
    const read = async (file) => this.executor.readFile(file).catch(() => undefined);
    const sources = [];
    for (const file of new Set(plan.tasks.flatMap((item) => item.files))) {
      const content = await read(file);
      if (content !== undefined) sources.push({ content });
    }
    const declarations = projectDeclarations(sources);
    const changed = [];
    for (const file of task.files) {
      const lines = locations.filter((location) => location.file.replace(/\\/gu, '/').endsWith(`/${file}`) || location.file === file).map((location) => location.line);
      if (!lines.length) continue;
      const content = await read(file);
      if (content === undefined) continue;
      const qualified = qualifyProjectImports(content, lines, declarations);
      // Line numbers shift when qualifying deleted a line; locate the rest again by content.
      const remaining = lines
        .map((line) => content.split('\n')[line - 1])
        .filter((text) => text !== undefined && qualified.content.split('\n').includes(text))
        .map((text) => qualified.content.split('\n').indexOf(text) + 1);
      const cleaned = removeUnresolvedImports(qualified.content, remaining);
      const notes = [...qualified.fixed, ...cleaned.removed.map((line) => `${line} (removed: unresolvable and unused)`)];
      if (!notes.length) continue;
      await fs.writeFile(path.join(this.workspace, file), cleaned.content);
      changed.push(...notes.map((note) => `${path.basename(file)}: ${note}`));
    }
    if (changed.length) {
      this.io.info?.(`${task.id}: fixed imports (${changed.join('; ')})`);
      await this.store.decision(`${task.id}: fixed unresolvable imports: ${changed.join('; ')}`);
    }
    return changed;
  }

  /** Cuts the named test cases (functions with their annotations) from the task's test files. Returns the names cut. */
  async _deleteTestCases(task, names) {
    const cut = [];
    for (const file of task.files.filter(isTestFile)) {
      const content = await this.executor.readFile(file).catch(() => undefined);
      if (content === undefined) continue;
      const result = removeShadowingDeclarations(file, content, names);
      if (!result.removed.length || countTestCases(file, result.content) === 0) continue;
      await fs.writeFile(path.join(this.workspace, file), result.content);
      cut.push(...result.removed);
    }
    return cut;
  }

  /** Kotlin test files: `!!` where a nullable value is used as non-null. Returns the changed lines. */
  async _fixTestNullability(task, errors) {
    const changed = [];
    for (const file of task.files.filter(isTestFile)) {
      const content = await this.executor.readFile(file).catch(() => undefined);
      if (content === undefined) continue;
      const result = fixKotlinNullableUse(file, content, errors);
      if (!result.fixed.length) continue;
      await fs.writeFile(path.join(this.workspace, file), result.content);
      changed.push(...result.fixed.map((line) => `${path.basename(file)}:${line}`));
    }
    if (changed.length) {
      this.io.info?.(`${task.id}: made nullable values non-null in the tests (${changed.length} line(s))`);
      await this.store.decision(`${task.id}: added !! in tests: ${changed.join('; ')}`);
    }
    return changed;
  }

  async _fixTestImports(task) {
    const added = [];
    for (const file of task.files.filter(isTestFile)) {
      const absolute = path.join(this.workspace, file);
      let content;
      try {
        content = await fs.readFile(absolute, 'utf8');
      } catch {
        continue;
      }
      const named = fixKotlinBacktickNames(file, content);
      const fixed = addMissingTestImports(file, named.content);
      if (!fixed.added.length && !named.fixed.length) continue;
      await fs.writeFile(absolute, fixed.content);
      added.push(...fixed.added.map((line) => `${path.basename(file)}: ${line}`), ...named.fixed.map((name) => `${path.basename(file)}: renamed test \`${name}\``));
    }
    if (added.length) {
      this.io.info?.(`${task.id}: added missing test imports (${added.join('; ')})`);
      await this.store.decision(`${task.id}: added missing test imports: ${added.join('; ')}`);
    }
    return added;
  }

  /**
   * An agent resends the whole conversation each step. When re-reading it
   * takes most of an attempt (no prompt cache on the server for this model, or
   * a slow prompt rate), say so once with the numbers: it is the main lever.
   */
  _warnSlowPrompt(stats) {
    if (!stats?.calls || stats.calls < 5 || !stats.wallMs || !stats.promptMs) return;
    const share = stats.promptMs / stats.wallMs;
    this._slowPromptWarned ??= new Set();
    if (share < 0.5 || this._slowPromptWarned.has(stats.model)) return;
    this._slowPromptWarned.add(stats.model);
    const rate = Math.round(stats.promptTokens / (stats.promptMs / 1000));
    const perStep = Math.round(stats.promptTokens / stats.calls);
    // A cached prompt is processed far faster than a model generates; a low rate means the whole history is re-read.
    const cause = rate < SLOW_PROMPT_RATE
      ? 'The server likely cannot cache this model\'s prompt; a coder with prompt caching (see argali --setup) is usually several times faster.'
      : `The prompt is cached, but each of the ${stats.calls} steps still sends about ${perStep} tokens; fewer steps (smaller tasks) or a smaller context window help.`;
    const message = `${stats.model} spent ${Math.round(share * 100)}% of the attempt processing prompts (${stats.calls} steps, ${stats.promptTokens} prompt tokens at ${rate} tok/s). ${cause}`;
    this.io.warn?.(message);
    this.store.decision(`Slow prompt processing: ${message}`).catch(() => {});
  }

  /**
   * Test files that appeared since the task started but are not among its
   * files are out of scope: models write tests for later tasks or for things
   * the plan does not have, and those break this task's test run. They are
   * moved to .argali/build/quarantine/<task>/ (kept, not deleted). Files
   * that existed before the task, such as a template's tests, are untouched.
   */
  async _quarantineStrayTests(task, plan) {
    const stray = new Set();
    // Tests that the plan gives to a task not done yet: written early, they break this task's run.
    for (const other of plan?.tasks ?? []) {
      if (other.id === task.id || other.status === 'done') continue;
      for (const file of other.files.filter(isTestFile)) {
        if (!task.files.includes(file) && (await this.executor.readFile(file)) !== undefined) stray.add(file);
      }
    }
    // Test files added since the task started that no task of the plan owns.
    if (task.baseCommit && this.executor.changedFiles) {
      try {
        const owned = new Set((plan?.tasks ?? [task]).flatMap((item) => item.files));
        for (const item of await this.executor.changedFiles(task.baseCommit)) {
          if (item.status === 'A' && isTestFile(item.path) && !task.files.includes(item.path) && !owned.has(item.path)) stray.add(item.path);
        }
      } catch (error) {
        rethrowBugs(error);
        // no checkpoints: only the plan-based rule applies
      }
    }
    const moved = [];
    for (const file of stray) {
      // One file that cannot be moved must not stop the build.
      try {
        const target = path.join(this.store.directory, 'quarantine', task.id, file);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.rename(path.join(this.workspace, file), target);
        moved.push(file);
      } catch (error) {
        this.io.warn?.(`${task.id}: could not move ${JSON.stringify(file)} to quarantine: ${error.message}`);
      }
    }
    if (moved.length) {
      this.io.info?.(`${task.id}: moved ${moved.length} test file(s) outside the task to quarantine: ${moved.join(', ')}`);
      await this.store.decision(`${task.id}: quarantined test files outside the task: ${moved.join(', ')}`);
    }
    return moved;
  }

  /**
   * Test files named in compiler errors that no task of the plan owns: they
   * are outside the plan, so they go to quarantine instead of blocking the
   * task (a model cannot be asked to fix a file that is not its to change).
   */
  async _quarantineUnownedBrokenTests(task, plan, errorLines) {
    const owned = new Set(plan.tasks.flatMap((item) => item.files));
    const names = new Set();
    for (const line of errorLines) {
      const match = /^(?:e: |error: )?(?:.*[\/])?([\w.-]+\.\w+):\d+/u.exec(line.trim());
      if (match && isTestFile(match[1])) names.add(match[1]);
    }
    if (!names.size) return [];
    const moved = [];
    for (const file of await findFilesNamed(this.workspace, names)) {
      if (owned.has(file) || !isTestFile(file)) continue;
      try {
        const target = path.join(this.store.directory, 'quarantine', task.id, file);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.rename(path.join(this.workspace, file), target);
        moved.push(file);
      } catch (error) {
        this.io.warn?.(`${task.id}: could not move ${JSON.stringify(file)} to quarantine: ${error.message}`);
      }
    }
    if (moved.length) {
      this.io.info?.(`${task.id}: moved ${moved.length} broken test file(s) that no task owns to quarantine: ${moved.join(', ')}`);
      await this.store.decision(`${task.id}: quarantined broken test files outside the plan: ${moved.join(', ')}`);
    }
    return moved;
  }

  /** The model that judges tests: never the one that wrote the code, when another is available. */
  _arbiter() {
    return this.critic.model === this.executor.coderModel && this.executor.fallbackClient ? this.executor.fallbackClient : this.critic;
  }

  /** A fingerprint of the task's files, to notice an attempt that changed nothing. */
  async _filesFingerprint(task) {
    const hash = createHash('sha1');
    for (const file of task.files) hash.update(`${file}\0${(await this.executor.readFile(file)) ?? '<missing>'}\0`);
    return hash.digest('hex').slice(0, 16);
  }

  /** The task's files as they are now (tests first), for the coder's prompt: reading them costs a model round each. */
  async _taskFilesText(task) {
    const ordered = [...task.files.filter(isTestFile), ...task.files.filter((file) => !isTestFile(file))];
    const parts = [];
    let used = 0;
    for (const file of ordered) {
      const content = await this.executor.readFile(file);
      if (content === undefined) {
        parts.push(`--- ${file} --- (does not exist yet)`);
        continue;
      }
      const room = Math.min(TASK_FILE_PROMPT_CHARS, TASK_FILES_PROMPT_CHARS - used);
      if (room < 500) {
        parts.push(`--- ${file} --- (not shown here: read it with read_file)`);
        continue;
      }
      const text = clip(content, room);
      used += text.length;
      parts.push(`--- ${file} ---\n${text}`);
    }
    return parts.join('\n\n');
  }

  /**
   * Checks freshly written tests against the contract before any code
   * exists, so a wrong expectation costs one review instead of several coder
   * attempts. Returns the problems found (empty when the tests look right or
   * the review fails).
   */
  async _reviewTests(task, { architecture, contracts }) {
    const files = [];
    for (const file of task.files.filter(isTestFile)) {
      const content = await this.executor.readFile(file);
      if (content) files.push(`--- ${file} ---\n${clip(content, 8_000)}`);
    }
    if (!files.length) return [];
    const dependencies = (architecture.modules.find((item) => item.name === task.module)?.depends_on ?? []).map((name) => contracts[name]).filter(Boolean);
    try {
      const result = await this._call(`test-review:${task.id}`, this._arbiter(), {
        think: this.think.critic,
        system: 'You check unit tests before the code exists. You recompute every expected value yourself; you never assume the test author was right.',
        schema: TEST_REVIEW_SCHEMA,
        user: `Check these unit tests for task ${task.id}: ${task.title}
${task.description}
Language: ${architecture.stack.language}; test framework: ${architecture.stack.test_framework}

${contracts[task.module] ? clip(renderContract(contracts[task.module]), 5_000) : ''}
${dependencies.length ? `\n# Contracts the tests may use\n${clip(dependencies.map(renderContract).join('\n'), 3_000)}\n` : ''}
${clip(files.join('\n\n'), 12_000)}

For every assertion, recompute the expected value from the contract and the inputs the test builds (simulate step by step: the state after each call). Report a problem only when a test contradicts the contract: a wrong expected value, an input the contract rejects used as if it were valid, a name or signature the contract does not define, or a name used without its import. Ignore style. problems: one entry per wrong test, or an empty list when every assertion is right.`,
      });
      await this.store.writeJson(`reviews/${task.id}-test-review.json`, result);
      return result.problems ?? [];
    } catch (error) {
      rethrowBugs(error);
      return [];
    }
  }

  async _runTask(task, plan, context) {
    const io = this.io;
    const testFiles = task.files.filter(isTestFile);
    let budget = new TaskBudget({ maxRuns: this.maxTaskRuns, maxMs: this.taskTimeoutMs });
    // State of this task's work in this session, kept across user retries.
    const run = {
      feedback: task.hint ? `The user gave this hint: ${task.hint}` : undefined,
      lastSignature: undefined,
      lastError: undefined,
      usingFallback: false,
      arbitrated: new Set(),
      seenStates: new Set(),
    };
    // The task's starting point, taken before anything is written for it, so that
    // whatever the test author or coder adds can be told apart from what was there.
    task.baseCommit = task.baseCommit ?? (await this.executor.snapshot(`before ${task.id}: ${task.title}`));
    await this.store.savePlan(plan);
    this.executor.setScope?.(task.files, plan.tasks.filter((item) => item.id !== task.id).flatMap((item) => item.files));
    try {
      await this._runTaskWithBudget(task, plan, context, budget, run, testFiles);
    } finally {
      this.executor.setScope?.(null);
    }
  }

  async _runTaskWithBudget(task, plan, context, budget, run, testFiles) {
    const io = this.io;
    if (!this.withTests && task.files.some(isTestFile)) {
      // MVP: the task's test files are dropped from the plan; tests can come once the app works.
      task.testsDropped = task.files.filter(isTestFile);
      task.files = task.files.filter((file) => !isTestFile(file));
      testFiles.length = 0;
      await this.store.savePlan(plan);
    }
    for (;;) {
      try {
        if (!task.testsWritten && this.testsFirst && this.withTests) {
          // Predict instead of discover: _writeTests checks the tests against the contract before any code exists.
          if (await this._writeTests(task, plan, context, undefined, budget)) {
            task.testsWritten = true;
            await this.store.savePlan(plan);
          }
        } else if (task.testsWritten) {
          await this._fixTestImports(task);
          await this._removeShadowingDeclarations(task, plan);
          await this._removeLaterNameTests(task, plan, context, budget);
          // A resumed task whose current tests were never checked (e.g. stopped mid-arbitration): check them first.
          if (testFiles.length && !this.frozenTests && (this.executor.testAuthorModel ?? this.executor.fallbackModel) && task.testsReviewedRevision !== (task.testRevision ?? 0)) await this._checkTests(task, plan, context, budget);
        }
        // The coder works against locked tests when they come from the test author.
        // Code first: the coder may not write the tests either; the test author writes them after the code.
        this.executor.lockFiles?.(task.testsWritten || !this.testsFirst ? testFiles : []);
        task.status = 'in_progress';
        await this.store.savePlan(plan);
        await this._quarantineStrayTests(task, plan);
        await this._taskLoop(task, plan, context, budget, run);
        return;
      } catch (error) {
        if (error?.serverUnavailable) {
          // Not this task's failure: keep it pending (a resume starts it fresh) and stop the build.
          task.status = 'pending';
          task.attempts = 0;
          await this.store.savePlan(plan);
          await this.store.decision(`${task.id}: build paused, ${error.message}`);
          const stop = new Error(`${error.message} Progress is saved; start the server and run /build resume.`);
          stop.buildStopped = true;
          stop.serverUnavailable = true;
          throw stop;
        }
        if (!(error instanceof BudgetExceeded)) throw error;
        io.info?.(`${task.id}: stopped: ${error.message}`);
        await this.store.decision(`${task.id}: stopped, ${error.message}`);
        const choice = this.autoApprove || !io.escalate ? { action: 'block' } : await io.escalate(task, `Stopped: ${error.message}\n\n${run.feedback ?? ''}`);
        if (choice.action === 'hint' || choice.action === 'retry') {
          budget = new TaskBudget({ maxRuns: this.maxTaskRuns, maxMs: this.taskTimeoutMs });
          task.attempts = 0;
          task.reviewed = false;
          run.lastSignature = undefined;
          run.seenStates.clear();
          if (choice.hint) run.feedback = `${run.feedback ?? ''}\n\nHint from the user: ${choice.hint}`;
          await this.store.decision(`${task.id}: user chose ${choice.action}${choice.hint ? ` (${choice.hint})` : ''}`);
          continue;
        }
        if (choice.action === 'abort') {
          task.status = 'pending';
          task.attempts = 0;
          await this.store.savePlan(plan);
          throw new Error(`Build paused at ${task.id}`);
        }
        task.status = choice.action === 'skip' ? 'skipped' : 'blocked';
        task.blockedReason = `${error.message}${run.lastError ? `; last error: ${run.lastError}` : ''}`.slice(0, 300);
        await this.store.savePlan(plan);
        io.taskDone?.(task);
        return;
      }
    }
  }

  /**
   * Attempts, checks and escalations for one task. Every pass through the
   * inner loop starts with budget.spend(), so each `continue` below is
   * bounded by the task's run and time budget whatever the models do.
   */
  async _taskLoop(task, plan, context, budget, run) {
    const io = this.io;
    const testFiles = task.files.filter(isTestFile);
    const base = task.baseCommit;
    while (true) {
      while (task.attempts < MAX_TASK_ATTEMPTS) {
        // Code first: right after the tests are written, check the existing code against them before the coder runs again.
        const verifyOnly = run.verifyOnly;
        run.verifyOnly = false;
        if (!verifyOnly) {
          budget.spend(run.usingFallback ? 'fallback coder' : 'coder');
          task.attempts += 1;
        }
        await this.store.savePlan(plan);
        io.status?.(`Build: ${task.id} ${task.title} (attempt ${task.attempts}/${MAX_TASK_ATTEMPTS})`);
        io.taskStart?.(task);
        const started = Date.now();
        if (run.usingFallback) io.status?.(`Build: ${task.id} with ${this.executor.fallbackModel} (attempt ${task.attempts}/${MAX_TASK_ATTEMPTS})`);
        const prompt = this._taskPrompt(task, plan, context, run.feedback, await this._taskFilesText(task));
        const answer = verifyOnly ? '' : await this.executor.runAgent(prompt, { signal: this.signal, fallback: run.usingFallback });
        io.status?.(`Build: verifying ${task.id}`);
        const stray = await this._quarantineStrayTests(task, plan);
        const verification = await this._verifyTask(task, context, { codePhase: !task.testsWritten });
        if (stray.length) verification.problems.push(`Test files outside this task were moved away (tests for this task belong only in ${testFiles.join(', ') || 'its listed files'}): ${stray.join(', ')}`);
        await this.store.log({ phase: `task:${task.id}`, attempt: task.attempts, ok: verification.ok, problems: verification.problems, wallMs: Date.now() - started, run: this.executor.lastRun, answer: String(answer).slice(0, 500) });
        this._warnSlowPrompt(this.executor.lastRun);
        if (!verification.ok && verification.environmentError) {
          // The model cannot fix a missing tool; do not burn attempts on it.
          task.attempts -= 1;
          await this.store.savePlan(plan);
          throw new Error(`The test command cannot run here: ${verification.output.trim().split('\n').slice(-2).join(' ')}. Fix the environment and run /build resume.`);
        }
        if (!verification.ok) {
          const errors = extractErrorLines(verification.output);
          // Remember compile errors: one that comes back is shown as a pitfall to later attempts and tasks.
          this._learned = learnErrors(this._learned ?? {}, errors);
          await this.store.writeJson('gotchas.json', this._learned);
          run.lastError = errors[0] ?? verification.problems.join('; ');
          io.info?.(`${task.id}: ${run.lastError}`);
          run.feedback = `${verification.problems.map((item) => `- ${item}`).join('\n')}${errors.length ? `\n\nErrors to fix first:\n${errors.join('\n')}` : ''}\n\nEnd of the output of \`${verification.command}\`:\n${verification.output.slice(-2_500)}`;
          if ((await this._fixUnresolvedImports(task, plan, verification.output)).length) {
            // An import of something that does not exist, fixed without a model; check again, same attempt.
            task.attempts -= 1;
            run.feedback = `Unresolvable imports were fixed automatically. Run the tests again.\n\n${run.feedback}`;
            run.lastSignature = undefined;
            run.importFixes = (run.importFixes ?? 0) + 1;
            await this.store.savePlan(plan);
            if (run.importFixes <= MAX_IMPORT_FIXES) continue;
            task.attempts += 1;
          }
          if ((await this._quarantineUnownedBrokenTests(task, plan, errors)).length) {
            // Not the coder's failure: check again without the stray files, same attempt.
            task.attempts -= 1;
            run.lastSignature = undefined;
            await this.store.savePlan(plan);
            continue;
          }
          const testContents = {};
          for (const file of testFiles) testContents[file] = (await this.executor.readFile(file).catch(() => undefined)) ?? '';
          if (task.testsWritten && (await this._fixTestNullability(task, errors)).length) {
            // A nullable value used as non-null in a test, fixed without a model; same attempt.
            task.attempts -= 1;
            run.lastSignature = undefined;
            run.importFixes = (run.importFixes ?? 0) + 1;
            await this.store.savePlan(plan);
            if (run.importFixes <= MAX_IMPORT_FIXES) continue;
            task.attempts += 1;
          }
          const testErrors = task.testsWritten ? testOwnedCompileErrors(errors, testFiles, this._contractText(task, context), testContents, laterTaskNames(plan, task)) : [];
          if (testErrors.length && (await this._fixTestImports(task)).length) {
            // A missing import, fixed without a model; the coder retries with the same attempt.
            task.attempts -= 1;
            run.feedback = `The test files had missing imports; they were added automatically. Run the tests again.\n\n${run.feedback}`;
            run.lastSignature = undefined;
            await this.store.savePlan(plan);
            continue;
          }
          if (testErrors.length && !this.frozenTests && (task.testFixes ?? 0) < 2) {
            // The coder may not touch the locked tests, so their author fixes them.
            task.testFixes = (task.testFixes ?? 0) + 1;
            task.attempts -= 1;
            io.info?.(`${task.id}: the tests themselves do not compile (${testErrors[0]}); their author fixes them`);
            await this.store.decision(`${task.id}: test files do not compile, sent back to the test author`);
            await this._writeTests(task, plan, context, `The test files do not compile because of mistakes in the tests themselves (for example a missing import):\n${testErrors.join('\n')}\nRead the test files, fix only these problems with edit_file, and keep every test case. Use only what the test framework provides and import every name you use.`, budget);
            this.executor.lockFiles?.(testFiles);
            run.lastSignature = undefined;
            await this.store.savePlan(plan);
            continue;
          }
          let signature = errorSignature(verification);
          // No progress: the same failure in a row, or files and failure exactly as in an earlier attempt (A -> B -> A).
          const stateKey = `${await this._filesFingerprint(task)}|${task.testRevision ?? 0}|${signature}`;
          const repeated = Boolean(signature) && (signature === run.lastSignature || run.seenStates.has(stateKey));
          run.seenStates.add(stateKey);
          const blamed = task.testsWritten && claimsTestWrong(answer);
          // One ruling per failure and version of the tests: a corrected test that still fails gets a second look.
          const disputeKey = `${signature}|${task.testRevision ?? 0}`;
          if (!this.frozenTests && signature && (repeated || blamed) && isArbitrable(verification, testFiles) && !run.arbitrated.has(disputeKey) && run.arbitrated.size < MAX_ARBITRATIONS) {
            run.arbitrated.add(disputeKey);
            io.status?.(repeated ? `Build: ${task.id} keeps failing the same way; checking whether the test itself is wrong` : `Build: ${task.id}: the coder says a test is wrong; checking`);
            budget.spend('arbiter');
            let ruling = await this._arbitrateTest(task, verification, context);
            // A ruling about tests that did not fail says nothing about this failure: treat it as unsure.
            const failingNames = failingTestNames(verification.output);
            if (ruling && ruling.verdict !== 'code_wrong' && failingNames.length && !failingNames.some((name) => `${ruling.reasoning} ${ruling.fix}`.includes(name))) {
              io.info?.(`${task.id}: the reviewer's ruling is about other tests than the failing ones (${failingNames.join(', ')}); ignored`);
              await this.store.decision(`${task.id}: arbitration ignored, it did not concern the failing test(s) ${failingNames.join(', ')}`);
              ruling = undefined;
            }
            if (ruling && ruling.verdict !== 'unsure') {
              const who = { test_wrong: 'the TEST is wrong', code_wrong: 'the CODE is wrong', both_wrong: 'both the test and the code are wrong' }[ruling.verdict];
              io.info?.(`${task.id}: reviewer says ${who}: ${ruling.reasoning.slice(0, 160)}`);
              await this.store.decision(`${task.id}: test arbitration says ${who}`);
              run.feedback = `A reviewer examined this failure: ${who}.\nReasoning: ${ruling.reasoning}\nFix: ${ruling.fix}\n\n${run.feedback}`;
              if (ruling.verdict !== 'code_wrong' && task.testsWritten) {
                // The tests are at fault. Converge: a disputed test case is corrected once, then deleted;
                // the rest of the tests are never rewritten, so no new mistakes come in.
                const names = failingTestNames(verification.output);
                if (names.length) {
                  task.disputedTests ??= {};
                  const fix = names.filter((name) => !task.disputedTests[name]);
                  const remove = names.filter((name) => task.disputedTests[name]);
                  for (const name of names) task.disputedTests[name] = (task.disputedTests[name] ?? 0) + 1;
                  const lines = [];
                  if (fix.length) lines.push(`A reviewer found these test cases wrong: ${fix.join(', ')}.\nReasoning: ${ruling.reasoning}\nFix: ${ruling.fix}`);
                  // Deleting a case by name is mechanical: done without a model; the author is asked only if that fails.
                  const cut = remove.length ? await this._deleteTestCases(task, remove) : [];
                  const left = remove.filter((name) => !cut.includes(name));
                  if (left.length) lines.push(`Delete these test cases entirely; they were corrected once and are still disputed: ${left.join(', ')}.`);
                  if (remove.length) {
                    task.removedTests = [...new Set([...(task.removedTests ?? []), ...remove])];
                    io.info?.(`${task.id}: removing disputed test case(s) ${remove.join(', ')}`);
                    await this.store.decision(`${task.id}: removed disputed test case(s) ${remove.join(', ')} (wrong after one correction)`);
                  }
                  if (lines.length) await this._authorTests(task, plan, context, lines.join('\n\n'), budget, { targeted: true });
                  else task.testRevision = (task.testRevision ?? 0) + 1;
                } else {
                  // No failing case names (e.g. the tests do not compile): edit only what is wrong, never rewrite the whole file.
                  await this._authorTests(task, plan, context, `A reviewer found these test lines wrong:\n${errors.slice(0, 8).join('\n')}\nReasoning: ${ruling.reasoning}\nFix: ${ruling.fix}\nChange only those lines (or the test cases that contain them) so that they use only what the contract defines.`, budget, { targeted: true });
                }
                this.executor.lockFiles?.(testFiles);
                task.attempts = Math.min(task.attempts, MAX_TASK_ATTEMPTS - 2);
                run.lastSignature = undefined;
                await this.store.savePlan(plan);
                continue;
              }
            }
          }
          if (repeated) {
            // This model is stuck on it.
            if (!run.usingFallback && this.executor.fallbackModel) {
              run.usingFallback = true;
              task.fallbackModel = this.executor.fallbackModel;
              task.attempts = Math.min(task.attempts, MAX_TASK_ATTEMPTS - 2);
              io.info?.(`${task.id}: same error twice; handing the task to ${this.executor.fallbackModel}`);
              await this.store.decision(`${task.id}: same error twice, switched to ${this.executor.fallbackModel}`);
              signature = undefined; // the new model gets its own chances
            } else {
              io.info?.(`${task.id}: same error again; stopping attempts`);
              task.attempts = MAX_TASK_ATTEMPTS;
            }
          }
          run.lastSignature = signature;
          continue;
        }
        if (!task.testsWritten && testFiles.length && !this.testsFirst) {
          // Code first: the code builds; now the test author writes tests against it and the contract.
          io.info?.(`${task.id}: the code builds; writing its tests now`);
          if (await this._writeTests(task, plan, context, undefined, budget)) {
            task.testsWritten = true;
            this.executor.lockFiles?.(testFiles);
            run.lastSignature = undefined;
            run.verifyOnly = true;
            await this.store.savePlan(plan);
            continue;
          }
        }
        if (this.taskReview && !task.reviewed) {
          io.status?.(`Build: reviewing ${task.id}`);
          task.reviewed = true;
          budget.spend('task review');
          const diff = await this.executor.diff(base);
          const review = await this._reviewTask(task, diff, verification, context);
          const blocking = review.issues.filter((item) => item.severity !== 'minor');
          await this.store.writeJson(`reviews/${task.id}.json`, review);
          if (blocking.length && task.attempts < MAX_TASK_ATTEMPTS) {
            io.info?.(`${task.id}: review found ${blocking.length} problem(s); fixing`);
            run.feedback = `Tests pass, but a reviewer found these problems:
${blocking.map((item) => `- [${item.severity}] ${item.file}: ${item.problem}. Fix: ${item.fix}`).join('\n')}
Keep the tests passing.`;
            continue;
          }
        }
        task.status = 'done';
        task.finishedAt = new Date().toISOString();
        task.commit = await this.executor.snapshot(`done ${task.id}: ${task.title}`);
        await this.store.savePlan(plan);
        await this.store.decision(`${task.id} done after ${task.attempts} attempt(s) (${budget.summary()})`);
        io.taskDone?.(task);
        return;
      }
      // Out of attempts. Escalate before giving up: a fallback model that has
      // not tried yet gets its own attempts (errors may have differed each time,
      // so the "same error twice" switch never fired).
      if (!run.usingFallback && this.executor.fallbackModel) {
        run.usingFallback = true;
        task.fallbackModel = this.executor.fallbackModel;
        task.attempts = MAX_TASK_ATTEMPTS - 2;
        run.lastSignature = undefined;
        io.info?.(`${task.id}: ${this.executor.coderModel ?? 'the coder'} ran out of attempts; handing the task to ${this.executor.fallbackModel}`);
        await this.store.decision(`${task.id}: coder out of attempts, switched to ${this.executor.fallbackModel}`);
        await this.store.savePlan(plan);
        continue;
      }
      // Out of attempts: the user decides, or the task is blocked when unattended.
      const choice = this.autoApprove || !io.escalate ? { action: 'block' } : await io.escalate(task, run.feedback);
      if (choice.action === 'hint' || choice.action === 'retry') {
        task.attempts = 0;
        run.lastSignature = undefined;
        run.seenStates.clear();
        task.reviewed = false;
        if (choice.hint) run.feedback = `${run.feedback ?? ''}\n\nHint from the user: ${choice.hint}`;
        await this.store.decision(`${task.id}: user chose ${choice.action}${choice.hint ? ` (${choice.hint})` : ''}`);
        continue;
      }
      if (choice.action === 'abort') {
        task.status = 'pending';
        task.attempts = 0;
        await this.store.savePlan(plan);
        throw new Error(`Build paused at ${task.id}`);
      }
      task.status = choice.action === 'skip' ? 'skipped' : 'blocked';
      task.blockedReason = (run.feedback?.match(/Errors to fix first:\n([^\n]+)/u)?.[1] ?? run.feedback?.split('\n')[0])?.slice(0, 200);
      await this.store.savePlan(plan);
      await this.store.decision(`${task.id} ${task.status} after ${task.attempts} attempt(s) (${budget.summary()})`);
      io.taskDone?.(task);
      return;
    }
  }

  /**
   * After a successful deploy: the coding agent checks each acceptance
   * criterion on the real target (device or running app) with commands and
   * reports PASS/FAIL with evidence, one line per criterion.
   */
  async _acceptOnDevice(brief, architecture) {
    this.io.status?.('Build: checking acceptance criteria on the device');
    const answer = await this.executor.runAgent(`The app "${brief.title}" is built and installed on the connected device. Check its acceptance criteria on the device itself.

Criteria:
${brief.acceptance_criteria.map((item) => `- ${item.id}: ${item.text} (verify: ${item.verify})`).join('\n')}

How to check: start the app with \`adb shell am start -W -n <package>/.MainActivity\` (the package is in app/build.gradle.kts), read the screen with \`adb shell uiautomator dump\` and \`adb shell cat /sdcard/window_dump.xml\` (elements have text and bounds="[x1,y1][x2,y2]"), tap with \`adb shell input tap X Y\` at the centre of an element's bounds, and read the screen again to see the result. Criteria that are unit-tested may cite the passing tests.
Do not change code. Finish with exactly one line per criterion in this form:
AC1: PASS - what you observed
AC2: FAIL - what you observed`, { signal: this.signal });
    const results = [];
    for (const match of String(answer).matchAll(/^\s*[-*]?\s*\**(AC\d+)\**\s*:\s*\**(PASS|FAIL)\**\s*[-–:]?\s*(.*)$/gimu)) {
      results.push({ id: match[1].toUpperCase(), pass: match[2].toUpperCase() === 'PASS', evidence: match[3].trim().slice(0, 300) });
    }
    await this.store.log({ phase: 'acceptance', results, answer: String(answer).slice(0, 2_000) });
    return results;
  }

  async _integrate(state) {
    const context = await this._projectContext();
    const { architecture, brief } = context;
    const plan = await this.store.readJson('plan.json');
    const command = this.withTests ? architecture.stack.test_command : (architecture.stack.run_command || architecture.stack.test_command);
    let result;
    // With a task blocked or skipped the suite is expected to fail: report it,
    // do not send an agent to finish the unfinished task outside its budget.
    const incomplete = plan.tasks.filter((task) => task.status !== 'done');
    const fixAttempts = incomplete.length ? 0 : MAX_INTEGRATION_ATTEMPTS;
    if (incomplete.length) this.io.info?.(`Not all tasks are done (${incomplete.map((task) => `${task.id} ${task.status}`).join(', ')}); running the tests once without fixing.`);
    for (let attempt = 0; attempt <= fixAttempts; attempt += 1) {
      this.io.status?.(`Build: full test run${attempt ? ` (after fix ${attempt})` : ''}`);
      result = await this.executor.runCommand(command, { signal: this.signal });
      if (result.exitCode === 0 || attempt === fixAttempts) break;
      const output = String(result.output ?? '').slice(-OUTPUT_TAIL_CHARS);
      await this.executor.runAgent(`All tasks of "${brief.title}" are implemented, but the full test suite fails. Fix the cause without removing tests.

Test command: \`${command}\`
Output:
${output}

Read the failing tests and the code they exercise, fix the code (or a test that contradicts the contracts), and run \`${command}\` until it passes. End with what you changed.`, { signal: this.signal });
    }
    const passed = result.exitCode === 0;
    let deployment;
    let acceptance = [];
    const deployCommand = architecture.stack.deploy_command?.trim();
    if (passed && deployCommand) {
      this.io.status?.(`Build: deploying (${deployCommand})`);
      const deployed = await this.executor.runCommand(deployCommand, { signal: this.signal });
      deployment = { command: deployCommand, ok: deployed.exitCode === 0, output: String(deployed.output ?? '').slice(-1_500) };
      await this.store.decision(`Deploy \`${deployCommand}\`: ${deployment.ok ? 'ok' : `failed (exit ${deployed.exitCode})`}`);
      if (deployment.ok) acceptance = await this._acceptOnDevice(brief, architecture);
    }
    const counts = plan.tasks.reduce((acc, task) => ({ ...acc, [task.status]: (acc[task.status] ?? 0) + 1 }), {});
    const report = [
      `# Build report: ${brief.title}`,
      '',
      `- Tests: \`${command}\` ${passed ? '**passed**' : `**failed** (exit code ${result.exitCode})`}`,
      `- Tasks: ${Object.entries(counts).map(([status, count]) => `${count} ${status}`).join(', ')}`,
      `- Run: \`${architecture.stack.run_command}\``,
      '',
      '## Tasks',
      ...plan.tasks.map((task) => `- ${task.status === 'done' ? '✔' : '✘'} ${task.id} ${task.title} (${task.status}, ${task.attempts} attempt(s))${task.blockedReason ? `: ${task.blockedReason}` : ''}`),
      '',
      // Tests removed because models could not agree on them: the user should look at these behaviours.
      ...(plan.tasks.some((task) => task.removedTests?.length)
        ? ['## Removed disputed tests (check these behaviours yourself)', ...plan.tasks.filter((task) => task.removedTests?.length).map((task) => `- ${task.id}: ${task.removedTests.join(', ')}`), '']
        : []),
      '## Acceptance criteria (check these)',
      ...brief.acceptance_criteria.map((item) => {
        const checked = acceptance.find((entry) => entry.id === item.id);
        const mark = checked ? (checked.pass ? '[x]' : '[!]') : '[ ]';
        return `- ${mark} ${item.id} ${item.text}  \n  _Verify:_ ${item.verify}${checked ? `  \n  _On device:_ ${checked.pass ? 'PASS' : 'FAIL'} - ${checked.evidence}` : ''}`;
      }),
      ...(deployment ? ['', '## Deployment', `\`${deployment.command}\`: ${deployment.ok ? 'ok' : 'failed'}`, ...(deployment.ok ? [] : ['```', deployment.output, '```'])] : []),
      '',
      ...(passed ? [] : ['## Last test output', '```', String(result.output ?? '').slice(-OUTPUT_TAIL_CHARS), '```', '']),
    ].join('\n');
    await this.store.writeJson('report.json', { passed, counts, deployment, acceptance, finishedAt: new Date().toISOString() }, report);
    state.result = { passed, counts, deployed: deployment?.ok, accepted: acceptance.length ? acceptance.filter((item) => item.pass).length : undefined, criteria: brief.acceptance_criteria.length };
    await this.store.decision(`Integration: tests ${passed ? 'passed' : 'failed'}`);
    return 'done';
  }
}
