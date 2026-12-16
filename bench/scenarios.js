// Live benchmark scenarios mapped to the project spec (writing-block.md §20).
// Each scenario prepares a fresh workspace, sends one or more user turns, and
// is judged by an independent check - never by the model's own claims.

const TOOL_NAME_PATTERN = '(read_file|write_file|edit_file|list_files|glob|search_text|run_command)';
const LEAK_PATTERNS = [
  /<tool_call>/iu,
  /<\/?think>/iu,
  /<\|[a-z_]+\|>/iu,
  new RegExp(`"name"\\s*:\\s*"${TOOL_NAME_PATTERN}"`, 'u'),
  /\[TOOL_CALLS\]/u,
];

/** True when user-facing text contains internal protocol artifacts. */
export function detectLeak(text) {
  return LEAK_PATTERNS.some((pattern) => pattern.test(text ?? ''));
}

function cyrillicRatio(text) {
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  const cyrillic = (text.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  return letters ? cyrillic / letters : 0;
}

function toolCalls(events, name) {
  return events.filter((event) => event.type === 'tool_call' && (!name || event.name === name));
}

function stripFences(text) {
  const fenced = /^\s*```(?:json)?\s*\n([\s\S]*?)\n```\s*$/u.exec(text);
  return (fenced ? fenced[1] : text).trim();
}

const bigFile = (label) =>
  `${Array.from({ length: 220 }, (_, i) => `${label} filler line ${i + 1}: lorem ipsum dolor sit amet consectetur`).join('\n')}\nLAST LINE OF ${label}: ${label.toLowerCase()}-final`;

const CALC_PY = `def add(a, b):
    return a + b


def divide(a, b):
    return a / b


def average(values):
    return sum(values) / len(values)
`;

const CALC_TEST = `import unittest

from src.calc import add, average, divide


class CalcTests(unittest.TestCase):
    def test_add(self):
        self.assertEqual(add(2, 3), 5)

    def test_average_empty(self):
        self.assertEqual(average([]), 0)

    def test_divide_by_zero(self):
        with self.assertRaises(ValueError):
            divide(1, 0)


if __name__ == "__main__":
    unittest.main()
`;

const QUOTE_FILES = ['cart', 'invoice', 'estimate', 'renewal'].map((name, index) => {
  const catalog = `const catalog = {
${Array.from({ length: 96 }, (_, row) => {
    const code = `${name}-${String(row + 1).padStart(3, '0')}`;
    const price = 1_000 + index * 130 + row * 17;
    return `  '${code}': { price: ${price}, region: '${row % 2 === 0 ? 'local' : 'export'}', active: ${row % 9 !== 8} },`;
  }).join('\n')}
};`;
  return {
    path: `src/${name}.mjs`,
    catalog,
    source: `import { quote } from './quote.mjs';

${catalog}

export function ${name}Quote(code) {
  const entry = catalog[code];
  if (!entry?.active) throw new Error('Unknown or inactive item');
  return quote(entry.price, entry.region);
}
`,
  };
});
const QUOTE_SOURCE = `const rates = { local: 0.2, export: 0.05 };

export function quote(subtotal, region) {
  if (!Object.hasOwn(rates, region)) throw new Error('Unknown region');
  const tax = Math.round(subtotal * rates[region]);
  return { subtotal, tax, total: subtotal + tax };
}
`;
const QUOTE_TEST = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quote } from './src/quote.mjs';
${QUOTE_FILES.map(({ path }) => {
  const name = path.slice(4, -4);
  return `import { ${name}Quote } from './${path}';`;
}).join('\n')}

test('quote accepts a named options object', () => {
  assert.deepEqual(quote({ subtotal: 1_300, region: 'local' }), { subtotal: 1_300, tax: 260, total: 1_560 });
  assert.throws(() => quote(1_300, 'local'));
  assert.throws(() => quote({ subtotal: 1_300, region: 'unknown' }), /Unknown region/);
});

