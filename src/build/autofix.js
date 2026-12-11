/**
 * Deterministic fixes for mistakes small models keep making and keep failing
 * to repair, the way an IDE's "optimize imports" would. Each fix is safe: it
 * only adds what is plainly missing and never changes code.
 */

/** Test-framework names and the import that provides each, per language. */
const TEST_IMPORTS = {
  kotlin: [
    { names: /^(assertFailsWith|assertIs|assertContains|assertContentEquals)$/u, line: (name) => `import kotlin.test.${name}` },
    { names: /^(assert\w*|fail)$/u, line: (name) => `import org.junit.Assert.${name}` },
    { names: /^(Test|Before|After|BeforeClass|AfterClass|Ignore)$/u, line: (name) => `import org.junit.${name}`, annotation: true },
  ],
  java: [
    { names: /^(assert\w*|fail)$/u, line: (name) => `import static org.junit.Assert.${name};` },
    { names: /^(Test|Before|After|BeforeClass|AfterClass|Ignore)$/u, line: (name) => `import org.junit.${name};`, annotation: true },
  ],
};

/** Names a wildcard import such as `import org.junit.Assert.*` already covers. */
function coveredByWildcard(content, importLine) {
  const owner = importLine.replace(/^import (static )?/u, '').replace(/;$/u, '').replace(/\.\w+$/u, '');
  return new RegExp(`^import (static )?${owner.replace(/\./gu, '\\.')}\\.\\*;?\\s*$`, 'mu').test(content);
}

function languageOf(file) {
  if (/\.kts?$/u.test(file)) return 'kotlin';
  if (/\.java$/u.test(file)) return 'java';
  if (/\.py$/u.test(file)) return 'python';
  return undefined;
}

/**
 * Adds the imports a test file uses but does not declare. Returns the new
 * content and the lines added (empty when nothing was missing).
 */
