import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { extractJson, structuredCall, validateSchema } from '../src/build/structured.js';
import { checkArchitecture, checkTasks, findCycle, isTestFile, isWeakDoneWhen, topologicalOrder } from '../src/build/checks.js';
import { BuildOrchestrator, TaskBudget, claimsTestWrong, failingTestNames, extractErrorLines, testOwnedCompileErrors } from '../src/build/orchestrator.js';
import { BuildStore } from '../src/build/store.js';
import { ARCHITECTURE_SCHEMA, TASKS_SCHEMA } from '../src/build/schemas.js';
import { chooseTemplate, misplacedFiles, packageNameFor } from '../src/build/templates.js';
import { parseJUnitXml } from '../src/build/junit.js';

const temporaryDirectories = [];
async function tempDir() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'argali-build-'));
  temporaryDirectories.push(directory);
  return directory;
}
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('structured calls', () => {
  it('validates the schema subset', () => {
    const errors = validateSchema(TASKS_SCHEMA, { tasks: [{ id: 'T1', title: 'x', module: 'm', files: [], depends_on: [], description: 'd' }] });
    assert.deepEqual(errors.sort(), ['$.tasks[0].done_when is required', '$.tasks[0].files needs at least 1 item(s)']);
    assert.deepEqual(validateSchema({ type: 'string', enum: ['a'] }, 'b'), ['$ must be one of "a"']);
  });

  it('extracts JSON from fenced or chatty replies', () => {
    assert.deepEqual(extractJson('Sure!\n```json\n{"a": {"b": "}"}}\n```'), { a: { b: '}' } });
    assert.deepEqual(extractJson('<think>hmm</think>{"x":1}'), { x: 1 });
    assert.throws(() => extractJson('no json here'), /no JSON/u);
  });

  it('sends schema and semantic errors back and retries', async () => {
    const replies = ['not json', '{"n": "x"}', '{"n": 3}', '{"n": 4}'];
    const seen = [];
    const client = {
      model: 'fake',
      async chat(request) {
        seen.push(structuredClone({ format: request.format, messages: request.messages }));
        return { role: 'assistant', content: replies[seen.length - 1], stats: { promptTokens: 10, outputTokens: 2 } };
      },
    };
    const schema = { type: 'object', properties: { n: { type: 'integer' } }, required: ['n'] };
    const result = await structuredCall(client, {
      system: 's',
      user: 'u',
      schema,
      maxAttempts: 4,
      check: (value) => (value.n % 2 ? ['n must be even'] : []),
    });
    assert.equal(result.value.n, 4);
    assert.equal(result.attempts, 4);
    assert.deepEqual(seen[0].format, schema);
    assert.match(seen[2].messages.at(-1).content, /\$\.n must be a integer/u);
    assert.match(seen[3].messages.at(-1).content, /n must be even/u);
    assert.equal(result.stats.promptTokens, 40);
  });

  it('aborts a reply that degenerates into whitespace and retries without reasoning', async () => {
    const thinkFlags = [];
    let calls = 0;
    const client = {
      model: 'fake',
      async chat({ onText, signal, think }) {
        calls += 1;
        thinkFlags.push(think);
        if (calls === 1) {
          onText('{"a": 1');
          for (let index = 0; index < 100 && !signal.aborted; index += 1) onText('          ');
          throw new Error('aborted');
        }
        return { role: 'assistant', content: '{"a": 1}' };
      },
    };
    const reasons = [];
    const result = await structuredCall(client, {
      system: 's', user: 'u', think: true,
      schema: { type: 'object', required: ['a'] },
      onDegenerate: (reason) => reasons.push(reason),
    });
    assert.deepEqual(result.value, { a: 1 });
    assert.deepEqual(thinkFlags, [true, false]);
    assert.match(reasons[0], /endless whitespace/u);
  });

  it('retries without reasoning when a thinking model returns no answer, keeping its analysis', async () => {
    const thinkFlags = [];
    let lastMessages;
    const client = {
      model: 'fake',
      async chat({ think, onThinking, messages }) {
        thinkFlags.push(think);
        lastMessages = structuredClone(messages);
        if (think) {
          onThinking('X plays 0, 2, 4; O plays 1, 3, 5: nobody has three in a row, so the test is wrong.');
          throw new Error('Ollama returned an empty final response');
        }
        return { role: 'assistant', content: '{"a": 1}' };
      },
    };
    const result = await structuredCall(client, { system: 's', user: 'u', think: true, schema: { type: 'object', required: ['a'] } });
    assert.deepEqual(result.value, { a: 1 });
    assert.deepEqual(thinkFlags, [true, false]);
    assert.match(lastMessages.at(-1).content, /Your analysis so far was:\nX plays 0, 2, 4/u);
  });

  it('gives up after the attempt limit', async () => {
    const client = { model: 'fake', async chat() { return { role: 'assistant', content: '{}' }; } };
    await assert.rejects(structuredCall(client, { system: 's', user: 'u', schema: { type: 'object', required: ['a'] }, maxAttempts: 2 }), /after 2 attempts/u);
  });
});

describe('JUnit reports', () => {
  it('extracts failing tests with message and location', () => {
    const xml = `<testsuite><testcase name="testOk" classname="com.x.GameTest"/><testcase name="testWin" classname="com.x.GameTest" time="0"><failure message="java.lang.AssertionError: expected:&lt;O&gt; but was:&lt;null&gt;" type="java.lang.AssertionError">java.lang.AssertionError: expected
\tat org.junit.Assert.fail(Assert.java:89)
\tat com.x.GameTest.testWin(GameTest.kt:38)
</failure></testcase></testsuite>`;
    assert.deepEqual(parseJUnitXml(xml), [{ test: 'GameTest.testWin', message: 'java.lang.AssertionError: expected:<O> but was:<null>', location: 'com.x.GameTest.testWin(GameTest.kt:38)' }]);
  });
});

describe('templates', () => {
  it('chooses the Android template from the task and rejects files outside its source folders', async () => {
    const template = await chooseTemplate('A tic-tac-toe game for Android in Kotlin');
    assert.equal(template.name, 'android-compose');
    assert.equal(await chooseTemplate('A Python command-line tool'), undefined);
    const values = { appName: 'Tic Tac Toe', packageName: packageNameFor('Tic Tac Toe') };
    assert.equal(values.packageName, 'com.example.tictactoe');
    assert.deepEqual(misplacedFiles(['GameLogic.kt', 'app/src/main/java/com/example/tictactoe/Game.kt', 'app/src/test/java/com/example/tictactoe/GameTest.kt', 'app/build.gradle.kts'], template.rules, values), ['GameLogic.kt']);
  });
});

describe('plan checks', () => {
  const brief = {
    features: [{ id: 'F1', name: 'Add', description: '' }],
    acceptance_criteria: [{ id: 'AC1', text: 'adds', verify: 'test' }, { id: 'AC2', text: 'lists', verify: 'test' }],
  };

  it('finds cycles and orders dependencies first', () => {
    assert.deepEqual(findCycle(new Map([['a', ['b']], ['b', ['a']]])), ['a', 'b', 'a']);
    assert.equal(findCycle(new Map([['a', ['b']], ['b', []]])), undefined);
    const ordered = topologicalOrder([{ id: 'T2', d: ['T1'] }, { id: 'T1', d: [] }], (item) => item.id, (item) => item.d);
    assert.deepEqual(ordered.map((item) => item.id), ['T1', 'T2']);
  });

  it('reports uncovered requirements, unknown deps, shared files and cycles', () => {
    const architecture = {
      modules: [
        { name: 'store', files: ['store.py'], depends_on: ['cli'], covers: ['F1', 'AC1'] },
        { name: 'cli', files: ['store.py'], depends_on: ['store', 'ghost'], covers: [] },
      ],
    };
    const issues = checkArchitecture(brief, architecture, { store: { interface: [{}] } });
    const text = issues.map((item) => `${item.severity}:${item.problem}`).join('\n');
    assert.match(text, /major:Acceptance criterion AC2/u);
    assert.match(text, /unknown module "ghost"/u);
    assert.match(text, /also owned by module store/u);
    assert.match(text, /blocker:Dependency cycle/u);
    assert.match(text, /major:has no contract/u);
  });

  it('flags test-only modules, over-claiming modules and weak done_when', () => {
    const wide = { features: [{ id: 'F1' }, { id: 'F2' }], acceptance_criteria: [{ id: 'AC1' }, { id: 'AC2' }] };
    const architecture = {
      modules: [
        { name: 'cli', files: ['cli.py'], depends_on: [], covers: ['F1', 'F2', 'AC1', 'AC2'] },
        { name: 'core', files: ['core.py'], depends_on: [], covers: ['F1'] },
        { name: 'tests_core', files: ['tests/test_core.py'], depends_on: ['core'], covers: [] },
      ],
    };
    const text = checkArchitecture(wide, architecture).map((item) => `${item.where}: ${item.problem}`).join('\n');
    assert.match(text, /module tests_core: contains only test files/u);
    assert.match(text, /module cli: covers every feature/u);
    assert.equal(isTestFile('tests/test_core.py'), true);
    assert.equal(isTestFile('src/app.test.ts'), true);
    assert.equal(isTestFile('src/contest.py'), false);
    assert.equal(isWeakDoneWhen('storage.py is created'), true);
    assert.equal(isWeakDoneWhen('pytest tests/test_storage.py passes'), false);
  });

  it('validates task lists', () => {
    const architecture = { modules: [{ name: 'a' }, { name: 'b' }] };
    const errors = checkTasks([{ id: 'T1', module: 'a', files: ['x'], depends_on: ['T9'] }], architecture);
    assert.deepEqual(errors, ['Task T1 depends on unknown task "T9"', 'Module b has no task']);
  });
});

