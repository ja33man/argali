import { promises as fs } from 'node:fs';
import { condenseOutput } from './output-condense.js';
import path from 'node:path';
import { runSandboxedCommand } from './sandbox.js';
import { unifiedDiff } from './diff.js';
import { loadIgnoreMatcher } from './ignore.js';

const MAX_FILE_BYTES = 128 * 1024;
// Bounds on what is returned to the model; local models run with small
// context windows, so a single tool result must not flood the prompt.
const DEFAULT_READ_LINES = 400;
const MAX_READ_CHARS = 24_000;
const MAX_COMMAND_RESULT_CHARS = 12_000;
const MAX_SEARCH_MATCHES = 100;
const MAX_GLOB_RESULTS = 200;
const MAX_WALK_ENTRIES = 20_000;
const MAX_MANY_FILES = 40;
const MAX_MANY_CHARS = 48_000;
const IGNORED_DIRECTORIES = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  '.tox',
  'dist',
  'build',
  'target',
  '.next',
  'coverage',
]);

const TOOL_SCHEMAS = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files and directories immediately inside a workspace directory.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative directory path; defaults to the workspace root.' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'glob',
      description: 'Find workspace files whose relative path matches a glob pattern such as "**/*.py" or "src/**/test_*.js". Ignores .git, node_modules and build/cache directories.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Glob pattern relative to the workspace root.' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_text',
      description: 'Search file contents with a regular expression. Returns matching lines as path:line: text.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'JavaScript regular expression to search for.' },
          path: { type: 'string', description: 'Optional directory or file to search in; defaults to the workspace root.' },
          include: { type: 'string', description: 'Optional glob filter for file paths, e.g. "**/*.ts".' },
          ignore_case: { type: 'boolean', description: 'Case-insensitive search.' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: `Read a UTF-8 text file inside the workspace. Returns at most ${DEFAULT_READ_LINES} lines by default; use offset/limit to page through large files.`,
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path.' },
          offset: { type: 'integer', description: 'Optional 1-based line number to start reading from; negative counts from the end (-5 = last five lines).' },
          limit: { type: 'integer', description: 'Optional maximum number of lines to return.' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_many_files',
      description: 'Read several text files at once, given paths and/or glob patterns (e.g. ["src/**/*.js", "README.md"]). Skips binary and git-ignored files. Use it to get an overview of a module or several related files.',
      parameters: {
        type: 'object',
        properties: {
          paths: {
            type: 'array',
            items: { type: 'string' },
            description: 'Workspace-relative file paths or glob patterns.',
          },
        },
        required: ['paths'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Replace an exact text snippet in an existing file. Read the file first. old_string must match the file exactly (including indentation) and be unique unless expected_replacements is given. Prefer this over write_file for changing existing files. Requires user approval.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path.' },
          old_string: { type: 'string', description: 'Exact existing text to replace, including several lines of surrounding context.' },
          new_string: { type: 'string', description: 'Replacement text.' },
          expected_replacements: { type: 'integer', description: 'Number of occurrences to replace; defaults to 1.' },
        },
        required: ['path', 'old_string', 'new_string'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create a new file or completely replace a file with the given contents. Requires user approval.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path.' },
          content: { type: 'string', description: 'Complete file contents.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run a shell command in the workspace root (tests, builds, git, etc.); requires user approval and runs in a sandbox that only allows writes inside the workspace.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string', description: 'Shell command to run.' } },
        required: ['command'],
      },
    },
  },
];

// Tools that only read; they never need approval.
export const READ_ONLY_TOOLS = new Set(['list_files', 'glob', 'search_text', 'read_file', 'read_many_files']);

function asObject(value) {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch (error) {
      const detail = error instanceof Error ? `: ${error.message}` : '';
      throw new Error(`Tool arguments are not valid JSON${detail}`);
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Tool arguments must be a JSON object');
  }
  return value;
}

