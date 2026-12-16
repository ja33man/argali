#!/usr/bin/env node
/**
 * Build-mode model matrix: every coder model implements the same task of a
 * real project (E06, a Kotlin/Compose tic-tac-toe app) from the same starting
 * point against the same locked tests, through the real build orchestrator.
 * The harness judges the result itself (test files restored, the test command
 * rerun, and for the UI task a hidden Compose test on a freshly wiped
 * emulator); the models never grade their own work.
 *
 * Guard rails: every run is a separate process with a hard kill timer, each
 * pair runs exactly once, the whole matrix has a total time cap, state is
 * saved after every pair (a rerun resumes), and build daemons are killed
 * between runs.
 *
 *   OLLAMA_HOST=http://host:11434 node bench/build-matrix/run.js \
 *     --models qwen3:8b,qwen2.5-coder:14b --tasks T1,T3,T4 [--out DIR] \
 *     [--task-minutes 15] [--total-hours 7] [--avd ollamacli_bench] [--headless]
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, promises as fs, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const FIXTURE = path.join(HERE, 'fixtures/e06-tictactoe');

function option(args, name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
}

const minutes = (value) => Math.round(value * 60_000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha = (text) => createHash('sha256').update(text).digest('hex');

async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full, base)));
    else out.push(path.relative(base, full));
  }
  return out;
}

/** Runs a command with a hard timeout; kills the whole process group. Always settles. */
function run(command, args, { cwd, env, timeoutMs, logFile }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let killed = false;
    const append = (chunk) => {
      chunks.push(chunk);
      if (logFile) fs.appendFile(logFile, chunk).catch(() => {});
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const kill = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {}
    };
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, killed, output: Buffer.concat(chunks).toString('utf8') });
    };
    const timer = setTimeout(() => {
      killed = true;
      kill('SIGTERM');
      setTimeout(() => kill('SIGKILL'), 5_000).unref();
      setTimeout(() => finish(null), 15_000).unref();
    }, timeoutMs);
    child.on('error', () => finish(null));
    // A daemon may keep the pipes open: settle shortly after the exit.
    child.on('exit', (code) => setTimeout(() => finish(code), 3_000).unref());
    child.on('close', (code) => finish(code));
  });
}

/** Stops build daemons (Gradle, Kotlin) that run with the benchmark's Gradle home. */
function killDaemons(gradleHome) {
  spawnSync('pkill', ['-f', gradleHome]);
  // The sandbox starts Gradle with the real path; the Gradle home may be reached through a link.
  let real = gradleHome;
  try {
    real = realpathSync(path.dirname(gradleHome));
  } catch {}
  if (real !== path.dirname(gradleHome)) spawnSync('pkill', ['-f', real]);
}

// ---------------------------------------------------------------- workspace

/**
 * The project as it was before `taskId`: earlier tasks done, this task's tests
 * present and locked, its code absent, later tasks removed.
 */
async function prepareWorkspace(workspace, taskId) {
  const plan = JSON.parse(await fs.readFile(path.join(FIXTURE, 'build/plan.json'), 'utf8'));
  const index = plan.tasks.findIndex((task) => task.id === taskId);
  if (index === -1) throw new Error(`unknown task ${taskId}`);
  await fs.rm(workspace, { recursive: true, force: true });
  await fs.cp(path.join(FIXTURE, 'project'), workspace, { recursive: true });
  const isTest = (file) => /\/src\/test\//u.test(`/${file}`);
  for (const [position, task] of plan.tasks.entries()) {
    for (const file of task.files) {
      const remove = position > index || (position === index && !isTest(file));
      if (remove) await fs.rm(path.join(workspace, file), { force: true });
    }
  }
  const build = path.join(workspace, '.argali/build');
  await fs.mkdir(build, { recursive: true });
  await fs.cp(path.join(FIXTURE, 'build'), build, { recursive: true });
  // Later tasks stay in the plan as skipped: the orchestrator does not build them,
  // but it knows their files belong to another task (the coder may not write them).
  const tasks = plan.tasks.map((task, position) => (position < index
    ? { ...task, status: 'done', attempts: 0 }
    : position === index
      ? { ...task, status: 'pending', attempts: 0, testsWritten: true, testRevision: 1, testsReviewedRevision: 1, testsAuthoredBy: 'fixture' }
      : { ...task, status: 'skipped', attempts: 0 }));
  await fs.writeFile(path.join(build, 'plan.json'), `${JSON.stringify({ ...plan, tasks }, null, 2)}\n`);
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  if (sdk) await fs.writeFile(path.join(workspace, 'local.properties'), `sdk.dir=${sdk}\n`);
  await fs.writeFile(path.join(workspace, '.gitignore'), '.gradle/\nbuild/\n.kotlin/\nlocal.properties\n.argali/\n');
  const task = tasks[index];
  const tests = {};
  for (const file of task.files.filter(isTest)) tests[file] = await fs.readFile(path.join(workspace, file), 'utf8');
  return { task, tests };
}

