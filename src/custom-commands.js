import { promises as fs } from 'node:fs';
import path from 'node:path';
import { PROJECT_DIR_NAME } from './config.js';
import { defaultDataDir } from './sessions.js';

/**
 * Custom slash commands, compatible with the Gemini CLI TOML format:
 *   ~/.argali/commands/test.toml          -> /test
 *   <workspace>/.argali/commands/git/commit.toml -> /git:commit
 * Fields: prompt (required), description. In the prompt, {{args}} is the
 * text after the command, !{command} is replaced by that shell command's
 * output (after approval) and @{path} by a file's content.
 */

/** Parses the small TOML subset command files use: string keys and comments. */
export function parseSimpleToml(text) {
  const result = {};
  let index = 0;
  const length = text.length;
  const skipSpaceAndComments = () => {
    while (index < length) {
      if (/\s/u.test(text[index])) index += 1;
      else if (text[index] === '#') {
        while (index < length && text[index] !== '\n') index += 1;
      } else break;
    }
  };
  const readString = () => {
    for (const quote of ['"""', "'''"]) {
      if (text.startsWith(quote, index)) {
        index += 3;
        if (text[index] === '\r') index += 1;
        if (text[index] === '\n') index += 1;
        const end = text.indexOf(quote, index);
        if (end === -1) throw new Error('Unterminated multi-line string');
        let value = text.slice(index, end);
        index = end + 3;
        // Allow extra quotes at the end, as TOML does ("""a"""" -> a").
        while (text[index] === quote[0] && text[index + 1] !== quote[0]) {
          value += text[index];
          index += 1;
        }
        return quote === '"""' ? unescapeBasic(value.replace(/\\\r?\n\s*/gu, '')) : value;
      }
    }
    const quote = text[index];
    if (quote !== '"' && quote !== "'") throw new Error(`Expected a string at offset ${index}`);
    index += 1;
    let value = '';
    while (index < length && text[index] !== quote) {
      if (text[index] === '\n') throw new Error('Unterminated string');
      if (quote === '"' && text[index] === '\\') {
        value += text.slice(index, index + 2);
        index += 2;
      } else {
        value += text[index];
        index += 1;
      }
    }
    if (text[index] !== quote) throw new Error('Unterminated string');
    index += 1;
    return quote === '"' ? unescapeBasic(value) : value;
  };
  while (true) {
    skipSpaceAndComments();
    if (index >= length) break;
    const keyMatch = /^([A-Za-z0-9_-]+)\s*=\s*/u.exec(text.slice(index));
    if (!keyMatch) {
      throw new Error(`Unsupported TOML near: ${text.slice(index, index + 40).split('\n')[0]}`);
    }
    index += keyMatch[0].length;
    result[keyMatch[1]] = readString();
  }
  return result;
}

function unescapeBasic(value) {
  return value.replace(/\\(u[\da-fA-F]{4}|U[\da-fA-F]{8}|.)/gu, (_, code) => {
    switch (code[0]) {
      case 'n': return '\n';
      case 't': return '\t';
      case 'r': return '\r';
      case '"': return '"';
      case '\\': return '\\';
      case 'u':
      case 'U': return String.fromCodePoint(Number.parseInt(code.slice(1), 16));
      default: return `\\${code}`;
    }
  });
}

async function walkToml(directory, base = directory, found = []) {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) await walkToml(absolute, base, found);
    else if (entry.isFile() && entry.name.endsWith('.toml')) found.push(path.relative(base, absolute));
  }
  return found;
}

export async function loadCustomCommands(workspace, { dataDir = defaultDataDir(), includeProject = true } = {}) {
  const commands = new Map();
  const errors = [];
  const roots = [
    { scope: 'user', directory: path.join(dataDir, 'commands') },
    ...(includeProject ? [{ scope: 'project', directory: path.join(workspace, PROJECT_DIR_NAME, 'commands') }] : []),
  ];
  for (const { scope, directory } of roots) {
    for (const relative of await walkToml(directory)) {
      const name = relative.replace(/\.toml$/u, '').split(path.sep).join(':');
      const file = path.join(directory, relative);
      try {
        const data = parseSimpleToml(await fs.readFile(file, 'utf8'));
        if (typeof data.prompt !== 'string' || !data.prompt.trim()) throw new Error('missing "prompt"');
        // Project commands override user commands of the same name.
        commands.set(name, {
          name,
          scope,
          file,
          prompt: data.prompt,
          description: data.description?.trim() || `Custom command from ${scope === 'user' ? '~' : '.'}/${PROJECT_DIR_NAME}/commands/${relative}`,
        });
      } catch (error) {
        errors.push(`${file}: ${error.message}`);
      }
    }
  }
  return { commands, errors };
}

function shellQuote(value) {
  return `'${value.replace(/'/gu, `'\\''`)}'`;
}

/**
 * Expands a custom command prompt. runShell(command) must ask for approval
 * and return output; readFile(path) returns text. Inside !{...}, {{args}}
 * is shell-quoted so arguments cannot inject commands.
 */
export async function expandCommandPrompt(template, args, { runShell, readFile } = {}) {
  let prompt = template;
  const hasArgs = prompt.includes('{{args}}');
  const replaceBalanced = async (marker, transform) => {
    let output = '';
    let position = 0;
    while (true) {
      const start = prompt.indexOf(marker, position);
      if (start === -1) {
        output += prompt.slice(position);
        break;
      }
      let depth = 1;
      let cursor = start + marker.length;
      while (cursor < prompt.length && depth > 0) {
        if (prompt[cursor] === '{') depth += 1;
        else if (prompt[cursor] === '}') depth -= 1;
        cursor += 1;
      }
      if (depth !== 0) throw new Error(`Unclosed ${marker}...} in command prompt`);
      output += prompt.slice(position, start) + (await transform(prompt.slice(start + marker.length, cursor - 1)));
      position = cursor;
    }
    prompt = output;
  };
  await replaceBalanced('@{', async (filePath) => {
    if (!readFile) throw new Error('@{...} is not available here');
    return readFile(filePath.trim().replaceAll('{{args}}', args));
  });
  await replaceBalanced('!{', async (command) => {
    if (!runShell) throw new Error('!{...} is not available here');
    return runShell(command.replaceAll('{{args}}', shellQuote(args)));
  });
  if (hasArgs) prompt = prompt.replaceAll('{{args}}', args);
  else if (args.trim()) prompt = `${prompt.trimEnd()}\n\n${args}`;
  return prompt;
}