function requiredString(args, key) {
  if (typeof args[key] !== 'string' || args[key].trim().length === 0) {
    throw new Error(`Tool argument "${key}" must be a non-empty string`);
  }
  return args[key];
}

function optionalString(args, key) {
  if (args[key] === undefined || args[key] === null || args[key] === '') return undefined;
  if (typeof args[key] !== 'string') {
    throw new Error(`Tool argument "${key}" must be a string`);
  }
  return args[key];
}

function optionalInteger(args, key) {
  let value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string' && /^-?\d+$/u.test(value.trim())) value = Number(value);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Tool argument "${key}" must be an integer`);
  }
  return value;
}

function optionalPositiveInteger(args, key) {
  let value = args[key];
  if (value === undefined || value === null) return undefined;
  // Small models frequently send numbers as strings.
  if (typeof value === 'string' && /^\d+$/u.test(value.trim())) value = Number(value);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Tool argument "${key}" must be a positive integer`);
  }
  return value;
}

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

/**
 * A path with control characters or backticks is almost always markdown or
 * prose that leaked into a tool argument (`Foo.kt`)\n); refuse it with the
 * cleaned path as a hint instead of creating a file nobody can use.
 */
function checkPathCharacters(requestedPath) {
  if (typeof requestedPath === 'string' && /[\u0000-\u001f\u007f`]/u.test(requestedPath)) {
    const cleaned = requestedPath.replace(/[\u0000-\u001f\u007f]/gu, '').replace(/[`'"()\s]+$/u, '').replace(/^[`'"\s]+/u, '');
    throw new Error(`Invalid path ${JSON.stringify(requestedPath)}: it contains control characters or backticks. Did you mean ${JSON.stringify(cleaned)}?`);
  }
}

async function workspacePath(workspace, requestedPath, { allowMissing = false } = {}) {
  checkPathCharacters(requestedPath);
  const root = await fs.realpath(workspace);
  const candidate = path.resolve(root, requestedPath);
  if (!isWithin(root, candidate)) {
    throw new Error('Path must remain inside the selected workspace');
  }

  try {
    const realCandidate = await fs.realpath(candidate);
    if (!isWithin(root, realCandidate)) {
      throw new Error('Path resolves outside the selected workspace');
    }
    return realCandidate;
  } catch (error) {
    if (!allowMissing || error?.code !== 'ENOENT') throw error;
  }

  let ancestor = path.dirname(candidate);
  while (ancestor !== root && isWithin(root, ancestor)) {
    try {
      const realAncestor = await fs.realpath(ancestor);
      if (!isWithin(root, realAncestor)) {
        throw new Error('Path resolves outside the selected workspace');
      }
      return candidate;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      const parent = path.dirname(ancestor);
      if (parent === ancestor) break;
      ancestor = parent;
    }
  }
  return candidate;
}

function escapeRegExp(text) {
  return text.replace(/[.+^${}()|[\]\\]/gu, '\\$&');
}

/** Converts a glob (supports **, *, ?, {a,b}, [abc]) into an anchored RegExp. */
export function globToRegExp(pattern) {
  let source = '';
  let braceDepth = 0;
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === '*') {
      if (pattern[index + 1] === '*') {
        const atSegmentStart = index === 0 || pattern[index - 1] === '/';
        const followedBySlash = pattern[index + 2] === '/';
        if (atSegmentStart && followedBySlash) {
          source += '(?:.*/)?';
          index += 2;
        } else {
          source += '.*';
          index += 1;
        }
      } else {
        source += '[^/]*';
      }
    } else if (character === '?') {
      source += '[^/]';
    } else if (character === '{') {
      braceDepth += 1;
      source += '(?:';
    } else if (character === '}' && braceDepth > 0) {
      braceDepth -= 1;
      source += ')';
    } else if (character === ',' && braceDepth > 0) {
      source += '|';
    } else if (character === '[') {
      const close = pattern.indexOf(']', index + 1);
      if (close === -1) {
        source += '\\[';
      } else {
        source += `[${pattern.slice(index + 1, close).replace(/^!/u, '^').replace(/\\/gu, '\\\\')}]`;
        index = close;
      }
    } else {
      source += escapeRegExp(character);
    }
  }
  return new RegExp(`^${source}$`, 'u');
}