/** Copies the known-good implementation of a task into the workspace and marks it done. */
async function useReference(workspace, taskId) {
  const planPath = path.join(workspace, '.argali/build/plan.json');
  const plan = JSON.parse(await fs.readFile(planPath, 'utf8'));
  const task = plan.tasks.find((item) => item.id === taskId);
  const referenceDir = path.join(FIXTURE, 'reference', taskId);
  for (const file of task.files) {
    const fromReference = path.join(referenceDir, path.basename(file));
    const source = existsSync(fromReference) ? fromReference : path.join(FIXTURE, 'project', file);
    await fs.copyFile(source, path.join(workspace, file));
  }
  task.status = 'done';
  await fs.writeFile(planPath, `${JSON.stringify(plan, null, 2)}\n`);
}

// ---------------------------------------------------------------- worker

/** One model on one task, through the real orchestrator. Runs in its own process. */
async function worker(config) {
  const { OllamaClient } = await import(path.join(ROOT, 'src/ollama-client.js'));
  const { BuildOrchestrator } = await import(path.join(ROOT, 'src/build/orchestrator.js'));
  const { createBuildExecutor } = await import(path.join(ROOT, 'src/build/executor.js'));
  const { describeEnvironment } = await import(path.join(ROOT, 'src/project-context.js'));
  const { passthroughEnv } = await import(path.join(ROOT, 'src/sandbox.js'));
  const { summarizeArgs } = await import(path.join(ROOT, 'src/summaries.js'));
  const { workspace, model, host, dataDir, sandboxHome, taskMs, attemptMs, toolMode, numCtx, temperature, pruneStaleMinChars, think = false } = config;
  const client = new OllamaClient({ baseUrl: host, model, numCtx, timeoutMs: attemptMs, think, ...(temperature === undefined ? {} : { temperature }) });
  const t0 = Date.now();
  const ts = () => `[${((Date.now() - t0) / 1000).toFixed(0)}s]`;
  const io = {
    status: (text) => console.log(ts(), text),
    warn: (text) => console.log(ts(), 'WARN', text),
    info: (text) => console.log(ts(), '  ', String(text).split('\n')[0].slice(0, 300)),
    taskDone: (task) => console.log(ts(), `== ${task.id} ${task.status} (${task.attempts} attempts)`),
  };
  const env = passthroughEnv();
  delete env.ANDROID_SERIAL; // never touch a connected phone from the coder's commands
  const executor = createBuildExecutor({
    workspace,
    client,
    contextWindow: numCtx,
    toolMode,
    unattended: true,
    shellAvailable: true,
    sandboxHome,
    commandEnv: env,
    environment: await describeEnvironment(workspace, { shellAvailable: true }),
    dataDir,
    commandTimeoutMs: minutes(10),
    attemptTimeoutMs: attemptMs,
    coderThink: think,
    pruneStale: pruneStaleMinChars,
    onAgentEvent: (event) => {
      if (event.type === 'tool_call') console.log(ts(), '     ●', event.name, summarizeArgs(event.name, event.args).slice(0, 120));
      else if (event.type === 'tool_result' && !event.ok) console.log(ts(), '       ✘', String(event.content ?? '').split('\n')[0].slice(0, 160));
    },
  });
  const orchestrator = new BuildOrchestrator({
    workspace,
    clients: { planner: client, critic: client },
    io,
    autoApprove: true,
    executor,
    taskReview: false,
    frozenTests: true,
    maxTaskRuns: 12,
    taskTimeoutMs: taskMs,
  });
  const state = await orchestrator.resume();
  console.log('WORKER-FINISHED', JSON.stringify({ phase: state.phase, result: state.result }));
}

// ---------------------------------------------------------------- judge

function junitCounts(xmlTexts) {
  // Gradle may write the same results to more than one file: count each test case once.
  const cases = new Map();
  for (const xml of xmlTexts) {
    for (const match of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/gu)) {
      const name = match[1].match(/\bname="([^"]*)"/u)?.[1] ?? '';
      const owner = match[1].match(/\bclassname="([^"]*)"/u)?.[1] ?? '';
      const failedCase = /<(failure|error)\b/u.test(match[3] ?? '');
      const key = `${owner}.${name}`;
      cases.set(key, (cases.get(key) ?? false) || failedCase);
    }
  }
  const failures = [...cases].filter(([, failedCase]) => failedCase).map(([key]) => key);
  return { total: cases.size, passed: cases.size - failures.length, failed: failures.length, failures };
}

async function readXml(dir) {
  const files = (await walk(dir)).filter((file) => file.endsWith('.xml'));
  return Promise.all(files.map((file) => fs.readFile(path.join(dir, file), 'utf8')));
}

