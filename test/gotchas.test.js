import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { errorKey, gotchasFor, learnErrors, learnedFor, parseGotchas, renderGotchas } from '../src/build/gotchas.js';
import { templateGotchas } from '../src/build/templates.js';

describe('conditional gotchas', () => {
  const text = '## *.kt\n- kotlin rule\n## *Screen.kt (code)\n- screen rule\n## *Test.kt (tests)\n- test rule\n## src/billing/** \n- billing rule\n';
  const sections = parseGotchas(text);

  it('selects sections by file glob and role', () => {
    assert.deepEqual(gotchasFor(sections, ['app/src/main/a/GameScreen.kt'], 'code'), ['- kotlin rule', '- screen rule']);
    assert.deepEqual(gotchasFor(sections, ['app/src/main/a/GameScreen.kt'], 'tests'), ['- kotlin rule']);
    assert.deepEqual(gotchasFor(sections, ['app/src/test/a/BoardTest.kt'], 'tests'), ['- kotlin rule', '- test rule']);
    assert.deepEqual(gotchasFor(sections, ['src/billing/invoice.py'], 'code'), ['- billing rule']);
    assert.deepEqual(gotchasFor(sections, ['main.go'], 'code'), []);
    assert.equal(renderGotchas([]), '');
  });

  it('learns a compile error that comes back, independent of file and line', () => {
    let learned = learnErrors({}, ["e: file:///w/app/src/main/a/Screen.kt:12:5 Unresolved reference 'testTag'.", '    java.lang.AssertionError: expected:<1> but was:<2>']);
    assert.deepEqual(learnedFor(learned, ['app/src/main/a/Other.kt']), []); // once is not a habit
    learned = learnErrors(learned, ["e: file:///w/app/src/main/a/Board.kt:40:9 Unresolved reference 'testTag'."]);
    assert.equal(errorKey("e: Board.kt:40:9 Unresolved reference 'testTag'."), "*.kt Unresolved reference 'testTag'.");
    const lines = learnedFor(learned, ['app/src/main/a/Other.kt']);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /Seen 2 times[\s\S]*testTag/u);
    assert.deepEqual(learnedFor(learned, ['main.py']), []); // other languages are not warned
    assert.equal(Object.keys(learned).length, 1); // the failing assertion is not learned
  });

  it('ships pitfalls for the Android template and none for an unknown one', async () => {
    const compose = parseGotchas(await templateGotchas('android-compose'));
    assert.ok(gotchasFor(compose, ['app/src/main/java/a/MainScreen.kt'], 'code').some((line) => /testTag/u.test(line)));
    assert.equal(await templateGotchas('no-such-template'), '');
    assert.equal(await templateGotchas('../etc'), '');
  });
});
