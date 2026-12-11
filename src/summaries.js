/** One-line summaries of tool calls and results for the terminal. */

export function summarizeArgs(name, args) {
  if (!args || typeof args !== 'object') return '';
  switch (name) {
    case 'read_file': {
      const range = args.offset || args.limit ? ` (from line ${args.offset ?? 1})` : '';
      return `${args.path ?? ''}${range}`;
    }
    case 'read_many_files':
      return Array.isArray(args.paths) ? args.paths.join(', ') : String(args.paths ?? '');
    case 'write_file':
    case 'edit_file':
    case 'list_files':
      return args.path ?? '.';
    case 'glob':
      return args.pattern ?? '';
    case 'search_text':
      return `/${args.pattern ?? ''}/${args.include ? ` in ${args.include}` : ''}${args.path ? ` under ${args.path}` : ''}`;
    case 'run_command':
      return args.command ?? '';
    case 'web_fetch':
      return args.url ?? '';
    case 'web_search':
      return args.query ?? '';
    case 'save_memory':
      return args.fact ?? '';
    case 'write_todos':
      return Array.isArray(args.todos) ? `${args.todos.length} tasks` : '';
    default:
      return JSON.stringify(args).slice(0, 120);
  }
}

export function summarizeResult(name, result) {
  const text = String(result.content ?? '');
  if (!result.ok) return text.split('\n')[0].slice(0, 200);
  if (name === 'read_file') {
    const paged = /^\[Showing lines ([^\]]+)\]/u.exec(text);
    return paged ? `lines ${paged[1].split('.')[0].replace('Showing lines ', '')}` : `${text.split('\n').length} lines`;
  }
  if (name === 'read_many_files') return `${(text.match(/^--- .+ ---$/gmu) ?? []).length} files`;
  if (name === 'glob' || name === 'search_text') {
    if (/^No (files|matches)/u.test(text)) return text;
    return `${text.split('\n').filter((line) => !line.startsWith('...')).length} results`;
  }
  if (name === 'web_search') return `${(text.match(/^\d+\. /gmu) ?? []).length} results`;
  if (name === 'web_fetch') return `${text.length} characters`;
  if (name === 'run_command') return text.split('\n')[0];
  if (name === 'write_todos') return 'updated';
  return text.split('\n')[0].slice(0, 200);
}