/** A fake planner/critic that answers by phase, like a scripted model. */
function scriptedModel(overrides = {}) {
  const calls = [];
  const replies = {
    intake: {
      summary: 'A todo CLI',
      project_type: 'Python CLI app',
      assumptions: ['single user'],
      questions: [{ question: 'Storage?', options: ['JSON file', 'SQLite'], recommended: 'JSON file' }],
      proposed_features: [
        { name: 'Add tasks', description: 'add', priority: 'must' },
        { name: 'Colors', description: 'colored output', priority: 'nice' },
      ],
    },
    brief: {
      title: 'Todo CLI',
      summary: 'Manage todos',
      features: [{ id: 'F1', name: 'Add tasks', description: 'add' }],
      acceptance_criteria: [{ id: 'AC1', text: 'todo add stores a task', verify: 'pytest tests/test_store.py' }],
      constraints: ['Python 3, JSON storage'],
      out_of_scope: ['Colors'],
    },
    architecture: {
      overview: 'CLI over a JSON store',
      stack: { language: 'Python', frameworks: [], test_framework: 'pytest', run_command: 'python -m todo', test_command: 'python3 -m pytest -q' },
      modules: [
        { name: 'store', responsibility: 'persist tasks', files: ['todo/store.py', 'tests/test_store.py'], depends_on: [], covers: ['F1', 'AC1'] },
        { name: 'cli', responsibility: 'commands', files: ['todo/__main__.py'], depends_on: ['store'], covers: [] },
      ],
      data_flow: ['cli -> store'],
      test_strategy: 'pytest per module',
      risks: [],
    },
    architectureRevised: null,
    contract: (name) => ({ module: name, purpose: `${name} module`, interface: [{ name: 'f', kind: 'function', signature: `def ${name}_f() -> None`, description: 'd', errors: [] }], examples: [] }),
    critique: { checks: [{ id: 'C1', pass: true, evidence: 'ok' }], issues: [], verdict: 'pass' },
    briefCheck: { problems: [] },
    contractCheck: { problems: [] },
    testReview: { problems: [] },
    arbitration: { verdict: 'test_wrong', reasoning: 'testCheckWin: moves 0..5 alternate X and O, so nobody has three in a row', fix: 'expect null, then make a real winning sequence' },
    tasks: {
      tasks: [
        { id: 'T2', title: 'CLI', module: 'cli', files: ['todo/__main__.py'], depends_on: ['T1'], description: 'd', done_when: 'tests pass' },
        { id: 'T1', title: 'Store', module: 'store', files: ['todo/store.py', 'tests/test_store.py'], depends_on: [], description: 'd', done_when: 'tests pass' },
      ],
    },
    ...overrides,
  };
  return {
    model: 'fake:1b',
    calls,
    async chat({ messages }) {
      const user = messages.find((message) => message.role === 'user').content;
      let phase;
      if (user.startsWith('Task from the user')) phase = 'intake';
      else if (user.startsWith('Write the project brief')) phase = 'brief';
      else if (user.startsWith('Revise the architecture')) phase = 'architectureRevised';
      else if (user.startsWith('Design the architecture')) phase = 'architecture';
      else if (user.startsWith('Write the interface contract')) phase = 'contract';
      else if (user.startsWith('Review this plan')) phase = 'critique';
      else if (user.startsWith('Break the approved plan')) phase = 'tasks';
      else if (user.startsWith('Check this project brief')) phase = 'briefCheck';
      else if (user.startsWith('One developer will write tests')) phase = 'contractCheck';
      else if (/^Task T\d+: /u.test(user) && user.includes('Failing checks:')) phase = 'arbitration';
      else if (user.startsWith('Check these unit tests')) phase = 'testReview';
      calls.push({ phase, user });
      let reply = replies[phase];
      if (phase === 'contract') reply = replies.contract(/module "([^"]+)"/u.exec(user)[1]);
      if (phase === 'architectureRevised') reply = replies.architectureRevised ?? replies.architecture;
      if (typeof reply === 'function' && phase !== 'contract') reply = reply(calls.filter((call) => call.phase === phase).length);
      return { role: 'assistant', content: JSON.stringify(reply), stats: { promptTokens: 100, outputTokens: 50 } };
    },
  };
}

describe('build orchestrator', () => {
  it('runs intake to a dependency-ordered plan and writes every artifact', async () => {
    const workspace = await tempDir();
    const model = scriptedModel();
    const statuses = [];
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: model }, io: { status: (text) => statuses.push(text), info() {} }, autoApprove: true });
    const state = await orchestrator.start('make a todo CLI');
    assert.equal(state.phase, 'implement');
    const store = new BuildStore(workspace);
    const plan = await store.readJson('plan.json');
    assert.deepEqual(plan.tasks.map((task) => task.id), ['T1', 'T2']);
    assert.equal(plan.tasks[0].status, 'pending');
    assert.match(await store.readText('brief.md'), /\*\*AC1\*\* todo add stores a task/u);
    assert.match(await store.readText('architecture.md'), /### store/u);
    assert.match(await store.readText('contracts/store.md'), /def store_f\(\) -> None/u);
    assert.match(await store.readText('reviews/plan-1.md'), /PASS/u);
    assert.match(await store.readText('decisions.md'), /Plan decomposed into 2 tasks/u);
    const intake = await store.readJson('intake.json');
    assert.deepEqual(intake.answers, [{ question: 'Storage?', answer: 'JSON file' }]);
    assert.deepEqual(intake.selected.map((feature) => feature.name), ['Add tasks']);
    const log = (await readFile(path.join(store.directory, 'log.jsonl'), 'utf8')).trim().split('\n');
    assert.ok(log.length >= 6);
    assert.ok(statuses.includes('Build: contract for store'));
    // Contracts are written in dependency order: store before cli.
    const contractCalls = model.calls.filter((call) => call.phase === 'contract').map((call) => /module "([^"]+)"/u.exec(call.user)[1]);
    assert.deepEqual(contractCalls, ['store', 'cli']);
  });

  it('revises the architecture when the review finds blocking issues', async () => {
    const workspace = await tempDir();
    let reviews = 0;
    const model = scriptedModel({
      critique: () => {
        reviews += 1;
        return reviews === 1
          ? { checks: [{ id: 'C1', pass: false, evidence: 'AC1 not covered' }], issues: [{ severity: 'major', where: 'architecture', problem: 'AC1 is not covered', fix: 'cover AC1 in store' }], verdict: 'revise' }
          : { checks: [{ id: 'C1', pass: true, evidence: 'ok' }], issues: [], verdict: 'pass' };
      },
    });
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: model }, io: { status() {}, info() {} }, autoApprove: true });
    await orchestrator.start('make a todo CLI');
    const phases = model.calls.map((call) => call.phase);
    assert.equal(phases.filter((phase) => phase === 'critique').length, 2);
    assert.ok(phases.includes('architectureRevised'));
    const revision = model.calls.find((call) => call.phase === 'architectureRevised');
    assert.match(revision.user, /AC1 is not covered/u);
    const store = new BuildStore(workspace);
    assert.match(await store.readText('reviews/plan-1.md'), /REVISE/u);
    assert.match(await store.readText('reviews/plan-2.md'), /PASS/u);
  });

  it('rewrites a contract that a tester and a developer could read differently', async () => {
    const workspace = await tempDir();
    let checks = 0;
    const model = scriptedModel({
      contractCheck: () => {
        checks += 1;
        return { problems: checks === 1 ? [{ where: 'makeMove', problem: 'does not say whose turn it is after a move', fix: 'state that the turn passes from X to O' }] : [] };
      },
    });
    await new BuildOrchestrator({ workspace, clients: { planner: model }, io: { status() {}, info() {} }, autoApprove: true }).start('x');
    const contractCalls = model.calls.filter((call) => call.phase === 'contract');
    // store and cli once, then store again with the reviewer's findings, and cli (it depends on store)
    assert.equal(contractCalls.length, 4);
    assert.match(contractCalls[2].user, /does not say whose turn it is after a move/u);
    assert.equal(checks, 2);
  });

  it('revises a brief that contradicts itself before showing it', async () => {
    const workspace = await tempDir();
    let checks = 0;
    const model = scriptedModel({
      briefCheck: () => {
        checks += 1;
        return { problems: checks === 1 ? [{ where: 'out of scope', problem: 'loading saved data is needed to list it', fix: 'move it into F1' }] : [] };
      },
    });
    await new BuildOrchestrator({ workspace, clients: { planner: model }, io: { status() {}, info() {} }, autoApprove: true }).start('x');
    const briefs = model.calls.filter((call) => call.phase === 'brief');
    assert.equal(briefs.length, 2);
    assert.match(briefs[1].user, /loading saved data is needed/u);
    assert.equal(checks, 1);
  });

  it('applies human feedback at the gates and can resume after an interruption', async () => {
    const workspace = await tempDir();
    const model = scriptedModel();
    const approvals = [];
    const io = {
      status() {},
      info() {},
      async choose(question, options) {
        return options[1];
      },
      async pickFeatures() {
        return [0, 1];
      },
      async approve(title) {
        approvals.push(title);
        return approvals.length === 1 ? { feedback: 'also support due dates' } : { approved: true };
      },
    };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: model }, io });
    await orchestrator.start('make a todo CLI');
    const briefCalls = model.calls.filter((call) => call.phase === 'brief');
    assert.equal(briefCalls.length, 2);
    assert.match(briefCalls[1].user, /also support due dates/u);
    const intake = await new BuildStore(workspace).readJson('intake.json');
    assert.equal(intake.answers[0].answer, 'SQLite');
    assert.equal(intake.selected.length, 2);

    // Simulate an interruption at the review phase, then resume.
    const store = new BuildStore(workspace);
    const state = await store.state();
    state.phase = 'decompose';
    await store.saveState(state);
    const resumed = await new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io, autoApprove: true }).resume();
    assert.equal(resumed.phase, 'implement');
  });

  it('rejects architectures with blocking structural problems before review', async () => {
    const workspace = await tempDir();
    const good = {
      overview: 'o',
      stack: { language: 'Python', frameworks: [], test_framework: 'pytest', run_command: 'r', test_command: 't' },
      modules: [{ name: 'store', responsibility: 'r', files: ['s.py'], depends_on: [], covers: ['F1', 'AC1'] }],
      data_flow: [],
      test_strategy: 's',
      risks: [],
    };
    // store <-> b: a dependency cycle, which the automatic check rejects inside the structured call.
    const bad = { ...good, modules: [{ ...good.modules[0], depends_on: ['b'] }, { ...good.modules[0], name: 'b', files: ['b.py'], depends_on: ['store'] }] };
    let architectureCalls = 0;
    const model = scriptedModel({
      architecture: () => {
        architectureCalls += 1;
        return architectureCalls === 1 ? bad : good;
      },
      tasks: { tasks: [{ id: 'T1', title: 'Store', module: 'store', files: ['s.py'], depends_on: [], description: 'd', done_when: 'ok' }] },
    });
    await new BuildOrchestrator({ workspace, clients: { planner: model }, io: { status() {}, info() {} }, autoApprove: true }).start('x');
    assert.equal(architectureCalls, 2);
    assert.deepEqual(validateSchema(ARCHITECTURE_SCHEMA, good), []);
  });
});

