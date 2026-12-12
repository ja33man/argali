import { promises as fs } from 'node:fs';
import path from 'node:path';
import { defaultDataDir } from './sessions.js';

/**
 * Settings are layered: built-in defaults < user settings
 * (~/.argali/settings.json) < project settings
 * (<workspace>/.argali/settings.json) < environment < command-line flags.
 *
 * Project settings come from the repository being worked on, which may be
 * untrusted. Keys that can run programs or skip approvals (mcpServers,
 * tools.allowedCommands) are only honoured from a project whose folder the
 * user has marked as trusted.
 */

export const DEFAULT_MODEL = 'qwen2.5-coder:14b';
export const PROJECT_DIR_NAME = '.argali';
export const APPROVAL_MODES = ['default', 'auto-edit', 'plan'];
export const THINK_VALUES = new Map([
  ['on', true],
  ['true', true],
  ['off', false],
  ['false', false],
  ['low', 'low'],
  ['medium', 'medium'],
  ['high', 'high'],
]);
const TRUST_SENSITIVE_KEYS = [
  ['mcpServers'],
  ['tools', 'allowedCommands'],
];

export const DEFAULT_SETTINGS = Object.freeze({
  ollama: {
    baseUrl: 'http://localhost:11434',
    model: DEFAULT_MODEL,
    numCtx: 16_384,
    timeoutMs: 600_000,
    keepAlive: undefined,
    think: undefined,
    temperature: undefined,
  },
  feedbackModel: undefined,
  approvalMode: 'default',
  maxToolRounds: 40,
  tools: {
    commandTimeoutMs: 120_000,
    env: undefined, // names of environment variables passed to commands (default: toolchain paths)
    network: true,
    allowedCommands: [],
    exclude: [],
    webSearch: { provider: 'auto', url: undefined },
  },
  mcpServers: {},
  checkpointing: { enabled: true },
  build: { models: { planner: undefined, coder: undefined, critic: undefined, fallback: undefined, testAuthor: undefined }, temperature: 0.2, tests: true, testsFirst: true, taskReview: true, commandTimeoutMs: 900_000, attemptTimeoutMs: 480_000, maxTaskRuns: 12, taskTimeoutMs: 3_600_000 },
  context: { fileNames: ['ARGALI.md', 'AGENTS.md'] },
  ui: { showThinking: false, verbose: false, markdown: true },
  trustedFolders: [],
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Deep merge where arrays and scalars from `override` replace `base`. */
export function mergeSettings(base, override) {
  if (!isPlainObject(override)) return base;
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    result[key] = isPlainObject(value) && isPlainObject(base?.[key])
      ? mergeSettings(base[key], value)
      : value;
  }
  return result;
}

async function readJson(filePath) {
  let text;
  try {
    text = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    // Allow // line comments, which people often add to settings files.
    return JSON.parse(text.replace(/^\s*\/\/.*$/gmu, ''));
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${error.message}`);
  }
}

export function userSettingsPath(dataDir = defaultDataDir()) {
  return path.join(dataDir, 'settings.json');
}

export function projectSettingsPath(workspace) {
  return path.join(workspace, PROJECT_DIR_NAME, 'settings.json');
}

function withoutKey(object, keys) {
  if (!isPlainObject(object)) return object;
  const [first, ...rest] = keys;
  if (!Object.hasOwn(object, first)) return object;
  const copy = { ...object };
  if (rest.length === 0) delete copy[first];
  else copy[first] = withoutKey(copy[first], rest);
  return copy;
}

export function isTrustedFolder(workspace, trustedFolders = []) {
  const target = path.resolve(workspace);
  return trustedFolders.some((folder) => {
    const trusted = path.resolve(folder);
    const relative = path.relative(trusted, target);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
}

/**
 * Accepts the forms people use for OLLAMA_HOST ("host", "host:port",
 * "http://host:port/") and returns a base URL without a trailing slash.
 */
export function normalizeBaseUrl(value) {
  let url = String(value).trim();
  if (!url) throw new Error('Ollama base URL is empty');
  if (!/^[a-z][a-z\d+.-]*:\/\//iu.test(url)) url = `http://${url}`;
  const parsed = new URL(url);
  if (!parsed.port && parsed.protocol === 'http:' && !/:\d+$/u.test(parsed.host)) {
    parsed.port = '11434';
  }
  return parsed.toString().replace(/\/+$/u, '');
}

function environmentSettings(env) {
  const ollama = {};
  const host = env['OLLAMA_BASE_URL'] || env['OLLAMA_HOST'];
  if (host) ollama.baseUrl = host;
  if (env['OLLAMA_MODEL']) ollama.model = env['OLLAMA_MODEL'];
  const settings = { ollama };
  if (env['OLLAMA_FEEDBACK_MODEL']) settings.feedbackModel = env['OLLAMA_FEEDBACK_MODEL'];
  return settings;
}

/**
 * Loads merged settings for a workspace. Returns the settings plus the files
 * they came from and anything ignored because the folder is not trusted.
 */
export async function loadSettings(workspace, { dataDir = defaultDataDir(), env = process.env } = {}) {
  const sources = [];
  const ignored = [];
  const userPath = userSettingsPath(dataDir);
  const user = await readJson(userPath);
  if (user) sources.push(userPath);
  let settings = mergeSettings(structuredClone(DEFAULT_SETTINGS), user);

  const projectPath = projectSettingsPath(workspace);
  let project = await readJson(projectPath);
  const trusted = isTrustedFolder(workspace, settings.trustedFolders);
  if (project) {
    sources.push(projectPath);
    // A project file must not be able to trust itself.
    project = withoutKey(project, ['trustedFolders']);
    if (!trusted) {
      for (const keys of TRUST_SENSITIVE_KEYS) {
        let node = project;
        for (const key of keys) node = isPlainObject(node) ? node[key] : undefined;
        const present = Array.isArray(node) ? node.length > 0 : isPlainObject(node) ? Object.keys(node).length > 0 : node !== undefined;
        if (present) ignored.push(keys.join('.'));
        project = withoutKey(project, keys);
      }
    }
    settings = mergeSettings(settings, project);
  }
  settings = mergeSettings(settings, environmentSettings(env));
  settings.ollama.baseUrl = normalizeBaseUrl(settings.ollama.baseUrl);
  return { settings, sources, ignored, trusted, userPath, projectPath };
}

/** Updates the user settings file with a change function, atomically. */
export async function updateUserSettings(change, { dataDir = defaultDataDir() } = {}) {
  const filePath = userSettingsPath(dataDir);
  const current = (await readJson(filePath)) ?? {};
  const next = change(structuredClone(current)) ?? current;
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporary = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temporary, filePath);
  return next;
}

export async function trustFolder(workspace, options) {
  return updateUserSettings((settings) => {
    const folders = Array.isArray(settings.trustedFolders) ? settings.trustedFolders : [];
    const resolved = path.resolve(workspace);
    if (!folders.includes(resolved)) folders.push(resolved);
    settings.trustedFolders = folders;
    return settings;
  }, options);
}

/**
 * True when a shell command is covered by tools.allowedCommands. An entry
 * matches the command exactly or as a prefix followed by a space, and
 * commands chained with ;, &&, ||, |, backticks or $() never match, so
 * "git status" does not approve "git status && rm -rf ~".
 */
/**
 * A harmless output filter models like to append: `2>&1`, `| tail -40`,
 * `| head -n 20`, or both. Nothing else after the command is accepted.
 */
const OUTPUT_FILTER = /\s*(?:2>&1)?\s*(?:\|\s*(?:tail|head)(?:\s+-n\s*\d+|\s+-\d+)?)?\s*$/u;

export function isCommandAllowed(command, allowedCommands = []) {
  const trimmed = command.trim().replace(OUTPUT_FILTER, '');
  if (/[;&|`\n]|\$\(|>|</u.test(trimmed)) return false;
  return allowedCommands.some((entry) => {
    const allowed = String(entry).trim();
    return allowed && (trimmed === allowed || trimmed.startsWith(`${allowed} `));
  });
}
