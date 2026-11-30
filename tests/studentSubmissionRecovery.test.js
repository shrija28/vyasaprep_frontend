import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRecoveredSubmissionResult,
  clearStudentExamAttempt,
  clearSubmissionIdempotencyKey,
  fetchStudentExamHistory,
  fetchCompletedSubmissionResult,
  getExamDurationSeconds,
  getQuestionReviewStatus,
  getOrCreateSubmissionIdempotencyKey,
  getStudentExamState,
  findStudentExamResult,
  isInstitutionLinkedStudent,
  restoreStudentExamAttempt,
  saveStudentExamAttempt,
} from '../src/utils/studentExamAccess.js';

test('restores a completed submission result from the authenticated status response', () => {
  const submission = {
    id: 'submission-1',
    score_pct: 75,
    time_taken_sec: 120,
    answers: {
      __ai_analysis__: {
        summary: {
          earned: 3,
          total_marks: 4,
          percentage: 75,
          correct_count: 3,
          incorrect_count: 1,
          unanswered_count: 0,
          total_questions: 4,
        },
      },
    },
    question_reviews: [{
      question_id: 'question-1',
      order_index: 0,
      question_text: 'Saved question',
      options: ['A', 'B'],
      student_answer_raw: '1',
      status: 'correct',
      is_correct: true,
      explanation: 'Saved explanation',
      marks: 1,
      marks_awarded: 1,
    }],
  };

  const recovered = buildRecoveredSubmissionResult(submission);

  assert.equal(recovered.submission_id, 'submission-1');
  assert.equal(recovered.idempotent_replay, true);
  assert.equal(recovered.percentage, 75);
  assert.equal(recovered.score, 3);
  assert.equal(recovered.question_reviews[0].explanation, 'Saved explanation');
  assert.equal(recovered.question_reviews[0].marks_awarded, 1);
  assert.equal(recovered.total_questions, 4);
  assert.equal(recovered.time_taken_sec, 120);
});

test('does not fabricate historical reviews when the saved snapshot is missing', () => {
  const recovered = buildRecoveredSubmissionResult({
    id: 'submission-without-snapshot',
    score_pct: 50,
    answers: {},
  });

  assert.equal(recovered.percentage, 50);
  assert.deepEqual(recovered.question_reviews, []);
  assert.equal(recovered.score, null);
  assert.equal(recovered.total_marks, null);
  assert.equal(recovered.correct_count, null);
  assert.equal(recovered.incorrect_count, null);
  assert.equal(recovered.unanswered_count, null);
  assert.equal(recovered.total_questions, null);
});

test('individual account type is not inferred as institution-linked from a stale institution id', () => {
  assert.equal(isInstitutionLinkedStudent({
    student_subtype: 'direct_subscriber',
    institution_id: 'old-institution',
  }), false);
  assert.equal(isInstitutionLinkedStudent({
    student_subtype: 'institution_linked',
    institution_id: 'current-institution',
  }), true);
});

test('reload recovery fetches the authenticated exam status and restores its saved result', async () => {
  const calls = [];
  const fetcher = async (...args) => {
    calls.push(args);
    return {
      ok: true,
      json: async () => ({
        completed: true,
        submission: {
          id: 'submission-reloaded',
          score_pct: 100,
          question_reviews: [{
            question_id: 'saved-question',
            order_index: 0,
            question_text: 'Historical question',
            options: ['A', 'B'],
            student_answer_raw: '0',
            status: 'correct',
            is_correct: true,
            explanation: null,
          }],
        },
      }),
    };
  };

  const recovered = await fetchCompletedSubmissionResult(fetcher, 'set-123');

  assert.equal(calls[0][0], '/api/student/exams/set-123/status');
  assert.deepEqual(calls[0][1], { credentials: 'include' });
  assert.equal(recovered.submission_id, 'submission-reloaded');
  assert.equal(recovered.question_reviews[0].question_text, 'Historical question');
});

test('completed submissions remain recoverable when review data is empty', async () => {
  const recovered = await fetchCompletedSubmissionResult(async () => ({
    ok: true,
    json: async () => ({
      completed: true,
      submission: {
        id: 'completed-without-review',
        score_pct: 62.5,
        ai_analysis: { summary: { earned: 5, total_marks: 8, percentage: 62.5 } },
        question_reviews: [],
      },
    }),
  }), 'set-empty-review');

  assert.equal(recovered.submission_id, 'completed-without-review');
  assert.equal(recovered.percentage, 62.5);
  assert.deepEqual(recovered.question_reviews, []);
});