describe('build loop', () => {
  function fakeExecutor({ results, files }) {
    const prompts = [];
    const commands = [];
    let snapshots = 0;
    return {
      prompts,
      commands,
      allowed: [],
      setAllowedCommands(list) {
        this.allowed = list;
      },
      async runAgent(prompt) {
        prompts.push(prompt);
        return 'done';
      },
      async runCommand(command) {
        commands.push(command);
        const next = results.shift() ?? { exitCode: 0, output: 'ok' };
        return { timedOut: false, ...next };
      },
      async snapshot() {
        snapshots += 1;
        return `c${snapshots}`;
      },
      async diff() {
        return '+def store_f(): return None';
      },
      async readFile(file) {
        return files[file];
      },
    };
  }

  it('implements tasks with verification, review feedback, blocking and a report', async () => {
    const workspace = await tempDir();
    let taskReviews = 0;
    const model = scriptedModel();
    const originalChat = model.chat.bind(model);
    model.chat = async (request) => {
      const user = request.messages.find((message) => message.role === 'user').content;
      if (user.startsWith('Review the change made for task')) {
        taskReviews += 1;
        const verdict = taskReviews === 1
          ? { issues: [{ severity: 'major', file: 'todo/store.py', problem: 'returns a hard-coded list', fix: 'read the JSON file' }], verdict: 'revise' }
          : { issues: [], verdict: 'pass' };
        return { role: 'assistant', content: JSON.stringify(verdict) };
      }
      return originalChat(request);
    };
    const executor = fakeExecutor({
      files: { 'todo/store.py': 'def f():\n    return 1\n', 'tests/test_store.py': 'def test_store():\n    assert True\n', 'todo/__main__.py': 'raise NotImplementedError\n' },
      results: [
        { exitCode: 1, output: 'FAILED test_store' }, // T1 attempt 1
        { exitCode: 0, output: '1 passed' }, // T1 attempt 2 -> review asks for a fix
        { exitCode: 0, output: '1 passed' }, // T1 attempt 3 -> done
        { exitCode: 0, output: 'ok' }, // T2 attempts fail on the placeholder
        { exitCode: 0, output: 'ok' },
        { exitCode: 0, output: 'ok' },
        { exitCode: 0, output: 'all passed' }, // integration
      ],
    });
    const events = [];
    const io = { status() {}, info: (text) => events.push(text), taskDone: (task) => events.push(`${task.id}:${task.status}`) };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: model }, io, autoApprove: true, executor });
    const state = await orchestrator.start('make a todo CLI');
    assert.equal(state.phase, 'done');
    const store = new BuildStore(workspace);
    const plan = await store.readJson('plan.json');
    const [t1, t2] = plan.tasks;
    assert.equal(t1.status, 'done');
    assert.equal(t1.attempts, 3);
    assert.equal(t2.status, 'blocked');
    assert.equal(t2.attempts, 3);
    assert.match(executor.prompts[1], /FAILED test_store/u);
    assert.match(executor.prompts[2], /returns a hard-coded list/u);
    assert.match(executor.prompts[4], /placeholder \(raise NotImplementedError\)/u);
    assert.equal(taskReviews, 1);
    assert.ok(executor.allowed.includes('python3 -m pytest -q'));
    assert.deepEqual(events.filter((item) => /^T\d:(done|blocked)$/u.test(item)), ['T1:done', 'T2:blocked']);
    const report = await store.readText('report.md');
    assert.match(report, /\*\*passed\*\*/u);
    assert.match(report, /1 done, 1 blocked/u);
    assert.match(report, /- \[ \] AC1 todo add stores a task/u);
  });

  it('asks the user when a task is stuck and applies a hint', async () => {
    const workspace = await tempDir();
    const executor = fakeExecutor({
      files: { 'todo/store.py': 'x = 1', 'tests/test_store.py': 'y = 1', 'todo/__main__.py': 'z = 1' },
      results: [{ exitCode: 1, output: 'E1' }, { exitCode: 1, output: 'E2' }, { exitCode: 1, output: 'E3' }],
    });
    const escalations = [];
    const io = {
      status() {},
      info() {},
      async approve() {
        return { approved: true };
      },
      async escalate(task) {
        escalations.push(task.id);
        return { action: 'hint', hint: 'use json.load' };
      },
    };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io, executor, taskReview: false });
    await orchestrator.start('make a todo CLI');
    assert.deepEqual(escalations, ['T1']);
    assert.match(executor.prompts[3], /Hint from the user: use json\.load/u);
    const plan = await new BuildStore(workspace).readJson('plan.json');
    assert.equal(plan.tasks[0].status, 'done');
  });

  it('deploys after green tests and records on-device acceptance results', async () => {
    const workspace = await tempDir();
    const model = scriptedModel({
      architecture: {
        overview: 'Android app',
        stack: { language: 'Kotlin', frameworks: ['Android', 'Jetpack Compose'], test_framework: 'JUnit', run_command: './gradlew assembleDebug', test_command: './gradlew testDebugUnitTest', deploy_command: './gradlew installDebug' },
        modules: [
          { name: 'store', responsibility: 'game', files: ['todo/store.py', 'tests/test_store.py'], depends_on: [], covers: ['F1', 'AC1'] },
          { name: 'cli', responsibility: 'ui', files: ['todo/__main__.py'], depends_on: ['store'], covers: [] },
        ],
        data_flow: [],
        test_strategy: 'unit',
        risks: [],
      },
    });
    const executor = fakeExecutor({ files: { 'todo/store.py': 'x', 'tests/test_store.py': 'def test_store():\n    assert True\n', 'todo/__main__.py': 'z' }, results: [] });
    executor.runAgent = async (prompt) => {
      executor.prompts.push(prompt);
      return prompt.startsWith('The app') ? 'Checked.\nAC1: PASS - added a task, list shows it\n' : 'done';
    };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: model }, io: { status() {}, info() {} }, autoApprove: true, executor, taskReview: false });
    const state = await orchestrator.start('make an app');
    assert.ok(executor.commands.includes('./gradlew installDebug'));
    assert.ok(executor.allowed.includes('adb shell input tap'));
    assert.deepEqual(state.result.accepted, 1);
    const report = await new BuildStore(workspace).readText('report.md');
    assert.match(report, /- \[x\] AC1 .*\n.*\n.*On device:_ PASS - added a task/u);
  });

  it('separates test author and coder, rewrites wrong tests, then falls back and stops when a foundation is blocked', async () => {
    const workspace = await tempDir();
    const sameError = { exitCode: 1, output: 'GameTest > testCheckWin FAILED\n    java.lang.AssertionError: expected:<O> but was:<null>\nBUILD FAILED in 3s' };
    const files = { 'todo/store.py': 'x', 'tests/test_store.py': 'def test_store():\n    assert True\n', 'todo/__main__.py': 'z' };
    const executor = fakeExecutor({ files, results: Array.from({ length: 30 }, () => sameError) });
    executor.fallbackModel = 'big:14b';
    executor.coderModel = 'fake:1b';
    const locks = [];
    executor.lockFiles = (paths) => locks.push(paths.join(','));
    const fallbackFlags = [];
    executor.runAgent = async (prompt, options) => {
      executor.prompts.push(prompt);
      fallbackFlags.push(Boolean(options?.fallback || options?.testAuthor));
      files['todo/store.py'] = `x${executor.prompts.length}`; // every run changes the code
      return 'done';
    };
    const warnings = [];
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io: { status() {}, info() {}, warn: (text) => warnings.push(text) }, autoApprove: true, executor, taskReview: false, maxTaskRuns: 30 });
    await assert.rejects(orchestrator.start('make a todo CLI'), (error) => error.buildStopped && /Build stopped at T1/u.test(error.message) && /1 task\(s\) depend on it/u.test(error.message));
    // author, coder x2, author rewrite, coder x2, fallback coder x2
    // author, coder x2, correction of the disputed case, coder x2, then deletion of the still-disputed case
    assert.deepEqual(fallbackFlags.slice(0, 7), [true, false, false, true, false, false, true]);
    assert.match(executor.prompts[6], /Delete these test cases entirely; they were corrected once and are still disputed: testCheckWin\./u);
    assert.match(executor.prompts[0], /Write ONLY the unit tests for task T1/u);
    assert.match(executor.prompts[1], /already written and locked/u);
    assert.match(executor.prompts[2], /Errors to fix first:\n[\s\S]*?AssertionError: expected:<O> but was:<null>/u);
    assert.match(executor.prompts[3], /found these test cases wrong: testCheckWin\.\nReasoning: testCheckWin: moves 0\.\.5 alternate/u);
    assert.ok(locks.includes('tests/test_store.py'));
    const plan = await new BuildStore(workspace).readJson('plan.json');
    assert.equal(plan.tasks[0].status, 'blocked');
    assert.equal(plan.tasks[0].testsAuthoredBy, 'big:14b');
    assert.equal(plan.tasks[0].fallbackModel, 'big:14b');
    assert.match(warnings[0], /depend on it/u);
    assert.equal((await new BuildStore(workspace).state()).phase, 'implement');
  });


  it('gives the fallback model its attempts when the coder fails with different errors each time', async () => {
    const workspace = await tempDir();
    const errors = ['e: A.kt:1:1 Unresolved reference a', 'e: A.kt:2:1 Unresolved reference b', 'e: A.kt:3:1 Unresolved reference c'].map((output) => ({ exitCode: 1, output }));
    const executor = fakeExecutor({ files: { 'todo/store.py': 'x', 'tests/test_store.py': 'def test_store():\n    assert True\n', 'todo/__main__.py': 'z' }, results: [...errors, { exitCode: 0, output: 'ok' }] });
    executor.fallbackModel = 'big:14b';
    executor.coderModel = 'fake:1b';
    const flags = [];
    executor.runAgent = async (prompt, options) => {
      executor.prompts.push(prompt);
      flags.push(Boolean(options?.fallback || options?.testAuthor));
      return 'done';
    };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io: { status() {}, info() {} }, autoApprove: true, executor, taskReview: false });
    await orchestrator.start('make a todo CLI');
    const plan = await new BuildStore(workspace).readJson('plan.json');
    assert.equal(plan.tasks[0].status, 'done');
    // test author, coder x3 (different errors), then the fallback succeeds
    assert.deepEqual(flags.slice(0, 5), [true, false, false, false, true]);
  });
});

