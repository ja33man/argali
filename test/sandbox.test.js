import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildBwrapArgs, detectSandbox, runSandboxedCommand } from '../src/sandbox.js';

describe('Linux bubblewrap sandbox arguments', () => {
  const args = buildBwrapArgs({ workspace: '/tmp/ws', home: '/tmp/s/home', tmp: '/tmp/s/tmp', realHome: '/home/dev', command: 'pytest -q' });
  const indexOfPair = (flag, value) => args.findIndex((item, i) => item === flag && args[i + 1] === value);

  it('mounts the filesystem read-only and only the workspace, home and tmp writable', () => {
    assert.ok(indexOfPair('--ro-bind', '/') >= 0);
    const writable = args.flatMap((item, i) => (item === '--bind' ? [args[i + 1]] : []));
    assert.deepEqual(writable.sort(), ['/tmp/s/home', '/tmp/s/tmp', '/tmp/ws']);
  });

  it('mounts the private /tmp before binding directories that live under /tmp', () => {
    const tmpfs = indexOfPair('--tmpfs', '/tmp');
    assert.ok(tmpfs > indexOfPair('--ro-bind', '/'));
    assert.ok(indexOfPair('--bind', '/tmp/ws') > tmpfs);
    assert.ok(indexOfPair('--bind', '/tmp/s/home') > tmpfs);
  });

  it('covers the real home folder before binding a workspace that may live inside it', () => {
    const inHome = buildBwrapArgs({ workspace: '/home/dev/proj', home: '/tmp/s/home', tmp: '/tmp/s/tmp', realHome: '/home/dev', command: 'ls' });
    const cover = inHome.findIndex((item, i) => item === '--tmpfs' && inHome[i + 1] === '/home/dev');
    const bind = inHome.findIndex((item, i) => item === '--bind' && inHome[i + 1] === '/home/dev/proj');
    assert.ok(cover > 0, 'real home covered');
    assert.ok(bind > cover, 'workspace bound after the cover');
  });

  it('never covers / even if HOME is /', () => {
    const rootHome = buildBwrapArgs({ workspace: '/w', home: '/tmp/h', tmp: '/tmp/t', realHome: '/', command: 'ls' });
    assert.equal(rootHome.some((item, i) => item === '--tmpfs' && rootHome[i + 1] === '/'), false);
  });

  it('keeps network by default and unshares it when disabled', () => {
    assert.equal(args.includes('--unshare-net'), false);
    const offline = buildBwrapArgs({ workspace: '/w', home: '/tmp/h', tmp: '/tmp/t', command: 'ls', network: false });
    assert.ok(offline.includes('--unshare-net'));
  });

  it('runs the command through /bin/sh in the workspace and dies with the parent', () => {
    assert.deepEqual(args.slice(-3), ['/bin/sh', '-lc', 'pytest -q']);
    assert.ok(indexOfPair('--chdir', '/tmp/ws') >= 0);
    assert.ok(args.includes('--die-with-parent'));
    assert.ok(args.includes('--unshare-pid'));
  });
});

