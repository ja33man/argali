/**
 * web_fetch and web_search. Both send data off the machine (a URL or a
 * search query the model chose), so each call needs user approval; a model
 * could otherwise be steered by a malicious file into leaking workspace
 * content through a URL.
 */

const MAX_FETCH_BYTES = 2 * 1024 * 1024;
const MAX_FETCH_CHARS = 20_000;
const FETCH_TIMEOUT_MS = 30_000;
const MAX_RESULTS = 8;
const USER_AGENT = 'Mozilla/5.0 (compatible; argali)';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', copy: '©' };

export function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/giu, (match, code) => {
    if (code[0] === '#') {
      const value = code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(value) && value > 0 && value < 0x110000 ? String.fromCodePoint(value) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Converts HTML to readable text with light Markdown (headings, links, lists, code). */
export function htmlToText(html) {
  let text = html
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/<(script|style|noscript|svg|head|template|iframe)\b[\s\S]*?<\/\1>/giu, '')
    .replace(/<(nav|footer)\b[\s\S]*?<\/\1>/giu, '');
  const body = /<main\b[\s\S]*?<\/main>/iu.exec(text) ?? /<article\b[\s\S]*?<\/article>/iu.exec(text);
  if (body && body[0].length > 500) text = body[0];
  text = text
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/giu, (_, code) => `\n\`\`\`\n${code.replace(/<[^>]+>/gu, '')}\n\`\`\`\n`)
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/giu, (_, code) => `\`${code.replace(/<[^>]+>/gu, '')}\``)
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/giu, (_, level, inner) => `\n\n${'#'.repeat(Number(level))} ${inner.replace(/<[^>]+>/gu, '').trim()}\n\n`)
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/giu, (_, href, inner) => {
      const label = inner.replace(/<[^>]+>/gu, '').trim();
      return label && /^https?:/iu.test(href) && label !== href ? `[${label}](${href})` : label;
    })
    .replace(/<li\b[^>]*>/giu, '\n- ')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(p|div|section|article|tr|table|ul|ol|blockquote|header|main)>/giu, '\n\n')
    .replace(/<(td|th)\b[^>]*>/giu, ' | ')
    .replace(/<[^>]+>/gu, '');
  return decodeEntities(text)
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/[ \t]{2,}/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

function limit(text, maxChars) {
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n...[truncated ${text.length - maxChars} characters]` : text;
}

async function readLimited(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let total = 0;
  while (total < maxBytes) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  await reader.cancel().catch(() => {});
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).subarray(0, maxBytes).toString('utf8');
}

function requestSignal(signal) {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** Turns a GitHub "blob" page URL into its raw file, which reads far better. */
export function rewriteUrl(url) {
  const blob = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/u.exec(url);
  return blob ? `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}` : url;
}

export async function fetchUrlText(url, { signal, fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl(rewriteUrl(url), {
    headers: { 'user-agent': USER_AGENT, accept: 'text/html,text/plain,application/json,*/*;q=0.5' },
    redirect: 'follow',
    signal: requestSignal(signal),
  });
  const type = response.headers.get('content-type') ?? '';
  const raw = await readLimited(response, MAX_FETCH_BYTES);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText} for ${url}${raw ? `: ${raw.slice(0, 300)}` : ''}`);
  }
  if (/image|audio|video|octet-stream|pdf|zip/iu.test(type)) {
    throw new Error(`Unsupported content type ${type}; only text pages can be read`);
  }
  const text = /html/iu.test(type) || /^\s*<(!doctype|html)/iu.test(raw) ? htmlToText(raw) : raw;
  return { url: response.url || url, type, text };
}

export function parseDuckDuckGo(html) {
  const results = [];
  const blocks = html.split(/<div[^>]+class="[^"]*\bresult\b[^"]*"/u).slice(1);
  for (const block of blocks) {
    const link = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/u.exec(block);
    if (!link) continue;
    let href = decodeEntities(link[1]);
    const redirect = /[?&]uddg=([^&]+)/u.exec(href);
    if (redirect) href = decodeURIComponent(redirect[1]);
    if (href.startsWith('//')) href = `https:${href}`;
    if (/duckduckgo\.com\/y\.js/u.test(href)) continue; // ads
    const snippet = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/u.exec(block);
    results.push({
      title: decodeEntities(link[2].replace(/<[^>]+>/gu, '')).trim(),
      url: href,
      snippet: snippet ? decodeEntities(snippet[1].replace(/<[^>]+>/gu, '')).replace(/\s+/gu, ' ').trim() : '',
    });
    if (results.length >= MAX_RESULTS) break;
  }
  return results;
}

/**
 * Picks a search provider: "auto" uses Ollama's web search API when
 * OLLAMA_API_KEY is set, then Brave (BRAVE_API_KEY), then a configured
 * SearXNG URL, and finally DuckDuckGo's HTML page (best effort: it often
 * answers automated requests with a bot challenge).
 */
export function chooseSearchProvider({ provider = 'auto', url, env = process.env } = {}) {
  if (provider !== 'auto') return provider;
  if (env['OLLAMA_API_KEY']) return 'ollama';
  if (env['BRAVE_API_KEY']) return 'brave';
  if (url) return 'searxng';
  return 'duckduckgo';
}