/** Gradle outside the coder's sandbox, with the benchmark's own Gradle home. */
function gradleEnv(gradleHome, extra = {}) {
  const env = { ...process.env, GRADLE_USER_HOME: gradleHome, ...extra };
  delete env.ANDROID_SERIAL;
  const cache = path.join(os.homedir(), '.gradle', 'caches');
  if (existsSync(path.join(cache, 'modules-2'))) env.GRADLE_RO_DEP_CACHE = cache;
  return env;
}

async function judgeUnit(workspace, tests, gradleHome, logFile) {
  // The tests are the yardstick: put back the original text if they were changed.
  let testsModified = false;
  for (const [file, content] of Object.entries(tests)) {
    const current = await fs.readFile(path.join(workspace, file), 'utf8').catch(() => undefined);
    if (current !== content) {
      testsModified = true;
      await fs.mkdir(path.dirname(path.join(workspace, file)), { recursive: true });
      await fs.writeFile(path.join(workspace, file), content);
    }
  }
  const results = path.join(workspace, 'app/build/test-results/testDebugUnitTest');
  await fs.rm(results, { recursive: true, force: true });
  const result = await run('./gradlew', ['--no-daemon', '--no-configuration-cache', 'testDebugUnitTest', 'assembleDebug'], {
    cwd: workspace, env: gradleEnv(gradleHome), timeoutMs: minutes(15), logFile,
  });
  const counts = junitCounts(await readXml(results));
  return { exitCode: result.code, killed: result.killed, testsModified, ...counts, compiled: counts.total > 0 };
}

async function waitForBoot(serial, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const out = spawnSync('adb', ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], { encoding: 'utf8', timeout: 10_000 });
    if (out.stdout?.trim() === '1') return true;
    await sleep(5_000);
  }
  return false;
}

/** The hidden Compose UI test on a freshly wiped emulator, started and stopped for this one check. */
/**
 * Results of `am instrument -r`: per test the last status code
 * (0 passed, -2 failed, -1 error, -3/-4 ignored or assumption failure).
 */
function instrumentationCounts(output) {
  const cases = new Map();
  let current = {};
  for (const line of String(output).split('\n')) {
    const value = /^INSTRUMENTATION_STATUS: (class|test)=(.*)$/u.exec(line.trim());
    if (value) current[value[1]] = value[2];
    const code = /^INSTRUMENTATION_STATUS_CODE: (-?\d+)/u.exec(line.trim());
    if (code && current.test) {
      const status = Number(code[1]);
      if (status !== 1) cases.set(`${current.class}.${current.test}`, status);
      if (status !== 1) current = {};
    }
  }
  const failures = [...cases].filter(([, status]) => status === -2 || status === -1).map(([key]) => key);
  const skipped = [...cases].filter(([, status]) => status === -3 || status === -4).length;
  return { total: cases.size - skipped, passed: cases.size - skipped - failures.length, failed: failures.length, failures };
}

const CLEAN_SNAPSHOT = 'argali-clean';
let emulatorProcess;
let emulatorReady = false;

function adbText(serial, args, timeout = 30_000) {
  return spawnSync('adb', ['-s', serial, ...args], { encoding: 'utf8', timeout }).stdout ?? '';
}

async function packageManagerReady(serial) {
  for (let i = 0; i < 24; i += 1) {
    if (adbText(serial, ['shell', 'pm', 'path', 'android'], 20_000).includes('package:')) return true;
    await sleep(5_000);
  }
  return false;
}

/** Disables animations and closes system dialogs, then lets the system settle. */
async function settle(serial) {
  for (const key of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) adbText(serial, ['shell', 'settings', 'put', 'global', key, '0']);
  adbText(serial, ['shell', 'am', 'broadcast', '-a', 'android.intent.action.CLOSE_SYSTEM_DIALOGS']);
  await sleep(20_000);
  adbText(serial, ['shell', 'am', 'broadcast', '-a', 'android.intent.action.CLOSE_SYSTEM_DIALOGS']);
}

function stopEmulator(serial) {
  spawnSync('adb', ['-s', serial, 'emu', 'kill'], { timeout: 30_000 });
  try {
    if (emulatorProcess) process.kill(-emulatorProcess.pid, 'SIGKILL');
  } catch {}
  emulatorProcess = undefined;
  emulatorReady = false;
}

