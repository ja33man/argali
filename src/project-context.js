import { memoryFilePath } from './memory.js';
import { constants as fsConstants, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultDataDir } from './sessions.js';

// Project instruction files, in priority order (first match per directory).
export const INSTRUCTION_FILES = ['ARGALI.md', 'AGENTS.md'];
const MAX_INSTRUCTION_CHARS = 16_000;

async function readIfExists(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return undefined;
  }
}

async function exists(filePath) {
  try {
    await fs.stat(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Directories whose instruction files apply to the workspace: the workspace
 * and its ancestors up to the enclosing git repository root (only the
 * workspace itself when it is not inside a repository).
 */
async function instructionDirectories(workspace) {
  const directories = [workspace];
  if (await exists(path.join(workspace, '.git'))) return directories;
  let current = workspace;
  const home = os.homedir();
  while (true) {
    const parent = path.dirname(current);
    if (parent === current || current === home) return [workspace];
    directories.unshift(parent);
    if (await exists(path.join(parent, '.git'))) return directories;
    current = parent;
  }
}

/**
 * Loads user-level (~/.argali/ARGALI.md, which also holds saved
 * memories) and project instruction files, like GEMINI.md / AGENTS.md in
 * other agent CLIs. From each directory only the first existing name in
 * fileNames is used.
 */
export async function loadProjectInstructions(workspace, { dataDir = defaultDataDir(), fileNames = INSTRUCTION_FILES } = {}) {
  const sections = [];
  const sources = [];
  const globalPath = memoryFilePath(dataDir);
  const global = await readIfExists(globalPath);
  if (global?.trim()) {
    sections.push(global.trim());
    sources.push(globalPath);
  }
  for (const directory of await instructionDirectories(workspace)) {
    for (const name of fileNames) {
      const filePath = path.join(directory, name);
      const content = await readIfExists(filePath);
      if (content?.trim()) {
        sections.push(directory === workspace ? content.trim() : `(from ${filePath})\n${content.trim()}`);
        sources.push(filePath);
        break;
      }
    }
  }
  let text = sections.join('\n\n---\n\n');
  if (text.length > MAX_INSTRUCTION_CHARS) {
    text = `${text.slice(0, MAX_INSTRUCTION_CHARS)}\n...[instructions truncated]`;
  }
  return { text, sources };
}

const TOOLCHAINS = ['python3', 'python', 'pip3', 'node', 'npm', 'java', 'kotlinc', 'gradle', 'go', 'cargo', 'rustc', 'dotnet', 'ruby', 'php', 'adb', 'git', 'make', 'docker'];

/** True when `name` is an executable on PATH (no shell, no sandbox needed). */
export async function hasExecutable(name, pathValue = process.env['PATH'] ?? '') {
  for (const directory of pathValue.split(path.delimiter).filter(Boolean)) {
    try {
      await fs.access(path.join(directory, name), fsConstants.X_OK);
      return true;
    } catch {
      // keep looking
    }
  }
  return false;
}

/** Which common language toolchains are installed, so plans use commands that exist. */
export async function detectToolchains(pathValue) {
  const found = [];
  for (const name of TOOLCHAINS) if (await hasExecutable(name, pathValue)) found.push(name);
  return found;
}

export async function describeEnvironment(workspace, { shellAvailable, network = true }) {
  let gitRepository = false;
  try {
    await fs.stat(path.join(workspace, '.git'));
    gitRepository = true;
  } catch {
    // not a git repository
  }
  let topLevel = '';
  try {
    const entries = await fs.readdir(workspace, { withFileTypes: true });
    topLevel = entries
      .filter((entry) => !entry.name.startsWith('.') && entry.name !== 'node_modules')
      .slice(0, 40)
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
      .join(', ');
  } catch {
    // ignore
  }
  return {
    'Working directory (workspace root)': workspace,
    'Operating system': `${os.platform()} ${os.release()}`,
    Date: new Date().toISOString().slice(0, 10),
    'Git repository': gitRepository ? 'yes' : 'no',
    'Shell commands': shellAvailable
      ? `available (sandboxed, user approval required${network ? '' : ', no network access: package installs and downloads will fail'})`
      : 'unavailable on this platform; do not call run_command',
    'Top-level entries': topLevel || '(empty)',
    'Installed tools': (await detectToolchains()).join(', ') || 'unknown',
  };
}
