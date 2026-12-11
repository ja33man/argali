/**
 * Conditional instructions: short "gotchas" that are shown to the coder or
 * the test author only when a task touches matching files.
 *
 * Two sources:
 * - a template's GOTCHAS.md, sections headed by file globs:
 *     ## *.kt
 *     ## *Test.kt (tests)      <- only for the test author
 *     ## *Screen.kt (code)     <- only for the coder
 * - mistakes learned in this build: a compile error that came back in two or
 *   more attempts (any task) is listed for later tasks on the same file type.
 *
 * They live outside the transcript and are put into each attempt's prompt,
 * so compaction can never summarize them away.
 */
import path from 'node:path';

const MAX_LEARNED = 10;

/** Glob to RegExp: `*` within a path segment, `**` across segments; a pattern without `/` matches the base name. */
function globToRegExp(glob) {
  const source = glob.trim().replace(/[.+^${}()|[\]\\]/gu, '\\$&').replace(/\*\*/gu, '\u0000').replace(/\*/gu, '[^/]*').replace(/\?/gu, '[^/]').replace(/\u0000/gu, '.*');
  return new RegExp(`^${source}$`, 'u');
}

function matches(glob, file) {
  const target = glob.includes('/') ? file : path.basename(file);
  return globToRegExp(glob).test(target);
}

/** Parses GOTCHAS.md into [{ globs, role, lines }]; role is 'tests', 'code' or undefined (both). */
export function parseGotchas(text) {
  const sections = [];
  let current;
  for (const raw of String(text ?? '').split('\n')) {
    const header = /^##\s+(.+?)\s*(?:\((tests|code)\))?\s*$/u.exec(raw);
    if (header) {
      current = { globs: header[1].split(',').map((item) => item.trim()).filter(Boolean), role: header[2], lines: [] };
      sections.push(current);
      continue;
    }
    if (current && /^\s*[-*]\s+\S/u.test(raw)) current.lines.push(raw.trim().replace(/^[*]\s+/u, '- '));
  }
  return sections;
}

/** Gotcha lines for `files` and `role` ('tests' or 'code'), each once. */
export function gotchasFor(sections, files, role) {
  const lines = [];
  for (const section of sections) {
    if (section.role && section.role !== role) continue;
    if (!files.some((file) => section.globs.some((glob) => matches(glob, file)))) continue;
    for (const line of section.lines) if (!lines.includes(line)) lines.push(line);
  }
  return lines;
}

/** A compile error without paths, line numbers and columns, so the same mistake in another file looks the same. */
export function errorKey(line) {
  return String(line)
    .replace(/file:\/\/\S*\//gu, '')
    .replace(/^(e:|error:?)\s*/iu, '')
    .replace(/[\w.-]+\.(\w+):\d+(:\d+)?:?\s*/u, '*.$1 ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 200);
}

/**
 * Records the compile errors of a failed attempt in `learned`
 * ({ [key]: { count, ext } }) and returns it. Only compiler diagnostics count:
 * failing assertions are task-specific, not a habit worth warning about.
 */
export function learnErrors(learned, errorLines) {
  const next = { ...learned };
  const seen = new Set();
  for (const line of errorLines) {
    if (!/^(e: |error[:\s])|\berror: /u.test(String(line).trim())) continue;
    const key = errorKey(line);
    const ext = /^\*\.(\w+) /u.exec(key)?.[1];
    if (!ext || seen.has(key)) continue;
    seen.add(key);
    next[key] = { count: (next[key]?.count ?? 0) + 1, ext };
  }
  return next;
}

/** Learned mistakes that came back at least twice, for files with the same extensions as `files`. */
export function learnedFor(learned, files) {
  const exts = new Set(files.map((file) => path.extname(file).slice(1)).filter(Boolean));
  return Object.entries(learned ?? {})
    .filter(([, item]) => item.count >= 2 && exts.has(item.ext))
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, MAX_LEARNED)
    .map(([key, item]) => `- Seen ${item.count} times in this build: \`${key.replace(/^\*\.\w+ /u, '')}\`. Avoid it.`);
}

/** The prompt section, or '' when there is nothing to say. */
export function renderGotchas(lines) {
  return lines.length ? `\n# Known pitfalls for these files\n${lines.join('\n')}\n` : '';
}
