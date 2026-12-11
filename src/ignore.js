import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * A small .gitignore implementation: comments, blank lines, negation (!),
 * directory-only patterns (trailing /), anchored patterns (leading or inner
 * /) and **. Reads .gitignore and .ollamaignore from the workspace root;
 * nested .gitignore files are not consulted.
 */

export const IGNORE_FILES = ['.gitignore', '.ollamaignore'];

function escapeRegExp(text) {
  return text.replace(/[.+^${}()|[\]\\]/gu, '\\$&');
}

function patternToSource(pattern) {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === '*') {
      if (pattern[index + 1] === '*') {
        const atStart = index === 0 || pattern[index - 1] === '/';
        const followedBySlash = pattern[index + 2] === '/';
        if (atStart && followedBySlash) {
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
    } else if (character === '[') {
      const close = pattern.indexOf(']', index + 1);
      if (close === -1) {
        source += '\\[';
      } else {
        source += `[${pattern.slice(index + 1, close).replace(/^!/u, '^').replace(/\\/gu, '\\\\')}]`;
        index = close;
      }
    } else if (character === '\\' && index + 1 < pattern.length) {
      source += escapeRegExp(pattern[index + 1]);
      index += 1;
    } else {
      source += escapeRegExp(character);
    }
  }
  return source;
}

export function parseIgnoreRules(text) {
  const rules = [];
  for (const rawLine of text.split(/\r?\n/u)) {
    let line = rawLine.replace(/(?<!\\)\s+$/u, '');
    if (!line || line.startsWith('#')) continue;
    let negate = false;
    if (line.startsWith('!')) {
      negate = true;
      line = line.slice(1);
    }
    let directoryOnly = false;
    if (line.endsWith('/')) {
      directoryOnly = true;
      line = line.slice(0, -1);
    }
    if (!line) continue;
    const anchored = line.startsWith('/') || line.slice(0, -1).includes('/');
    line = line.replace(/^\//u, '');
    const body = patternToSource(line);
    // A matched directory also ignores everything below it.
    const regex = new RegExp(`^${anchored ? '' : '(?:.*/)?'}${body}(?:/.*)?$`, 'u');
    const exact = new RegExp(`^${anchored ? '' : '(?:.*/)?'}${body}$`, 'u');
    rules.push({ negate, directoryOnly, regex, exact });
  }
  return rules;
}

/**
 * Returns a predicate (relativePath, isDirectory) => boolean. Paths use "/"
 * separators and are relative to the workspace root.
 */
export function createIgnoreMatcher(rules) {
  return (relativePath, isDirectory = false) => {
    let ignored = false;
    for (const rule of rules) {
      let matches;
      if (rule.directoryOnly) {
        // "build/" matches the directory itself and anything beneath it.
        matches = isDirectory ? rule.regex.test(relativePath) : rule.regex.test(relativePath) && !rule.exact.test(relativePath);
      } else {
        matches = rule.regex.test(relativePath);
      }
      if (matches) ignored = !rule.negate;
    }
    return ignored;
  };
}

export async function loadIgnoreMatcher(root, { files = IGNORE_FILES } = {}) {
  const rules = [];
  for (const name of files) {
    try {
      rules.push(...parseIgnoreRules(await fs.readFile(path.join(root, name), 'utf8')));
    } catch {
      // missing ignore file
    }
  }
  return createIgnoreMatcher(rules);
}
