/**
 * Deterministic plan checks. They are free and exact, so they run before
 * (and are reported alongside) the LLM critique.
 */

/** Returns the names in a cycle of `graph` (name -> deps), or undefined. */
export function findCycle(graph) {
  const state = new Map();
  const stack = [];
  const visit = (node) => {
    if (state.get(node) === 'done') return undefined;
    if (state.get(node) === 'active') return [...stack.slice(stack.indexOf(node)), node];
    state.set(node, 'active');
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (!graph.has(next)) continue;
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(node, 'done');
    return undefined;
  };
  for (const node of graph.keys()) {
    const cycle = visit(node);
    if (cycle) return cycle;
  }
  return undefined;
}

/** Orders nodes so dependencies come first (stable). Assumes no cycles. */
export function topologicalOrder(items, idOf, depsOf) {
  const byId = new Map(items.map((item) => [idOf(item), item]));
  const ordered = [];
  const seen = new Set();
  const visit = (item) => {
    const id = idOf(item);
    if (seen.has(id)) return;
    seen.add(id);
    for (const dep of depsOf(item)) if (byId.has(dep)) visit(byId.get(dep));
    ordered.push(item);
  };
  items.forEach(visit);
  return ordered;
}

const issue = (severity, where, problem, fix) => ({ severity, where, problem, fix, source: 'check' });

/** True for paths that look like test files in common ecosystems. */
export function isTestFile(file) {
  const base = file.split('/').at(-1);
  return /(^|\/)(tests?|__tests__|spec)\//u.test(file) || /^test_.*\.py$/u.test(base) || /_test\.(py|go)$/u.test(base) || /\.(test|spec)\.[cm]?[jt]sx?$/u.test(base) || /Test\.(java|kt)$/u.test(base);
}

/** done_when must describe a check (tests, a command, output), not "the file exists". */
export function isWeakDoneWhen(text) {
  return /\b(is|are|has been|have been) (created|set up|added|written|implemented|defined)\b/iu.test(text) && !/\b(test|tests|pass|passes|run|runs|output|prints|returns|exit)/iu.test(text);
}

/** Consistency checks of brief + architecture (+ contracts when given). */
export function checkArchitecture(brief, architecture, contracts) {
  const issues = [];
  const modules = architecture.modules ?? [];
  const names = new Set(modules.map((module) => module.name));
  if (names.size !== modules.length) issues.push(issue('blocker', 'architecture.modules', 'Two modules share a name', 'Give every module a unique name'));
  const covered = new Set(modules.flatMap((module) => module.covers ?? []));
  for (const criterion of brief.acceptance_criteria ?? []) {
    if (!covered.has(criterion.id)) {
      issues.push(issue('major', `brief ${criterion.id}`, `Acceptance criterion ${criterion.id} ("${criterion.text}") is not covered by any module`, `Add ${criterion.id} to the covers list of the module that implements it`));
    }
  }
  for (const feature of brief.features ?? []) {
    if (!covered.has(feature.id)) {
      issues.push(issue('major', `brief ${feature.id}`, `Feature ${feature.id} ("${feature.name}") is not covered by any module`, `Add ${feature.id} to the covers list of the module that implements it`));
    }
  }
  const known = new Set([...(brief.acceptance_criteria ?? []).map((item) => item.id), ...(brief.features ?? []).map((item) => item.id)]);
  const owners = new Map();
  for (const module of modules) {
    for (const dep of module.depends_on ?? []) {
      if (!names.has(dep)) issues.push(issue('major', `module ${module.name}`, `depends_on names an unknown module "${dep}"`, `Use one of: ${[...names].join(', ')}`));
      if (dep === module.name) issues.push(issue('major', `module ${module.name}`, 'depends on itself', 'Remove the self-dependency'));
    }
    for (const id of module.covers ?? []) {
      if (!known.has(id)) issues.push(issue('minor', `module ${module.name}`, `covers unknown id "${id}"`, 'Use feature (F#) and acceptance criterion (AC#) ids from the brief'));
    }
    for (const file of module.files ?? []) {
      if (owners.has(file)) issues.push(issue('major', `module ${module.name}`, `file ${file} is also owned by module ${owners.get(file)}`, 'Give each file to exactly one module'));
      else owners.set(file, module.name);
      if (file.startsWith('/') || file.includes('..')) issues.push(issue('blocker', `module ${module.name}`, `file path ${file} is not relative to the project root`, 'Use project-relative paths'));
    }
  }
  for (const module of modules) {
    if ((module.files ?? []).length > 0 && module.files.every(isTestFile)) {
      issues.push(issue('major', `module ${module.name}`, 'contains only test files', 'Tests belong to the module they test: move each test file into that module\'s files and remove this module'));
    }
  }
  const requirementIds = known.size;
  if (modules.length > 2 && requirementIds > 2) {
    for (const module of modules) {
      if (new Set(module.covers ?? []).size >= requirementIds) {
        issues.push(issue('major', `module ${module.name}`, 'covers every feature and acceptance criterion', 'covers must list only what this module itself implements'));
      }
    }
  }
  const cycle = findCycle(new Map(modules.map((module) => [module.name, module.depends_on ?? []])));
  if (cycle) issues.push(issue('blocker', 'architecture.modules', `Dependency cycle: ${cycle.join(' -> ')}`, 'Break the cycle by moving shared parts into their own module'));
  if (contracts) {
    for (const module of modules) {
      const contract = contracts[module.name];
      if (!contract) issues.push(issue('major', `module ${module.name}`, 'has no contract', 'Write its contract'));
      else if (!contract.interface?.length) issues.push(issue('major', `contract ${module.name}`, 'interface is empty', 'List the public functions/classes/endpoints'));
    }
  }
  return issues;
}

