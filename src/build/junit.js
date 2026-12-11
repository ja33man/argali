import { promises as fs } from 'node:fs';
import path from 'node:path';
import { decodeEntities } from '../web-tools.js';

/**
 * Gradle and Maven print only "SomeTest > testX FAILED"; the assertion
 * message is in JUnit XML reports. A model cannot fix a test it cannot see,
 * so build mode reads these reports after a failed run.
 */

const REPORT_DIRS = [path.join('build', 'test-results'), path.join('target', 'surefire-reports')];

async function findXml(directory, found = [], depth = 0) {
  if (depth > 6) return found;
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git', '.gradle', 'intermediates', 'outputs', 'generated', 'tmp'].includes(entry.name)) continue;
      await findXml(absolute, found, depth + 1);
    } else if (entry.name.endsWith('.xml') && REPORT_DIRS.some((part) => absolute.includes(`${path.sep}${part}${path.sep}`))) {
      found.push(absolute);
    }
  }
  return found;
}

/** Parses JUnit XML text into failures: { test, message, location }. */
export function parseJUnitXml(xml) {
  const failures = [];
  // Passing tests are usually self-closing (<testcase .../>); never let one
  // swallow the next test's body.
  const testcase = /<testcase\b((?:[^>/]|\/(?!>))*)(?:\/>|>([\s\S]*?)<\/testcase>)/gu;
  for (const match of xml.matchAll(testcase)) {
    const attributes = match[1];
    const body = match[2] ?? '';
    const failure = /<(failure|error)\b([^>]*)>([\s\S]*?)<\/\1>/u.exec(body) ?? /<(failure|error)\b([^>]*)\/>/u.exec(body);
    if (!failure) continue;
    const name = /\bname="([^"]*)"/u.exec(attributes)?.[1] ?? '?';
    const className = /\bclassname="([^"]*)"/u.exec(attributes)?.[1] ?? '';
    const message = decodeEntities(/\bmessage="([^"]*)"/u.exec(failure[2])?.[1] ?? '').trim();
    const stack = decodeEntities(failure[3] ?? '');
    const simpleClass = className.split('.').at(-1);
    // The first stack frame in the test class or project code, not JUnit's.
    const frame = stack.split('\n').map((line) => line.trim()).find((line) => line.startsWith('at ') && !/\bat (org\.junit|junit\.|java\.|jdk\.|kotlin\.|sun\.|org\.gradle)/u.test(line));
    failures.push({ test: `${simpleClass}.${name}`, message: message || stack.split('\n')[0].trim(), location: frame?.replace(/^at /u, '') });
  }
  return failures;
}

/** Failures from report files changed after `since` (ms), at most `max`. */
export async function readJUnitFailures(workspace, { since = 0, max = 10 } = {}) {
  const failures = [];
  for (const file of await findXml(workspace)) {
    try {
      const stat = await fs.stat(file);
      if (stat.mtimeMs < since) continue;
      failures.push(...parseJUnitXml(await fs.readFile(file, 'utf8')));
    } catch {
      // unreadable report
    }
    if (failures.length >= max) break;
  }
  return failures.slice(0, max);
}

export function formatFailures(failures) {
  return failures.map((item) => `- ${item.test}: ${item.message}${item.location ? ` (${item.location})` : ''}`).join('\n');
}
