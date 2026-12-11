const CONTEXT_LINES = 3;
const MAX_LCS_CELLS = 4_000_000;
const MAX_DIFF_LINES = 400;

function splitLines(text) {
  if (text === '') return [];
  const lines = text.split(/\r?\n/u);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Line operations for the differing middle section: [' ' | '-' | '+', line]. */
function diffMiddle(before, after) {
  const n = before.length;
  const m = after.length;
  if (n * m > MAX_LCS_CELLS) {
    return [...before.map((line) => ['-', line]), ...after.map((line) => ['+', line])];
  }
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] =
        before[i] === after[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const operations = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      operations.push([' ', before[i]]);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      operations.push(['-', before[i]]);
      i += 1;
    } else {
      operations.push(['+', after[j]]);
      j += 1;
    }
  }
  while (i < n) operations.push(['-', before[i++]]);
  while (j < m) operations.push(['+', after[j++]]);
  return operations;
}

/** Returns a unified diff string, or '' when the texts have identical lines. */
export function unifiedDiff(beforeText, afterText, label = 'file') {
  const before = splitLines(beforeText);
  const after = splitLines(afterText);
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  if (prefix === before.length && prefix === after.length) return '';

  const operations = [
    ...before.slice(0, prefix).map((line) => [' ', line]),
    ...diffMiddle(
      before.slice(prefix, before.length - suffix),
      after.slice(prefix, after.length - suffix),
    ),
    ...before.slice(before.length - suffix).map((line) => [' ', line]),
  ];

  // Group into hunks with surrounding context.
  const changed = operations.map((op) => op[0] !== ' ');
  const output = [`--- a/${label}`, `+++ b/${label}`];
  let index = 0;
  let oldLine = 1;
  let newLine = 1;
  const positions = operations.map((op) => {
    const position = { oldLine, newLine };
    if (op[0] !== '+') oldLine += 1;
    if (op[0] !== '-') newLine += 1;
    return position;
  });
  while (index < operations.length) {
    if (!changed[index]) {
      index += 1;
      continue;
    }
    const start = Math.max(0, index - CONTEXT_LINES);
    let end = index;
    let lastChange = index;
    while (end < operations.length && end - lastChange <= CONTEXT_LINES * 2) {
      if (changed[end]) lastChange = end;
      end += 1;
    }
    end = Math.min(operations.length, lastChange + CONTEXT_LINES + 1);
    const hunk = operations.slice(start, end);
    const oldCount = hunk.filter((op) => op[0] !== '+').length;
    const newCount = hunk.filter((op) => op[0] !== '-').length;
    output.push(
      `@@ -${oldCount ? positions[start].oldLine : positions[start].oldLine - 1},${oldCount} +${newCount ? positions[start].newLine : positions[start].newLine - 1},${newCount} @@`,
    );
    for (const [kind, line] of hunk) output.push(`${kind}${line}`);
    index = end;
  }
  if (output.length > MAX_DIFF_LINES) {
    const omitted = output.length - MAX_DIFF_LINES;
    return [...output.slice(0, MAX_DIFF_LINES), `...[${omitted} more diff lines]`].join('\n');
  }
  return output.join('\n');
}