export async function searchWeb(query, { provider = 'auto', url, apiKey, env = process.env, signal, fetchImpl = globalThis.fetch } = {}) {
  const chosen = chooseSearchProvider({ provider, url, env });
  const headers = { 'user-agent': USER_AGENT };
  if (chosen === 'ollama') {
    const key = apiKey ?? env['OLLAMA_API_KEY'];
    if (!key) throw new Error('Set OLLAMA_API_KEY (from ollama.com/settings/keys) to use Ollama web search');
    const response = await fetchImpl(url ?? 'https://ollama.com/api/web_search', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, max_results: MAX_RESULTS }),
      signal: requestSignal(signal),
    });
    if (!response.ok) throw new Error(`Ollama web search returned HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
    const payload = await response.json();
    return (payload.results ?? []).slice(0, MAX_RESULTS).map((item) => ({
      title: item.title ?? '',
      url: item.url ?? '',
      snippet: String(item.content ?? '').replace(/\s+/gu, ' ').trim().slice(0, 400),
    }));
  }
  if (chosen === 'brave') {
    const key = apiKey ?? env['BRAVE_API_KEY'];
    if (!key) throw new Error('Set BRAVE_API_KEY to use Brave search');
    const endpoint = new URL('https://api.search.brave.com/res/v1/web/search');
    endpoint.searchParams.set('q', query);
    endpoint.searchParams.set('count', String(MAX_RESULTS));
    const response = await fetchImpl(endpoint, {
      headers: { ...headers, accept: 'application/json', 'x-subscription-token': key },
      signal: requestSignal(signal),
    });
    if (!response.ok) throw new Error(`Brave search returned HTTP ${response.status}`);
    const payload = await response.json();
    return (payload.web?.results ?? []).slice(0, MAX_RESULTS).map((item) => ({
      title: decodeEntities(String(item.title ?? '').replace(/<[^>]+>/gu, '')),
      url: item.url ?? '',
      snippet: decodeEntities(String(item.description ?? '').replace(/<[^>]+>/gu, '')),
    }));
  }
  if (chosen === 'searxng') {
    if (!url) throw new Error('tools.webSearch.url must point at a SearXNG instance');
    const endpoint = new URL('/search', url);
    endpoint.searchParams.set('q', query);
    endpoint.searchParams.set('format', 'json');
    const response = await fetchImpl(endpoint, { headers, signal: requestSignal(signal) });
    if (!response.ok) throw new Error(`SearXNG returned HTTP ${response.status} (is format=json enabled in its settings?)`);
    const payload = await response.json();
    return (payload.results ?? []).slice(0, MAX_RESULTS).map((item) => ({
      title: item.title ?? '',
      url: item.url ?? '',
      snippet: (item.content ?? '').replace(/\s+/gu, ' ').trim(),
    }));
  }
  if (chosen !== 'duckduckgo') throw new Error(`Unknown web search provider: ${chosen}`);
  const response = await fetchImpl('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ q: query }).toString(),
    signal: requestSignal(signal),
  });
  const html = await response.text();
  const results = response.ok ? parseDuckDuckGo(html) : [];
  if (response.status === 202 || (results.length === 0 && /anomaly|challenge/iu.test(html))) {
    throw new Error(
      'DuckDuckGo blocked the automated search. Configure a search provider: set OLLAMA_API_KEY (Ollama web search), BRAVE_API_KEY, or "tools.webSearch": {"provider": "searxng", "url": "http://..."} in settings.',
    );
  }
  if (!response.ok) throw new Error(`DuckDuckGo returned HTTP ${response.status}`);
  return results;
}

export function createWebTools({ webSearch = {}, fetchImpl = globalThis.fetch } = {}) {
  // readOnly: they change nothing locally, so plan mode may use them (still with approval).
  return [
    {
      readOnly: true,
      schema: {
        type: 'function',
        function: {
          name: 'web_fetch',
          description: 'Fetch a web page (http/https) and return its readable text. Use for documentation, issues, API references or URLs the user gives. Requires user approval.',
          parameters: {
            type: 'object',
            properties: {
              url: { type: 'string', description: 'Absolute http(s) URL.' },
            },
            required: ['url'],
          },
        },
      },
      async handler(args, { signal, approve }) {
        const url = typeof args.url === 'string' ? args.url.trim() : '';
        let parsed;
        try {
          parsed = new URL(url);
        } catch {
          throw new Error('Tool argument "url" must be an absolute http(s) URL');
        }
        if (!/^https?:$/u.test(parsed.protocol)) throw new Error('Only http and https URLs can be fetched');
        if (!(await approve(`Fetch ${url}`, { tool: 'web', host: parsed.host, url }))) {
          return { ok: false, content: 'User denied the web request' };
        }
        const page = await fetchUrlText(url, { signal, fetchImpl });
        return { ok: true, content: `URL: ${page.url}\n\n${limit(page.text, MAX_FETCH_CHARS)}` };
      },
    },
    {
      readOnly: true,
      schema: {
        type: 'function',
        function: {
          name: 'web_search',
          description: 'Search the web and return titles, URLs and snippets. Use web_fetch afterwards to read a result. Requires user approval.',
          parameters: {
            type: 'object',
            properties: { query: { type: 'string', description: 'Search query.' } },
            required: ['query'],
          },
        },
      },
      async handler(args, { signal, approve }) {
        const query = typeof args.query === 'string' ? args.query.trim() : '';
        if (!query) throw new Error('Tool argument "query" must be a non-empty string');
        if (!(await approve(`Search the web for: ${query}`, { tool: 'web', host: 'web-search', query }))) {
          return { ok: false, content: 'User denied the web search' };
        }
        const results = await searchWeb(query, { ...webSearch, signal, fetchImpl });
        if (results.length === 0) return { ok: true, content: `No results for "${query}"` };
        return {
          ok: true,
          content: results
            .map((item, index) => `${index + 1}. ${item.title}\n   ${item.url}${item.snippet ? `\n   ${item.snippet}` : ''}`)
            .join('\n'),
        };
      },
    },
  ];
}
