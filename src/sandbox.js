import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const MAX_COMMAND_OUTPUT_BYTES = 256 * 1024;
const SANDBOX_DIR = path.dirname(fileURLToPath(import.meta.url));
const SANDBOX_PROFILE = path.resolve(SANDBOX_DIR, '../sandbox-macos.sb');

/** After the command exits, how long to wait for its output pipes to close. */
const OUTPUT_DRAIN_MS = 2_000;
/** After SIGKILL, how long to wait for the exit before giving up on the process. */
const KILL_GRACE_MS = 5_000;

/**
 * Runs one command and always settles: on exit, on timeout, on abort, or when
 * the process cannot be killed. A build daemon (Gradle, Kotlin) that leaves
 * the process group keeps the output pipes open after the command itself
 * exited; waiting for the pipes to close would then last as long as the
 * daemon lives, so the result is taken shortly after the exit instead.
 */
async function runProcess(command, args, { cwd, env, timeoutMs, maxOutputBytes, signal }) {
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  const chunks = [];
  let outputBytes = 0;
  let outputLimitExceeded = false;
  let timedOut = false;
  let detachedOutput = false;
  const timers = new Set();
  const later = (fn, ms) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timer.unref?.();
    timers.add(timer);
  };

  const stop = (signalName) => {
    try {
      if (child.pid && process.platform !== 'win32') {
        process.kill(-child.pid, signalName);
      } else {
        child.kill(signalName);
      }
    } catch (error) {
      if (error?.code !== 'ESRCH') throw error;
    }
  };
  let settle;
  // Terminate, then kill, then stop waiting: every path ends in settle().
  const terminate = () => {
    stop('SIGTERM');
    later(() => {
      stop('SIGKILL');
      later(() => settle(null, 'SIGKILL'), KILL_GRACE_MS);
    }, 1_000);
  };
  const append = (chunk) => {
    const remaining = Math.max(maxOutputBytes - outputBytes, 0);
    if (remaining > 0) {
      const bounded = chunk.subarray(0, remaining);
      chunks.push(bounded);
      outputBytes += bounded.length;
    }
    if (chunk.length > remaining && !outputLimitExceeded) {
      outputLimitExceeded = true;
      terminate();
    }
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);

  later(() => {
    timedOut = true;
    terminate();
  }, timeoutMs);
  const abort = () => terminate();
  if (signal?.aborted) queueMicrotask(abort);
  else signal?.addEventListener('abort', abort, { once: true });

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      settled = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      signal?.removeEventListener('abort', abort);
    };
    settle = (exitCode, childSignal) => {
      if (settled) return;
      cleanup();
      child.stdout.destroy();
      child.stderr.destroy();
      let output = Buffer.concat(chunks).toString('utf8');
      if (detachedOutput) output += '\n[a background process kept the output open after the command exited; it was not waited for]\n';
      resolve({ exitCode, signal: childSignal, timedOut, outputLimitExceeded, output });
    };
    child.once('error', (error) => {
      if (settled) return;
      cleanup();
      reject(error);
    });
    child.once('exit', (exitCode, childSignal) => {
      later(() => {
        detachedOutput = true;
        settle(exitCode, childSignal);
      }, OUTPUT_DRAIN_MS);
    });
    child.once('close', (exitCode, childSignal) => settle(exitCode, childSignal));
  });
}

const BWRAP_CANDIDATES = ['/usr/bin/bwrap', '/usr/local/bin/bwrap', '/bin/bwrap'];

/**
 * bubblewrap arguments mirroring the macOS Seatbelt profile: the filesystem
 * is visible read-only, the user's real home folder is covered by an empty
 * tmpfs (so ~/.ssh, credentials etc. are not readable), /tmp is private, and
 * writes are allowed only in the workspace and a per-command HOME/TMPDIR.
 * network: false additionally gives the command an empty network namespace.
 */