describe('testOwnedCompileErrors', () => {
  const tests = ['app/src/test/java/com/example/BoardTest.kt'];
  const output = [
    "e: file:///work/app/src/test/java/com/example/BoardTest.kt:21:9 Unresolved reference 'assertThrows'.",
    "e: file:///work/app/src/test/java/com/example/BoardTest.kt:30:5 Unresolved reference 'Board'.",
    "e: file:///work/app/src/main/java/com/example/Game.kt:3:1 Unresolved reference 'foo'.",
  ].join('\n');

  it('blames the test for unknown names but the code for contract names', () => {
    const owned = testOwnedCompileErrors(extractErrorLines(output), tests, 'class Board(val cells: List<Player?>)');
    assert.deepEqual(owned, ["e: BoardTest.kt:21:9 Unresolved reference 'assertThrows'."]);
  });

  it('ignores errors outside the test files', () => {
    assert.deepEqual(testOwnedCompileErrors(["e: Game.kt:3:1 Unresolved reference 'foo'."], tests, ''), []);
  });
});

describe('addMissingTestImports', () => {
  it('adds JUnit assertions and annotations a Kotlin test uses', async () => {
    const { addMissingTestImports } = await import('../src/build/autofix.js');
    const source = 'package a\n\nimport org.junit.Assert.assertEquals\nimport org.junit.Test\n\nclass T {\n  @Test fun t() {\n    assertTrue(true)\n    assertEquals(1, 1)\n    assertThrows(IllegalArgumentException::class.java) { error("x") }\n    assertFailsWith<IllegalStateException> { error("y") }\n  }\n  private fun assertWinner(x: Int) {}\n}\n';
    const { content, added } = addMissingTestImports('T.kt', source);
    assert.deepEqual(added, ['import kotlin.test.assertFailsWith', 'import org.junit.Assert.assertThrows', 'import org.junit.Assert.assertTrue']);
    assert.match(content, /import org\.junit\.Test\nimport kotlin\.test\.assertFailsWith/u);
    assert.deepEqual(addMissingTestImports('T.kt', content).added, []);
  });

  it('respects wildcard imports and leaves other languages alone', async () => {
    const { addMissingTestImports } = await import('../src/build/autofix.js');
    assert.deepEqual(addMissingTestImports('T.kt', 'import org.junit.Assert.*\nimport org.junit.Test\n@Test fun t() { assertTrue(true) }').added, []);
    assert.deepEqual(addMissingTestImports('t.go', 'assertTrue(x)').added, []);
    assert.deepEqual(addMissingTestImports('test_a.py', 'def test_a():\n    with pytest.raises(ValueError): pass\n').added, ['import pytest']);
  });
});