/** Validates a task list against the architecture. Returns error strings. */
export function checkTasks(tasks, architecture) {
  const errors = [];
  const ids = new Set();
  for (const task of tasks) {
    if (ids.has(task.id)) errors.push(`Task id ${task.id} is used twice`);
    ids.add(task.id);
  }
  const modules = new Set((architecture.modules ?? []).map((module) => module.name));
  for (const task of tasks) {
    if (!modules.has(task.module)) errors.push(`Task ${task.id} names unknown module "${task.module}" (use one of: ${[...modules].join(', ')})`);
    for (const dep of task.depends_on ?? []) {
      if (!ids.has(dep)) errors.push(`Task ${task.id} depends on unknown task "${dep}"`);
    }
    if ((task.files ?? []).length > 4) errors.push(`Task ${task.id} touches ${task.files.length} files; split it into smaller tasks (at most 3 files each)`);
    if (isWeakDoneWhen(task.done_when ?? '')) errors.push(`Task ${task.id}: done_when "${task.done_when}" only says a file exists; state the test or command that must pass`);
  }
  const moduleDeps = new Map((architecture.modules ?? []).map((module) => [module.name, new Set(module.depends_on ?? [])]));
  const byId = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    for (const dep of task.depends_on ?? []) {
      const other = byId.get(dep);
      if (!other || other.module === task.module) continue;
      if (!moduleDeps.get(task.module)?.has(other.module)) {
        errors.push(`Task ${task.id} (module ${task.module}) depends on ${dep} (module ${other.module}), but module ${task.module} does not depend on ${other.module}; remove that dependency`);
      }
    }
  }
  const withTests = tasks.filter((task) => (task.files ?? []).some(isTestFile)).length;
  if (tasks.length >= 3 && withTests < Math.ceil(tasks.length / 2)) {
    errors.push(`Only ${withTests} of ${tasks.length} tasks include a test file; each task that adds behaviour must also add or extend its tests (list the test file in files)`);
  }
  const covered = new Set(tasks.map((task) => task.module));
  for (const module of modules) if (!covered.has(module)) errors.push(`Module ${module} has no task`);
  const cycle = findCycle(new Map(tasks.map((task) => [task.id, task.depends_on ?? []])));
  if (cycle) errors.push(`Task dependency cycle: ${cycle.join(' -> ')}`);
  return errors;
}

const UI_FILE = /(Screen|Activity|View|Ui|UI|Composable|Theme|Fragment|Page|Component)\.[a-z]+$|\/(ui|views?|screens?|components?)\//u;

/**
 * Adds a test file to every logic module that has none, following the stack's
 * conventions; UI-only modules may stay without JVM/unit tests. Returns the
 * added paths. Small models often leave tests out of the plan entirely.
 */
export function ensureModuleTests(architecture, { testRoot } = {}) {
  const added = [];
  const language = String(architecture.stack?.language ?? '').toLowerCase();
  for (const module of architecture.modules ?? []) {
    const files = module.files ?? [];
    if (files.some(isTestFile)) continue;
    const logic = files.filter((file) => !UI_FILE.test(file) && !/(^|\/)(main|__main__|MainActivity)\.[a-z]+$/u.test(file));
    if (!logic.length) continue;
    const first = logic[0];
    const base = first.split('/').at(-1);
    const stem = base.replace(/\.[^.]+$/u, '');
    let test;
    if (/kotlin|java/u.test(language) || /\.(kt|java)$/u.test(base)) {
      const extension = base.endsWith('.java') ? '.java' : '.kt';
      const root = testRoot ?? first.replace(/src\/main\//u, 'src/test/').replace(/[^/]+$/u, '');
      test = `${root}${stem}Test${extension}`;
    } else if (/python/u.test(language) || base.endsWith('.py')) {
      test = `tests/test_${stem}.py`;
    } else if (/typescript|javascript|node/u.test(language) || /\.[cm]?[jt]sx?$/u.test(base)) {
      test = first.replace(/(\.[cm]?[jt]sx?)$/u, '.test$1');
    } else if (/go\b/u.test(language) || base.endsWith('.go')) {
      test = first.replace(/\.go$/u, '_test.go');
    }
    if (test && !files.includes(test)) {
      module.files = [...files, test];
      added.push(test);
    }
  }
  return added;
}

/** Gives tasks that list no test file the test files of their module. */
export function ensureTaskTests(tasks, architecture) {
  for (const task of tasks) {
    if ((task.files ?? []).some(isTestFile)) continue;
    const module = (architecture.modules ?? []).find((item) => item.name === task.module);
    const tests = (module?.files ?? []).filter(isTestFile);
    if (tests.length) task.files = [...task.files, ...tests].slice(0, 4);
  }
}

/**
 * Number of test cases in a test file, by the markers test frameworks use
 * (JUnit/kotlin.test, pytest/unittest, Go, Jest/Vitest/Mocha, Rust, xUnit,
 * NUnit, XCTest). Zero means the file tests nothing.
 */
export function countTestCases(file, content) {
  const text = String(content ?? '');
  const patterns = [
    /@(?:org\.junit\.(?:jupiter\.api\.)?)?(?:Test|ParameterizedTest|RepeatedTest)\b/gu,
    /^\s*(?:async\s+)?def\s+test\w*\s*\(/gmu,
    /^func\s+Test\w*\s*\(/gmu,
    /(?<![\w.])(?:it|test)(?:\.each\([^)]*\))?\s*\(\s*['"`]/gu,
    /#\[(?:tokio::)?test\]/gu,
    /\[(?:Fact|Theory|Test|TestMethod|TestCase)\b/gu,
    /^\s*func\s+test\w*\s*\(/gmu,
  ];
  return patterns.reduce((count, pattern) => count + (text.match(pattern)?.length ?? 0), 0);
}