export function addMissingTestImports(file, content) {
  const language = languageOf(file);
  if (language === 'python') {
    if (/\bpytest\.\w+/u.test(content) && !/^\s*(import pytest|from pytest import)/mu.test(content)) {
      return { content: `import pytest\n${content}`, added: ['import pytest'] };
    }
    return { content, added: [] };
  }
  const rules = TEST_IMPORTS[language];
  if (!rules) return { content, added: [] };
  // Names defined in the file itself (a local helper named assertWinner) need no import.
  const defined = new Set([...content.matchAll(/\bfun\s+(\w+)|\b(?:void|boolean|int)\s+(\w+)\s*\(/gu)].map((match) => match[1] ?? match[2]));
  const used = new Set();
  for (const match of content.matchAll(/(?<![.\w])(\w+)\s*(?:<[^>()]*>)?\s*[({]/gu)) used.add(match[1]);
  for (const match of content.matchAll(/@(\w+)\b/gu)) used.add(`@${match[1]}`);
  const added = [];
  for (const rawName of used) {
    const annotation = rawName.startsWith('@');
    const name = annotation ? rawName.slice(1) : rawName;
    if (defined.has(name)) continue;
    const rule = rules.find((item) => item.names.test(name) && Boolean(item.annotation) === annotation);
    if (!rule) continue;
    const line = rule.line(name);
    const already = new RegExp(`^import (static )?[\\w.]+\\.${name};?\\s*$`, 'mu').test(content) || coveredByWildcard(content, line);
    if (!already && !added.includes(line)) added.push(line);
  }
  if (!added.length) return { content, added };
  added.sort();
  const lines = content.split('\n');
  let at = -1;
  lines.forEach((line, index) => {
    if (/^import\s/u.test(line)) at = index;
  });
  if (at === -1) at = lines.findIndex((line) => /^package\s/u.test(line));
  if (at === -1) return { content: `${added.join('\n')}\n${content}`, added };
  const header = at === lines.findIndex((line) => /^package\s/u.test(line)) ? ['', ...added] : added;
  lines.splice(at + 1, 0, ...header);
  return { content: lines.join('\n'), added };
}

/** A compiler message saying an import names something that does not exist. */
const UNRESOLVED = /unresolved reference|cannot find symbol|does not exist|cannot find module|could not import|is not in std|no required module|not found/iu;
/** `path:line` (optionally `:column`) in a compiler message, also inside file:// URLs. */
const LOCATION = /([\w.@/\\-]+\.(?:kts?|java|ts|tsx|js|mjs|go|scala|swift|cs)):(\d+)(?::\d+)?/gu;

/**
 * Locations of unresolved-import errors in compiler output, as
 * [{ file, line }] with `file` as written by the compiler (often absolute).
 */
export function unresolvedImportLocations(output) {
  const found = [];
  for (const raw of String(output).split('\n')) {
    if (!UNRESOLVED.test(raw)) continue;
    for (const match of raw.matchAll(LOCATION)) found.push({ file: match[1], line: Number(match[2]) });
  }
  return found;
}

/**
 * Deletes import lines the compiler could not resolve, when nothing else in
 * the file uses the imported name: such a line can only break the build. An
 * import whose name is used stays, because deleting it would hide the real
 * mistake. Language-neutral: it works on any `import` line a compiler points
 * at. Returns { content, removed }.
 */
export function removeUnresolvedImports(content, lineNumbers) {
  const lines = content.split('\n');
  const removed = [];
  for (const number of [...new Set(lineNumbers)].sort((a, b) => b - a)) {
    const line = lines[number - 1];
    if (line === undefined || !/^\s*import\s/u.test(line)) continue;
    const name = importedName(line);
    if (!name) continue;
    const rest = lines.filter((_, index) => index !== number - 1).join('\n');
    if (new RegExp(`(?<![\\w$])${name.replace(/\$/gu, '\\$')}(?![\\w$])`, 'u').test(rest)) continue;
    removed.push(line.trim());
    lines.splice(number - 1, 1);
  }
  return { content: lines.join('\n'), removed: removed.reverse() };
}

/** The name an import line brings in, or undefined for wildcard and multi-name imports. */
function importedName(line) {
  const alias = line.match(/\bas\s+([\w$]+)\s*;?\s*$/u);
  if (alias) return alias[1];
  // Kotlin, Java, Scala, Swift: import a.b.Name
  const dotted = line.match(/^\s*import\s+(?:static\s+)?[\w.$]*?([\w$]+)\s*;?\s*$/u);
  if (dotted && dotted[1] !== '*') return dotted[1];
  // TypeScript / JavaScript default import: import Name from 'x'
  const fromDefault = line.match(/^\s*import\s+([\w$]+)\s+from\s/u);
  if (fromDefault) return fromDefault[1];
  return undefined;
}

/**
 * Package-qualified declarations in Kotlin/Java sources: { Name: ['pkg', ...] }.
 * `sources` is [{ content }].
 */
export function projectDeclarations(sources) {
  const declarations = {};
  for (const { content } of sources) {
    const pkg = content.match(/^\s*package\s+([\w.]+)/mu)?.[1];
    if (!pkg) continue;
    for (const match of content.matchAll(/^(?:\s*(?:public|internal|private|data|sealed|enum|abstract|open|final|static|value|annotation)\s+)*(?:class|interface|object|enum|typealias|record)\s+(\w+)/gmu)) {
      (declarations[match[1]] ??= []).includes(pkg) || declarations[match[1]].push(pkg);
    }
  }
  return declarations;
}

/**
 * Rewrites an unresolved import of a name the project declares in exactly one
 * package (`import Player` -> `import com.example.Player`), or deletes it when
 * that package is the file's own. Returns { content, fixed }.
 */
export function qualifyProjectImports(content, lineNumbers, declarations) {
  const lines = content.split('\n');
  const own = content.match(/^\s*package\s+([\w.]+)/mu)?.[1];
  const fixed = [];
  for (const number of [...new Set(lineNumbers)].sort((a, b) => b - a)) {
    const line = lines[number - 1];
    if (line === undefined || /\bas\s/u.test(line)) continue;
    const match = line.match(/^(\s*import\s+)([\w.]+?)(;?)\s*$/u);
    if (!match) continue;
    const name = match[2].split('.').at(-1);
    const packages = declarations[name] ?? [];
    if (packages.length !== 1) continue;
    const target = `${packages[0]}.${name}`;
    if (target === match[2]) continue;
    if (packages[0] === own) {
      fixed.push(`${line.trim()} (removed: same package)`);
      lines.splice(number - 1, 1);
    } else {
      fixed.push(`${line.trim()} -> import ${target}`);
      lines[number - 1] = `${match[1]}${target}${match[3]}`;
    }
  }
  return { content: lines.join('\n'), fixed: fixed.reverse() };
}