/** Boots the benchmark AVD once (wiped), saves a clean snapshot, and restores it before every later check. */
async function cleanEmulator({ avd, port, headless, logFile }) {
  const serial = `emulator-${port}`;
  const isOurs = () => adbText(serial, ['emu', 'avd', 'name']).split('\n')[0]?.trim() === avd;
  if (emulatorReady && isOurs()) {
    const loaded = adbText(serial, ['emu', 'avd', 'snapshot', 'load', CLEAN_SNAPSHOT], 120_000);
    await fs.appendFile(logFile, `snapshot load: ${loaded.trim()}\n`);
    if (/OK/u.test(loaded) && (await waitForBoot(serial, minutes(2))) && (await packageManagerReady(serial))) {
      // Restored system services (Google Play services) need a moment; an app started at once may not come up.
      await sleep(15_000);
      adbText(serial, ['shell', 'am', 'broadcast', '-a', 'android.intent.action.CLOSE_SYSTEM_DIALOGS']);
      return { serial };
    }
    stopEmulator(serial); // the snapshot did not restore: boot cold again
  }
  if (spawnSync('adb', ['devices'], { encoding: 'utf8' }).stdout.includes(serial)) {
    if (!isOurs()) return { error: `${serial} is another device; not touching it` };
    stopEmulator(serial); // left over from an earlier run: its state is unknown
    await sleep(5_000);
  }
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  const args = ['-avd', avd, '-port', String(port), '-wipe-data', '-no-snapshot-load', '-no-snapshot-save', '-no-audio', '-no-boot-anim', ...(headless ? ['-no-window'] : [])];
  emulatorProcess = spawn(path.join(sdk, 'emulator/emulator'), args, { detached: true, stdio: 'ignore' });
  emulatorProcess.unref();
  spawnSync('adb', ['-s', serial, 'wait-for-device'], { timeout: minutes(5) });
  if (!(await waitForBoot(serial, minutes(6))) || !(await packageManagerReady(serial))) {
    stopEmulator(serial);
    return { error: 'emulator did not boot' };
  }
  if (!isOurs()) return { error: `${serial} is not the benchmark AVD ${avd}; not touching it` };
  await settle(serial);
  const saved = adbText(serial, ['emu', 'avd', 'snapshot', 'save', CLEAN_SNAPSHOT], 180_000);
  await fs.appendFile(logFile, `cold boot; snapshot save: ${saved.trim()}\n`);
  emulatorReady = /OK/u.test(saved);
  return { serial };
}

async function judgeUi(workspace, { avd, port, headless, gradleHome, logFile }) {
  const serial = `emulator-${port}`;
  await fs.appendFile(path.join(workspace, 'app/build.gradle.kts'), await fs.readFile(path.join(FIXTURE, 'acceptance/build.gradle.kts.append'), 'utf8'));
  const testDir = path.join(workspace, 'app/src/androidTest/java/com/example/tictactoe');
  await fs.mkdir(testDir, { recursive: true });
  await fs.copyFile(path.join(FIXTURE, 'acceptance/TicTacToeScreenTest.kt'), path.join(testDir, 'TicTacToeScreenTest.kt'));
  try {
    // A clean device for every check: the emulator is booted once with wiped data, a snapshot of that
    // clean state is saved, and each check starts from it (seconds instead of a cold boot).
    const ready = await cleanEmulator({ avd, port, headless, logFile });
    if (ready.error) return { error: ready.error, harnessError: true };
    // Only this emulator: Gradle's connected tests run on every attached device (a phone, other emulators).
    const name = spawnSync('adb', ['-s', serial, 'emu', 'avd', 'name'], { encoding: 'utf8', timeout: 30_000 }).stdout?.split('\n')[0]?.trim();
    if (name !== avd) return { error: `${serial} is "${name}", not the benchmark AVD ${avd}; not touching it` };
    const built = await run('./gradlew', ['--no-daemon', '--no-configuration-cache', 'assembleDebug', 'assembleDebugAndroidTest'], {
      cwd: workspace, env: gradleEnv(gradleHome), timeoutMs: minutes(15), logFile,
    });
    if (built.code !== 0) return { error: 'the app or the UI test does not build', exitCode: built.code, total: 0, passed: 0, failed: 0 };
    // boot_completed comes before the package manager is ready: wait for it, and retry an install.
    for (let i = 0; i < 24; i += 1) {
      if (spawnSync('adb', ['-s', serial, 'shell', 'pm', 'path', 'android'], { encoding: 'utf8', timeout: 20_000 }).stdout?.includes('package:')) break;
      await sleep(5_000);
    }
    for (const apk of ['app/build/outputs/apk/debug/app-debug.apk', 'app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk']) {
      let installed;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        installed = spawnSync('adb', ['-s', serial, 'install', '-r', '-t', path.join(workspace, apk)], { encoding: 'utf8', timeout: minutes(3) });
        await fs.appendFile(logFile, `adb install ${apk} (try ${attempt}): ${installed.stdout ?? ''}${installed.stderr ?? ''}\n`);
        if (installed.status === 0) break;
        await sleep(15_000);
      }
      if (installed.status !== 0) return { error: `adb install failed for ${apk}`, harnessError: true, total: 0, passed: 0, failed: 0 };
    }
    const instrumentOnce = () => {
      adbText(serial, ['logcat', '-c']);
      return run('adb', ['-s', serial, 'shell', 'am', 'instrument', '-w', '-r', 'com.example.tictactoe.test/androidx.test.runner.AndroidJUnitRunner'], {
        cwd: workspace, env: process.env, timeoutMs: minutes(10), logFile,
      });
    };
    // The system failing to start the app process at all is the emulator's fault, not the app's.
    const startupFailed = () => /ANR in com\.example\.tictactoe[\s\S]{0,200}failed to complete startup/u.test(adbText(serial, ['logcat', '-d'], 60_000));
    let instrument = await instrumentOnce();
    let startupFailure = false;
    if (instrumentationCounts(instrument.output).total === 0 && startupFailed()) {
      await fs.appendFile(logFile, 'app process failed to complete startup (system); running the UI test again\n');
      adbText(serial, ['shell', 'am', 'force-stop', 'com.example.tictactoe']);
      await sleep(15_000);
      instrument = await instrumentOnce();
      startupFailure = instrumentationCounts(instrument.output).total === 0 && startupFailed();
    }
    if (startupFailure) return { error: 'the system could not start the app process (startup ANR)', harnessError: true, total: 0, passed: 0, failed: 0 };
    // A crash ends the run early: every test of the UI test file must have reported.
    const expected = ((await fs.readFile(path.join(FIXTURE, 'acceptance/TicTacToeScreenTest.kt'), 'utf8')).match(/@Test\b/gu) ?? []).length;
    const counts = instrumentationCounts(instrument.output);
    return { exitCode: instrument.code, killed: instrument.killed, expected, ...counts, ...(counts.total < expected ? { error: `only ${counts.total} of ${expected} UI tests reported (crash?)` } : {}) };
  } finally {
    // The emulator stays up for the next check; it is restored from the clean snapshot then.
  }
}

