import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const DRIVER = path.join(TEST_DIR, 'pty_driver.py');

describe('interactive PTY driver', () => {
  it('approves only the requested action after its prompt is displayed', () => {
    const script = [
      'print("Permission required: Run command: echo safe")',
      'print("Allow? [y/N] ", end="", flush=True)',
      'answer = input()',
      'print(f"answer={answer}")',
    ].join('; ');
    const result = spawnSync(
      'python3',
      [
        DRIVER,
        '--approve',
        'Run command: echo safe',
        '--',
        'python3',
        '-c',
        script,
      ],
      { encoding: 'utf8', timeout: 5_000 },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /answer=y/u);
  });

  it('denies an approval not explicitly listed by the test', () => {
    const script = [
      'print("Permission required: Write unexpected.txt")',
      'print("Allow? [y/N] ", end="", flush=True)',
      'answer = input()',
      'print(f"answer={answer}")',
    ].join('; ');
    const result = spawnSync(
      'python3',
      [DRIVER, '--', 'python3', '-c', script],
      { encoding: 'utf8', timeout: 5_000 },
    );

    assert.equal(result.status, 126);
    assert.match(result.stdout, /answer=n/u);
    assert.match(result.stderr, /not explicitly expected/u);
  });

  it('denies a repeated action after its one explicit approval is consumed', () => {
    const script = [
      'for _ in range(2):',
      '    print("Permission required: Run command: echo safe")',
      '    print("Allow? [y/N] ", end="", flush=True)',
      '    answer = input()',
      '    print(f"answer={answer}")',
    ].join('\n');
    const result = spawnSync(
      'python3',
      [
        DRIVER,
        '--approve',
        'Run command: echo safe',
        '--',
        'python3',
        '-c',
        script,
      ],
      { encoding: 'utf8', timeout: 5_000 },
    );

    assert.equal(result.status, 126);
    assert.match(result.stdout, /answer=y[\s\S]*answer=n/u);
    assert.match(result.stderr, /not explicitly expected/u);
  });
});