/** Walks the workspace breadth-first, skipping ignored directories. */
async function walkFiles(root, start, { signal, ignore } = {}) {
  const files = [];
  const queue = [start];
  let visited = 0;
  let truncated = false;
  while (queue.length > 0) {
    if (signal?.aborted) throw new Error('Operation cancelled');
    const directory = queue.shift();
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      visited += 1;
      if (visited > MAX_WALK_ENTRIES) {
        truncated = true;
        return { files, truncated };
      }
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name) && !ignore?.(relative, true)) queue.push(absolute);
      } else if (entry.isFile()) {
        if (!ignore?.(relative, false)) files.push(relative);
      }
    }
  }
  return { files, truncated };
}

function looksBinary(buffer) {
  const sample = buffer.subarray(0, 8000);
  return sample.includes(0);
}

function limitMiddle(text, maxChars) {
  if (text.length <= maxChars) return text;
  const marker = `\n...[${text.length - maxChars} characters omitted]...\n`;
  const head = Math.ceil((maxChars - marker.length) * 0.4);
  const tail = maxChars - marker.length - head;
  return `${text.slice(0, head)}${marker}${text.slice(-tail)}`;
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let position = haystack.indexOf(needle);
  while (position !== -1) {
    count += 1;
    position = haystack.indexOf(needle, position + needle.length);
  }
  return count;
}

/**
 * Fallback for edits where the model reproduced the right lines but with
 * different indentation or trailing whitespace. Matches line windows by their
 * trimmed content and only succeeds when exactly one window matches.
 */
function flexibleReplace(content, oldString, newString) {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const fileLines = content.split(/\r?\n/u);
  const oldLines = oldString.replace(/^\s*\n|\n\s*$/gu, '').split(/\r?\n/u);
  if (oldLines.length === 0 || oldLines.every((line) => !line.trim())) return undefined;
  const wanted = oldLines.map((line) => line.trim());
  const matches = [];
  for (let start = 0; start + wanted.length <= fileLines.length; start += 1) {
    let same = true;
    for (let offset = 0; offset < wanted.length; offset += 1) {
      if (fileLines[start + offset].trim() !== wanted[offset]) {
        same = false;
        break;
      }
    }
    if (same) matches.push(start);
  }
  if (matches.length !== 1) return undefined;
  const start = matches[0];
  // Re-indent the replacement relative to the first matched line.
  const fileIndent = /^\s*/u.exec(fileLines[start])[0];
  const modelIndent = /^\s*/u.exec(oldLines[0])[0];
  const replacement = newString
    .replace(/\n$/u, '')
    .split(/\r?\n/u)
    .map((line) =>
      line.startsWith(modelIndent) ? fileIndent + line.slice(modelIndent.length) : line,
    );
  const updated = [
    ...fileLines.slice(0, start),
    ...replacement,
    ...fileLines.slice(start + wanted.length),
  ];
  return updated.join(eol);
}

