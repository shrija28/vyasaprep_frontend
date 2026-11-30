import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearExamCacheForIdentityChange,
  getStudentExamCacheIdentity,
  invalidateStudentExamQuestionCache,
  invalidateStudentExamQuestionCacheForProfile,
  loadStudentExamQuestions,
} from '../src/utils/studentExamQuestionCache.js';

const questionSet = (text = 'Question') => ({
  subject: 'Biology',
  questions: [{
    id: 'question-1',
    text,
    options: ['A', 'B'],
    topic: 'Cells',
    subtype: 'theory_definition',
    marks: 1,
  }],
});

const load = (studentId, examSetId, fetchQuestions, options = {}) => (
  loadStudentExamQuestions({
    studentId,
    examSetId,
    fetchQuestions,
    verifyAccess: async () => true,
    ...options,
  })
);

test('removes answer and review aliases while preserving display content', async () => {
  const result = await load('cache-test-alias-student', 'cache-test-alias-set', async () => ({
    subject: 'Biology',
    questions: [{
      questionId: 'question-1',
      questionText: 'Question with media',
      type: 'MCQ',
      opts: [
        { label: 'A', text: 'Option A', imageUrl: '/option-a.svg', isCorrect: true },
        { label: 'B', text: 'Option B', metadata: { color: 'blue' } },
      ],
      topic: 'Cells',
      marks: 2,
      imageUrl: '/question.png',
      diagram: { src: '/diagram.svg', alt: 'Cell diagram' },
      optionMetadata: { layout: 'vertical' },
      ans: 'A',
      answer: 'A',
      answerKey: 'A',
      correct_option: 'A',
      correctOption: 'A',
      correct_answer: 'Option A',
      correctAnswer: 'Option A',
      explanation: 'Do not expose before submission.',
      exp: 'Do not expose this alias either.',
      solutionDetails: 'Private solution',
      evaluationResult: { score: 2 },
      questionReviews: [{ correctAnswer: 'Option A' }],
      isCorrect: true,
      correctness: true,
      rightOption: 'A',
      expectedAnswer: 'A',
      marksAwarded: 2,
      earnedScore: 2,
      rationale: 'Private rationale',
      feedback: 'Private feedback',
    }],
  }));

  assert.equal(result.questions[0].text, 'Question with media');
  assert.equal(result.questions[0].id, 'question-1');
  assert.equal(result.questions[0].imageUrl, '/question.png');
  assert.deepEqual(result.questions[0].diagram, { src: '/diagram.svg', alt: 'Cell diagram' });
  assert.deepEqual(result.questions[0].optionMetadata, { layout: 'vertical' });
  assert.deepEqual(result.questions[0].options[0], {
    label: 'A',
    text: 'Option A',
    imageUrl: '/option-a.svg',
  });
  assert.equal(JSON.stringify(result).includes('Private solution'), false);
  assert.equal(JSON.stringify(result).includes('Do not expose'), false);
  assert.equal(JSON.stringify(result).includes('Private rationale'), false);
  assert.equal(JSON.stringify(result).includes('Private feedback'), false);
  assert.equal(JSON.stringify(result).includes('correctAnswer'), false);

  const cachedResult = await load(
    'cache-test-alias-student',
    'cache-test-alias-set',
    async () => assert.fail('A cache hit must not fetch questions.'),
  );
  assert.equal(cachedResult.fromCache, true);
  assert.equal(JSON.stringify(cachedResult).includes('answerKey'), false);
});

test('requires successful access verification before returning cached data', async () => {
  let fetchCount = 0;
  await load('cache-test-access-student', 'cache-test-access-set', async () => {
    fetchCount += 1;
    return questionSet();
  });

  await assert.rejects(
    load('cache-test-access-student', 'cache-test-access-set', async () => {
      fetchCount += 1;
      return questionSet();
    }, { verifyAccess: async () => false }),
    /access could not be verified/,
  );
  await assert.rejects(
    load('cache-test-access-student', 'cache-test-access-set', async () => {
      fetchCount += 1;
      return questionSet();
    }, { verifyAccess: async () => { throw new Error('Access API unavailable'); } }),
    /Access API unavailable/,
  );
  assert.equal(fetchCount, 1);
});

