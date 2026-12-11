import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { condenseOutput } from '../src/output-condense.js';

describe('condenseOutput', () => {
  const tasks = Array.from({ length: 60 }, (_, i) => `> Task :app:task${i} UP-TO-DATE`).join('\n');

  it('keeps errors and the summary of a long Gradle log, drops progress lines and project paths', () => {
    const log = `${tasks}\n> Task :app:compileDebugKotlin FAILED\ne: file:///w/p/app/src/main/A.kt:3:5 Unresolved reference 'x'.\n${tasks}\nFAILURE: Build failed with an exception.\nBUILD FAILED in 3s`;
    const out = condenseOutput(log, { root: '/w/p' });
    assert.ok(out.length < log.length / 3);
    assert.match(out, /^\[output condensed/u);
    assert.match(out, /e: app\/src\/main\/A\.kt:3:5 Unresolved reference 'x'\./u);
    assert.match(out, /BUILD FAILED in 3s/u);
    assert.doesNotMatch(out, /task59 UP-TO-DATE/u);
  });

  it('keeps a failing test with the top of its stack trace', () => {
    const frames = Array.from({ length: 40 }, (_, i) => `\tat org.junit.Frame${i}.run(Frame.java:${i})`).join('\n');
    const log = `${tasks}\nBoardTest > winner FAILED\n    java.lang.AssertionError: expected:<X> but was:<null>\n${frames}\n${tasks}\n2 tests completed, 1 failed`;
    const out = condenseOutput(log);
    assert.match(out, /BoardTest > winner FAILED\n\s+java\.lang\.AssertionError: expected:<X> but was:<null>/u);
    assert.match(out, /Frame0/u);
    assert.doesNotMatch(out, /Frame30/u);
    assert.match(out, /2 tests completed, 1 failed/u);
  });

  it('leaves short output alone (except project paths)', () => {
    assert.equal(condenseOutput('ok\n3 passed'), 'ok\n3 passed');
    assert.equal(condenseOutput('/w/p/a.py:1: error', { root: '/w/p' }), 'a.py:1: error');
  });
});
