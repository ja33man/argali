import { createInterface } from 'node:readline/promises';
import { stdin } from 'node:process';
import { runSetup } from './setup.js';

/** Terminal front end for `argali --setup` and `/setup`. */
export async function runSetupCli({ flags = {}, options, makeClient, ui, out, interactive, rl: existing }) {
  const rl = existing ?? (interactive ? createInterface({ input: stdin, output: out, terminal: true }) : undefined);
  let spinner;
  const stop = () => {
    spinner?.stop();
    spinner = undefined;
  };
  const io = {
    print(text) {
      stop();
      out.write(`${text}\n`);
    },
    status(text) {
      stop();
      spinner = ui.spinner(text);
    },
    async ask(question, defaultAnswer) {
      stop();
      const answer = (await rl.question(`${ui.cyan('?')} ${question}${defaultAnswer ? ` [${defaultAnswer}]` : ''}: `)).trim();
      return answer || defaultAnswer || '';
    },
    async confirm(question, defaultYes = true) {
      stop();
      if (!rl) return defaultYes;
      const answer = (await rl.question(`${ui.cyan('?')} ${question} [${defaultYes ? 'Y/n' : 'y/N'}] `)).trim().toLowerCase();
      if (!answer) return defaultYes;
      return ['y', 'yes', 'д', 'да'].includes(answer);
    },
    table(rows) {
      stop();
      if (!rows.length) return;
      const columns = Object.keys(rows[0]);
      const widths = columns.map((column) => Math.min(column === 'notes' ? 60 : 30, Math.max(column.length, ...rows.map((row) => String(row[column] ?? '').length))));
      const line = (cells) => cells.map((cell, index) => String(cell ?? '').slice(0, widths[index]).padEnd(widths[index])).join('  ');
      out.write(`\n${ui.bold(line(columns))}\n`);
      for (const row of rows) out.write(`${line(columns.map((column) => row[column]))}\n`);
    },
  };
  const hardware = flags.vram !== undefined || flags.ram !== undefined
    ? { source: 'flags', gpus: (flags.vram ?? 0) > 0 ? [{ name: 'GPU', vramGB: flags.vram }] : [], ramGB: flags.ram ?? 16, unifiedMemory: false }
    : undefined;
  try {
    out.write(`${ui.bold('argali setup')}\n`);
    return await runSetup({
      io,
      makeClient: (model, extra) => makeClient(model, extra),
      baseUrl: options.baseUrl,
      interactive: Boolean(rl),
      hardware,
      pull: flags.pull !== false && Boolean(rl),
    });
  } finally {
    stop();
    if (!existing) rl?.close();
  }
}
