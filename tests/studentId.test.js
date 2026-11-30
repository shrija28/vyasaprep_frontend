import test from 'node:test';
import assert from 'node:assert/strict';

import { generateStudentId } from '../src/utils/studentId.js';

test('returns persisted kcet_student_id verbatim even when list index is passed', () => {
  const s1 = { user_id: 'u1', display_name: 'Asha', kcet_student_id: 'smvitm0001', institution_name: 'SMVITM' };
  const s2 = { user_id: 'u2', display_name: 'Bala', kcet_student_id: 'smvitm0002', institution_name: 'SMVITM' };
  const s3 = { user_id: 'u3', display_name: 'Chitra', kcet_student_id: 'smvitm0003', institution_name: 'SMVITM' };

  assert.equal(generateStudentId(s1, 0), 'smvitm0001');
  assert.equal(generateStudentId(s2, 1), 'smvitm0002');
  assert.equal(generateStudentId(s3, 2), 'smvitm0003');
});

test('removing middle student does not shift or renumber remaining student IDs', () => {
  const initialList = [
    { user_id: 'u1', kcet_student_id: 'SMV-001', institution_name: 'SMVITM' },
    { user_id: 'u2', kcet_student_id: 'SMV-002', institution_name: 'SMVITM' },
    { user_id: 'u3', kcet_student_id: 'SMV-003', institution_name: 'SMVITM' },
  ];

  const afterRemoval = initialList.filter((s) => s.user_id !== 'u2');
  const displayedAfterRemoval = afterRemoval.map((s, idx) => generateStudentId(s, idx));

  assert.deepEqual(displayedAfterRemoval, ['SMV-001', 'SMV-003']);
});

test('preserves stored IDs containing numbers >= 101 without legacy offset mangling', () => {
  assert.equal(
    generateStudentId({ kcet_student_id: 'SMV-101', institution_name: 'SMVITM' }),
    'SMV-101'
  );
  assert.equal(
    generateStudentId({ kcet_student_id: 'VP0105' }),
    'VP0105'
  );
  assert.equal(
    generateStudentId({ sub: 'shamili0004' }),
    'shamili0004'
  );
});

test('does not display raw UUIDs from student_id or sub when kcet_student_id is absent', () => {
  const student = {
    user_id: '123e4567-e89b-12d3-a456-426614174000',
    student_id: '123e4567-e89b-12d3-a456-426614174000',
    sub: '123e4567-e89b-12d3-a456-426614174000',
    institution_name: 'SMVITM',
  };
  const resolved = generateStudentId(student);
  assert.notEqual(resolved, student.user_id);
  assert.match(resolved, /^SMV-\d{3,}$/);
});
