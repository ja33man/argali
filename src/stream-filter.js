// Text that may begin a protocol artifact (a text-encoded tool call). Once one
// is seen, the rest of the response is held until the agent decides whether it
// was a tool call (discard) or legitimate content (flush).
const HOLD_MARKERS = ['```', '<tool_call', '<|', '<function'];
const MAX_MARKER_LENGTH = Math.max(...HOLD_MARKERS.map((marker) => marker.length));

/**
 * Streams model text to the user without leaking text-encoded tool calls or
 * inline <think> reasoning. Plain prose is emitted live.
 */
export class StreamFilter {
  constructor({ onText, onThinking } = {}) {
    this.onText = onText;
    this.onThinking = onThinking;
    this.pending = '';
    this.held = '';
    this.holding = false;
    this.inThink = false;
    this.atLineStart = true;
    this.received = false;
    this.emitted = '';
  }

  push(chunk) {
    if (!chunk) return;
    this.received = true;
    if (this.holding) {
      this.held += chunk;
      return;
    }
    this.pending += chunk;
    this._drain(false);
  }

  _emit(text) {
    if (!text) return;
    this.emitted += text;
    this.atLineStart = text.endsWith('\n');
    this.onText?.(text);
  }

  _drain(final) {
    while (this.pending) {
      if (this.inThink) {
        const close = this.pending.indexOf('</think>');
        if (close === -1) {
          const keep = final ? 0 : '</think>'.length - 1;
          const visible = this.pending.slice(0, Math.max(0, this.pending.length - keep));
          this.onThinking?.(visible);
          this.pending = this.pending.slice(visible.length);
          return;
        }
        this.onThinking?.(this.pending.slice(0, close));
        this.pending = this.pending.slice(close + '</think>'.length).replace(/^\s+/u, '');
        this.inThink = false;
        continue;
      }

      const think = this.pending.indexOf('<think>');
      const markerIndex = this._markerIndex();
      const firstSpecial = [think, markerIndex]
        .filter((index) => index >= 0)
        .reduce((min, index) => Math.min(min, index), Infinity);

      if (firstSpecial === Infinity) {
        // Keep a short tail that might be the start of a marker split across chunks.
        const keep = final ? 0 : this._possiblePrefixLength();
        this._emit(this.pending.slice(0, this.pending.length - keep));
        this.pending = this.pending.slice(this.pending.length - keep);
        return;
      }

      this._emit(this.pending.slice(0, firstSpecial));
      this.pending = this.pending.slice(firstSpecial);
      if (firstSpecial === think) {
        this.pending = this.pending.slice('<think>'.length);
        this.inThink = true;
        continue;
      }
      this.holding = true;
      this.held = this.pending;
      this.pending = '';
      return;
    }
  }

  _markerIndex() {
    let best = -1;
    for (const marker of HOLD_MARKERS) {
      const index = this.pending.indexOf(marker);
      if (index >= 0 && (best === -1 || index < best)) best = index;
    }
    // A JSON object/array at the start of a line may be a raw tool call.
    const text = this.pending;
    for (let index = 0; index < text.length; index += 1) {
      const lineStart = index === 0 ? this.atLineStart : text[index - 1] === '\n';
      if (!lineStart) continue;
      let cursor = index;
      while (text[cursor] === ' ' || text[cursor] === '\t') cursor += 1;
      if (text[cursor] === '{' || text[cursor] === '[') {
        if (best === -1 || index < best) best = index;
        break;
      }
    }
    return best;
  }

  _possiblePrefixLength() {
    const text = this.pending;
    // Trailing whitespace at a line start could precede a '{' or '['.
    const lastNewline = text.lastIndexOf('\n');
    const tail = text.slice(lastNewline + 1);
    if ((lastNewline >= 0 || this.atLineStart) && /^[ \t]*$/u.test(tail)) {
      return tail.length;
    }
    for (let length = Math.min(MAX_MARKER_LENGTH, text.length); length > 0; length -= 1) {
      const suffix = text.slice(-length);
      if ([...HOLD_MARKERS, '<think>'].some((marker) => marker.startsWith(suffix))) {
        return length;
      }
    }
    return 0;
  }

  /** The response was a tool call: drop held text. */
  discard() {
    this.pending = '';
    this.held = '';
    this.holding = false;
  }

  /** The response was user content: emit anything still buffered. */
  flush() {
    this._drain(true);
    if (this.holding) {
      this._emit(this.held);
      this.held = '';
      this.holding = false;
    }
  }
}
