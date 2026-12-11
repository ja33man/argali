const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

export function createUi(out = process.stdout) {
  const color = Boolean(out.isTTY) && !process.env['NO_COLOR'];
  const paint = (code) => (text) => (color ? `\u001b[${code}m${text}\u001b[0m` : String(text));
  const dim = paint('2');
  const bold = paint('1');
  const red = paint('31');
  const green = paint('32');
  const yellow = paint('33');
  const cyan = paint('36');
  const magenta = paint('35');

  let thinkingOpen = false;
  const closeThinking = () => {
    if (thinkingOpen) {
      out.write('\n');
      thinkingOpen = false;
    }
  };

  return {
    color,
    bold,
    dimText: dim,
    cyan,
    green,
    red,
    yellow,
    magenta,

    banner({ model, workspace, instructions, resumed, approvalMode, modelInfo, mcp, toolMode, version }) {
      const details = [];
      if (modelInfo?.parameterSize) details.push(modelInfo.parameterSize);
      if (modelInfo?.quantization) details.push(modelInfo.quantization);
      if (modelInfo?.capabilities?.length) {
        details.push(modelInfo.capabilities.filter((item) => item !== 'completion').join(', '));
      }
      const home = process.env['HOME'];
      const shownWorkspace = home && workspace.startsWith(`${home}/`) ? `~${workspace.slice(home.length)}` : workspace;
      const info = [
        `${bold('argali')} ${dim(version ? `v${version}` : '')}`,
        dim('coding agent for local models'),
        '',
        `${dim('model    ')} ${cyan(model)}${details.length ? dim(`  ${details.join(' · ')}`) : ''}`,
        `${dim('folder   ')} ${shownWorkspace}`,
      ];
      if (toolMode === 'text') info.push(`${dim('tools    ')} ${yellow('text protocol')} ${dim('(no native tool calling)')}`);
      if (mcp?.length) {
        info.push(`${dim('mcp      ')} ${mcp.map((item) => (item.status === 'connected' ? green(`${item.name}(${item.tools.length})`) : red(`${item.name}(error)`))).join(' ')}`);
      }
      if (approvalMode !== 'default') info.push(`${dim('mode     ')} ${yellow(approvalMode)}`);
      const art = [
        '   ▗▖ ▗▖     ',
        '   ▐█▄█▌     ',
        '   ▐▘●●▝▌    ',
        '   ▐▙▃▃▟▌    ',
        '    ▐██▌     ',
        '    ▐████████▖',
        '    ▐█████████',
        '     ▌▐    ▌▐',
      ];
      if (out.isTTY && (out.columns || 80) >= 60) {
        // The llama on the left, details on the right (starting at its face).
        const offset = 1;
        const rows = Math.max(art.length, info.length + offset);
        for (let row = 0; row < rows; row += 1) {
          const left = (art[row] ?? '').padEnd(15);
          const right = info[row - offset] ?? '';
          out.write(`${cyan(left)}  ${right}`.trimEnd() + '\n');
        }
      } else {
        for (const line of info) if (line) out.write(`${line}\n`);
      }
      if (instructions?.length) out.write(dim(`\ncontext: ${instructions.map((item) => (home && item.startsWith(`${home}/`) ? `~${item.slice(home.length)}` : item)).join(', ')}\n`));
      if (resumed) {
        out.write(dim(`Resumed session ${resumed.id} (${resumed.history.length} messages): ${resumed.title}\n`));
      }
      out.write(dim('\n/help commands · @path attach files · !cmd shell · Ctrl+C cancel\n'));
    },

    todos(list) {
      closeThinking();
      if (!list.length) return;
      const marks = {
        pending: dim('○'),
        in_progress: yellow('◐'),
        completed: green('●'),
        cancelled: dim('⊘'),
      };
      out.write(`${bold('Tasks')}\n`);
      for (const item of list) {
        const text = item.status === 'completed' || item.status === 'cancelled' ? dim(item.description) : item.status === 'in_progress' ? bold(item.description) : item.description;
        out.write(`  ${marks[item.status] ?? '○'} ${text}\n`);
      }
    },

    footer({ model, promptTokens, contextWindow, approvalMode, durationMs }) {
      closeThinking();
      const parts = [model];
      if (promptTokens !== undefined && contextWindow) {
        const percent = Math.min(100, Math.round((promptTokens / contextWindow) * 100));
        const text = `context ${percent}%`;
        parts.push(percent >= 80 ? yellow(text) : text);
      }
      if (durationMs !== undefined) parts.push(`${(durationMs / 1000).toFixed(1)}s`);
      if (approvalMode && approvalMode !== 'default') parts.push(approvalMode);
      out.write(dim(`${parts.join(' · ')}\n`));
    },

    success(text) {
      closeThinking();
      out.write(`${green(text)}\n`);
    },

    toolCall(name, summary) {
      closeThinking();
      out.write(`${magenta('●')} ${bold(name)} ${dim(summary.length > 160 ? `${summary.slice(0, 157)}...` : summary)}\n`);
    },

    toolResult(ok, summary) {
      out.write(`  ${dim('⎿')} ${ok ? dim(summary) : red(summary)}\n`);
    },

    diff(text) {
      closeThinking();
      const lines = text.split('\n');
      const shown = lines.slice(0, 80);
      for (const line of shown) {
        if (line.startsWith('+++') || line.startsWith('---')) out.write(`${bold(line)}\n`);
        else if (line.startsWith('+')) out.write(`${green(line)}\n`);
        else if (line.startsWith('-')) out.write(`${red(line)}\n`);
        else if (line.startsWith('@@')) out.write(`${cyan(line)}\n`);
        else out.write(`${dim(line)}\n`);
      }
      if (lines.length > shown.length) out.write(dim(`... ${lines.length - shown.length} more diff lines\n`));
    },

    thinking(text) {
      if (!thinkingOpen) {
        out.write(dim('[thinking] '));
        thinkingOpen = true;
      }
      out.write(dim(text));
    },

    stats(stats) {
      closeThinking();
      const parts = [];
      if (stats.promptTokens !== undefined) {
        parts.push(`prompt ${stats.promptTokens}${stats.contextWindow ? `/${stats.contextWindow}` : ''} tok`);
      }
      if (stats.outputTokens !== undefined) parts.push(`output ${stats.outputTokens} tok`);
      if (stats.totalDurationMs !== undefined) parts.push(`${(stats.totalDurationMs / 1000).toFixed(1)}s`);
      if (stats.loadDurationMs > 500) parts.push(`load ${(stats.loadDurationMs / 1000).toFixed(1)}s`);
      out.write(dim(`[${parts.join(', ')}]\n`));
    },

    dim(text) {
      closeThinking();
      out.write(`${dim(text)}\n`);
    },

    warn(text) {
      closeThinking();
      out.write(`${yellow(text)}\n`);
    },

    error(text) {
      closeThinking();
      out.write(`${red(`Error: ${text}`)}\n`);
    },

    spinner(label) {
      let timer;
      let frame = 0;
      let current = label;
      const render = () => {
        out.write(`\r${dim(`${SPINNER_FRAMES[frame % SPINNER_FRAMES.length]} ${current}...`)}`);
        frame += 1;
      };
      const api = {
        start(text = current) {
          if (!out.isTTY || timer) return;
          current = text;
          closeThinking();
          render();
          timer = setInterval(render, 100);
          timer.unref?.();
        },
        stop() {
          if (!timer) return;
          clearInterval(timer);
          timer = undefined;
          out.write('\r\u001b[2K');
        },
      };
      api.start(label);
      return api;
    },
  };
}