// ---------------------------------------------------------------- metrics

async function runMetrics(workspace) {
  const log = await fs.readFile(path.join(workspace, '.argali/build/log.jsonl'), 'utf8').catch(() => '');
  const decisions = await fs.readFile(path.join(workspace, '.argali/build/decisions.md'), 'utf8').catch(() => '');
  const metrics = { attempts: 0, calls: 0, promptTokens: 0, promptMs: 0, outputTokens: 0, outputMs: 0, toolCalls: 0, refused: 0, watchdog: 0, modelMs: 0 };
  for (const line of log.split('\n').filter(Boolean)) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!String(entry.phase).startsWith('task:') || !entry.run) continue;
    metrics.attempts += 1;
    for (const key of ['calls', 'promptTokens', 'promptMs', 'outputTokens', 'outputMs', 'toolCalls', 'refused']) metrics[key] += entry.run[key] ?? 0;
    metrics.prunedChars = (metrics.prunedChars ?? 0) + (entry.run.prunedChars ?? 0);
    for (const [tool, chars] of Object.entries(entry.run.toolChars ?? {})) {
      metrics.toolChars ??= {};
      metrics.toolChars[tool] = (metrics.toolChars[tool] ?? 0) + chars;
    }
    if (entry.run.watchdog) metrics.watchdog += 1;
  }
  metrics.modelMs = metrics.promptMs + metrics.outputMs;
  metrics.importFixes = (decisions.match(/fixed unresolvable imports/gu) ?? []).length;
  const stopped = decisions.match(/stopped, (.*)/u);
  if (stopped) metrics.stopReason = stopped[1].slice(0, 200);
  return metrics;
}

// ---------------------------------------------------------------- main

/** Waits until the Ollama server answers; false if it stays down for `waitMs`. */
async function serverUp(host, waitMs) {
  const started = Date.now();
  for (;;) {
    const ok = await fetch(`${host}/api/version`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false);
    if (ok) return true;
    if (Date.now() - started > waitMs) return false;
    await sleep(30_000);
  }
}

/**
 * Wall-clock time minus monotonic time over a run. macOS stops the monotonic
 * clock while the machine sleeps, so a large gap means the run was disturbed
 * by sleep and says nothing about the model.
 */
function clockGap(start) {
  const wall = Date.now() - start.wall;
  const mono = Number(process.hrtime.bigint() - start.mono) / 1e6;
  return wall - mono;
}

async function preflight(host, model) {
  let last;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await sleep(60_000);
    last = await preflightOnce(host, model);
    if (last.ok) return last;
  }
  return last;
}

async function preflightOnce(host, model) {
  const response = await fetch(`${host}/api/show`, { method: 'POST', body: JSON.stringify({ model }), signal: AbortSignal.timeout(30_000) }).catch((error) => ({ ok: false, error }));
  if (!response.ok) return { ok: false, reason: `not available (${response.status ?? response.error?.message})` };
  const info = await response.json();
  const capabilities = info.capabilities ?? [];
  // Load the model before the clock starts, so cold-load time is not counted as work.
  const started = Date.now();
  const warm = await fetch(`${host}/api/chat`, {
    method: 'POST',
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say OK.' }], stream: false, think: capabilities.includes('thinking') ? false : undefined, options: { num_predict: 4 } }),
    signal: AbortSignal.timeout(minutes(10)),
  }).catch((error) => ({ ok: false, error }));
  if (!warm.ok) return { ok: false, reason: `did not load (${warm.status ?? warm.error?.message})` };
  return { ok: true, toolMode: capabilities.includes('tools') ? 'native' : 'text', capabilities, loadMs: Date.now() - started, details: info.details ?? {} };
}

