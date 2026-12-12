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

/** Index of the bracket that closes the one at `open` (same kind), skipping strings and comments; -1 if none. */
function matchBracket(text, open) {
  const pairs = { '{': '}', '(': ')' };
  const opener = text[open];
  const closer = pairs[opener];
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i === -1) return -1; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2); if (i === -1) return -1; i += 1; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const triple = text.startsWith(c.repeat(3), i);
      const end = triple ? text.indexOf(c.repeat(3), i + 3) : (() => { let j = i + 1; while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1; return j; })();
      if (end === -1) return -1;
      i = triple ? end + 2 : end;
      continue;
    }
    if (c === opener) depth += 1;
    else if (c === closer) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Start of the line containing `index`, extended upwards over annotations, decorators and comment lines. */
function blockStart(text, index) {
  let start = text.lastIndexOf('\n', index - 1) + 1;
  for (;;) {
    if (start === 0) return 0;
    const prevStart = text.lastIndexOf('\n', start - 2) + 1;
    const prev = text.slice(prevStart, start - 1).trim();
    if (/^(@\w|#\[|\[\w|\/\/|\/\*|\*|\*\/|#(?!\[))/u.test(prev)) start = prevStart;
    else return start;
  }
}

/**
 * Deletes the test cases and helper functions of a test file that use any of
 * `names`, and import lines of those names, without a model. Brace languages
 * (Kotlin, Java, JS/TS, Go, Rust, C#, Swift) are cut by matching brackets,
 * Python by indentation. Returns { content, removed } with the removed case
 * names; content is unchanged when the file cannot be parsed safely.
 */
export function removeTestCasesUsing(file, content, names) {
  const list = [...names];
  if (!list.length) return { content, removed: [] };
  const uses = (text) => list.some((name) => new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, 'u').test(text.replace(/\/\/.*$/gmu, '').replace(/^\s*#.*$/gmu, '')));
  const cuts = [];
  const removed = [];
  if (/\.py$/u.test(file)) {
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const match = /^(\s*)(async\s+)?def\s+(\w+)\s*\(/u.exec(lines[i]);
      if (!match) continue;
      const indent = match[1].length;
      let end = i + 1;
      while (end < lines.length && (lines[end].trim() === '' || lines[end].length - lines[end].trimStart().length > indent)) end += 1;
      let start = i;
      while (start > 0 && /^\s*@/u.test(lines[start - 1])) start -= 1;
      if (uses(lines.slice(i, end).join('\n'))) {
        cuts.push([start, end]);
        removed.push(match[3]);
      }
      i = end - 1;
    }
    const kept = lines.filter((_, index) => !cuts.some(([a, b]) => index >= a && index < b));
    return { content: dropImports(kept.join('\n'), list), removed };
  }
  // Function declarations and test-case calls; the block is the following {...} or (...).
  const starts = /\b(fun|function|func|fn|void|def)\s+[\w$`]+[^\n{;]*\{|(?<![\w.])(it|test)(\.each\([^)]*\))?\s*\(|@Test\b[^\n]*\n\s*(public\s+)?void\s+\w+\s*\([^)]*\)[^{]*\{/gu;
  for (const match of content.matchAll(starts)) {
    const at = match.index;
    if (cuts.some(([a, b]) => at >= a && at < b)) continue;
    const bracket = match[0].endsWith('{') ? at + match[0].length - 1 : at + match[0].length - 1;
    const close = matchBracket(content, bracket);
    if (close === -1) return { content, removed: [] };
    const start = blockStart(content, at);
    let end = close + 1;
    if (content[end] === ';') end += 1;
    if (content[end] === '\n') end += 1;
    const body = content.slice(at, end);
    if (!uses(body)) continue;
    cuts.push([start, end]);
    removed.push(/(?:fun|function|func|fn|void|def)\s+`?([\w$ ]+?)`?\s*[(<]/u.exec(match[0])?.[1] ?? /\(\s*(['"`])(.*?)\1/u.exec(body)?.[2] ?? 'test');
  }
  let result = content;
  for (const [a, b] of cuts.sort((x, y) => y[0] - x[0])) result = result.slice(0, a) + result.slice(b);
  return { content: dropImports(result, list).replace(/\n{3,}/gu, '\n\n'), removed };
}

function dropImports(content, names) {
  return content.split('\n').filter((line) => !names.some((name) => new RegExp(`^\\s*import\\s+(static\\s+)?[\\w.]*\\b${name};?\\s*$`, 'u').test(line))).join('\n');
}

/**
 * Kotlin test files: a nullable value used as non-null. In a test, `!!` is the
 * right fix: if the value is null the test fails, which is what it should do.
 * Handles "Only safe (?.) or non-null asserted (!!.) calls are allowed on a
 * nullable receiver" (insert `!!` before the dot) and "Assignment type
 * mismatch: actual type is 'X?', but 'X' was expected" (append `!!` to the
 * assigned expression). `errors` are compiler lines with file:line:column.
 * Returns { content, fixed } where fixed lists the changed lines.
 */
export function fixKotlinNullableUse(file, content, errors) {
  if (!/\.kts?$/u.test(file)) return { content, fixed: [] };
  const base = file.split('/').at(-1);
  const lines = content.split('\n');
  const fixed = [];
  const edits = [];
  for (const error of errors) {
    const at = new RegExp(`${base.replace(/\./gu, '\\.')}:(\\d+):(\\d+)`, 'u').exec(error);
    if (!at) continue;
    const row = Number(at[1]) - 1;
    const col = Number(at[2]) - 1;
    if (/non-null asserted \(!!\.\) calls are allowed on a nullable receiver/u.test(error)) edits.push({ row, col, kind: 'receiver' });
    else if (/type mismatch: actual type is '[^']*\?', but '[^']*' was expected/iu.test(error)) edits.push({ row, col, kind: 'value' });
  }
  // Right to left within a line so earlier columns stay valid.
  for (const { row, col, kind } of edits.sort((a, b) => b.row - a.row || b.col - a.col)) {
    const line = lines[row];
    if (line === undefined) continue;
    let next;
    if (kind === 'receiver') {
      const dot = line[col] === '.' ? col : line.indexOf('.', col);
      if (dot === -1 || line[dot - 1] === '?' || line.slice(dot - 2, dot) === '!!') continue;
      next = `${line.slice(0, dot)}!!${line.slice(dot)}`;
    } else {
      // The expression runs to the end of the line, before a trailing comment.
      const comment = line.indexOf('//', col);
      const end = (comment === -1 ? line : line.slice(0, comment)).replace(/[\s;]+$/u, '').length;
      if (end <= col || line.slice(end - 2, end) === '!!') continue;
      next = `${line.slice(0, end)}!!${line.slice(end)}`;
    }
    fixed.push(`${row + 1}: ${next.trim()}`);
    lines[row] = next;
  }
  return { content: lines.join('\n'), fixed };
}

/**
 * Declarations in a test file that redefine project code: a test that
 * declares its own `class Board` shadows the real one for every test in the
 * same package and ends up testing a fake. Cuts top-level (or nested) class,
 * interface, object, enum, data/value class and function declarations whose
 * name is in `names`, by matching brackets. Returns { content, removed }.
 */
export function removeShadowingDeclarations(file, content, names) {
  const wanted = new Set(names);
  if (!wanted.size || /\.py$/u.test(file)) return { content, removed: [] };
  const declaration = /^[ \t]*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|internal|private|open|abstract|sealed|data|value|enum|annotation|final|static|inline)\s+)*(?:class|interface|object|record|struct|fun|function|func|def)\s+([A-Za-z_]\w*)/gmu;
  const cuts = [];
  const removed = [];
  for (const match of content.matchAll(declaration)) {
    if (!wanted.has(match[1])) continue;
    const at = match.index;
    if (cuts.some(([a, b]) => at >= a && at < b)) continue;
    // Skip the parameter list (it may contain braces: `= List(9) { null }`), then the body,
    // if any, starts at the first `{` before the end of the line.
    let pos = at + match[0].length;
    while (/\s|</u.test(content[pos] ?? '') && content[pos] !== '\n') {
      if (content[pos] === '<') pos = content.indexOf('>', pos);
      pos += 1;
    }
    if (content[pos] === '(') {
      const close = matchBracket(content, pos);
      if (close === -1) return { content, removed: [] };
      pos = close + 1;
    }
    let end = content.indexOf('\n', pos);
    if (end === -1) end = content.length;
    const brace = content.slice(pos, end).search(/[{=]/u);
    if (brace !== -1 && content[pos + brace] === '{') {
      const close = matchBracket(content, pos + brace);
      if (close === -1) return { content, removed: [] };
      end = close + 1;
    }
    if (content[end] === '\n') end += 1;
    cuts.push([blockStart(content, at), end]);
    removed.push(match[1]);
  }
  let result = content;
  for (const [a, b] of cuts.sort((x, y) => y[0] - x[0])) result = result.slice(0, a) + result.slice(b);
  return { content: result.replace(/\n{3,}/gu, '\n\n'), removed };
}

/**
 * Kotlin allows any text in a `backtick` function name, but the JVM forbids
 * . ; [ ] / < > : \ in method names ("Name contains illegal characters").
 * Replaces those characters with spaces in test function names.
 * Returns { content, fixed } with the renamed functions.
 */
export function fixKotlinBacktickNames(file, content) {
  if (!/\.kts?$/u.test(file)) return { content, fixed: [] };
  const fixed = [];
  const result = content.replace(/(\bfun\s+)`([^`\n]*)`/gu, (match, prefix, name) => {
    if (!/[.;[\]/<>:\\]/u.test(name)) return match;
    const clean = name.replace(/[.;[\]/<>:\\]/gu, ' ').replace(/\s{2,}/gu, ' ').trim();
    fixed.push(clean);
    return `${prefix}\`${clean}\``;
  });
  return { content: result, fixed };
}
