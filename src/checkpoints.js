import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { defaultDataDir } from './sessions.js';

const run = promisify(execFile);
const MAX_CHECKPOINTS = 100;
const SNAPSHOT_EXCLUDES = ['.argali/', '.gradle/', 'build/', '.kotlin/', 'node_modules/', '__pycache__/', '.pytest_cache/', '.venv/', 'venv/', 'target/', 'dist/', '.idea/', '*.apk', 'local.properties'];

/**
 * Checkpoints snapshot the workspace into a shadow git repository under
 * ~/.argali/history/<workspace-hash>/ before the first approved file
 * change of each request. The user's own .git is never touched. /restore
 * puts files (and the conversation) back to a snapshot.
 */
export class CheckpointStore {
  constructor(workspace, { dataDir = defaultDataDir(), gitBinary = 'git' } = {}) {
    this.workspace = workspace;
    const hash = createHash('sha256').update(path.resolve(workspace)).digest('hex').slice(0, 16);
    this.directory = path.join(dataDir, 'history', hash);
    this.gitDir = path.join(this.directory, 'git');
    this.indexFile = path.join(this.directory, 'checkpoints.json');
    this.gitBinary = gitBinary;
    this.pending = undefined;
    this.available = undefined;
  }

  async _git(args) {
    const { stdout } = await run(
      this.gitBinary,
      [
        `--git-dir=${this.gitDir}`,
        `--work-tree=${this.workspace}`,
        '-c', 'user.name=argali',
        '-c', 'user.email=argali@localhost',
        '-c', 'commit.gpgsign=false',
        '-c', 'core.hooksPath=/dev/null',
        '-c', 'core.autocrlf=false',
        ...args,
      ],
      { cwd: this.workspace, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    );
    return stdout.trim();
  }

  async init() {
    if (this.available !== undefined) return this.available;
    try {
      await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
      try {
        await fs.stat(path.join(this.gitDir, 'HEAD'));
      } catch {
        await run(this.gitBinary, ['init', '--quiet', '--bare', this.gitDir]);
        await this._git(['config', 'core.bare', 'false']);
      }
      // Build outputs and caches never belong in snapshots, even without a .gitignore.
      await fs.mkdir(path.join(this.gitDir, 'info'), { recursive: true });
      await fs.writeFile(path.join(this.gitDir, 'info', 'exclude'), `${SNAPSHOT_EXCLUDES.join('\n')}\n`);
      this.available = true;
    } catch (error) {
      this.available = false;
      this.unavailableReason = error instanceof Error ? error.message : String(error);
    }
    return this.available;
  }

  async list() {
    try {
      return JSON.parse(await fs.readFile(this.indexFile, 'utf8'));
    } catch {
      return [];
    }
  }

  async _writeIndex(entries) {
    const temporary = `${this.indexFile}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(entries.slice(-MAX_CHECKPOINTS)), { mode: 0o600 });
    await fs.rename(temporary, this.indexFile);
  }

  /** Arms a checkpoint for the next request; it is taken on the first write. */
  beginTurn({ label, history }) {
    this.pending = { label, history: structuredClone(history ?? []), taken: false };
  }

  /** Called before an approved file write. Takes at most one snapshot per request. */
  async beforeWrite(paths = []) {
    if (!this.pending || this.pending.taken) return undefined;
    this.pending.taken = true;
    if (!(await this.init())) return undefined;
    await this._git(['add', '--all', '--', '.']);
    await this._git(['commit', '--quiet', '--allow-empty', '--no-verify', '-m', this.pending.label.slice(0, 200) || 'checkpoint']);
    const commit = await this._git(['rev-parse', 'HEAD']);
    const entries = await this.list();
    const entry = {
      id: commit.slice(0, 10),
      commit,
      createdAt: new Date().toISOString(),
      label: this.pending.label.replace(/\s+/gu, ' ').slice(0, 120),
      files: paths,
      history: this.pending.history,
    };
    entries.push(entry);
    await this._writeIndex(entries);
    return entry;
  }

  /** Commits the current workspace state and returns the commit id (build mode). */
  async snapshot(label) {
    if (!(await this.init())) throw new Error(`Checkpoints unavailable: ${this.unavailableReason}`);
    await this._git(['add', '--all', '--', '.']);
    await this._git(['commit', '--quiet', '--allow-empty', '--no-verify', '-m', label.slice(0, 200)]);
    return this._git(['rev-parse', 'HEAD']);
  }

  /** Unified diff of the workspace against a snapshot commit (new files included). */
  async diffFrom(commit, { maxChars = 40_000 } = {}) {
    await this._git(['add', '--all', '--', '.']);
    const diff = await this._git(['diff', '--cached', '--no-color', '--no-ext-diff', commit]);
    await this._git(['reset', '--quiet']);
    return diff.length > maxChars ? `${diff.slice(0, maxChars)}\n...[diff truncated]` : diff;
  }

  /** Files added (A), modified (M) or deleted (D) since a snapshot commit (build mode). */
  async changedFiles(commit) {
    await this._git(['add', '--all', '--', '.']);
    // -z: paths come raw and NUL-separated, so unusual names are not quoted or escaped.
    const output = await this._git(['diff', '--cached', '--name-status', '--no-renames', '-z', commit]);
    await this._git(['reset', '--quiet']);
    const fields = String(output ?? '').split('\0').filter((field) => field !== '');
    const changes = [];
    for (let i = 0; i + 1 < fields.length; i += 2) changes.push({ status: fields[i][0], path: fields[i + 1] });
    return changes;
  }

  /** Puts the workspace back to a snapshot commit. */
  async resetTo(commit) {
    await this._git(['restore', `--source=${commit}`, '--staged', '--worktree', '--', '.']);
    await this._git(['clean', '--force', '-d', '--quiet', '--', '.']);
  }

  /** Files changed in the workspace since a checkpoint. */
  async changedSince(id) {
    const entry = await this.find(id);
    await this._git(['add', '--all', '--', '.']);
    const output = await this._git(['diff', '--cached', '--name-status', entry.commit]);
    await this._git(['reset', '--quiet']);
    return output ? output.split('\n') : [];
  }

  async find(id) {
    const entries = await this.list();
    const entry = id === 'latest' || !id ? entries.at(-1) : entries.find((item) => item.id === id || item.commit.startsWith(id));
    if (!entry) throw new Error(id ? `No checkpoint ${id}` : 'No checkpoints yet');
    return entry;
  }

  /** Restores files to a checkpoint: changed files reset, new files removed. */
  async restore(id) {
    if (!(await this.init())) throw new Error(`Checkpoints unavailable: ${this.unavailableReason}`);
    const entry = await this.find(id);
    // Record the current state first so a restore can itself be undone.
    await this._git(['add', '--all', '--', '.']);
    await this._git(['commit', '--quiet', '--allow-empty', '--no-verify', '-m', `before restore of ${entry.id}`]);
    await this._git(['restore', `--source=${entry.commit}`, '--staged', '--worktree', '--', '.']);
    await this._git(['clean', '--force', '-d', '--quiet', '--', '.']);
    return entry;
  }
}
