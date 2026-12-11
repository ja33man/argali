/**
 * JSON schemas for every structured step of build mode. Kept small and flat:
 * small models follow short schemas far more reliably than deep ones.
 */

const string = { type: 'string', minLength: 1 };
const optionalString = { type: 'string' };
const strings = { type: 'array', items: { type: 'string' } };

export const INTAKE_SCHEMA = {
  type: 'object',
  properties: {
    summary: string,
    project_type: string,
    assumptions: strings,
    questions: {
      type: 'array',
      maxItems: 5,
      items: {
        type: 'object',
        properties: { question: string, options: strings, recommended: optionalString },
        required: ['question', 'options'],
      },
    },
    proposed_features: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: { name: string, description: string, priority: { type: 'string', enum: ['must', 'nice'] } },
        required: ['name', 'description', 'priority'],
      },
    },
  },
  required: ['summary', 'project_type', 'assumptions', 'questions', 'proposed_features'],
};

export const BRIEF_SCHEMA = {
  type: 'object',
  properties: {
    title: string,
    summary: string,
    features: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: { id: string, name: string, description: string },
        required: ['id', 'name', 'description'],
      },
    },
    acceptance_criteria: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: { id: string, text: string, verify: string },
        required: ['id', 'text', 'verify'],
      },
    },
    constraints: strings,
    out_of_scope: strings,
  },
  required: ['title', 'summary', 'features', 'acceptance_criteria', 'constraints', 'out_of_scope'],
};

export const ARCHITECTURE_SCHEMA = {
  type: 'object',
  properties: {
    overview: string,
    stack: {
      type: 'object',
      properties: {
        language: string,
        frameworks: strings,
        test_framework: string,
        install_command: optionalString,
        run_command: string,
        test_command: string,
        deploy_command: optionalString,
      },
      required: ['language', 'frameworks', 'test_framework', 'run_command', 'test_command'],
    },
    modules: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: {
          name: string,
          responsibility: string,
          files: { type: 'array', minItems: 1, items: string },
          depends_on: strings,
          covers: strings,
        },
        required: ['name', 'responsibility', 'files', 'depends_on', 'covers'],
      },
    },
    template: optionalString,
    data_flow: strings,
    test_strategy: string,
    risks: strings,
  },
  required: ['overview', 'stack', 'modules', 'data_flow', 'test_strategy', 'risks'],
};

export const CONTRACT_SCHEMA = {
  type: 'object',
  properties: {
    module: string,
    purpose: string,
    interface: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: {
          name: string,
          kind: { type: 'string', enum: ['function', 'class', 'method', 'endpoint', 'command', 'type', 'constant', 'event', 'component'] },
          signature: string,
          description: string,
          errors: strings,
        },
        required: ['name', 'kind', 'signature', 'description', 'errors'],
      },
    },
    examples: strings,
    notes: optionalString,
  },
  required: ['module', 'purpose', 'interface', 'examples'],
};

export const CRITIQUE_SCHEMA = {
  type: 'object',
  properties: {
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: string, pass: { type: 'boolean' }, evidence: string },
        required: ['id', 'pass', 'evidence'],
      },
    },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['blocker', 'major', 'minor'] },
          where: string,
          problem: string,
          fix: string,
        },
        required: ['severity', 'where', 'problem', 'fix'],
      },
    },
    verdict: { type: 'string', enum: ['pass', 'revise'] },
  },
  required: ['checks', 'issues', 'verdict'],
};

export const TASKS_SCHEMA = {
  type: 'object',
  properties: {
    tasks: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: {
          id: string,
          title: string,
          module: string,
          files: { type: 'array', minItems: 1, items: string },
          depends_on: strings,
          description: string,
          done_when: string,
        },
        required: ['id', 'title', 'module', 'files', 'depends_on', 'description', 'done_when'],
      },
    },
  },
  required: ['tasks'],
};

/** The plan review checklist. The critic answers each item with evidence. */
export const PLAN_CHECKLIST = [
  ['C1', 'Every acceptance criterion in the brief is covered by at least one module (modules[].covers).'],
  ['C2', 'Every feature in the brief is covered by at least one module.'],
  ['C3', 'Every module has a contract whose interface is enough for the modules that depend on it.'],
  ['C4', 'Module dependencies make sense and contain no cycles.'],
  ['C5', 'The stack runs locally and the run/test commands are concrete and plausible.'],
  ['C6', 'The test strategy can verify each acceptance criterion.'],
  ['C7', 'Nothing is planned that the brief marks out of scope or does not ask for.'],
  ['C8', 'Each module has a single clear responsibility and owns its files (no file in two modules).'],
];

export const TASK_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['blocker', 'major', 'minor'] },
          file: string,
          problem: string,
          fix: string,
        },
        required: ['severity', 'file', 'problem', 'fix'],
      },
    },
    verdict: { type: 'string', enum: ['pass', 'revise'] },
  },
  required: ['issues', 'verdict'],
};

/** What the task reviewer looks for that tests do not catch. */
export const TASK_CHECKLIST = [
  'The code implements the task as described and follows the module contract (names, signatures, errors).',
  'No placeholders, stubs, hard-coded results or code that only exists to satisfy the tests.',
  'The tests check real behaviour (including an error case) rather than passing trivially.',
  'No unrelated changes to other modules.',
];

export const BRIEF_CHECK_SCHEMA = {
  type: 'object',
  properties: {
    problems: {
      type: 'array',
      items: {
        type: 'object',
        properties: { where: string, problem: string, fix: string },
        required: ['where', 'problem', 'fix'],
      },
    },
  },
  required: ['problems'],
};

export const TEST_ARBITRATION_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['test_wrong', 'code_wrong', 'both_wrong', 'unsure'] },
    reasoning: string,
    fix: string,
  },
  required: ['verdict', 'reasoning', 'fix'],
};

export const CONTRACT_CHECK_SCHEMA = {
  type: 'object',
  properties: {
    problems: {
      type: 'array',
      items: {
        type: 'object',
        properties: { where: string, problem: string, fix: string },
        required: ['where', 'problem', 'fix'],
      },
    },
  },
  required: ['problems'],
};

/** A check of freshly written tests against the contract, before any code exists. */
export const TEST_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    problems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          test: string,
          problem: string,
          fix: string,
        },
        required: ['test', 'problem', 'fix'],
      },
    },
  },
  required: ['problems'],
};