test('does not share cache entries across students or exam sets', async () => {
  const fetched = [];
  const fetch = (label) => async () => {
    fetched.push(label);
    return questionSet(label);
  };

  await load('cache-test-student-a', 'cache-test-shared-set', fetch('student-a'));
  await load('cache-test-student-b', 'cache-test-shared-set', fetch('student-b'));
  await load('cache-test-student-a', 'cache-test-other-set', fetch('other-set'));
  assert.deepEqual(fetched, ['student-a', 'student-b', 'other-set']);

  const studentA = await load(
    'cache-test-student-a',
    'cache-test-shared-set',
    async () => assert.fail('Student A should have a separate cache entry.'),
  );
  assert.equal(studentA.questions[0].text, 'student-a');
  assert.equal(studentA.fromCache, true);
});

test('deduplicates concurrent requests and forced refresh bypasses an in-flight request', async () => {
  let requestCount = 0;
  let resolveFirst;
  const firstFetch = () => {
    requestCount += 1;
    return new Promise((resolve) => { resolveFirst = resolve; });
  };
  const firstRequest = load('cache-test-refresh-student', 'cache-test-refresh-set', firstFetch);
  const duplicateRequest = load(
    'cache-test-refresh-student',
    'cache-test-refresh-set',
    async () => {
      requestCount += 1;
      return questionSet('duplicate');
    },
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requestCount, 1);

  const forcedRequest = load(
    'cache-test-refresh-student',
    'cache-test-refresh-set',
    async () => {
      requestCount += 1;
      return questionSet('fresh');
    },
    { forceRefresh: true },
  );
  const forcedResult = await forcedRequest;
  assert.equal(forcedResult.questions[0].text, 'fresh');
  assert.equal(requestCount, 2);

  resolveFirst(questionSet('stale'));
  await Promise.all([firstRequest, duplicateRequest]);
  const reused = await load(
    'cache-test-refresh-student',
    'cache-test-refresh-set',
    async () => assert.fail('The forced refresh should have populated the cache.'),
  );
  assert.equal(reused.questions[0].text, 'fresh');
  assert.equal(reused.fromCache, true);
});

test('a failed forced refresh cannot let an older request repopulate invalidated data', async () => {
  let resolveOriginal;
  let requestCount = 0;
  const originalRequest = load(
    'cache-test-failed-refresh-student',
    'cache-test-failed-refresh-set',
    () => {
      requestCount += 1;
      return new Promise((resolve) => { resolveOriginal = resolve; });
    },
  );
  await new Promise((resolve) => setImmediate(resolve));

  await assert.rejects(
    load(
      'cache-test-failed-refresh-student',
      'cache-test-failed-refresh-set',
      async () => {
        requestCount += 1;
        throw new Error('forced refresh failed');
      },
      { forceRefresh: true },
    ),
    /forced refresh failed/,
  );

  resolveOriginal(questionSet('stale-original'));
  await originalRequest;
  const retry = await load(
    'cache-test-failed-refresh-student',
    'cache-test-failed-refresh-set',
    async () => {
      requestCount += 1;
      return questionSet('retry-after-refresh');
    },
  );
  assert.equal(requestCount, 3);
  assert.equal(retry.questions[0].text, 'retry-after-refresh');
});

test('allows retry after a failed question request', async () => {
  let requestCount = 0;
  await assert.rejects(
    load('cache-test-retry-student', 'cache-test-retry-set', async () => {
      requestCount += 1;
      throw new Error('temporary fetch failure');
    }),
    /temporary fetch failure/,
  );

  const retry = await load('cache-test-retry-student', 'cache-test-retry-set', async () => {
    requestCount += 1;
    return questionSet('retried');
  });
  assert.equal(requestCount, 2);
  assert.equal(retry.questions[0].text, 'retried');
});

