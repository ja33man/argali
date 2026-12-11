import { randomUUID } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The user data folder: $ARGALI_HOME, else ~/.argali. Before the rename the
 * project was "ollama agent": an existing ~/.ollama-cli (or $OLLAMA_CLI_HOME)
 * keeps being used when no ~/.argali exists, so settings are not lost.
 */
export function defaultDataDir({ env = process.env, home = os.homedir(), exists = existsSync } = {}) {
  if (env['ARGALI_HOME']) return env['ARGALI_HOME'];
  if (env['OLLAMA_CLI_HOME']) return env['OLLAMA_CLI_HOME'];
  const current = path.join(home, '.argali');
  const legacy = path.join(home, '.ollama-cli');
  return !exists(current) && exists(legacy) ? legacy : current;
}

/**
 * Persists conversations as one JSON file per session so a later run can
 * resume with --resume. Writes are atomic (temp file + rename).
 */
export class SessionStore {
  constructor({ dataDir = defaultDataDir() } = {}) {
    this.directory = path.join(dataDir, 'sessions');
  }

  create({ workspace, model }) {
    const now = new Date().toISOString();
    return {
      id: `${now.slice(0, 10)}-${randomUUID().slice(0, 8)}`,
      workspace,
      model,
      createdAt: now,
      updatedAt: now,
      title: '',
      history: [],
    };
  }

  async save(session) {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    session.updatedAt = new Date().toISOString();
    if (!session.title) {
      const firstUser = session.history.find((message) => message.role === 'user');
      if (firstUser) session.title = firstUser.content.replace(/\s+/gu, ' ').slice(0, 80);
    }
    const target = path.join(this.directory, `${session.id}.json`);
    const temporary = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(session), { mode: 0o600 });
    await fs.rename(temporary, target);
  }

  async list({ workspace } = {}) {
    let names;
    try {
      names = await fs.readdir(this.directory);
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
    const sessions = [];
    for (const name of names.filter((item) => item.endsWith('.json'))) {
      try {
        const data = JSON.parse(await fs.readFile(path.join(this.directory, name), 'utf8'));
        if (workspace && data.workspace !== workspace) continue;
        sessions.push({
          id: data.id,
          title: data.title,
          model: data.model,
          workspace: data.workspace,
          updatedAt: data.updatedAt,
          messages: Array.isArray(data.history) ? data.history.length : 0,
        });
      } catch {
        // Skip unreadable or partially written files.
      }
    }
    return sessions.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async load(id, { workspace } = {}) {
    if (id === 'latest') {
      const [latest] = await this.list({ workspace });
      if (!latest) throw new Error('No saved session for this workspace');
      id = latest.id;
    }
    if (!/^[\w.-]+$/u.test(id)) throw new Error(`Invalid session id: ${id}`);
    let data;
    try {
      data = JSON.parse(await fs.readFile(path.join(this.directory, `${id}.json`), 'utf8'));
    } catch (error) {
      if (error?.code === 'ENOENT') throw new Error(`Session not found: ${id}`);
      throw error;
    }
    if (!Array.isArray(data.history)) throw new Error(`Session ${id} is corrupted`);
    return data;
  }
}