describe('termination guarantees', () => {
  const baseFiles = () => ({ 'todo/store.py': 'x', 'tests/test_store.py': 'def test_store():\n    assert True\n', 'todo/__main__.py': 'z' });

  function hostileExecutor(files, outputs) {
    let call = 0;
    const runs = [];
    return {
      prompts: [],
      commands: [],
      allowed: [],
      runs,
      fallbackModel: 'big:14b',
      coderModel: 'fake:1b',
      setAllowedCommands() {},
      lockFiles() {},
      async runAgent(prompt, options) {
        this.prompts.push(prompt);
        runs.push(options?.fallback ? 'fallback' : 'coder');
        // Every run changes the code and claims the test is wrong.
        files['todo/store.py'] = `x${this.prompts.length % 2}`;
        return 'The test is wrong: it expects the impossible.';
      },
      async runCommand(command) {
        this.commands.push(command);
        call += 1;
        return { timedOut: false, exitCode: 1, output: outputs(call) };
      },
      async snapshot() {
        return 'c1';
      },
      async diff() {
        return '';
      },
      async readFile(file) {
        return files[file];
      },
    };
  }

  it('stops a task within its run budget even when every model misbehaves', async () => {
    const workspace = await tempDir();
    const files = baseFiles();
    // Different error every time (no "same error twice"), the arbiter always blames the test, the coder always blames the test.
    const executor = hostileExecutor(files, (call) => `GameTest > case${call} FAILED\n    java.lang.AssertionError: expected:<${call}> but was:<0>`);
    const model = scriptedModel();
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: model }, io: { status() {}, info() {}, warn() {} }, autoApprove: true, executor, taskReview: false, maxTaskRuns: 9 });
    await assert.rejects(orchestrator.start('make a todo CLI'), (error) => error.buildStopped);
    const plan = await new BuildStore(workspace).readJson('plan.json');
    assert.equal(plan.tasks[0].status, 'blocked');
    const modelRuns = executor.prompts.length + model.calls.filter((item) => ['arbitration', 'testReview'].includes(item.phase)).length;
    assert.ok(modelRuns <= 9, `ran ${modelRuns} model runs`);
    assert.match(plan.tasks[0].blockedReason, /model runs/u);
  });

  it('notices a ping-pong between two states and stops instead of cycling', async () => {
    const workspace = await tempDir();
    const files = baseFiles();
    // The code alternates between two versions and so does the error: A, B, A, B ...
    const executor = hostileExecutor(files, (call) => `GameTest > t FAILED\n    java.lang.AssertionError: expected:<1> but was:<${call % 2}>`);
    executor.runAgent = async function (prompt, options) {
      this.prompts.push(prompt);
      this.runs.push(options?.fallback ? 'fallback' : 'coder');
      files['todo/store.py'] = `x${this.prompts.length % 2}`;
      return 'done';
    };
    executor.fallbackModel = undefined;
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel({ arbitration: { verdict: 'code_wrong', reasoning: 'code', fix: 'fix code' } }) }, io: { status() {}, info() {}, warn() {} }, autoApprove: true, executor, taskReview: false, maxTaskRuns: 50 });
    await assert.rejects(orchestrator.start('make a todo CLI'), (error) => error.buildStopped);
    // test author is not used without a fallback model; coder: A, B, A(seen) -> stop
    assert.ok(executor.prompts.length <= 3, `ran ${executor.prompts.length} coder runs`);
  });

  it('reviews new tests against the contract before coding and has the author fix them', async () => {
    const workspace = await tempDir();
    const files = baseFiles();
    const executor = hostileExecutor(files, () => 'ok');
    executor.runCommand = async () => ({ timedOut: false, exitCode: 0, output: 'ok' });
    executor.runAgent = async function (prompt) {
      this.prompts.push(prompt);
      return 'done';
    };
    const model = scriptedModel({ testReview: { problems: [{ test: 'test_win', problem: 'moves alternate, so X has no line', fix: 'expect no winner' }] } });
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: model }, io: { status() {}, info() {} }, autoApprove: true, executor, taskReview: false });
    await orchestrator.start('make a todo CLI');
    assert.match(executor.prompts[0], /Write ONLY the unit tests for task T1/u);
    assert.match(executor.prompts[1], /checked the tests against the contract and found:\n- test_win: moves alternate/u);
    // The coder sees the current files in its prompt.
    assert.match(executor.prompts[2], /# Current content of this task's files[\s\S]*--- tests\/test_store.py ---\ndef test_store/u);
  });

  it('TaskBudget refuses runs past the count or the time limit', () => {
    let now = 0;
    const budget = new TaskBudget({ maxRuns: 2, maxMs: 1_000, now: () => now });
    budget.spend('coder');
    budget.spend('arbiter');
    assert.throws(() => budget.spend('coder'), /2 model runs for this task \(1 coder, 1 arbiter\)/u);
    const timed = new TaskBudget({ maxRuns: 10, maxMs: 1_000, now: () => now });
    now = 1_000;
    assert.throws(() => timed.spend('coder'), /time limit/u);
  });

  it('recognizes a coder blaming the tests', () => {
    assert.ok(claimsTestWrong('The test is wrong: the board has 10 cells.'));
    assert.ok(claimsTestWrong('I think this test seems incorrect because X never wins.'));
    assert.ok(claimsTestWrong('There is an impossible expectation in BoardTest.'));
    assert.ok(!claimsTestWrong('Implemented Board; all tests pass.'));
    assert.ok(!claimsTestWrong('Fixed the wrong index in Board.winner; tests pass.'));
  });
});

describe('slow prompt warning', () => {
  it('warns once per model when re-reading the conversation dominates an attempt', async () => {
    const workspace = await tempDir();
    const warnings = [];
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io: { warn: (text) => warnings.push(text) }, autoApprove: true });
    const slow = { model: 'big:35b', calls: 21, promptTokens: 180_486, promptMs: 336_847, wallMs: 446_503 };
    orchestrator._warnSlowPrompt(slow);
    orchestrator._warnSlowPrompt(slow);
    orchestrator._warnSlowPrompt({ model: 'small:9b', calls: 21, promptTokens: 180_000, promptMs: 20_000, wallMs: 200_000 });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /big:35b spent 75% of the attempt processing prompts \(21 steps, 180486 prompt tokens at 536 tok\/s\)\. The server likely cannot cache/u);
    // A cached prompt (fast rate) gets a different explanation.
    orchestrator._warnSlowPrompt({ model: 'mid:9b', calls: 42, promptTokens: 428_725, promptMs: 144_289, wallMs: 274_560 });
    assert.match(warnings[1], /mid:9b .*at 2971 tok\/s\)\. The prompt is cached, but each of the 42 steps still sends about 10208 tokens/u);
  });

  it('moves test files created outside the task to quarantine', async () => {
    const workspace = await tempDir();
    const { mkdir: makeDir, writeFile: write, access } = await import('node:fs/promises');
    await makeDir(path.join(workspace, 'tests'), { recursive: true });
    for (const name of ['tests/test_store.py', 'tests/test_later.py', 'tests/test_smoke.py']) await write(path.join(workspace, name), 'x');
    const executor = {
      async changedFiles() {
        return [
          { status: 'A', path: 'tests/test_store.py' },
          { status: 'A', path: 'tests/test_later.py' },
          { status: 'M', path: 'tests/test_smoke.py' },
          { status: 'A', path: 'todo/helper.py' },
        ];
      },
    };
    await write(path.join(workspace, 'tests/test_cli.py'), 'x');
    executor.readFile = async (file) => {
      try {
        return await (await import('node:fs/promises')).readFile(path.join(workspace, file), 'utf8');
      } catch {
        return undefined;
      }
    };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io: { info() {} }, executor });
    const task = { id: 'T1', baseCommit: 'c0', files: ['todo/store.py', 'tests/test_store.py'] };
    // T2's test exists already (written early): it is out of scope for T1 too.
    const plan = { tasks: [task, { id: 'T2', status: 'pending', files: ['todo/cli.py', 'tests/test_cli.py'] }] };
    const stray = await orchestrator._quarantineStrayTests(task, plan);
    assert.deepEqual(stray.sort(), ['tests/test_cli.py', 'tests/test_later.py']);
    await assert.rejects(access(path.join(workspace, 'tests/test_later.py')));
    await access(path.join(workspace, '.argali/build/quarantine/T1/tests/test_later.py'));
    await access(path.join(workspace, 'tests/test_smoke.py'));
  });
});

describe('unowned broken tests', () => {
  it('quarantines a test file named in compiler errors that no task owns', async () => {
    const workspace = await tempDir();
    const { mkdir: makeDir, writeFile: write, access } = await import('node:fs/promises');
    await makeDir(path.join(workspace, 'app/src/test/x'), { recursive: true });
    await write(path.join(workspace, 'app/src/test/x/PlayerTest.kt'), 'broken');
    await write(path.join(workspace, 'app/src/test/x/BoardTest.kt'), 'ok');
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io: { info() {} } });
    const plan = { tasks: [{ id: 'T1', files: ['app/src/main/x/Board.kt', 'app/src/test/x/BoardTest.kt'] }] };
    const moved = await orchestrator._quarantineUnownedBrokenTests(plan.tasks[0], plan, ["e: PlayerTest.kt:21:42 Unresolved reference 'initial'.", "e: BoardTest.kt:3:1 Unresolved reference 'Board'."]);
    assert.deepEqual(moved, ['app/src/test/x/PlayerTest.kt']);
    await access(path.join(workspace, 'app/src/test/x/BoardTest.kt'));
    await access(path.join(workspace, '.argali/build/quarantine/T1/app/src/test/x/PlayerTest.kt'));
  });
});

describe('disputed tests converge', () => {
  it('names failing tests from several runners', () => {
    const output = [
      'Failed tests (from the JUnit reports):',
      '- BoardTest.winnerOwnsDiagonal: java.lang.AssertionError: expected:<O> but was:<null>',
      'FAILED tests/test_store.py::test_add - assert 1 == 2',
      '--- FAIL: TestParse (0.00s)',
      'GameTest > drawIsDetected FAILED',
    ].join('\n');
    assert.deepEqual(failingTestNames(output).sort(), ['TestParse', 'drawIsDetected', 'test_add', 'winnerOwnsDiagonal']);
  });

  it('corrects a disputed test once, then deletes it, and never rewrites the whole file', async () => {
    const workspace = await tempDir();
    const failing = { exitCode: 1, output: 'Failed tests (from the JUnit reports):\n- StoreTest.disputed: java.lang.AssertionError: expected:<1> but was:<2>' };
    const files = { 'todo/store.py': 'x', 'tests/test_store.py': 'def test_store():\n    assert True\n', 'todo/__main__.py': 'z' };
    const executor = {
      prompts: [],
      fallbackModel: 'big:14b',
      coderModel: 'fake:1b',
      setAllowedCommands() {},
      lockFiles() {},
      async runCommand() {
        return { timedOut: false, ...failing };
      },
      async snapshot() {
        return 'c1';
      },
      async diff() {
        return '';
      },
      async readFile(file) {
        return files[file];
      },
    };
    executor.runAgent = async (prompt) => {
      executor.prompts.push(prompt);
      files['todo/store.py'] = `x${executor.prompts.length}`;
      return 'The test is wrong: 1 cannot be expected here.';
    };
    const arbitration = { verdict: 'test_wrong', reasoning: 'disputed expects 1, but the contract gives 2', fix: 'expect 2' };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel({ arbitration }) }, io: { status() {}, info() {}, warn() {} }, autoApprove: true, executor, taskReview: false, maxTaskRuns: 14 });
    await orchestrator.start('make a todo CLI').catch(() => {});
    const corrections = executor.prompts.filter((prompt) => prompt.startsWith('Correct the existing unit tests'));
    assert.ok(corrections.length >= 2, `${corrections.length} corrections`);
    assert.match(corrections[0], /found these test cases wrong: disputed\./u);
    assert.match(corrections[1], /Delete these test cases entirely; they were corrected once and are still disputed: disputed\./u);
    // Only the first write is a full test-writing prompt.
    assert.equal(executor.prompts.filter((prompt) => prompt.startsWith('Write ONLY the unit tests')).length, 1);
    const plan = await new BuildStore(workspace).readJson('plan.json');
    assert.deepEqual(plan.tasks.find((task) => task.id === 'T1').removedTests, ['disputed']);
  });
});

