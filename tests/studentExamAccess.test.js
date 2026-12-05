import assert from 'node:assert/strict';
import test from 'node:test';
import { getStudentExamState } from '../src/utils/studentExamAccess.js';

test('allows an attempted exam to be retaken when the API marks it available', () => {
  assert.equal(
    getStudentExamState({ attempted: true, can_attempt: true }),
    'retake',
  );
});