test('scoped invalidation and account changes preserve other students entries', async () => {
  const counts = new Map();
  const countedFetch = (studentId, setId) => async () => {
    const key = `${studentId}:${setId}`;
    counts.set(key, (counts.get(key) || 0) + 1);
    return questionSet(key);
  };

  await load('cache-test-logout-a', 'cache-test-logout-set-1', countedFetch('a', 'set-1'));
  await load('cache-test-logout-a', 'cache-test-logout-set-2', countedFetch('a', 'set-2'));
  await load('cache-test-logout-b', 'cache-test-logout-set-1', countedFetch('b', 'set-1'));
  invalidateStudentExamQuestionCache({
    studentId: 'cache-test-logout-a',
    examSetId: 'cache-test-logout-set-1',
  });

  await load('cache-test-logout-a', 'cache-test-logout-set-1', countedFetch('a', 'set-1'));
  await load(
    'cache-test-logout-a',
    'cache-test-logout-set-2',
    async () => assert.fail('Scoped invalidation must preserve the same student’s other set.'),
  );
  await load(
    'cache-test-logout-b',
    'cache-test-logout-set-1',
    async () => assert.fail('Invalidating student A must preserve student B.'),
  );

  clearExamCacheForIdentityChange(
    { sub: 'cache-test-logout-b' },
    { sub: 'cache-test-logout-c' },
  );
  assert.equal(getStudentExamCacheIdentity({ sub: 'KCET0001' }), 'kcet0001');
  await load('cache-test-logout-b', 'cache-test-logout-set-1', countedFetch('b', 'set-1'));
  assert.equal(counts.get('b:set-1'), 2);
});

test('logout invalidation clears only the authenticated student cache', async () => {
  let fetchCount = 0;
  const fetchQuestions = async () => {
    fetchCount += 1;
    return questionSet(`load-${fetchCount}`);
  };
  await load('cache-test-logout-profile-a', 'cache-test-logout-profile-set', fetchQuestions);
  await load('cache-test-logout-profile-b', 'cache-test-logout-profile-set', fetchQuestions);

  assert.equal(invalidateStudentExamQuestionCacheForProfile({
    sub: 'cache-test-logout-profile-a',
  }), true);
  assert.equal(invalidateStudentExamQuestionCacheForProfile(null), false);

  const refreshed = await load(
    'cache-test-logout-profile-a',
    'cache-test-logout-profile-set',
    fetchQuestions,
  );
  const preserved = await load(
    'cache-test-logout-profile-b',
    'cache-test-logout-profile-set',
    async () => assert.fail("Logout must not clear another student's cache."),
  );
  assert.equal(fetchCount, 3);
  assert.equal(refreshed.fromCache, false);
  assert.equal(preserved.fromCache, true);
});

test('missing student identity never creates a shared cache entry', async () => {
  let requestCount = 0;
  const fetchQuestions = async () => {
    requestCount += 1;
    return questionSet('unscoped');
  };
  await load('', 'cache-test-no-identity-set', fetchQuestions);
  await load(null, 'cache-test-no-identity-set', fetchQuestions);
  assert.equal(requestCount, 2);
});

test('expires cached question sets after the configured TTL', async () => {
  const originalNow = Date.now;
  let now = 1_000;
  Date.now = () => now;
  let requestCount = 0;
  const fetchQuestions = async () => {
    requestCount += 1;
    return questionSet(`version-${requestCount}`);
  };

  try {
    await load('cache-test-ttl-student', 'cache-test-ttl-set', fetchQuestions);
    now += 60_001;
    const refreshed = await load('cache-test-ttl-student', 'cache-test-ttl-set', fetchQuestions);
    assert.equal(requestCount, 2);
    assert.equal(refreshed.questions[0].text, 'version-2');
  } finally {
    Date.now = originalNow;
  }
});