describe('attempt watchdog', () => {
  it('ends an attempt whose model request ignores the abort, and refuses its later tool calls', async () => {
    const { createBuildExecutor } = await import('../src/build/executor.js');
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'watchdog-'));
    let release;
    const hung = new Promise((resolve) => { release = resolve; });
    // A client whose request never finishes and does not listen to the signal.
    const client = {
      model: 'hung-model',
      supportsTools: true,
      async chat() {
        await hung;
        return { role: 'assistant', content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: 'late.txt', content: 'x' } } }] };
      },
    };
    try {
      const executor = createBuildExecutor({ workspace, client, attemptTimeoutMs: 100, watchdogGraceMs: 100, shellAvailable: false, dataDir: path.join(workspace, '.data') });
      const started = Date.now();
      const answer = await executor.runAgent('do it');
      assert.match(answer, /time limit/);
      assert.ok(Date.now() - started < 5_000);
      assert.equal(executor.lastRun.watchdog, true);
      release();
      await new Promise((resolve) => setTimeout(resolve, 100));
      await assert.rejects(readFile(path.join(workspace, 'late.txt'), 'utf8'));
    } finally {
      release();
      await rm(workspace, { recursive: true, force: true });
    }
  });
});

describe('unresolved import autofix', () => {
  it('removes an unused unresolvable import and keeps a used one', async () => {
    const { removeUnresolvedImports, unresolvedImportLocations } = await import('../src/build/autofix.js');
    const content = 'package a\n\nimport androidx.compose.material3.Text\nimport androidx.compose.material3.TextTag\nimport Player\n\nfun f() { Text("x"); val p: Player? = null }\n';
    const output = "e: file:///w/app/src/main/java/a/Screen.kt:4:35 Unresolved reference 'TextTag'.\ne: file:///w/app/src/main/java/a/Screen.kt:5:8 Unresolved reference 'Player'.";
    const locations = unresolvedImportLocations(output);
    assert.deepEqual(locations.map((item) => item.line), [4, 5]);
    const result = removeUnresolvedImports(content, [4, 5]);
    assert.deepEqual(result.removed, ['import androidx.compose.material3.TextTag']);
    assert.match(result.content, /import Player/);
    assert.doesNotMatch(result.content, /TextTag/);
  });

  it('never deletes a line that is not an import', async () => {
    const { removeUnresolvedImports } = await import('../src/build/autofix.js');
    const content = 'package a\nval x = Missing()\n';
    assert.equal(removeUnresolvedImports(content, [2]).content, content);
  });

  it('qualifies an import of a type the project declares in one package', async () => {
    const { projectDeclarations, qualifyProjectImports } = await import('../src/build/autofix.js');
    const declarations = projectDeclarations([
      { content: 'package com.example.game\n\nenum class Player { X, O }\n' },
      { content: 'package com.example.ai\n\ndata class Move(val index: Int)\n' },
    ]);
    const content = 'package com.example.ai\n\nimport Player\nimport Move\n\nfun f(p: Player, m: Move) {}\n';
    const result = qualifyProjectImports(content, [3, 4], declarations);
    assert.match(result.content, /^import com\.example\.game\.Player$/mu);
    assert.doesNotMatch(result.content, /import Move/);
    assert.equal(result.fixed.length, 2);
  });
});

describe('countTestCases', () => {
  it('counts test cases across frameworks and finds empty test files', async () => {
    const { countTestCases } = await import('../src/build/checks.js');
    assert.equal(countTestCases('StatusTest.kt', ''), 0);
    assert.equal(countTestCases('StatusTest.kt', 'package a\nfun statusText() = ""\n'), 0);
    assert.equal(countTestCases('BoardTest.kt', 'class B {\n  @Test fun a() {}\n  @Test\n  fun b() {}\n}'), 2);
    assert.equal(countTestCases('tests/test_x.py', 'def test_a():\n    assert 1\n\ndef helper():\n    pass\n'), 1);
    assert.equal(countTestCases('x_test.go', 'func TestA(t *testing.T) {}\n'), 1);
    assert.equal(countTestCases('a.test.ts', "describe('x', () => { it('works', () => {}); test(`b`, () => {}); });"), 2);
    assert.equal(countTestCases('lib.rs', '#[test]\nfn a() {}\n'), 1);
  });
});