export function buildBwrapArgs({ workspace, home, tmp, command, realHome, network = true }) {
  const args = [
    '--die-with-parent',
    '--new-session',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--unshare-cgroup-try',
    ...(network ? [] : ['--unshare-net']),
    '--ro-bind', '/', '/',
    '--dev', '/dev',
    '--proc', '/proc',
  ];
  // Covers come first; the writable directories are bound on top of them
  // afterwards, so a workspace inside the home folder stays reachable.
  if (realHome && path.resolve(realHome) !== '/') {
    args.push('--tmpfs', path.resolve(realHome));
  }
  args.push(
    '--tmpfs', '/tmp',
    '--bind', tmp, tmp,
    '--bind', home, home,
    '--bind', workspace, workspace,
    '--chdir', workspace,
    '/bin/sh', '-lc', command,
  );
  return args;
}

async function findExecutable(candidates) {
  for (const candidate of candidates) {
    try {
      await fs.access(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // try next
    }
  }
  return undefined;
}

let cachedDetection;

/**
 * Reports whether sandboxed shell execution works on this machine. On Linux
 * it runs a probe, because bwrap can be installed yet blocked (e.g. Ubuntu
 * 24.04 restricts unprivileged user namespaces through AppArmor).
 */
export async function detectSandbox({ platform = process.platform, refresh = false } = {}) {
  const cacheable = platform === process.platform;
  if (cacheable && cachedDetection && !refresh) return cachedDetection;
  let result;
  if (platform === 'darwin') {
    const executable = await findExecutable(['/usr/bin/sandbox-exec']);
    result = executable
      ? { available: true, kind: 'seatbelt', executable }
      : { available: false, kind: 'seatbelt', reason: 'sandbox-exec was not found' };
  } else if (platform === 'linux') {
    const executable = await findExecutable(BWRAP_CANDIDATES);
    if (!executable) {
      result = {
        available: false,
        kind: 'bubblewrap',
        reason: 'bubblewrap (bwrap) is not installed; install it with your package manager (e.g. apt install bubblewrap)',
      };
    } else {
      const probeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'argali-probe-'));
      try {
        const probe = await runProcess(
          executable,
          buildBwrapArgs({ workspace: probeDir, home: probeDir, tmp: probeDir, realHome: os.homedir(), command: 'touch "$PWD/.probe" && echo sandbox-ok' }),
          { cwd: probeDir, env: { PATH: '/usr/bin:/bin' }, timeoutMs: 10_000, maxOutputBytes: 8192 },
        );
        result =
          probe.exitCode === 0 && probe.output.includes('sandbox-ok')
            ? { available: true, kind: 'bubblewrap', executable }
            : {
                available: false,
                kind: 'bubblewrap',
                reason: `bwrap probe failed (exit ${probe.exitCode}): ${probe.output.trim().slice(0, 300)}. If unprivileged user namespaces are restricted (Ubuntu 24.04+), allow bwrap via an AppArmor profile or sysctl kernel.apparmor_restrict_unprivileged_userns=0`,
              };
      } catch (error) {
        result = { available: false, kind: 'bubblewrap', reason: `bwrap probe failed: ${error.message}` };
      } finally {
        await fs.rm(probeDir, { recursive: true, force: true });
      }
    }
  } else {
    result = { available: false, kind: 'none', reason: `no shell sandbox is implemented for ${platform}` };
  }
  if (cacheable) cachedDetection = result;
  return result;
}

/** Environment variables passed into sandboxed commands by default (toolchains, no secrets). */
export const DEFAULT_PASSTHROUGH_ENV = ['ANDROID_HOME', 'ANDROID_SDK_ROOT', 'ANDROID_SERIAL', 'JAVA_HOME', 'GOPATH', 'GOROOT'];

/**
 * A persistent sandbox home per workspace, outside the workspace, so tool
 * caches (Gradle, pip, npm, adb keys) survive between commands.
 */
export function sandboxHomeFor(workspace, dataDir) {
  const hash = createHash('sha256').update(path.resolve(workspace)).digest('hex').slice(0, 16);
  return path.join(dataDir, 'sandbox', hash, 'home');
}