describe('sandbox detection', () => {
  it('reports unsupported platforms instead of running unsandboxed', async () => {
    const result = await detectSandbox({ platform: 'win32' });
    assert.equal(result.available, false);
    assert.match(result.reason, /win32/u);
  });

  it('runs a command confined to the workspace on this machine when available', async (t) => {
    const sandbox = await detectSandbox();
    if (!sandbox.available) {
      t.skip(`no sandbox here: ${sandbox.reason}`);
      return;
    }
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'sandbox-test-'));
    const outsideName = `outside-${process.pid}-${Date.now()}`;
    try {
      const result = await runSandboxedCommand(
        `echo inside > ok.txt && (echo escaped > "${os.homedir()}/${outsideName}" 2>/dev/null && echo WROTE_OUTSIDE || echo blocked)`,
        workspace,
        { timeoutMs: 20_000 },
      );
      assert.equal(result.exitCode, 0, result.output);
      assert.equal((await readFile(path.join(workspace, 'ok.txt'), 'utf8')).trim(), 'inside');
      // Seatbelt denies the write; bubblewrap sends it to an empty tmpfs.
      // Either way nothing may appear in the real home folder.
      await assert.rejects(access(path.join(os.homedir(), outsideName)));
    } finally {
      await rm(workspace, { recursive: true, force: true });
      await rm(path.join(os.homedir(), outsideName), { force: true });
    }
  });

  it('hides the real home folder and can disable network (Linux bubblewrap)', async (t) => {
    const sandbox = await detectSandbox();
    if (sandbox.kind !== 'bubblewrap' || !sandbox.available) {
      t.skip('bubblewrap only');
      return;
    }
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'sandbox-test-'));
    try {
      const homeView = await runSandboxedCommand(`ls -A "${os.homedir()}" | wc -l`, workspace, { timeoutMs: 20_000 });
      assert.equal(homeView.output.trim(), '0', `real home visible: ${homeView.output}`);
      const online = await runSandboxedCommand("grep -c ':' /proc/net/dev", workspace, { timeoutMs: 20_000 });
      const offline = await runSandboxedCommand("grep -c ':' /proc/net/dev", workspace, { timeoutMs: 20_000, network: false });
      assert.equal(offline.output.trim(), '1', `only loopback expected offline: ${offline.output}`);
      assert.ok(Number(online.output.trim()) >= 1);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('rejects network: false outside bubblewrap instead of ignoring it', async (t) => {
    const sandbox = await detectSandbox();
    if (!sandbox.available || sandbox.kind === 'bubblewrap') {
      t.skip('non-bubblewrap sandbox only');
      return;
    }
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'sandbox-test-'));
    try {
      await assert.rejects(runSandboxedCommand('true', workspace, { timeoutMs: 5_000, network: false }), /only supported/u);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});

describe('command completion', () => {
  it('explains APK signature mismatches while preserving the install failure', async (t) => {
    const sandbox = await detectSandbox();
    if (!sandbox.available) {
      t.skip(`no sandbox here: ${sandbox.reason}`);
      return;
    }
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'sandbox-test-'));
    try {
      const result = await runSandboxedCommand(
        'echo "adb: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]" >&2; exit 1',
        workspace,
        { timeoutMs: 10_000 },
      );
      assert.equal(result.exitCode, 1);
      assert.match(result.output, /INSTALL_FAILED_UPDATE_INCOMPATIBLE/u);
      assert.match(result.output, /different signatures/u);
      assert.match(result.output, /original key to keep app data/u);
      assert.match(result.output, /Uninstalling deletes its local data/u);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('returns soon after the command exits even if a detached daemon keeps the output open', async (t) => {
    const sandbox = await detectSandbox();
    if (!sandbox.available) {
      t.skip(`no sandbox here: ${sandbox.reason}`);
      return;
    }
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'sandbox-test-'));
    try {
      const started = Date.now();
      // Like a Gradle or Kotlin daemon: leaves the process group, inherits stdout, lives on.
      const result = await runSandboxedCommand(
        "perl -e 'use POSIX; if (fork() == 0) { POSIX::setsid(); sleep 20; exit } print qq(done\\n)'",
        workspace,
        { timeoutMs: 60_000 },
      );
      assert.equal(result.exitCode, 0, result.output);
      assert.match(result.output, /done/);
      assert.ok(Date.now() - started < 10_000, `took ${Date.now() - started} ms`);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('stops a command when the signal aborts', async (t) => {
    const sandbox = await detectSandbox();
    if (!sandbox.available) {
      t.skip(`no sandbox here: ${sandbox.reason}`);
      return;
    }
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'sandbox-test-'));
    try {
      const started = Date.now();
      const result = await runSandboxedCommand('sleep 60', workspace, { timeoutMs: 120_000, signal: AbortSignal.timeout(300) });
      assert.notEqual(result.exitCode, 0);
      assert.ok(Date.now() - started < 10_000, `took ${Date.now() - started} ms`);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});