describe('task scope', () => {
  it('refuses changes to existing files outside the task, allows task files and new files', async () => {
    const { createBuildExecutor } = await import('../src/build/executor.js');
    const { writeFile: write, readFile: read } = await import('node:fs/promises');
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'scope-'));
    try {
      await write(path.join(workspace, 'settings.gradle'), 'original\n');
      await write(path.join(workspace, 'Task.kt'), 'old\n');
      const calls = [
        { name: 'write_file', arguments: { path: 'settings.gradle', content: 'broken\n' } },
        { name: 'write_file', arguments: { path: 'Task.kt', content: 'new\n' } },
        { name: 'write_file', arguments: { path: 'Helper.kt', content: 'helper\n' } },
        { name: 'write_file', arguments: { path: 'Helper.kt', content: 'helper 2\n' } },
        { name: 'write_file', arguments: { path: 'Later.kt', content: 'later task\n' } },
      ];
      let step = 0;
      const client = {
        model: 'scripted',
        async chat() {
          step += 1;
          if (step === 1) return { role: 'assistant', content: '', tool_calls: calls.map((call) => ({ function: call })) };
          return { role: 'assistant', content: 'done' };
        },
      };
      const executor = createBuildExecutor({ workspace, client, shellAvailable: false, dataDir: path.join(workspace, '.data') });
      executor.setScope(['Task.kt'], ['Later.kt']);
      await executor.runAgent('do it');
      assert.equal(await read(path.join(workspace, 'settings.gradle'), 'utf8'), 'original\n');
      assert.equal(await read(path.join(workspace, 'Task.kt'), 'utf8'), 'new\n');
      // A helper the task created stays editable; another task's file is refused even when it does not exist yet.
      assert.equal(await read(path.join(workspace, 'Helper.kt'), 'utf8'), 'helper 2\n');
      await assert.rejects(read(path.join(workspace, 'Later.kt'), 'utf8'));
      executor.setScope(null);
      step = 0;
      await executor.runAgent('do it');
      assert.equal(await read(path.join(workspace, 'settings.gradle'), 'utf8'), 'broken\n');
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});

describe('test-owned compile errors: misuse of a helper the test defines', () => {
  it('sends a wrong call to a helper defined in the test back to the test author', () => {
    const test = [
      'package a',
      'class BoardTest {',
      '    private fun assertThrowsIllegalArgument(block: () -> Unit) { }',
      '    @Test fun rejects() {',
      '        assertThrowsIllegalArgument(Position(-1))',
      '    }',
      '}',
    ].join('\n');
    const errors = ["e: BoardTest.kt:5:37 Argument type mismatch: actual type is 'Position', but 'Function0<Unit>' was expected."];
    const owned = testOwnedCompileErrors(errors, ['app/src/test/a/BoardTest.kt'], 'value class Position(val index: Int)', { 'app/src/test/a/BoardTest.kt': test });
    assert.equal(owned.length, 1);
  });

  it('leaves a type mismatch in a call to the code under test to the coder', () => {
    const test = 'class BoardTest {\n    @Test fun place() {\n        Board().place(Position(1), Player.X)\n    }\n}';
    const errors = ["e: BoardTest.kt:3:23 Argument type mismatch: actual type is 'Position', but 'Int' was expected."];
    assert.deepEqual(testOwnedCompileErrors(errors, ['BoardTest.kt'], 'fun place(position: Position, player: Player): Board', { 'BoardTest.kt': test }), []);
  });
});

describe('tests that use a later task', () => {
  it('treats an unresolved name from a later task as the test author\'s mistake', async () => {
    const { laterTaskNames } = await import('../src/build/orchestrator.js');
    const plan = { tasks: [
      { id: 'T1', status: 'in_progress', files: ['app/src/main/a/Board.kt', 'app/src/test/a/BoardTest.kt'] },
      { id: 'T2', status: 'pending', files: ['app/src/main/a/GameState.kt', 'app/src/test/a/GameStateTest.kt'] },
      { id: 'T0', status: 'done', files: ['app/src/main/a/Player.kt'] },
    ] };
    const later = laterTaskNames(plan, plan.tasks[0]);
    assert.deepEqual([...later], ['GameState']);
    const errors = ["e: BoardTest.kt:208:17 Unresolved reference 'GameState'."];
    // The module contract defines GameState, so without the plan this would be the coder's job.
    assert.equal(testOwnedCompileErrors(errors, ['app/src/test/a/BoardTest.kt'], 'class GameState', {}, later).length, 1);
    assert.equal(testOwnedCompileErrors(errors, ['app/src/test/a/BoardTest.kt'], 'class GameState', {}).length, 0);
  });
});

describe('later-task names in new tests', () => {
  it('finds a later task\'s name in test code but not in comments', async () => {
    const files = {
      'app/src/test/a/BoardTest.kt': 'class BoardTest {\n  // GameState is tested in T2\n  @Test fun a() { val s = GameState.initial() }\n}',
      'app/src/test/a/OtherTest.kt': 'class OtherTest {\n  /* GameState later */\n  @Test fun b() { Board() }\n}',
    };
    const executor = { readFile: async (file) => files[file] };
    const orchestrator = new BuildOrchestrator({ workspace: os.tmpdir(), clients: { planner: { model: 'x', chat: async () => ({}) } }, io: {}, executor });
    const task = { id: 'T1', files: ['app/src/main/a/Board.kt', 'app/src/test/a/BoardTest.kt', 'app/src/test/a/OtherTest.kt'] };
    const plan = { tasks: [task, { id: 'T2', status: 'pending', files: ['app/src/main/a/GameState.kt'] }] };
    assert.deepEqual(await orchestrator._testsUsingLaterNames(task, plan), [{ file: 'app/src/test/a/BoardTest.kt', names: ['GameState'] }]);
  });
});

describe('removeTestCasesUsing', () => {
  it('cuts Kotlin test cases and helpers that use a name, keeps the rest', async () => {
    const { removeTestCasesUsing } = await import('../src/build/autofix.js');
    const src = [
      'package a',
      'import com.x.GameState',
      'class BoardTest {',
      '    @Test',
      '    fun emptyBoard() {',
      '        assertEquals(9, Board().cells.size) // { brace in comment',
      '    }',
      '',
      '    // uses the game',
      '    @Test',
      '    fun firstMove() {',
      '        val s = GameState.initial()',
      '        assertEquals("{}", s.toString())',
      '    }',
      '}',
    ].join('\n');
    const result = removeTestCasesUsing('BoardTest.kt', src, ['GameState']);
    assert.deepEqual(result.removed, ['firstMove']);
    assert.doesNotMatch(result.content, /GameState|firstMove|uses the game/u);
    assert.match(result.content, /fun emptyBoard\(\)[\s\S]*\n\}$/u);
  });

  it('cuts Python test functions by indentation and JS test calls by brackets', async () => {
    const { removeTestCasesUsing } = await import('../src/build/autofix.js');
    const py = 'import pytest\n\ndef test_a():\n    assert Store().items == []\n\n@pytest.mark.slow\ndef test_b():\n    g = Game()\n    assert g\n\ndef test_c():\n    assert 1\n';
    const pyResult = removeTestCasesUsing('tests/test_store.py', py, ['Game']);
    assert.deepEqual(pyResult.removed, ['test_b']);
    assert.match(pyResult.content, /def test_a[\s\S]*def test_c/u);
    assert.doesNotMatch(pyResult.content, /slow|Game\(/u);
    const js = "describe('s', () => {\n  it('keeps', () => { expect(store()).toEqual([]); });\n  it('drops', () => {\n    const g = new Game();\n  });\n});\n";
    const jsResult = removeTestCasesUsing('a.test.js', js, ['Game']);
    assert.deepEqual(jsResult.removed, ['drops']);
    assert.match(jsResult.content, /it\('keeps'/u);
    assert.doesNotMatch(jsResult.content, /Game/u);
  });
});

describe('isArbitrable', () => {
  it('judges failing checks and compile errors inside the tests, not compile errors in the code', async () => {
    const { isArbitrable } = await import('../src/build/orchestrator.js');
    const tests = ['app/src/test/a/BoardTest.kt'];
    assert.equal(isArbitrable({ output: "e: file:///w/app/src/test/a/BoardTest.kt:184:14 No 'set' operator method providing array access." }, tests), true);
    assert.equal(isArbitrable({ output: 'e: file:///w/app/src/main/a/Board.kt:12:3 Unresolved reference: cells' }, tests), false);
    assert.equal(isArbitrable({ output: 'BoardTest > winner FAILED\n    java.lang.AssertionError: expected:<X> but was:<null>' }, tests), true);
  });
});

describe('fixKotlinNullableUse', () => {
  it('adds !! where a test uses a nullable value as non-null', async () => {
    const { fixKotlinNullableUse } = await import('../src/build/autofix.js');
    const content = [
      'class GameStateTest {',
      '    @Test fun win() {',
      '        val state: GameState = GameState.initial().makeMove(Position(0)) // first move',
      '        assertEquals(Player.X, state.winner)',
      '        val safe = state?.winner',
      '    }',
      '}',
    ].join('\n');
    const errors = [
      "e: file:///w/app/src/test/a/GameStateTest.kt:3:32 Assignment type mismatch: actual type is 'GameState?', but 'GameState' was expected.",
      "e: file:///w/app/src/test/a/GameStateTest.kt:4:37 Only safe (?.) or non-null asserted (!!.) calls are allowed on a nullable receiver of type 'GameState?'.",
      "e: file:///w/app/src/test/a/GameStateTest.kt:5:25 Unresolved reference 'x'.",
    ];
    const result = fixKotlinNullableUse('app/src/test/a/GameStateTest.kt', content, errors);
    assert.equal(result.fixed.length, 2);
    assert.match(result.content, /makeMove\(Position\(0\)\)!! \/\/ first move/u);
    assert.match(result.content, /assertEquals\(Player\.X, state!!\.winner\)/u);
    assert.match(result.content, /state\?\.winner/u);
    assert.deepEqual(fixKotlinNullableUse('a.py', content, errors).fixed, []);
  });
});

describe('removeShadowingDeclarations', () => {
  it('cuts a test file\'s own copies of project classes, keeps the tests', async () => {
    const { removeShadowingDeclarations } = await import('../src/build/autofix.js');
    const src = [
      'package a',
      'import org.junit.Test',
      '// fake for the test',
      '@JvmInline value class Position(val index: Int) {',
      '    init { require(index in 0..8) }',
      '}',
      'class Board(val cells: List<Player?> = List(9) { null }) {',
      '    fun place(i: Int): Board { return this }',
      '}',
      'enum class Player { X, O }',
      'class GameStateTest {',
      '    @Test fun a() { val b = Board() }',
      '    private fun helper() = 1',
      '}',
    ].join('\n');
    const result = removeShadowingDeclarations('GameStateTest.kt', src, ['Position', 'Board', 'Player', 'GameState']);
    assert.deepEqual(result.removed.sort(), ['Board', 'Player', 'Position']);
    assert.doesNotMatch(result.content, /value class|class Board|enum class|fake for the test/u);
    assert.match(result.content, /class GameStateTest \{[\s\S]*@Test fun a\(\)[\s\S]*private fun helper/u);
  });
});

describe('unreachable Ollama server', () => {
  it('tells connection failures from model failures', async () => {
    const { isConnectionError } = await import('../src/ollama-client.js');
    const down = new Error('Request to Ollama failed: connect EHOSTDOWN ollama-host:11434', { cause: { code: 'EHOSTDOWN' } });
    assert.equal(isConnectionError(down), true);
    assert.equal(isConnectionError(new Error('fetch failed', { cause: { code: 'ECONNREFUSED' } })), true);
    assert.equal(isConnectionError(new Error('Ollama returned an empty final response')), false);
  });

  it('waits for the server, retries once when it is back, and otherwise stops without a failed attempt', async () => {
    const { createBuildExecutor, ServerUnavailableError } = await import('../src/build/executor.js');
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'server-down-'));
    try {
      let up = false;
      let chats = 0;
      const refused = () => Object.assign(new Error('Request to Ollama failed: connect ECONNREFUSED'), { cause: { code: 'ECONNREFUSED' } });
      const client = {
        model: 'm',
        async chat() {
          chats += 1;
          if (!up) throw refused();
          return { role: 'assistant', content: 'done' };
        },
        async version() {
          up = true; // comes back on the first check
          return '1';
        },
      };
      const executor = createBuildExecutor({ workspace, client, shellAvailable: false, dataDir: path.join(workspace, '.d'), serverWaitMs: 5_000 });
      assert.equal(await executor.runAgent('go'), 'done');
      assert.ok(chats >= 2); // the agent may retry a failed request itself before the server check

      const dead = { model: 'm', async chat() { throw refused(); }, async version() { throw refused(); } };
      const stuck = createBuildExecutor({ workspace, client: dead, shellAvailable: false, dataDir: path.join(workspace, '.d'), serverWaitMs: 10 });
      await assert.rejects(stuck.runAgent('go'), (error) => error instanceof ServerUnavailableError);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});

describe('disputed tests: deletion and relevance', () => {
  it('cuts a disputed Kotlin test case by name without a model', async () => {
    const { removeShadowingDeclarations } = await import('../src/build/autofix.js');
    const src = 'class AiTest {\n    @Test\n    fun keep() { assertEquals(1, 1) }\n\n    // full board\n    @Test\n    fun testBestMoveWhenNoMovesLeft() {\n        val s = play()\n        assertNull(ai.bestMove(s))\n    }\n}\n';
    const result = removeShadowingDeclarations('AiTest.kt', src, ['testBestMoveWhenNoMovesLeft']);
    assert.deepEqual(result.removed, ['testBestMoveWhenNoMovesLeft']);
    assert.doesNotMatch(result.content, /NoMovesLeft|full board/u);
    assert.match(result.content, /@Test\n    fun keep\(\)/u);
  });

  it('ignores a ruling that is about other tests than the failing ones', async () => {
    const workspace = await tempDir();
    const failing = { exitCode: 1, output: 'Failed tests (from the JUnit reports):\n- StoreTest.realFailure: java.lang.AssertionError: expected:<1> but was:<2>' };
    const files = { 'todo/store.py': 'x', 'tests/test_store.py': 'def test_store():\n    assert True\n', 'todo/__main__.py': 'z' };
    const executor = {
      prompts: [], fallbackModel: 'big:14b', coderModel: 'fake:1b', setAllowedCommands() {}, lockFiles() {},
      async runCommand() { return { timedOut: false, ...failing }; },
      async snapshot() { return 'c1'; }, async diff() { return ''; },
      async readFile(file) { return files[file]; },
    };
    executor.runAgent = async (prompt) => { executor.prompts.push(prompt); files['todo/store.py'] = `x${executor.prompts.length}`; return 'The test is wrong.'; };
    const arbitration = { verdict: 'test_wrong', reasoning: 'otherTest expects the wrong value', fix: 'change otherTest' };
    const infos = [];
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel({ arbitration }) }, io: { status() {}, info: (text) => infos.push(text), warn() {} }, autoApprove: true, executor, taskReview: false, maxTaskRuns: 10 });
    await orchestrator.start('make a todo CLI').catch(() => {});
    assert.ok(infos.some((text) => /ruling is about other tests/u.test(text)));
    assert.equal(executor.prompts.filter((prompt) => prompt.startsWith('Correct the existing unit tests')).length, 0);
  });
});

describe('code first', () => {
  it('lets the coder write the code, then has the test author write tests, then verifies before coding again', async () => {
    const workspace = await tempDir();
    const files = { 'todo/__main__.py': 'z' };
    const calls = [];
    const executor = {
      prompts: [], fallbackModel: 'big:14b', coderModel: 'fake:1b', testAuthorModel: 'author:12b', locks: [],
      setAllowedCommands() {},
      lockFiles(paths) { this.locks.push(paths.join(',')); },
      async runCommand() { return { timedOut: false, exitCode: 0, output: '1 passed' }; },
      async snapshot() { return 'c1'; }, async diff() { return '+code'; },
      async readFile(file) { return files[file]; },
    };
    executor.runAgent = async (prompt, options = {}) => {
      executor.prompts.push(prompt);
      calls.push(options.testAuthor ? 'author' : options.fallback ? 'fallback' : 'coder');
      if (options.testAuthor) files['tests/test_store.py'] = 'def test_store():\n    assert store_f() == 1\n';
      else files['todo/store.py'] = 'def store_f():\n    return 1\n';
      return 'done';
    };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io: { status() {}, info() {}, warn() {} }, autoApprove: true, executor, taskReview: false, testsFirst: false });
    await orchestrator.start('make a todo CLI').catch(() => {});
    const plan = await new BuildStore(workspace).readJson('plan.json');
    const t1 = plan.tasks.find((task) => task.id === 'T1');
    assert.equal(t1.status, 'done');
    // coder first, then the author (whose prompt says the code exists), and no second coder run before verifying
    assert.deepEqual(calls.slice(0, 2), ['coder', 'author']);
    assert.match(executor.prompts[0], /Write the implementation only; the test author writes the tests/u);
    assert.match(executor.prompts[1], /The implementation of this task already exists and builds/u);
    assert.equal(t1.testsAuthoredBy, 'author:12b');
    assert.ok(executor.locks[0].includes('tests/test_store.py')); // the coder may not write the tests
  });
});