/** Builds the extra environment for commands from names to pass through. */
export function passthroughEnv(names = DEFAULT_PASSTHROUGH_ENV, source = process.env) {
  const env = {};
  for (const name of names) {
    if (typeof source[name] === 'string' && source[name]) env[name] = source[name];
  }
  // Let adb reuse the user's authorized key, so the phone does not ask again.
  const adbKey = path.join(os.homedir(), '.android', 'adbkey');
  if (env['ANDROID_HOME'] || env['ANDROID_SDK_ROOT']) env['ADB_VENDOR_KEYS'] = adbKey;
  // Gradle may read (never write) the user's dependency cache, so sandboxed
  // builds do not download everything again.
  const gradleCache = path.join(os.homedir(), '.gradle', 'caches');
  if (existsSync(path.join(gradleCache, 'modules-2'))) env['GRADLE_RO_DEP_CACHE'] = gradleCache;
  return env;
}

export async function runSandboxedCommand(command, workspace, { timeoutMs, signal, network = true, home: persistentHome, env: extraEnv = {} }) {
  const sandbox = await detectSandbox();
  if (!sandbox.available) {
    throw new Error(`Shell commands are disabled: ${sandbox.reason}`);
  }
  if (!network && sandbox.kind !== 'bubblewrap') {
    throw new Error('Disabling network is only supported by the Linux bubblewrap sandbox');
  }

  const root = await fs.realpath(workspace);
  const temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'argali-')));
  let home = path.join(temporary, 'home');
  let tmp = path.join(temporary, 'tmp');
  if (persistentHome) {
    await fs.mkdir(persistentHome, { recursive: true, mode: 0o700 });
    home = await fs.realpath(persistentHome);
    // Build daemons (Gradle, Kotlin) outlive one command and keep using the
    // temp folder they started with, so it must persist as well.
    tmp = path.join(home, '.tmp');
  }
  await Promise.all([
    fs.mkdir(home, { recursive: true }),
    fs.mkdir(tmp, { recursive: true }),
  ]);
  const env = {
    PATH: process.env['PATH'] ?? '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: home,
    TMPDIR: tmp,
    LANG: process.env['LANG'] ?? 'C.UTF-8',
    TERM: process.env['TERM'] ?? 'xterm',
    CI: '1',
    // JVM tools find the home folder through the OS, not $HOME: point them
    // at the sandbox home explicitly so they never write to the real one.
    GRADLE_USER_HOME: path.join(home, '.gradle'),
    ANDROID_USER_HOME: path.join(home, '.android'),
    // On macOS the JVM ignores $TMPDIR and $HOME; pass them as properties.
    JAVA_TOOL_OPTIONS: `-Djava.io.tmpdir=${tmp} -Duser.home=${home}`,
    ...extraEnv,
    HOME: home,
    TMPDIR: tmp,
  };
  const args =
    sandbox.kind === 'seatbelt'
      ? [
          '-D', `WORKSPACE=${root}`,
          '-D', `HOME_DIR=${home}`,
          '-D', `TMP_DIR=${tmp}`,
          '-f', SANDBOX_PROFILE,
          '/bin/sh', '-lc', command,
        ]
      : buildBwrapArgs({ workspace: root, home, tmp, command, realHome: os.homedir(), network });

  try {
    const result = await runProcess(sandbox.executable, args, {
      cwd: root,
      env,
      timeoutMs,
      maxOutputBytes: MAX_COMMAND_OUTPUT_BYTES,
      signal,
    });
    if (result.exitCode > 0 && /\bINSTALL_FAILED_UPDATE_INCOMPATIBLE\b/u.test(result.output)) {
      result.output += '\nAndroid rejected the update because the installed app and the new APK have different signatures. Sign the new APK with the original key to keep app data. For a fresh install, manually uninstall the old app first. Uninstalling deletes its local data.\n';
    }
    return result;
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}
