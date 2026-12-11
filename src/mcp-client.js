import { spawn } from 'node:child_process';

/**
 * A dependency-free Model Context Protocol client: JSON-RPC 2.0 over stdio
 * (newline-delimited) or Streamable HTTP (POST, JSON or SSE responses). It
 * supports what a coding agent needs: initialize, tools/list (paginated),
 * tools/call, prompts/list and prompts/get.
 *
 * Settings shape (like other agent CLIs):
 *   "mcpServers": {
 *     "fs":     { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."] },
 *     "remote": { "url": "http://localhost:8000/mcp", "headers": { "Authorization": "Bearer ..." } }
 *   }
 * Optional per server: env, cwd, timeoutMs, trust (skip approvals),
 * includeTools, excludeTools, disabled.
 */

export const MCP_PROTOCOL_VERSION = '2025-06-18';
const CLIENT_INFO = { name: 'argali', version: '0.2.0' };
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_RESULT_CHARS = 24_000;

function expandEnv(value, env) {
  return typeof value === 'string'
    ? value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/gu, (_, braced, bare) => env[braced ?? bare] ?? '')
    : value;
}

class StdioTransport {
  constructor({ command, args = [], env = {}, cwd }, { onMessage, onClose }) {
    const mergedEnv = { ...process.env };
    for (const [key, value] of Object.entries(env)) mergedEnv[key] = expandEnv(String(value), process.env);
    this.child = spawn(command, args.map((arg) => expandEnv(arg, process.env)), {
      cwd,
      env: mergedEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.stderr = '';
    let buffer = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        try {
          onMessage(JSON.parse(line));
        } catch {
          // Servers sometimes print logs to stdout; ignore non-JSON lines.
        }
      }
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => {
      this.stderr = `${this.stderr}${chunk}`.slice(-4_000);
    });
    this.closed = new Promise((resolve) => {
      this.child.once('error', (error) => {
        onClose(error);
        resolve();
      });
      this.child.once('close', (code) => {
        onClose(new Error(`MCP server exited with code ${code}${this.stderr ? `: ${this.stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}`));
        resolve();
      });
    });
  }

  async send(message) {
    if (this.child.exitCode !== null || this.child.killed) throw new Error('MCP server is not running');
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  async close() {
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill('SIGTERM'), 1_000);
    timer.unref();
    await this.closed;
    clearTimeout(timer);
  }
}

/** Parses an SSE body and passes each JSON "data:" payload to onMessage. */
export async function readSse(body, onMessage) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  const dispatch = () => {
    if (data.length === 0) return;
    const payload = data.join('\n');
    data = [];
    try {
      onMessage(JSON.parse(payload));
    } catch {
      // ignore non-JSON events
    }
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).replace(/\r$/u, '');
      buffer = buffer.slice(newline + 1);
      if (line === '') dispatch();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /u, ''));
    }
  }
  dispatch();
}

class HttpTransport {
  constructor({ url, headers = {} }, { onMessage, onClose, fetchImpl = globalThis.fetch }) {
    this.url = url;
    this.headers = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, expandEnv(String(value), process.env)]));
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.fetchImpl = fetchImpl;
    this.sessionId = undefined;
    this.stderr = '';
  }

  async send(message) {
    const response = await this.fetchImpl(this.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': MCP_PROTOCOL_VERSION,
        ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
        ...this.headers,
      },
      body: JSON.stringify(message),
    });
    const session = response.headers.get('mcp-session-id');
    if (session) this.sessionId = session;
    if (response.status === 202 || response.status === 204) return;
    if (!response.ok) {
      const text = (await response.text()).slice(0, 500);
      const error = new Error(`MCP HTTP ${response.status}${text ? `: ${text}` : ''}`);
      if (message.id !== undefined) this.onMessage({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: error.message } });
      return;
    }
    const type = response.headers.get('content-type') ?? '';
    if (type.includes('text/event-stream')) {
      await readSse(response.body, this.onMessage);
    } else if (type.includes('application/json')) {
      const payload = await response.json();
      for (const item of Array.isArray(payload) ? payload : [payload]) this.onMessage(item);
    }
  }

  async close() {
    if (!this.sessionId) return;
    try {
      await this.fetchImpl(this.url, { method: 'DELETE', headers: { 'mcp-session-id': this.sessionId, ...this.headers } });
    } catch {
      // best effort
    }
  }
}

export class McpClient {
  constructor(name, config, { fetchImpl } = {}) {
    this.name = name;
    this.config = config;
    this.timeoutMs = config.timeoutMs ?? config.timeout ?? DEFAULT_TIMEOUT_MS;
    this.nextId = 1;
    this.pending = new Map();
    this.tools = [];
    this.prompts = [];
    this.status = 'disconnected';
    this.error = undefined;
    const handlers = {
      onMessage: (message) => this._onMessage(message),
      onClose: (error) => this._onClose(error),
      fetchImpl,
    };
    if (config.command) this.transport = new StdioTransport(config, handlers);
    else if (config.url || config.httpUrl) this.transport = new HttpTransport({ ...config, url: config.url ?? config.httpUrl }, handlers);
    else throw new Error(`MCP server "${name}" needs "command" or "url"`);
  }

  _onMessage(message) {
    if (message?.id !== undefined && this.pending.has(message.id) && (message.result !== undefined || message.error)) {
      const { resolve, reject, timer } = this.pending.get(message.id);
      this.pending.delete(message.id);
      clearTimeout(timer);
      if (message.error) reject(new Error(`MCP ${this.name}: ${message.error.message ?? 'error'} (${message.error.code ?? '?'})`));
      else resolve(message.result);
    } else if (message?.method && message.id !== undefined) {
      // Server-to-client requests (sampling, roots, elicitation) are not supported.
      if (message.method === 'ping') {
        this.transport.send({ jsonrpc: '2.0', id: message.id, result: {} }).catch(() => {});
      } else if (message.method === 'roots/list' && this.roots) {
        this.transport.send({ jsonrpc: '2.0', id: message.id, result: { roots: this.roots } }).catch(() => {});
      } else {
        this.transport
          .send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `Method not supported: ${message.method}` } })
          .catch(() => {});
      }
    }
  }

  _onClose(error) {
    if (this.status !== 'error') this.status = 'disconnected';
    this.error ??= error?.message;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error ?? new Error(`MCP server ${this.name} closed`));
    }
    this.pending.clear();
  }

  request(method, params, { signal } = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP ${this.name}: ${method} timed out after ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      signal?.addEventListener(
        'abort',
        () => {
          if (!this.pending.has(id)) return;
          this.pending.delete(id);
          clearTimeout(timer);
          this.transport.send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: 'cancelled by user' } }).catch(() => {});
          reject(new Error('Request cancelled'));
        },
        { once: true },
      );
      this.transport.send({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) }).catch((error) => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  notify(method, params) {
    return this.transport.send({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
  }

  async connect({ roots } = {}) {
    this.status = 'connecting';
    this.roots = roots;
    try {
      const result = await this.request('initialize', {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: roots ? { roots: { listChanged: false } } : {},
        clientInfo: CLIENT_INFO,
      });
      this.serverInfo = result?.serverInfo;
      this.capabilities = result?.capabilities ?? {};
      this.instructions = typeof result?.instructions === 'string' ? result.instructions : undefined;
      await this.notify('notifications/initialized');
      if (this.capabilities.tools) this.tools = await this._listAll('tools/list', 'tools');
      if (this.capabilities.prompts) this.prompts = await this._listAll('prompts/list', 'prompts').catch(() => []);
      this.status = 'connected';
    } catch (error) {
      this.status = 'error';
      this.error = error instanceof Error ? error.message : String(error);
      if (this.transport.stderr && !this.error.includes(this.transport.stderr.slice(-50))) {
        this.error += ` (${this.transport.stderr.trim().split('\n').slice(-2).join(' | ')})`;
      }
      await this.close();
      this.status = 'error';
      throw new Error(this.error);
    }
    return this;
  }

  async _listAll(method, key) {
    const items = [];
    let cursor;
    for (let page = 0; page < 50; page += 1) {
      const result = await this.request(method, cursor ? { cursor } : {});
      items.push(...(Array.isArray(result?.[key]) ? result[key] : []));
      cursor = result?.nextCursor;
      if (!cursor) break;
    }
    return items;
  }

  async callTool(name, args, { signal } = {}) {
    return this.request('tools/call', { name, arguments: args ?? {} }, { signal });
  }

  async getPrompt(name, args) {
    return this.request('prompts/get', { name, arguments: args ?? {} });
  }

  async close() {
    try {
      await this.transport.close();
    } catch {
      // ignore
    }
    this.status = 'disconnected';
  }
}

/** Flattens an MCP tools/call result into text for the model. */
export function formatToolResult(result) {
  const parts = [];
  for (const item of Array.isArray(result?.content) ? result.content : []) {
    if (item?.type === 'text') parts.push(item.text);
    else if (item?.type === 'resource') parts.push(item.resource?.text ?? `[resource ${item.resource?.uri ?? ''}]`);
    else if (item?.type === 'resource_link') parts.push(`[resource ${item.uri}${item.name ? ` (${item.name})` : ''}]`);
    else if (item?.type === 'image' || item?.type === 'audio') parts.push(`[${item.type} ${item.mimeType ?? ''} omitted]`);
    else parts.push(JSON.stringify(item));
  }
  if (parts.length === 0 && result?.structuredContent !== undefined) parts.push(JSON.stringify(result.structuredContent, null, 2));
  let text = parts.join('\n').trim() || '(no output)';
  if (text.length > MAX_RESULT_CHARS) text = `${text.slice(0, MAX_RESULT_CHARS)}\n...[truncated ${text.length - MAX_RESULT_CHARS} characters]`;
  return text;
}

/** Ollama function names: letters, digits, _ and -, at most 64 characters. */
export function mcpToolName(server, tool) {
  const clean = (value) => String(value).replace(/[^A-Za-z0-9_-]/gu, '_');
  return `${clean(server)}__${clean(tool)}`.slice(0, 64);
}

function cleanSchema(schema) {
  if (!schema || typeof schema !== 'object') return { type: 'object', properties: {} };
  const { $schema, additionalProperties, ...rest } = schema;
  return { type: 'object', properties: {}, ...rest };
}

/**
 * Connects to every configured server (in parallel) and returns tool
 * definitions for the registry plus the client objects for /mcp.
 */
export async function connectMcpServers(servers = {}, { workspace, onStatus, fetchImpl } = {}) {
  const clients = [];
  const entries = Object.entries(servers).filter(([, config]) => config && !config.disabled);
  await Promise.all(
    entries.map(async ([name, config]) => {
      let client;
      try {
        client = new McpClient(name, { cwd: workspace, ...config }, { fetchImpl });
        clients.push(client);
        await client.connect({ roots: workspace ? [{ uri: `file://${workspace}`, name: 'workspace' }] : undefined });
        onStatus?.({ name, status: 'connected', tools: client.tools.length });
      } catch (error) {
        if (client && !clients.includes(client)) clients.push(client);
        if (!client) clients.push({ name, status: 'error', error: error.message, tools: [], prompts: [], close: async () => {} });
        onStatus?.({ name, status: 'error', error: error instanceof Error ? error.message : String(error) });
      }
    }),
  );
  return { clients, tools: mcpTools(clients, servers) };
}

export function mcpTools(clients, servers = {}) {
  const tools = [];
  for (const client of clients) {
    if (client.status !== 'connected') continue;
    const config = servers[client.name] ?? {};
    const include = Array.isArray(config.includeTools) ? new Set(config.includeTools) : undefined;
    const exclude = new Set(Array.isArray(config.excludeTools) ? config.excludeTools : []);
    for (const tool of client.tools) {
      if (include && !include.has(tool.name)) continue;
      if (exclude.has(tool.name)) continue;
      const name = mcpToolName(client.name, tool.name);
      const readOnly = Boolean(tool.annotations?.readOnlyHint);
      tools.push({
        server: client.name,
        readOnly: readOnly && Boolean(config.trust),
        schema: {
          type: 'function',
          function: {
            name,
            description: `${(tool.description ?? tool.title ?? tool.name).trim().slice(0, 1_000)} (MCP server: ${client.name})`,
            parameters: cleanSchema(tool.inputSchema),
          },
        },
        async handler(args, { signal, approve }) {
          if (!config.trust) {
            const preview = JSON.stringify(args ?? {});
            const approved = await approve(`MCP ${client.name} → ${tool.name}(${preview.length > 200 ? `${preview.slice(0, 197)}...` : preview})`, {
              tool: 'mcp',
              server: client.name,
              mcpTool: tool.name,
              readOnly,
            });
            if (!approved) return { ok: false, content: 'User denied the MCP tool call' };
          }
          const result = await client.callTool(tool.name, args, { signal });
          return { ok: !result?.isError, content: formatToolResult(result) };
        },
      });
    }
  }
  return tools;
}
