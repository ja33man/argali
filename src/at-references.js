import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * "@path" references in a user prompt: "explain @src/app.js" or "@docs/".
 * Existing workspace files and folders are read and attached to the prompt;
 * images are attached as Ollama `images` for vision models. Tokens that are
 * not existing paths (e.g. "@someone") are left alone.
 */

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const TRAILING_PUNCTUATION = /[,.;:!?)\]}'"»]+$/u;

export function findAtReferences(text) {
  const references = [];
  const pattern = /(^|\s)@((?:\\ |[^\s@])+)/gu;
  for (const match of text.matchAll(pattern)) {
    let token = match[2].replace(TRAILING_PUNCTUATION, '');
    token = token.replace(/\\ /gu, ' ');
    if (token) references.push({ raw: `@${match[2].replace(TRAILING_PUNCTUATION, '')}`, path: token });
  }
  return references;
}

export function isImagePath(filePath) {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/**
 * Resolves references with the tool registry (so workspace confinement and
 * ignore rules apply). Returns the prompt to send, images and a summary of
 * what was attached for the UI.
 */
export async function resolveAtReferences(text, { tools, workspace, vision = false, signal }) {
  const references = findAtReferences(text);
  if (references.length === 0) return { prompt: text, images: [], attached: [], notes: [] };
  const blocks = [];
  const images = [];
  const attached = [];
  const notes = [];
  const seen = new Set();
  for (const reference of references) {
    if (seen.has(reference.path)) continue;
    seen.add(reference.path);
    const absolute = path.resolve(workspace, reference.path);
    const relative = path.relative(workspace, absolute);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      notes.push(`${reference.raw} is outside the workspace; not attached`);
      continue;
    }
    let stat;
    try {
      stat = await fs.stat(absolute);
    } catch {
      continue; // not a path; keep the text as typed
    }
    if (stat.isFile() && isImagePath(absolute)) {
      if (!vision) {
        notes.push(`${reference.raw}: the current model has no vision support; image not attached`);
        continue;
      }
      if (stat.size > MAX_IMAGE_BYTES) {
        notes.push(`${reference.raw}: image larger than 8 MB; not attached`);
        continue;
      }
      const realRoot = await fs.realpath(workspace);
      const real = await fs.realpath(absolute);
      const realRelative = path.relative(realRoot, real);
      if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
        notes.push(`${reference.raw} resolves outside the workspace; not attached`);
        continue;
      }
      images.push((await fs.readFile(real)).toString('base64'));
      attached.push(`${relative} (image)`);
      continue;
    }
    const result = await tools.execute('read_many_files', { paths: [relative || '.'] }, { signal });
    if (result.ok) {
      blocks.push(result.content);
      attached.push(stat.isDirectory() ? `${relative || '.'}/` : relative);
    } else {
      notes.push(`${reference.raw}: ${result.content}`);
    }
  }
  const prompt = blocks.length
    ? `${text}\n\n--- Content of referenced files (already read for you) ---\n${blocks.join('\n\n')}\n--- End of referenced files ---`
    : text;
  return { prompt, images, attached, notes };
}