describe('changedFiles with unusual names', () => {
  it('returns raw paths (git -z), even with a newline or backtick in the name', async (t) => {
    const { CheckpointStore } = await import('../src/checkpoints.js');
    const { writeFile: write } = await import('node:fs/promises');
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'odd-names-'));
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'odd-data-'));
    try {
      const store = new CheckpointStore(workspace, { dataDir });
      await write(path.join(workspace, 'a.txt'), 'a');
      const base = await store.snapshot?.('base') ?? await store.create?.('base');
      if (!base) { t.skip('snapshot API not available'); return; }
      const odd = 'Test.kt`)\n';
      await write(path.join(workspace, odd), 'x');
      const changes = await store.changedFiles(base);
      assert.ok(changes.some((item) => item.path === odd && item.status === 'A'), JSON.stringify(changes));
    } finally {
      await rm(workspace, { recursive: true, force: true });
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe('Kotlin test syntax', () => {
  it('removes JVM-illegal characters from backtick test names', async () => {
    const { fixKotlinBacktickNames } = await import('../src/build/autofix.js');
    const src = 'class T {\n    @Test\n    fun `Moves 0,4,1 (X at 0,1; O at 4) bestMove is 2`() {}\n    @Test fun `plain name`() {}\n}';
    const result = fixKotlinBacktickNames('T.kt', src);
    assert.deepEqual(result.fixed, ['Moves 0,4,1 (X at 0,1 O at 4) bestMove is 2']);
    assert.match(result.content, /fun `plain name`/u);
  });

  it('sends a syntax error inside a test file to the test author', () => {
    const errors = ["e: file:///w/app/src/test/a/MinimaxAITest.kt:36:9 Name contains illegal characters: ;.", 'e: MinimaxAITest.kt:40:1 Syntax error: Expecting a top level declaration.'];
    assert.equal(testOwnedCompileErrors(errors, ['app/src/test/a/MinimaxAITest.kt'], 'class MinimaxAI', {}).length, 2);
    assert.equal(testOwnedCompileErrors(['e: MinimaxAI.kt:40:1 Syntax error: Expecting a top level declaration.'], ['app/src/test/a/MinimaxAITest.kt'], '', {}).length, 0);
  });
});

describe('MVP mode (no tests)', () => {
  it('drops the test files, never calls a test author, and verifies with the run command', async () => {
    const workspace = await tempDir();
    const files = { 'todo/__main__.py': 'z' };
    const calls = [];
    const commands = [];
    const executor = {
      prompts: [], fallbackModel: 'big:14b', coderModel: 'fake:1b',
      setAllowedCommands() {}, lockFiles() {},
      async runCommand(command) { commands.push(command); return { timedOut: false, exitCode: 0, output: 'BUILD SUCCESSFUL' }; },
      async snapshot() { return 'c1'; }, async diff() { return '+code'; },
      async readFile(file) { return files[file]; },
    };
    executor.runAgent = async (prompt, options = {}) => {
      executor.prompts.push(prompt);
      calls.push(options.testAuthor ? 'author' : 'coder');
      files['todo/store.py'] = 'def store_f():\n    return 1\n';
      return 'done';
    };
    const orchestrator = new BuildOrchestrator({ workspace, clients: { planner: scriptedModel() }, io: { status() {}, info() {}, warn() {} }, autoApprove: true, executor, taskReview: false, withTests: false });
    await orchestrator.start('make a todo CLI').catch(() => {});
    const plan = await new BuildStore(workspace).readJson('plan.json');
    const t1 = plan.tasks.find((task) => task.id === 'T1');
    assert.equal(t1.status, 'done');
    assert.ok(!calls.includes('author'));
    assert.deepEqual(t1.testsDropped, ['tests/test_store.py']);
    assert.match(executor.prompts[0], /no tests yet[\s\S]*do not write tests/u);
    const arch = await new BuildStore(workspace).readJson('architecture.json');
    assert.ok(commands.every((command) => command !== arch.stack.test_command || !arch.stack.run_command), commands.join(' | '));
  });
});
