/**
 * Streaming Markdown rendering for the terminal. Text is buffered per line
 * (model output arrives in small chunks), so each completed line can be
 * styled: headings, lists, quotes, fenced code, inline code, bold, italics
 * and links. Without color the text passes through unchanged.
 */

const ESC = '\u001b[';
const style = (code) => (text) => `${ESC}${code}m${text}${ESC}0m`;
const bold = style('1');
const dim = style('2');
const italic = style('3');
const cyan = style('36');
const yellow = style('33');
const magenta = style('35');
const blue = style('34');
const green = style('32');

const KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'def', 'default', 'do', 'elif',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'fn', 'for', 'from', 'func', 'function', 'if',
  'impl', 'import', 'in', 'interface', 'is', 'let', 'match', 'new', 'nil', 'None', 'not', 'null', 'or',
  'and', 'package', 'pass', 'pub', 'raise', 'return', 'self', 'static', 'struct', 'switch', 'this', 'throw',
  'True', 'False', 'true', 'try', 'type', 'typeof', 'undefined', 'use', 'var', 'void', 'while', 'with', 'yield',
]);

/** Very small, language-agnostic highlighter: strings, comments, numbers, keywords. */
export function highlightCode(line) {
  const comment = /^(\s*)(#|\/\/|--|;)(.*)$/u.exec(line);
  if (comment && !line.trimStart().startsWith('#!') && !/^\s*#(include|define|if|pragma)/u.test(line)) {
    return comment[1] + dim(comment[2] + comment[3]);
  }
  return line.replace(
    /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][A-Za-z0-9_]*)\b/gu,
    (match, string, number, word) => {
      if (string) return green(string);
      if (number) return magenta(number);
      if (word && KEYWORDS.has(word)) return blue(word);
      return match;
    },
  );
}

export function renderInline(text) {
  const codeSpans = [];
  let result = text.replace(/`([^`]+)`/gu, (_, code) => {
    codeSpans.push(yellow(code));
    return `\u0000${codeSpans.length - 1}\u0000`;
  });
  result = result
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/gu, (_, a, b) => bold(a ?? b))
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,:;!?]|$)/gu, (_, before, body) => before + italic(body))
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/gu, (_, label, url) => `${cyan(label)} ${dim(`(${url})`)}`);
  return result.replace(/\u0000(\d+)\u0000/gu, (_, index) => codeSpans[Number(index)]);
}

export class MarkdownStream {
  constructor({ write, color = true, width = 80 }) {
    this.write = write;
    this.color = color;
    this.width = width;
    this.buffer = '';
    this.inCode = false;
    this.fence = '';
  }

  push(text) {
    if (!this.color) {
      this.write(text);
      return;
    }
    this.buffer += text;
    let newline;
    while ((newline = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      this.write(`${this.renderLine(line)}\n`);
    }
  }

  /** Writes any partial last line. */
  end() {
    if (this.color && this.buffer) {
      this.write(this.renderLine(this.buffer));
    }
    this.buffer = '';
    this.inCode = false;
  }

  renderLine(line) {
    const fence = /^(\s*)(```+|~~~+)\s*([\w+#.-]*)\s*$/u.exec(line);
    if (fence && (!this.inCode || fence[2].startsWith(this.fence))) {
      if (this.inCode) {
        this.inCode = false;
        return dim(`${fence[1]}${'─'.repeat(Math.min(40, this.width))}`);
      }
      this.inCode = true;
      this.fence = fence[2];
      const label = fence[3] ? ` ${fence[3]} ` : '';
      return dim(`${fence[1]}──${label}${'─'.repeat(Math.max(4, Math.min(40, this.width) - label.length - 2))}`);
    }
    if (this.inCode) return `  ${highlightCode(line)}`;
    const heading = /^(#{1,6})\s+(.*)$/u.exec(line);
    if (heading) {
      const text = renderInline(heading[2]);
      return heading[1].length <= 2 ? bold(cyan(text)) : bold(text);
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/u.test(line)) return dim('─'.repeat(Math.min(40, this.width)));
    const quote = /^(\s*)>\s?(.*)$/u.exec(line);
    if (quote) return `${quote[1]}${dim('│')} ${italic(renderInline(quote[2]))}`;
    const bullet = /^(\s*)[-*+]\s+(\[[ xX]\]\s+)?(.*)$/u.exec(line);
    if (bullet) {
      const box = bullet[2] ? (/x/iu.test(bullet[2]) ? `${green('✔')} ` : '☐ ') : '';
      return `${bullet[1]}${cyan('•')} ${box}${renderInline(bullet[3])}`;
    }
    const numbered = /^(\s*)(\d+[.)])\s+(.*)$/u.exec(line);
    if (numbered) return `${numbered[1]}${cyan(numbered[2])} ${renderInline(numbered[3])}`;
    return renderInline(line);
  }
}
