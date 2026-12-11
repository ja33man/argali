import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Project templates: known-good starting points for stacks where small
 * models cannot reliably guess a working build setup (Android/Gradle).
 * Placeholders __APP_NAME__, __PACKAGE__ and __PACKAGE_PATH__ are replaced in
 * file contents and paths.
 */

export const TEMPLATES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../templates');
const BINARY = /\.(jar|png|jpg|webp|ico)$/u;

async function walk(directory, base = directory, files = []) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(absolute, base, files);
    else files.push(path.relative(base, absolute));
  }
  return files;
}

async function readRules(name) {
  try {
    return JSON.parse(await fs.readFile(path.join(TEMPLATES_DIR, name, 'template.json'), 'utf8'));
  } catch {
    return {};
  }
}

/** Picks a template from keywords in the task and brief (deterministic, not left to the model). */
export async function chooseTemplate(text) {
  for (const template of await listTemplates()) {
    const keywords = template.rules.keywords ?? [];
    if (keywords.some((keyword) => new RegExp(`\\b${keyword}\\b`, 'iu').test(text))) return template;
  }
  return undefined;
}

/**
 * Moves source files the model listed without the template's folders into
 * them: tests (names with Test/Spec) to the test root, the rest to the main
 * source root. Files already in a source root are unchanged.
 */
export function placeInTemplate(files, rules, values) {
  const roots = (rules.sourceRoots ?? []).map((root) => fillPlaceholders(root, values));
  const testRoot = fillPlaceholders(rules.testRoot ?? roots[1] ?? roots[0], values);
  const extensions = rules.sourceExtensions ?? [];
  return files.map((file) => {
    if (!extensions.some((extension) => file.endsWith(extension)) || roots.some((root) => file.startsWith(root))) return file;
    const base = file.split('/').at(-1);
    return `${/(Test|Tests|Spec)\.[a-z]+$/u.test(base) ? testRoot : roots[0]}${base}`;
  });
}

/** Source file paths outside the template's source roots (filled with this project's names). */
export function misplacedFiles(files, rules, values) {
  const roots = (rules.sourceRoots ?? []).map((root) => fillPlaceholders(root, values));
  const extensions = rules.sourceExtensions ?? [];
  return files.filter((file) => extensions.some((extension) => file.endsWith(extension)) && !roots.some((root) => file.startsWith(root)));
}

export async function listTemplates() {
  const result = [];
  let entries = [];
  try {
    entries = await fs.readdir(TEMPLATES_DIR, { withFileTypes: true });
  } catch {
    return result;
  }
  for (const entry of entries.filter((item) => item.isDirectory())) {
    let description = '';
    try {
      description = (await fs.readFile(path.join(TEMPLATES_DIR, entry.name, 'TEMPLATE.md'), 'utf8')).trim();
    } catch {
      // no description
    }
    result.push({ name: entry.name, description, rules: await readRules(entry.name) });
  }
  return result;
}

const PACKAGE_STOP_WORDS = new Set(['a', 'an', 'the', 'game', 'app', 'application', 'with', 'for', 'and', 'in', 'on', 'of', 'cli', 'android']);

/** Derives a short, valid Android/Java package name from an app title. */
export function packageNameFor(title, prefix = 'com.example') {
  const words = String(title).toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean);
  let name = '';
  for (const word of words) {
    if (PACKAGE_STOP_WORDS.has(word)) {
      if (name) break;
      continue;
    }
    if ((name + word).length > 24) break;
    name += word;
  }
  name = name.replace(/^\d+/u, '') || 'app';
  return `${prefix}.${name}`;
}

export function fillPlaceholders(text, values) {
  return text
    .replaceAll('__APP_NAME__', values.appName)
    .replaceAll('__PACKAGE_PATH__', values.packageName.replaceAll('.', '/'))
    .replaceAll('__PACKAGE__', values.packageName);
}

/** Copies a template into the workspace without overwriting existing files. Returns written paths. */
export async function applyTemplate(name, workspace, { appName, packageName }) {
  const source = path.join(TEMPLATES_DIR, name);
  const values = { appName, packageName };
  const written = [];
  for (const relative of await walk(source)) {
    if (relative === 'TEMPLATE.md' || relative === 'template.json' || relative === 'GOTCHAS.md') continue;
    const target = path.join(workspace, fillPlaceholders(relative, values));
    try {
      await fs.stat(target);
      continue; // never overwrite the user's files
    } catch {
      // does not exist yet
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    if (BINARY.test(relative)) {
      await fs.copyFile(path.join(source, relative), target);
    } else {
      await fs.writeFile(target, fillPlaceholders(await fs.readFile(path.join(source, relative), 'utf8'), values));
    }
    const mode = (await fs.stat(path.join(source, relative))).mode;
    if (mode & 0o111) await fs.chmod(target, 0o755);
    written.push(path.relative(workspace, target).split(path.sep).join('/'));
  }
  return written;
}

/** A template's GOTCHAS.md (conditional pitfalls for coder and test author), or '' when it has none. */
export async function templateGotchas(name) {
  if (!name || !/^[\w-]+$/u.test(name)) return '';
  try {
    return await fs.readFile(path.join(TEMPLATES_DIR, name, 'GOTCHAS.md'), 'utf8');
  } catch {
    return '';
  }
}