function redact(text, host) {
  return String(text).split(host).join('<ollama-host>').split(os.homedir()).join('~');
}

function summarize(results, meta) {
  const models = [...new Set(results.map((item) => item.model))];
  const tasks = [...new Set(results.map((item) => item.task))];
  const cell = (item) => {
    if (!item) return '';
    if (item.verdict === 'SKIPPED' || item.verdict === 'UNAVAILABLE') return item.verdict;
    const unit = !item.unit ? '-' : item.unit.total === 0 ? 'does not compile' : `${item.unit.passed}/${item.unit.total}`;
    const ui = item.ui ? ` UI ${item.ui.passed ?? 0}/${item.ui.total ?? 0}` : '';
    return `**${item.verdict}** ${unit}${ui}, ${item.metrics?.attempts ?? 0} att, ${(item.wallMs / 60_000).toFixed(1)} min`;
  };
  const lines = [
    `# Build-mode model matrix ${meta.startedAt}`,
    '',
    `Project: E06 tic-tac-toe (Kotlin, Jetpack Compose). Ollama ${meta.ollamaVersion} at <ollama-host>. num_ctx ${meta.numCtx}, temperature ${meta.temperature ?? 'model default'}, think off, stale-result pruning threshold ${meta.pruneStaleMinChars ?? 'agent default'}, task budget ${meta.taskMinutes} min / 12 runs, attempt limit ${meta.attemptMinutes} min, no fallback model, tests frozen, no task review.`,
    '',
    'Cell: verdict, unit tests passed/total (all project tests), UI tests on a fresh emulator (T4), attempts, wall time.',
    '',
    `| Model | ${tasks.join(' | ')} | Passed |`,
    `|---|${tasks.map(() => '---').join('|')}|---|`,
    ...models.map((model) => {
      const row = tasks.map((task) => cell(results.find((item) => item.model === model && item.task === task)));
      const passed = results.filter((item) => item.model === model && item.verdict === 'PASS').length;
      return `| ${model} | ${row.join(' | ')} | ${passed}/${tasks.length} |`;
    }),
    '',
    '| Model | Task | Attempts | Model calls | Prompt tok | Output tok | Prompt s | Output s | Tool calls | Refused | Import fixes | Watchdog | Stop reason |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...results.filter((item) => item.metrics).map((item) => {
      const m = item.metrics;
      return `| ${item.model} | ${item.task} | ${m.attempts} | ${m.calls} | ${m.promptTokens} | ${m.outputTokens} | ${(m.promptMs / 1000).toFixed(0)} | ${(m.outputMs / 1000).toFixed(0)} | ${m.toolCalls} | ${m.refused} | ${m.importFixes} | ${m.watchdog} | ${(m.stopReason ?? (item.hardKilled ? 'hard kill' : '')).replace(/\|/gu, '/')} |`;
    }),
    '',
    '## Where tool output goes',
    '',
    'Characters returned by each tool, summed over all runs (what the models had to read), and characters removed as stale.',
    '',
    ...(() => {
      const totals = {};
      let pruned = 0;
      for (const item of results) {
        pruned += item.metrics?.prunedChars ?? 0;
        for (const [tool, chars] of Object.entries(item.metrics?.toolChars ?? {})) totals[tool] = (totals[tool] ?? 0) + chars;
      }
      const all = Object.values(totals).reduce((a, b) => a + b, 0);
      if (!all) return ['(no tool output recorded)', ''];
      return [
        '| Tool | Characters | Share |',
        '|---|---|---|',
        ...Object.entries(totals).sort((a, b) => b[1] - a[1]).map(([tool, chars]) => `| ${tool} | ${chars} | ${Math.round((chars / all) * 100)}% |`),
        '',
        `Stale tool output removed from prompts: ${pruned} characters.`,
        '',
      ];
    })(),
    'Verdicts: PASS = task done by the orchestrator and the judge reran all tests green (and the UI test for T4) with the original test files; FAIL = otherwise; TIMEOUT = the hard per-run kill fired; TESTS-MODIFIED = tests were changed (restored before judging, never a pass); HARNESS-ERROR = the emulator failed (boot or install), not the model: rerun the pair.',
  ];
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--worker') return worker(JSON.parse(args[1]));
  const host = (process.env.OLLAMA_HOST ?? option(args, 'host', '')).replace(/\/$/u, '');
  if (!/^https?:\/\//u.test(host)) throw new Error('Set OLLAMA_HOST=http://host:11434 (or --host)');
  const models = option(args, 'models', '').split(',').filter(Boolean);
  const tasks = option(args, 'tasks', 'T1,T3,T4').split(',').filter(Boolean);
  const taskMinutes = Number(option(args, 'task-minutes', '15'));
  const attemptMinutes = Number(option(args, 'attempt-minutes', '6'));
  const totalHours = Number(option(args, 'total-hours', '7'));
  const numCtx = Number(option(args, 'num-ctx', '16384'));
  // Models that run with thinking on (all others run with it off).
  const thinkModels = new Set(option(args, 'think-models', '').split(',').filter(Boolean));
  const temperatureOption = option(args, 'temperature', undefined);
  const temperature = temperatureOption === undefined ? undefined : Number(temperatureOption);
  const pruneOption = option(args, 'prune-stale-min-chars', undefined);
  const pruneStaleMinChars = pruneOption === undefined ? undefined : Number(pruneOption);
  if (pruneStaleMinChars !== undefined && (!Number.isSafeInteger(pruneStaleMinChars) || pruneStaleMinChars < 1)) {
    throw new Error('--prune-stale-min-chars must be a positive integer');
  }
  const avd = option(args, 'avd', 'ollamacli_bench');
  const port = Number(option(args, 'emulator-port', '5600'));
  const headless = args.includes('--headless');
  const out = path.resolve(option(args, 'out', path.join(ROOT, 'bench-runs', `build-matrix-${new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19)}`)));
  if (!models.length) throw new Error('--models is required');
  await fs.mkdir(out, { recursive: true });
  const statePath = path.join(out, 'results.json');
  const previous = JSON.parse(await fs.readFile(statePath, 'utf8').catch(() => '{}'));
  const ollamaVersion = (await fetch(`${host}/api/version`).then((r) => r.json()).catch(() => ({}))).version ?? 'unknown';
  if (previous.meta && (previous.meta.numCtx !== numCtx || previous.meta.pruneStaleMinChars !== pruneStaleMinChars ||
      (previous.meta.temperature ?? 'model default') !== (temperature ?? 'model default'))) {
    throw new Error('Use a new --out directory when changing context, temperature or the pruning threshold');
  }
  const meta = previous.meta ?? { startedAt: new Date().toISOString(), ollamaVersion, numCtx, temperature: temperature ?? 'model default', pruneStaleMinChars, taskMinutes, attemptMinutes, totalHours, fixture: 'e06-tictactoe' };
  const results = previous.results ?? [];
  const deadline = Date.now() + totalHours * 3_600_000;
  // One Gradle home for all runs (the wrapper and dependencies download once); daemons are killed between runs.
  const benchHome = path.resolve(option(args, 'sandbox-home', path.join(out, 'sandbox-home')));
  const gradleHome = path.join(benchHome, '.gradle');
  const save = async () => {
    await fs.writeFile(statePath, `${JSON.stringify({ meta, results }, null, 2)}\n`);
    await fs.writeFile(path.join(out, 'summary.md'), `${summarize(results, meta)}\n`);
  };
  const say = (text) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${text}`);
  // A sleeping machine invalidates every timing and times out every request: keep it awake.
  if (process.platform === 'darwin') spawn('caffeinate', ['-i', '-s', '-w', String(process.pid)], { stdio: 'ignore', detached: true }).unref();

  for (const model of models) {
    let check;
    for (const task of tasks) {
      if (results.some((item) => item.model === model && item.task === task)) continue;
      const entry = { model, task };
      if (Date.now() > deadline) {
        results.push({ ...entry, verdict: 'SKIPPED', reason: 'total time cap reached' });
        await save();
        continue;
      }
      // "reference" checks the harness itself: the known-good code instead of a model.
      // A server that is down is not a model failure: wait for it, or stop the matrix without recording anything.
      if (model !== 'reference' && !(await serverUp(host, minutes(15)))) {
        say(`Ollama at <ollama-host> did not answer for 15 min; stopping. Rerun with the same --out to resume.`);
        await save();
        process.exit(2);
      }
      check ??= model === 'reference' ? { ok: true, toolMode: 'none', details: {} } : await preflight(host, model);
      if (!check.ok) {
        results.push({ ...entry, verdict: 'UNAVAILABLE', reason: check.reason });
        await save();
        continue;
      }
      const slug = `${model.replace(/[^\w.-]/gu, '_')}-${task}`;
      const runDir = path.join(out, 'runs', slug);
      const workspace = path.join(runDir, 'workspace');
      await fs.mkdir(runDir, { recursive: true });
      const { tests } = await prepareWorkspace(workspace, task);
      const logFile = path.join(runDir, 'cli.log');
      await fs.writeFile(logFile, '');
      say(`${model} ${task}: start (tool mode ${check.toolMode})`);
      killDaemons(gradleHome);
      const started = Date.now();
      const clock = { wall: Date.now(), mono: process.hrtime.bigint() };
      const config = {
        workspace, model, host, numCtx, temperature, pruneStaleMinChars, think: thinkModels.has(model), toolMode: check.toolMode,
        dataDir: path.join(runDir, 'data'), sandboxHome: benchHome,
        taskMs: minutes(taskMinutes), attemptMs: minutes(attemptMinutes),
      };
      if (model === 'reference') await useReference(workspace, task);
      // Hard limit for the whole worker, whatever happens inside it.
      const workerRun = model === 'reference' ? { code: 0, killed: false } : await run(process.execPath, [fileURLToPath(import.meta.url), '--worker', JSON.stringify(config)], {
        cwd: ROOT, env: { ...process.env, ARGALI_HOME: config.dataDir }, timeoutMs: minutes(taskMinutes + 5), logFile,
      });
      entry.wallMs = Date.now() - started;
      entry.hardKilled = workerRun.killed;
      entry.workerExit = workerRun.code;
      killDaemons(gradleHome);
      const plan = JSON.parse(await fs.readFile(path.join(workspace, '.argali/build/plan.json'), 'utf8').catch(() => '{"tasks":[]}'));
      entry.taskStatus = plan.tasks.find((item) => item.id === task)?.status;
      entry.metrics = await runMetrics(workspace);
      entry.toolMode = check.toolMode;
      entry.think = thinkModels.has(model);
      entry.modelDetails = { family: check.details.family, parameters: check.details.parameter_size, quantization: check.details.quantization_level };
      say(`${model} ${task}: worker ${workerRun.killed ? 'KILLED' : `exit ${workerRun.code}`}, task ${entry.taskStatus}, judging`);
      const judgeLog = path.join(runDir, 'judge.log');
      entry.unit = await judgeUnit(workspace, tests, gradleHome, judgeLog);
      killDaemons(gradleHome);
      const unitGreen = entry.unit.exitCode === 0 && entry.unit.failed === 0 && entry.unit.total > 0 && !entry.unit.testsModified;
      if (task === 'T4' && unitGreen) {
        say(`${model} ${task}: UI test on a fresh emulator`);
        entry.ui = await judgeUi(workspace, { avd, port, headless, gradleHome, logFile: judgeLog });
        killDaemons(gradleHome);
      }
      const uiGreen = task !== 'T4' || (entry.ui && !entry.ui.error && entry.ui.total > 0 && entry.ui.total === entry.ui.expected && entry.ui.failed === 0);
      entry.verdict = entry.ui?.harnessError ? 'HARNESS-ERROR'
        : entry.unit.testsModified ? 'TESTS-MODIFIED'
        : unitGreen && uiGreen && entry.taskStatus === 'done' ? 'PASS'
          : entry.hardKilled ? 'TIMEOUT' : 'FAIL';
      // Keep the code the model wrote (sources only) as evidence.
      const sources = (await walk(path.join(workspace, 'app/src'))).map((file) => path.join('app/src', file));
      for (const file of sources) {
        await fs.mkdir(path.dirname(path.join(runDir, 'code', file)), { recursive: true });
        await fs.copyFile(path.join(workspace, file), path.join(runDir, 'code', file));
      }
      for (const name of ['decisions.md', 'log.jsonl', 'plan.json']) {
        await fs.copyFile(path.join(workspace, '.argali/build', name), path.join(runDir, name)).catch(() => {});
      }
      for (const file of [logFile, judgeLog, path.join(runDir, 'log.jsonl'), path.join(runDir, 'decisions.md')]) {
        const text = await fs.readFile(file, 'utf8').catch(() => undefined);
        if (text !== undefined) await fs.writeFile(file, redact(text, host));
      }
      await fs.rm(workspace, { recursive: true, force: true });
      await fs.rm(config.dataDir, { recursive: true, force: true });
      const gap = clockGap(clock);
      if (gap > 60_000) {
        // The machine slept during this pair: the result is not valid. Leave it out so a rerun repeats it.
        say(`${model} ${task}: the machine slept for ${(gap / 60_000).toFixed(1)} min during the run; result discarded, rerun with the same --out`);
        await fs.rm(runDir, { recursive: true, force: true });
        await save();
        process.exit(3);
      }
      results.push(entry);
      await save();
      say(`${model} ${task}: ${entry.verdict} (unit ${entry.unit.passed}/${entry.unit.total}${entry.ui ? `, UI ${entry.ui.passed ?? 0}/${entry.ui.total ?? 0}` : ''}, ${(entry.wallMs / 60_000).toFixed(1)} min)`);
    }
  }
  await save();
  if (emulatorProcess) stopEmulator(`emulator-${port}`);
  say(`DONE: ${path.join(out, 'summary.md')}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