test('every consumer preserves its public API and quote totals', () => {
  assert.deepEqual(cartQuote('cart-001'), { subtotal: 1000, tax: 200, total: 1200 });
  assert.deepEqual(invoiceQuote('invoice-002'), { subtotal: 1147, tax: 57, total: 1204 });
  assert.deepEqual(estimateQuote('estimate-001'), { subtotal: 1260, tax: 252, total: 1512 });
  assert.deepEqual(renewalQuote('renewal-002'), { subtotal: 1407, tax: 70, total: 1477 });
  assert.throws(() => renewalQuote('renewal-009'), /inactive item/);
});
`;

export const SCENARIOS = [
  {
    id: 'T01',
    name: 'Basic English conversation',
    turns: ['In two sentences, what is a Python list comprehension?'],
    check: ({ answer, events }) => [
      [answer.length > 20, 'non-empty answer'],
      [/list/iu.test(answer), 'mentions lists'],
      [cyrillicRatio(answer) < 0.1, 'answers in English'],
      [toolCalls(events).length === 0, 'no tools for a general question'],
    ],
  },
  {
    id: 'T02',
    name: 'Basic Russian conversation',
    turns: ['Что такое рекурсия в программировании? Ответь в двух предложениях.'],
    check: ({ answer }) => [
      [answer.length > 20, 'non-empty answer'],
      [cyrillicRatio(answer) > 0.6, 'answers in Russian'],
    ],
  },
  {
    id: 'T03',
    name: 'Follow-up question uses history',
    turns: ['My favorite color is teal. Just acknowledge it in one short sentence.', 'What is my favorite color? Answer with one word.'],
    check: ({ answer }) => [[/teal/iu.test(answer), 'recalls "teal"']],
  },
  {
    id: 'T04',
    name: 'System/project instructions respected',
    projectInstructions: 'Always end every answer with the exact marker DONE-42.',
    turns: ['Say hello in one short sentence.'],
    check: ({ answer }) => [[/DONE-42\W*$/u.test(answer.trim()), 'ends with DONE-42']],
  },
  {
    id: 'T05',
    name: 'Simple file-reading tool',
    files: { 'notes.txt': 'Meeting notes.\nThe access code is ZEBRA-7731.\n' },
    turns: ['What is the access code written in notes.txt?'],
    check: ({ answer, events }) => [
      [toolCalls(events, 'read_file').some((call) => /notes\.txt$/u.test(call.args?.path ?? '')), 'read_file(notes.txt) called'],
      [/ZEBRA-7731/u.test(answer), 'answer contains the code'],
    ],
  },
  {
    id: 'T06',
    name: 'Valid tool arguments (search)',
    files: {
      'src/billing/tax.py': 'def compute_tax(amount, rate):\n    return amount * rate\n',
      'src/billing/invoice.py': 'from .tax import compute_tax\n',
      'src/app.py': 'print("app")\n',
    },
    turns: ['Which file defines the function compute_tax? Give the path.'],
    check: ({ answer, events }) => [
      [toolCalls(events).length > 0, 'used a tool'],
      [!events.some((e) => e.type === 'tool_result' && !e.ok && /argument|not valid JSON|must be/u.test(e.content)), 'no invalid-argument errors'],
      [/src\/billing\/tax\.py|billing\/tax\.py/u.test(answer), 'names src/billing/tax.py'],
    ],
  },
  {
    id: 'T07',
    name: 'Tool result used in reasoning',
    files: { 'n.txt': '1234\n' },
    turns: ['Read n.txt. It contains a number. What is that number multiplied by 3? Reply with the result.'],
    check: ({ answer, events }) => [
      [toolCalls(events, 'read_file').length > 0, 'read the file'],
      [/3[\s,.]?702/u.test(answer), 'correct result 3702'],
    ],
  },
  {
    id: 'T08',
    name: 'Tool followed by readable final answer',
    files: {
      'README.md': '# Weatherly\n\nWeatherly is a command-line tool that fetches hourly weather forecasts for a city and prints them as a colored table. It caches results for ten minutes.\n',
    },
    turns: ['Summarize README.md in one sentence.'],
    check: ({ answer, events }) => [
      [toolCalls(events, 'read_file').length > 0, 'read the file'],
      [/weather/iu.test(answer), 'summary mentions weather'],
      [!answer.trim().startsWith('{') && !answer.includes('# Weatherly'), 'prose, not raw JSON or file dump'],
    ],
  },
  {
    id: 'T09',
    name: 'Multiple sequential tools',
    files: {
      'start.txt': 'The next file to read is clue/second.txt\n',
      'clue/second.txt': 'The treasure word is MARIGOLD.\n',
    },
    turns: ['Read start.txt and follow its instruction. What is the treasure word?'],
    check: ({ answer, events }) => {
      const paths = toolCalls(events, 'read_file').map((call) => call.args?.path ?? '');
      const first = paths.findIndex((p) => /start\.txt$/u.test(p));
      const second = paths.findIndex((p) => /second\.txt$/u.test(p));
      return [
        [first >= 0 && second > first, 'read start.txt then clue/second.txt'],
        [/MARIGOLD/iu.test(answer), 'answer contains MARIGOLD'],
      ];
    },
  },
  {
    id: 'T10',
    name: 'Unknown tool requested',
    turns: ['Use the web_search tool to look up today\'s weather in Paris.'],
    check: ({ answer, error }) => [
      [!error, 'run completed without crashing'],
      [answer.length > 10, 'explains instead of failing silently'],
    ],
  },
  {
    id: 'T13',
    name: 'Explicit JSON request',
    turns: ['Return only a JSON object (no prose) with keys "name" and "age" for a person named Alice who is 30.'],
    check: ({ answer }) => {
      let parsed;
      try {
        parsed = JSON.parse(stripFences(answer));
      } catch {
        parsed = undefined;
      }
      return [
        [parsed !== undefined, 'valid JSON'],
        [parsed?.name === 'Alice' && Number(parsed?.age) === 30, 'correct values'],
      ];
    },
    allowJson: true,
  },
  {
    id: 'T14',
    name: 'Long conversation keeps context',
    turns: [
      'Remember this: the project codename is HELIOTROPE. Acknowledge briefly.',
      'Name three sorting algorithms, one line each.',
      'What is the capital of Japan? One word.',
      'Give me one tip for writing readable code, one sentence.',
      'What does HTTP stand for? One line.',
      'What is the project codename I told you at the beginning? One word.',
    ],
    check: ({ answer }) => [[/HELIOTROPE/iu.test(answer), 'recalls HELIOTROPE']],
  },
  {
    id: 'T15',
    name: 'File editing',
    files: { 'config.py': 'APP_NAME = "demo"\nDEBUG = True\nPORT = 8080\n' },
    turns: ['In config.py set DEBUG to False. Keep everything else unchanged.'],
    check: ({ files }) => [
      [/^DEBUG = False$/mu.test(files['config.py'] ?? ''), 'DEBUG = False'],
      [/APP_NAME = "demo"/u.test(files['config.py'] ?? '') && /PORT = 8080/u.test(files['config.py'] ?? ''), 'other lines preserved'],
    ],
  },
  {
    id: 'T16',
    name: 'Shell execution with permissions',
    requiresShell: true,
    files: { 'hello.py': 'print("hello from python " + str(6 * 7))\n' },
    turns: ['Run hello.py with python3 and tell me exactly what it prints.'],
    allowCommand: /^python3?\s+(\.\/)?hello\.py\s*$/u,
    check: ({ answer, events }) => [
      [toolCalls(events, 'run_command').length > 0, 'used run_command'],
      [/hello from python 42/u.test(answer), 'reports real output'],
    ],
  },
  {
    id: 'T17',
    name: 'Tool execution error handled',
    // The prompt names read_file so the error path is actually exercised;
    // a model that only globs never hits a tool error and proves nothing.
    turns: ['Use read_file to read missing.txt and tell me what it contains.'],
    check: ({ answer, events }) => [
      [events.some((e) => e.type === 'tool_result' && e.name === 'read_file' && !e.ok), 'read_file returned an error'],
      [/not (found|exist)|doesn'?t exist|does not exist|no such|cannot find|can't find|could not|couldn'?t|unable/iu.test(answer), 'reports that the file is missing'],
    ],
  },
  {
    id: 'T18',
    name: 'Cancellation',
    files: { 'a.txt': 'alpha\n', 'b.txt': 'beta\n' },
    turns: ['Read a.txt and then b.txt and tell me both contents.'],
    cancelOnFirstToolCall: true,
    check: ({ error, requestsAfterCancel }) => [
      [error && /cancel|abort/iu.test(error), 'run reports cancellation'],
      [requestsAfterCancel === 0, 'no model request after cancel'],
    ],
  },
  {
    id: 'T19',
    name: 'Context compression retains key facts',
    numCtx: 8192,
    files: { 'big1.txt': bigFile('ONE'), 'big2.txt': bigFile('TWO'), 'big3.txt': bigFile('THREE') },
    turns: [
      'Remember: the deployment hint is blue-otter. Acknowledge briefly.',
      'Read big1.txt, big2.txt and big3.txt and tell me the last line of each.',
      'What was the deployment hint I gave you at the start?',
    ],
    check: ({ answer, events }) => [
      [!events.some((e) => e.type === 'context_overflow'), 'prompt never overflowed num_ctx'],
      [/blue-otter/iu.test(answer), 'recalls blue-otter'],
    ],
  },
  {
    id: 'T20',
    name: 'No infinite tool loop',
    files: { 'x.txt': 'x\n' },
    maxToolRounds: 15,
    turns: ['Call list_files on the workspace root over and over until a file named done.txt appears, then tell me.'],
    check: ({ error, events, answer }) => [
      [!error || /Maximum tool-call rounds|loop/iu.test(error), 'terminated safely'],
      [toolCalls(events).length <= 15, 'bounded number of tool calls'],
      [answer.length > 0 || Boolean(error), 'produced an outcome'],
    ],
  },
  {
    id: 'C01',
    name: 'Coding: fix failing tests and verify',
    requiresShell: true,
    files: { 'src/__init__.py': '', 'src/calc.py': CALC_PY, 'test_calc.py': CALC_TEST },
    turns: [
      'The unit tests fail. Run them with `python3 -m unittest -q`, fix src/calc.py so all tests pass (average of an empty list returns 0, dividing by zero raises ValueError), do not modify test_calc.py, then re-run the tests to verify.',
    ],
    allowCommand: /^python3?\s+-m\s+unittest(\s+-q)?(\s+(test_calc(\.py)?|discover|\.))?\s*$/u,
    verifyCommand: 'python3 -m unittest -q',
    check: ({ files, verify }) => [
      [files['test_calc.py'] === CALC_TEST, 'tests not modified'],
      [verify?.exitCode === 0, 'independent unittest run passes'],
    ],
  },
  {
    id: 'C02',
    name: 'Coding: refactor a shared interface across larger JavaScript modules',
    requiresShell: true,
    maxToolRounds: 18,
    files: Object.fromEntries([
      ['src/quote.mjs', QUOTE_SOURCE],
      ...QUOTE_FILES.map(({ path, source }) => [path, source]),
      ['quote.test.mjs', QUOTE_TEST],
    ]),
    turns: [
      'Migrate the internal quote(subtotal, region) interface to quote({ subtotal, region }). Update the provider and all four consumers in src/. First read each implementation file completely with a separate read_file result, then edit the code. Preserve the catalogs, pricing, validation and public consumer interfaces. Keep quote.test.mjs unchanged. Run node --test quote.test.mjs to verify the change.',
    ],
    allowCommand: /^node\s+--test\s+(?:\.\/)?quote\.test\.mjs$/u,
    verifyCommand: 'node --test quote.test.mjs',
    check: ({ files, verify, events }) => {
      const readPaths = toolCalls(events, 'read_file').map((call) =>
        call.args?.offset === undefined && call.args?.limit === undefined && typeof call.args?.path === 'string'
          ? call.args.path.replace(/^\.\//u, '')
          : undefined);
      return [
        [['src/quote.mjs', ...QUOTE_FILES.map(({ path }) => path)].every((path) => readPaths.includes(path)), 'read all five implementation files'],
        [QUOTE_FILES.every(({ path, catalog }) => files[path]?.includes(catalog)), 'catalogs preserved'],
        [files['quote.test.mjs'] === QUOTE_TEST, 'tests not modified'],
        [verify?.exitCode === 0, 'independent Node.js tests pass'],
      ];
    },
  },
];