test('submission retries reuse the stored key and a new retake gets a fresh key', () => {
  const entries = new Map();
  const storage = {
    getItem: (key) => entries.get(key) || null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
  let generated = 0;
  const createKey = () => `key-${++generated}`;
  const options = {
    storage,
    storageKey: 'attempt-key',
    createKey,
  };

  assert.equal(getOrCreateSubmissionIdempotencyKey(options), 'key-1');
  assert.equal(getOrCreateSubmissionIdempotencyKey(options), 'key-1');
  assert.equal(generated, 1);
  clearSubmissionIdempotencyKey({ storage, storageKey: 'attempt-key' });
  assert.equal(getOrCreateSubmissionIdempotencyKey(options), 'key-2');
  assert.equal(generated, 2);
});

test('idempotency key retries survive unavailable browser storage and remain scoped', () => {
  let generated = 0;
  const storage = {
    getItem: () => { throw new Error('storage unavailable'); },
    setItem: () => { throw new Error('storage unavailable'); },
    removeItem: () => { throw new Error('storage unavailable'); },
  };
  const options = {
    storage,
    storageKey: 'unavailable-storage-student-a-set-a',
    createKey: () => `fallback-${++generated}`,
  };
  assert.equal(getOrCreateSubmissionIdempotencyKey(options), 'fallback-1');
  assert.equal(getOrCreateSubmissionIdempotencyKey(options), 'fallback-1');
  assert.equal(getOrCreateSubmissionIdempotencyKey({
    ...options,
    storageKey: 'unavailable-storage-student-b-set-a',
  }), 'fallback-2');
  clearSubmissionIdempotencyKey({ storage, storageKey: options.storageKey });
  assert.equal(getOrCreateSubmissionIdempotencyKey(options), 'fallback-3');
});

test('active attempt restores answers and time from its start time, scoped by student, exam, and set', () => {
  const entries = new Map();
  const storage = {
    getItem: (key) => entries.get(key) || null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
  const scope = { studentId: 'student-a', examId: 'exam-a', examSetId: 'set-a' };
  saveStudentExamAttempt({
    storage,
    ...scope,
    attempt: {
      startedAt: 1_000_000,
      answers: { 0: 2, 1: 1 },
      skipped: [2],
      currentQuestion: 1,
      submissionIdempotencyKey: 'attempt-key-a',
    },
  });

  const restored = restoreStudentExamAttempt({
    storage,
    ...scope,
    durationSeconds: 1800,
    now: 1_001_000,
  });
  assert.equal(restored.remainingSeconds, 1799);
  assert.deepEqual(restored.answers, { 0: 2, 1: 1 });
  assert.deepEqual(restored.skipped, [2]);
  assert.equal(restored.currentQuestion, 1);
  assert.equal(restored.submissionIdempotencyKey, 'attempt-key-a');
  assert.equal(restoreStudentExamAttempt({
    storage,
    ...scope,
    studentId: 'student-b',
    durationSeconds: 1800,
    now: 1_001_000,
  }), null);

  clearStudentExamAttempt({ storage, ...scope });
  assert.equal(restoreStudentExamAttempt({
    storage,
    ...scope,
    durationSeconds: 1800,
    now: 1_001_000,
  }), null);
});

test('active attempt fallback survives unavailable storage within the current session', () => {
  const storage = {
    getItem: () => { throw new Error('storage unavailable'); },
    setItem: () => { throw new Error('storage unavailable'); },
    removeItem: () => { throw new Error('storage unavailable'); },
  };
  const scope = { studentId: 'memory-student', examId: 'memory-exam', examSetId: 'memory-set' };
  const persisted = saveStudentExamAttempt({
    storage,
    ...scope,
    attempt: { startedAt: 2_000_000, answers: { 0: 1 } },
  });
  assert.equal(persisted, false);
  assert.deepEqual(restoreStudentExamAttempt({
    storage,
    ...scope,
    durationSeconds: 900,
    now: 2_001_000,
  }).answers, { 0: 1 });
  clearStudentExamAttempt({ storage, ...scope });
});

test('historical results stay discoverable regardless of current attempt schedule state', () => {
  const exam = {
    assigned_set_id: 'history-set',
    attempted: true,
    can_attempt: true,
    scheduled_start: '2027-01-01T00:00:00Z',
  };
  const history = [{
    id: 'history-submission',
    exam_set_id: 'history-set',
    score_pct: 80,
  }];
  assert.equal(getStudentExamState(exam, Date.parse('2026-12-01T00:00:00Z')), 'upcoming');
  assert.equal(findStudentExamResult(exam, history).id, 'history-submission');
  assert.equal(getStudentExamState({
    ...exam,
    scheduled_start: null,
    scheduled_end: '2026-01-01T00:00:00Z',
  }, Date.parse('2026-12-01T00:00:00Z')), 'expired');
  assert.equal(findStudentExamResult(exam, history).id, 'history-submission');
});

test('history endpoint distinguishes errors, empty results, and populated history', async () => {
  await assert.rejects(
    fetchStudentExamHistory(async () => ({ ok: false })),
    /Unable to load previous exam results/,
  );
  assert.deepEqual(await fetchStudentExamHistory(async () => ({
    ok: true,
    json: async () => ({ examHistory: [] }),
  })), []);
  assert.deepEqual(await fetchStudentExamHistory(async () => ({
    ok: true,
    json: async () => ({ examHistory: [{ id: 'history-1' }] }),
  })), [{ id: 'history-1' }]);
});

test('question review status distinguishes backend statuses and safe fallbacks', () => {
  assert.equal(getQuestionReviewStatus({ status: 'correct', is_correct: true }), 'correct');
  assert.equal(getQuestionReviewStatus({ status: 'wrong', is_correct: false, student_answer: 'B' }), 'wrong');
  assert.equal(getQuestionReviewStatus({ status: 'unanswered', is_correct: false }), 'unanswered');
  assert.equal(getQuestionReviewStatus({ status: 'ungradable', is_correct: null }), 'ungradable');
  assert.equal(getQuestionReviewStatus({ is_correct: false, student_answer: null }), 'unanswered');
  assert.equal(getQuestionReviewStatus({ is_correct: false, student_answer: 'A' }), 'wrong');
  assert.equal(getQuestionReviewStatus({ status: 'future-status' }), 'unknown');
  assert.equal(getQuestionReviewStatus({}), 'unknown');
});

test('exam timer uses configured duration and a safe fallback for missing values', () => {
  assert.equal(getExamDurationSeconds({ duration_minutes: 45 }), 2700);
  assert.equal(getExamDurationSeconds({ duration_minutes: null }), 4800);
  assert.equal(getExamDurationSeconds({ duration_minutes: -1 }), 4800);
});