// Markers the agent itself puts into old history to save context. A model
// that copies them into a file is writing placeholders, not code.
const HISTORY_MARKERS = /\[\d+ characters omitted[^\]]*\]|\.\.\.\[middle omitted\]\.\.\.|\[older tool output trimmed|\[(\d+ )?characters omitted to fit the context window/u;

export function containsHistoryMarker(text) {
  return HISTORY_MARKERS.test(text);
}

function describeWrite(relative, before, after) {
  const diff = unifiedDiff(before ?? '', after, relative);
  return diff || '(no textual change)';
}

export function getToolSchemas() {
  return TOOL_SCHEMAS;
}

/**
 * Creates the tool registry. Extra tools (web, memory, todos, MCP) are
 * objects { schema, handler(args, context), readOnly } and can also be added
 * later with register(); context gives handlers { signal, approve, workspace,
 * resolvePath }.
 *
 * beforeWrite(relativePaths) runs after the user approves a file change and
 * before it is written, which is where checkpoints are taken.
 */
/**
 * An approval answer is either a boolean or `{ allowed, reason }`: an automatic
 * policy can say why it refused, so the model stops retrying the same thing.
 */
function isApproved(verdict) {
  return typeof verdict === 'object' && verdict !== null ? Boolean(verdict.allowed) : Boolean(verdict);
}

function denialReason(verdict, fallback) {
  return typeof verdict === 'object' && verdict?.reason ? verdict.reason : fallback;
}

export function createToolRegistry({
  workspace,
  approve = async () => false,
  commandExecutor = runSandboxedCommand,
  timeoutMs = 60_000,
  network = true,
  extraTools = [],
  beforeWrite,
  respectIgnoreFiles = true,
  sandboxHome,
  commandEnv,
} = {}) {
  if (!workspace) throw new Error('A workspace is required for tools');
  const root = () => fs.realpath(workspace);
  let ignorePromise;
  const ignoreMatcher = () => {
    if (!respectIgnoreFiles) return Promise.resolve(undefined);
    ignorePromise ??= root().then((base) => loadIgnoreMatcher(base));
    return ignorePromise;
  };
  const walk = async (base, start, { signal }) =>
    walkFiles(base, start, { signal, ignore: await ignoreMatcher() });
  const relativePath = async (target) =>
    path.relative(await root(), target).split(path.sep).join('/');

  async function readText(filePath) {
    const buffer = await fs.readFile(filePath);
    if (buffer.length > MAX_FILE_BYTES) {
      throw new Error(`File exceeds the ${MAX_FILE_BYTES}-byte limit`);
    }
    if (looksBinary(buffer)) throw new Error('File appears to be binary');
    return buffer.toString('utf8');
  }

  async function writeApproved(filePath, before, after) {
    if (containsHistoryMarker(after) && !containsHistoryMarker(before ?? '')) {
      return {
        ok: false,
        content: 'Refused: the new content contains a placeholder such as "[3400 characters omitted]" that comes from the shortened conversation history, not real code. Read the current file with read_file and write the complete real content.',
      };
    }
    const relative = await relativePath(filePath);
    const details = describeWrite(relative, before, after);
    const verdict = await approve(`Write ${relative}`, { tool: 'write', details, path: relative });
    if (!isApproved(verdict)) {
      return { ok: false, denied: true, content: denialReason(verdict, 'User denied file write permission') };
    }
    if (beforeWrite) await beforeWrite([relative]);
    const parent = path.dirname(filePath);
    await fs.mkdir(parent, { recursive: true });
    const realParent = await fs.realpath(parent);
    if (!isWithin(await root(), realParent)) {
      throw new Error('Write path resolves outside the selected workspace');
    }
    await fs.writeFile(filePath, after, { encoding: 'utf8', flag: 'w' });
    return undefined;
  }

  const handlers = {
    async list_files(args) {
      const requested = optionalString(args, 'path') ?? '.';
      const directory = await workspacePath(workspace, requested);
      const entries = await fs.readdir(directory, { withFileTypes: true });
      const listing = entries
        .filter((entry) => entry.name !== '.git' && entry.name !== 'node_modules')
        .map((entry) => `${entry.isDirectory() ? 'directory' : 'file'}\t${entry.name}`)
        .sort()
        .slice(0, 200);
      return {
        ok: true,
        content: listing.length ? listing.join('\n') : '(empty directory)',
      };
    },

    async glob(args, { signal }) {
      const pattern = requiredString(args, 'pattern').replace(/^\.\//u, '');
      const matcher = globToRegExp(pattern);
      const base = await root();
      const { files, truncated } = await walk(base, base, { signal });
      // A bare "*.py" also matches nested files, like most code-search tools.
      const bareMatcher = pattern.includes('/') ? undefined : globToRegExp(`**/${pattern}`);
      const matches = files.filter(
        (file) => matcher.test(file) || bareMatcher?.test(file),
      );
      if (matches.length === 0) {
        return { ok: true, content: `No files match ${pattern}` };
      }
      const shown = matches.slice(0, MAX_GLOB_RESULTS);
      let content = shown.join('\n');
      if (matches.length > shown.length) {
        content += `\n...[${matches.length - shown.length} more matches; use a narrower pattern]`;
      }
      if (truncated) content += '\n...[workspace walk truncated]';
      return { ok: true, content };
    },

    async search_text(args, { signal }) {
      const pattern = requiredString(args, 'pattern');
      let regex;
      try {
        regex = new RegExp(pattern, args.ignore_case === true ? 'iu' : 'u');
      } catch (error) {
        throw new Error(`Invalid regular expression: ${error.message}`);
      }
      const base = await root();
      const start = await workspacePath(workspace, optionalString(args, 'path') ?? '.');
      const include = optionalString(args, 'include');
      const includeMatcher = include ? globToRegExp(include) : undefined;
      const includeBare = include && !include.includes('/') ? globToRegExp(`**/${include}`) : undefined;

      const stat = await fs.stat(start);
      const candidates = stat.isFile()
        ? { files: [path.relative(base, start).split(path.sep).join('/')], truncated: false }
        : await walk(base, start, { signal });
      const results = [];
      let totalMatches = 0;
      for (const file of candidates.files) {
        if (includeMatcher && !includeMatcher.test(file) && !includeBare?.test(file)) continue;
        let text;
        try {
          text = await readText(path.join(base, file));
        } catch {
          continue;
        }
        const lines = text.split(/\r?\n/u);
        for (let index = 0; index < lines.length; index += 1) {
          if (regex.test(lines[index])) {
            totalMatches += 1;
            if (results.length < MAX_SEARCH_MATCHES) {
              results.push(`${file}:${index + 1}: ${lines[index].slice(0, 300)}`);
            }
          }
        }
      }
      if (totalMatches === 0) return { ok: true, content: `No matches for /${pattern}/` };
      let content = results.join('\n');
      if (totalMatches > results.length) {
        content += `\n...[${totalMatches - results.length} more matches; narrow the search]`;
      }
      return { ok: true, content };
    },

    async read_file(args) {
      const requested = requiredString(args, 'path');
      // A negative offset counts from the end (models often ask for -1).
      let offset = optionalInteger(args, 'offset');
      if (offset === 0) offset = undefined;
      const limit = optionalPositiveInteger(args, 'limit');
      const filePath = await workspacePath(workspace, requested);
      const text = await readText(filePath);
      const lines = text.split('\n');
      const paged = offset !== undefined || limit !== undefined || lines.length > DEFAULT_READ_LINES;
      if (!paged && text.length <= MAX_READ_CHARS) {
        return { ok: true, content: text };
      }
      if (offset !== undefined && offset < 0) offset = Math.max(1, lines.length + offset + 1);
      const first = (offset ?? 1) - 1;
      if (first >= lines.length) {
        throw new Error(`offset ${offset} is beyond the end of the file (${lines.length} lines)`);
      }
      let last = Math.min(lines.length, first + (limit ?? DEFAULT_READ_LINES));
      let slice = lines.slice(first, last).join('\n');
      if (slice.length > MAX_READ_CHARS) {
        slice = slice.slice(0, MAX_READ_CHARS);
        last = first + slice.split('\n').length;
      }
      const header =
        last < lines.length || first > 0
          ? `[Showing lines ${first + 1}-${last} of ${lines.length}. Use offset/limit to read more.]\n`
          : '';
      return { ok: true, content: header + slice };
    },

    async read_many_files(args, { signal }) {
      let requested = args.paths;
      if (typeof requested === 'string') requested = [requested];
      if (!Array.isArray(requested) || requested.length === 0 || requested.some((item) => typeof item !== 'string' || !item.trim())) {
        throw new Error('Tool argument "paths" must be a non-empty array of strings');
      }
      const base = await root();
      let allFiles;
      const selected = [];
      const notes = [];
      for (const raw of requested) {
        const item = raw.trim().replace(/^\.\//u, '');
        if (/[*?[{]/u.test(item)) {
          allFiles ??= (await walk(base, base, { signal })).files;
          const matcher = globToRegExp(item);
          const bare = item.includes('/') ? undefined : globToRegExp(`**/${item}`);
          const matches = allFiles.filter((file) => matcher.test(file) || bare?.test(file));
          if (matches.length === 0) notes.push(`No files match ${item}`);
          selected.push(...matches);
        } else {
          const absolute = await workspacePath(workspace, item);
          const stat = await fs.stat(absolute);
          if (stat.isDirectory()) {
            const { files } = await walk(base, absolute, { signal });
            selected.push(...files);
          } else {
            selected.push(path.relative(base, absolute).split(path.sep).join('/'));
          }
        }
      }
      const unique = [...new Set(selected)];
      const parts = [];
      let used = 0;
      let shown = 0;
      for (const file of unique) {
        if (shown >= MAX_MANY_FILES || used >= MAX_MANY_CHARS) break;
        let text;
        try {
          text = await readText(path.join(base, file));
        } catch (error) {
          notes.push(`Skipped ${file}: ${error.message}`);
          continue;
        }
        const room = MAX_MANY_CHARS - used;
        const body = text.length > room ? `${text.slice(0, room)}\n...[truncated; use read_file with offset for the rest]` : text;
        parts.push(`--- ${file} ---\n${body}`);
        used += body.length;
        shown += 1;
      }
      if (unique.length > shown) notes.push(`${unique.length - shown} more file(s) not shown; request fewer files`);
      if (parts.length === 0) return { ok: false, content: notes.join('\n') || 'No files found' };
      return { ok: true, content: [...parts, ...(notes.length ? [`[${notes.join('; ')}]`] : [])].join('\n\n') };
    },

    async edit_file(args) {
      const requested = requiredString(args, 'path');
      if (typeof args.old_string !== 'string') {
        throw new Error('Tool argument "old_string" must be a string');
      }
      if (typeof args.new_string !== 'string') {
        throw new Error('Tool argument "new_string" must be a string');
      }
      const expected = optionalPositiveInteger(args, 'expected_replacements') ?? 1;
      const filePath = await workspacePath(workspace, requested, { allowMissing: true });

      let before;
      try {
        before = await readText(filePath);
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
        if (args.old_string === '') {
          const failure = await writeApproved(filePath, undefined, args.new_string);
          if (failure) return failure;
          return { ok: true, content: `Created ${await relativePath(filePath)}` };
        }
        throw new Error(`File not found: ${requested}. Use write_file to create a new file.`);
      }
      if (args.old_string === '') {
        throw new Error('old_string is empty but the file already exists; provide the exact text to replace');
      }
      if (args.old_string === args.new_string) {
        throw new Error('old_string and new_string are identical; nothing to change');
      }

      const occurrences = countOccurrences(before, args.old_string);
      let after;
      let note = '';
      if (occurrences === expected) {
        after = before.split(args.old_string).join(args.new_string);
      } else if (occurrences === 0) {
        after = expected === 1 ? flexibleReplace(before, args.old_string, args.new_string) : undefined;
        if (after === undefined) {
          throw new Error(
            `old_string was not found in ${requested}. Read the file again and copy the exact current text, including indentation.`,
          );
        }
        note = ' (matched ignoring whitespace differences)';
      } else {
        throw new Error(
          `Expected ${expected} occurrence(s) of old_string in ${requested} but found ${occurrences}. Include more surrounding lines to make it unique, or set expected_replacements.`,
        );
      }

      const failure = await writeApproved(filePath, before, after);
      if (failure) return failure;
      return {
        ok: true,
        content: `Edited ${await relativePath(filePath)}: replaced ${expected} occurrence(s)${note}`,
      };
    },

    async write_file(args) {
      const requested = requiredString(args, 'path');
      if (typeof args.content !== 'string') {
        throw new Error('Tool argument "content" must be a string');
      }
      if (Buffer.byteLength(args.content, 'utf8') > MAX_FILE_BYTES) {
        throw new Error(`File exceeds the ${MAX_FILE_BYTES}-byte write limit`);
      }
      const filePath = await workspacePath(workspace, requested, { allowMissing: true });
      let before;
      try {
        before = await readText(filePath);
      } catch {
        before = undefined;
      }
      const failure = await writeApproved(filePath, before, args.content);
      if (failure) return failure;
      return {
        ok: true,
        content: `Wrote ${await relativePath(filePath)}`,
      };
    },

    async run_command(args, { signal }) {
      const command = requiredString(args, 'command');
      const verdict = await approve(`Run command: ${command.slice(0, 240)}`, {
        tool: 'shell',
        details: command,
        command,
      });
      if (!isApproved(verdict)) {
        return { ok: false, denied: true, content: denialReason(verdict, 'User denied shell command permission') };
      }
      const result = await commandExecutor(command, workspace, {
        timeoutMs,
        signal,
        network,
        ...(sandboxHome ? { home: sandboxHome } : {}),
        ...(commandEnv ? { env: commandEnv } : {}),
      });
      const realWorkspace = await fs.realpath(workspace).catch(() => workspace);
      const status = result.timedOut
        ? 'Command timed out'
        : result.outputLimitExceeded
          ? 'Command output limit exceeded'
          : `Command exited with code ${String(result.exitCode)}`;
      return {
        ok: result.exitCode === 0 && !result.timedOut && !result.outputLimitExceeded,
        // Build and test logs are mostly progress lines: the model gets the errors, failures and the end.
        content: `${status}\n${limitMiddle(condenseOutput(result.output ?? '', { root: realWorkspace }), MAX_COMMAND_RESULT_CHARS)}`.trim(),
      };
    },
  };

  const extra = new Map();
  const readOnly = new Set(READ_ONLY_TOOLS);
  const context = {
    workspace,
    approve,
    resolvePath: (requested, options) => workspacePath(workspace, requested, options),
    relativePath,
    readText,
    writeApproved,
  };
  const registry = {
    get schemas() {
      return [...TOOL_SCHEMAS, ...[...extra.values()].map((tool) => tool.schema)];
    },
    /** Names of tools that never change anything (allowed in plan mode). */
    isReadOnly(name) {
      return readOnly.has(name);
    },
    register(tool) {
      const name = tool?.schema?.function?.name;
      if (!name || typeof tool.handler !== 'function') throw new Error('A tool needs a schema and a handler');
      if (Object.hasOwn(handlers, name)) throw new Error(`Tool name ${name} is reserved`);
      extra.set(name, tool);
      if (tool.readOnly) readOnly.add(name);
      else readOnly.delete(name);
    },
    unregister(name) {
      extra.delete(name);
      if (!READ_ONLY_TOOLS.has(name)) readOnly.delete(name);
    },
    async execute(name, rawArgs, { signal } = {}) {
      const handler = Object.hasOwn(handlers, name)
        ? handlers[name]
        : extra.has(name)
          ? (args, options) => extra.get(name).handler(args, { ...context, ...options })
          : undefined;
      if (!handler) {
        return { ok: false, content: `Unknown tool: ${name}` };
      }

      let args;
      try {
        args = asObject(rawArgs);
      } catch (error) {
        return { ok: false, content: error.message };
      }

      try {
        return await handler(args, { signal });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return { ok: false, content: `Tool ${name} failed: ${detail}` };
      }
    },
  };
  for (const tool of extraTools) registry.register(tool);
  return registry;
}
