import { promises as fs } from 'node:fs';
import path from 'node:path';
import { PROJECT_DIR_NAME } from '../config.js';

/**
 * Build artifacts live in the workspace under .argali/build/. JSON files
 * are the source of truth; Markdown renderings sit next to them for people
 * (and for small-context prompts). Everything is plain files so a build can
 * be inspected, edited, resumed or committed.
 */

export const BUILD_DIR = path.join(PROJECT_DIR_NAME, 'build');

const list = (items) => (items?.length ? items.map((item) => `- ${item}`).join('\n') : '- (none)');

export function renderBrief(brief) {
  return [
    `# ${brief.title}`,
    '',
    brief.summary,
    '',
    '## Features',
    ...brief.features.map((feature) => `- **${feature.id} ${feature.name}**: ${feature.description}`),
    '',
    '## Acceptance criteria',
    ...brief.acceptance_criteria.map((criterion) => `- [ ] **${criterion.id}** ${criterion.text}  \n  _Verify:_ ${criterion.verify}`),
    '',
    '## Constraints',
    list(brief.constraints),
    '',
    '## Out of scope',
    list(brief.out_of_scope),
    '',
  ].join('\n');
}

export function renderArchitecture(architecture) {
  const stack = architecture.stack;
  return [
    '# Architecture',
    '',
    architecture.overview,
    '',
    '## Stack',
    `- Language: ${stack.language}`,
    `- Frameworks: ${stack.frameworks.join(', ') || '(none)'}`,
    `- Tests: ${stack.test_framework}`,
    ...(stack.install_command ? [`- Install: \`${stack.install_command}\``] : []),
    `- Run: \`${stack.run_command}\``,
    `- Test: \`${stack.test_command}\``,
    '',
    '## Modules',
    ...architecture.modules.flatMap((module) => [
      `### ${module.name}`,
      module.responsibility,
      `- Files: ${module.files.map((file) => `\`${file}\``).join(', ')}`,
      `- Depends on: ${module.depends_on.join(', ') || '(nothing)'}`,
      `- Covers: ${module.covers.join(', ') || '(nothing)'}`,
      '',
    ]),
    '## Data flow',
    list(architecture.data_flow),
    '',
    '## Test strategy',
    architecture.test_strategy,
    '',
    '## Risks',
    list(architecture.risks),
    '',
  ].join('\n');
}

export function renderContract(contract) {
  return [
    `# Contract: ${contract.module}`,
    '',
    contract.purpose,
    '',
    '## Interface',
    ...contract.interface.flatMap((item) => [
      `### \`${item.signature}\` (${item.kind})`,
      item.description,
      ...(item.errors?.length ? [`- Errors: ${item.errors.join('; ')}`] : []),
      '',
    ]),
    ...(contract.examples?.length ? ['## Examples', ...contract.examples.map((example) => `\`\`\`\n${example}\n\`\`\``), ''] : []),
    ...(contract.notes ? ['## Notes', contract.notes, ''] : []),
  ].join('\n');
}

export function renderPlan(plan) {
  const marks = { pending: '[ ]', in_progress: '[>]', done: '[x]', blocked: '[!]', skipped: '[-]' };
  return [
    '# Plan',
    '',
    ...plan.tasks.map((task) => `- ${marks[task.status] ?? '[ ]'} **${task.id}** ${task.title} _(module ${task.module}; ${task.files.join(', ')}${task.depends_on.length ? `; after ${task.depends_on.join(', ')}` : ''})_  \n  ${task.description}  \n  _Done when:_ ${task.done_when}`),
    '',
  ].join('\n');
}

export function renderReview(review) {
  return [
    `# Plan review, round ${review.round}: ${review.verdict.toUpperCase()}`,
    '',
    '## Checks',
    ...review.checks.map((check) => `- ${check.pass ? '✔' : '✘'} ${check.id}: ${check.evidence}`),
    '',
    '## Issues',
    ...(review.issues.length ? review.issues.map((item) => `- **${item.severity}** (${item.where}${item.source === 'check' ? ', automatic check' : ''}): ${item.problem}. Fix: ${item.fix}`) : ['- (none)']),
    '',
  ].join('\n');
}

const safeName = (name) => name.replace(/[^\w.-]/gu, '_');

export class BuildStore {
  constructor(workspace) {
    this.workspace = workspace;
    this.directory = path.join(workspace, BUILD_DIR);
  }

  file(...parts) {
    return path.join(this.directory, ...parts);
  }

  async exists() {
    try {
      await fs.stat(this.file('state.json'));
      return true;
    } catch {
      return false;
    }
  }

  async readJson(name) {
    try {
      return JSON.parse(await fs.readFile(this.file(name), 'utf8'));
    } catch (error) {
      if (error?.code === 'ENOENT') return undefined;
      throw new Error(`Cannot read ${path.join(BUILD_DIR, name)}: ${error.message}`);
    }
  }

  async writeJson(name, value, markdown) {
    await fs.mkdir(path.dirname(this.file(name)), { recursive: true });
    const target = this.file(name);
    const temporary = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
    await fs.rename(temporary, target);
    if (markdown !== undefined) await fs.writeFile(target.replace(/\.json$/u, '.md'), markdown);
  }

  async readText(name) {
    try {
      return await fs.readFile(this.file(name), 'utf8');
    } catch {
      return undefined;
    }
  }

  async state() {
    return this.readJson('state.json');
  }

  async saveState(state) {
    state.updatedAt = new Date().toISOString();
    await this.writeJson('state.json', state);
  }

  async saveBrief(brief) {
    await this.writeJson('brief.json', brief, renderBrief(brief));
  }

  async saveArchitecture(architecture) {
    await this.writeJson('architecture.json', architecture, renderArchitecture(architecture));
  }

  async saveContract(contract) {
    await this.writeJson(path.join('contracts', `${safeName(contract.module)}.json`), contract, renderContract(contract));
  }

  async contracts(architecture) {
    const result = {};
    for (const module of architecture?.modules ?? []) {
      const contract = await this.readJson(path.join('contracts', `${safeName(module.name)}.json`));
      if (contract) result[module.name] = contract;
    }
    return result;
  }

  async removeContracts() {
    await fs.rm(this.file('contracts'), { recursive: true, force: true });
  }

  async saveReview(review) {
    await this.writeJson(path.join('reviews', `plan-${review.round}.json`), review, renderReview(review));
  }

  async savePlan(plan) {
    await this.writeJson('plan.json', plan, renderPlan(plan));
  }

  async log(entry) {
    await fs.mkdir(this.directory, { recursive: true });
    await fs.appendFile(this.file('log.jsonl'), `${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`);
  }

  async decision(text) {
    await fs.mkdir(this.directory, { recursive: true });
    await fs.appendFile(this.file('decisions.md'), `- ${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${text}\n`);
  }

  async reset() {
    await fs.rm(this.directory, { recursive: true, force: true });
  }
}
