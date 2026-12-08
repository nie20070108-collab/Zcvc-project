import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeSelection } from '../dist/modules/quiz/grade.js';
test('grading requires the exact valid answer set', () => {
  assert.equal(gradeSelection(['3','4'],['4','3'],15),15);
  assert.equal(gradeSelection(['3','4'],['3'],15),0);
  assert.equal(gradeSelection(['3','4'],['3','4','5'],15),0);
  assert.equal(gradeSelection(['3','4'],['3','3'],15),0);
  assert.equal(gradeSelection([],[],15),0);
  assert.equal(gradeSelection(['1'],null,15),0);
});
