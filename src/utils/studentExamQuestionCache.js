const CACHE_TTL_MS = 60_000;
const MAX_CACHED_SETS = 12;
const questionCache = new Map();
const inFlightRequests = new Map();
const activeRequests = new Map();
const cacheVersions = new Map();

const normalizeIdentity = (value) => String(value || '').trim().toLowerCase();

export const getStudentExamCacheIdentity = (profile) => normalizeIdentity(
  profile?.sub ||
  profile?.kcet_student_id ||
  profile?.student_id ||
  profile?.user_id ||
  profile?.id ||
  profile?.email ||
  ''
);

const makeCacheKey = (studentId, examSetId) => (
  `${normalizeIdentity(studentId)}::${normalizeIdentity(examSetId)}`
);

const normalizeFieldName = (field) => String(field)
  .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

const SENSITIVE_FIELD_TOKENS = new Set([
  'ans',
  'answer',
  'correct',
  'correctness',
  'right',
  'expected',
  'exp',
  'explanation',
  'solution',
  'rationale',
  'feedback',
  'review',
  'evaluation',
  'evaluated',
  'assessment',
  'grade',
  'grading',
  'marking',
  'score',
  'awarded',
  'earned',
  'is_correct',
  'ai_analysis',
  'ai_insight',
]);

const isSensitiveField = (field) => {
  const normalized = normalizeFieldName(field);
  const tokens = normalized.split('_');
  return /^(marks|points|score)_(awarded|earned)$/.test(normalized) ||
    /^(earned|awarded)_(marks|points|score)$/.test(normalized) ||
    tokens.some((token) => SENSITIVE_FIELD_TOKENS.has(token)) ||
    normalized.includes('question_review') ||
    normalized.includes('detailed_review');
};

const removeSensitiveFields = (value) => {
  if (Array.isArray(value)) return value.map(removeSensitiveFields);
  if (!value || typeof value !== 'object') return value;

  return Object.entries(value).reduce((safe, [key, nestedValue]) => {
    if (!isSensitiveField(key)) {
      safe[key] = removeSensitiveFields(nestedValue);
    }
    return safe;
  }, {});
};

const PRESENTATION_FIELDS = [
  'type',
  'question_type',
  'questionType',
  'image',
  'images',
  'image_url',
  'imageUrl',
  'image_alt',
  'imageAlt',
  'diagram',
  'diagrams',
  'diagram_url',
  'diagramUrl',
  'diagram_alt',
  'diagramAlt',
  'figure',
  'figure_url',
  'figureUrl',
  'media',
  'passage',
  'stimulus',
  'table',
  'table_data',
  'directions',
  'instructions',
  'caption',
  'option_images',
  'optionImages',
  'option_metadata',
  'optionMetadata',
];

const firstPresent = (source, keys) => {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
};

const projectQuestion = (question) => {
  const safeQuestion = removeSensitiveFields(question || {});
  const options = firstPresent(safeQuestion, ['options', 'opts']);
  const projected = {
    id: firstPresent(safeQuestion, ['id', 'question_id', 'questionId']),
    text: firstPresent(safeQuestion, ['text', 'q', 'question_text', 'questionText']),
    options: Array.isArray(options) ? options : [],
    topic: safeQuestion.topic,
    subtype: safeQuestion.subtype,
    marks: safeQuestion.marks,
  };

  PRESENTATION_FIELDS.forEach((field) => {
    if (safeQuestion[field] !== undefined) projected[field] = safeQuestion[field];
  });

  return projected;
};

const projectQuestionSet = (result) => ({
  subject: result?.subject,
  questions: Array.isArray(result?.questions)
    ? result.questions.map(projectQuestion)
    : [],
});

const isReusableQuestionSet = (result) => (
  Array.isArray(result?.questions) &&
  result.questions.length > 0 &&
  result.questions.every((question) => (
    question &&
    typeof question.text === 'string' &&
    question.text.trim() &&
    Array.isArray(question.options) &&
    question.options.length > 0
  ))
);

const currentVersion = (cacheKey) => cacheVersions.get(cacheKey) || 0;

const bumpVersion = (cacheKey) => {
  cacheVersions.set(cacheKey, currentVersion(cacheKey) + 1);
};

const matchesInvalidation = (entry, studentId, examSetId) => (
  (!studentId || entry.studentId === studentId) &&
  (!examSetId || entry.examSetId === examSetId)
);

export const invalidateStudentExamQuestionCache = ({
  studentId,
  examSetId,
} = {}) => {
  const normalizedStudentId = normalizeIdentity(studentId);
  const normalizedExamSetId = normalizeIdentity(examSetId);
  const knownEntries = new Map();

  questionCache.forEach((entry, cacheKey) => {
    knownEntries.set(cacheKey, entry);
  });
  activeRequests.forEach((entries, cacheKey) => {
    entries.forEach((entry) => knownEntries.set(cacheKey, entry));
  });

  knownEntries.forEach((entry, cacheKey) => {
    if (matchesInvalidation(entry, normalizedStudentId, normalizedExamSetId)) {
      const requestInFlight = activeRequests.has(cacheKey);
      bumpVersion(cacheKey);
      questionCache.delete(cacheKey);
      inFlightRequests.delete(cacheKey);
      if (!requestInFlight) cacheVersions.delete(cacheKey);
    }
  });
};

export const clearExamCacheForIdentityChange = (previousProfile, nextProfile) => {
  const previousId = getStudentExamCacheIdentity(previousProfile);
  const nextId = getStudentExamCacheIdentity(nextProfile);
  if (previousId && previousId !== nextId) {
    invalidateStudentExamQuestionCache({ studentId: previousId });
  }
};

export const invalidateStudentExamQuestionCacheForProfile = (profile) => {
  const studentId = getStudentExamCacheIdentity(profile);
  if (!studentId) return false;
  invalidateStudentExamQuestionCache({ studentId });
  return true;
};

const invalidateFromEvent = (event) => {
  const details = event?.detail || {};
  const studentId = details.cache_student_id || details.student_id || details.studentId;
  const examSetId = details.exam_set_id || details.examSetId;

  if (event?.type === 'exam-submitted') {
    if (!studentId) return;
    invalidateStudentExamQuestionCache({ studentId, examSetId });
    return;
  }

  if (event?.type === 'storage') {
    if (studentId) {
      invalidateStudentExamQuestionCache({ studentId, examSetId });
    } else if (typeof StorageEvent !== 'undefined' && event instanceof StorageEvent) {
      invalidateStudentExamQuestionCache();
    }
    return;
  }

  const changedExamSetIds = Array.isArray(details.exams)
    ? details.exams.flatMap((exam) => (exam?.sets || []).map((set) => set.exam_set_id))
    : [];
  if (examSetId) {
    invalidateStudentExamQuestionCache({ examSetId });
  } else if (changedExamSetIds.length > 0) {
    changedExamSetIds.forEach((id) => invalidateStudentExamQuestionCache({ examSetId: id }));
  } else if (event?.type !== 'storage') {
    invalidateStudentExamQuestionCache();
  }
};

export const loadStudentExamQuestions = async ({
  studentId,
  examSetId,
  fetchQuestions,
  verifyAccess,
  forceRefresh = false,
}) => {
  if (typeof fetchQuestions !== 'function') {
    throw new TypeError('A question loader function is required.');
  }
  if (typeof verifyAccess !== 'function') {
    throw new TypeError('An exam access verifier function is required.');
  }

  const isAuthorized = await verifyAccess();
  if (isAuthorized !== true) {
    throw new Error('Exam access could not be verified.');
  }

  const normalizedStudentId = normalizeIdentity(studentId);
  const normalizedExamSetId = normalizeIdentity(examSetId);
  if (!normalizedStudentId || !normalizedExamSetId) {
    return { ...projectQuestionSet(await fetchQuestions()), fromCache: false };
  }

  const cacheKey = makeCacheKey(normalizedStudentId, normalizedExamSetId);
  if (forceRefresh) {
    bumpVersion(cacheKey);
    questionCache.delete(cacheKey);
  }

  const cached = questionCache.get(cacheKey);
  if (!forceRefresh && cached) {
    if (cached.expiresAt > Date.now()) {
      return { ...projectQuestionSet(cached), fromCache: true };
    }
    questionCache.delete(cacheKey);
  }

  const requestVersion = currentVersion(cacheKey);
  const pendingRequest = inFlightRequests.get(cacheKey);
  if (!forceRefresh && pendingRequest?.version === requestVersion) {
    return pendingRequest.promise;
  }

  const entry = {
    studentId: normalizedStudentId,
    examSetId: normalizedExamSetId,
    version: requestVersion,
    promise: null,
  };
  entry.promise = Promise.resolve()
    .then(fetchQuestions)
    .then((result) => {
      const safeResult = projectQuestionSet(result);
      if (currentVersion(cacheKey) === requestVersion && isReusableQuestionSet(safeResult)) {
        questionCache.set(cacheKey, {
          ...safeResult,
          studentId: normalizedStudentId,
          examSetId: normalizedExamSetId,
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
        while (questionCache.size > MAX_CACHED_SETS) {
          const oldestKey = questionCache.keys().next().value;
          questionCache.delete(oldestKey);
          if (!activeRequests.has(oldestKey)) cacheVersions.delete(oldestKey);
        }
      }
      return { ...safeResult, fromCache: false };
    })
    .finally(() => {
      if (inFlightRequests.get(cacheKey) === entry) {
        inFlightRequests.delete(cacheKey);
      }
      const requestsForKey = activeRequests.get(cacheKey);
      requestsForKey?.delete(entry);
      if (requestsForKey?.size === 0) activeRequests.delete(cacheKey);
      if (!questionCache.has(cacheKey) && !activeRequests.has(cacheKey)) {
        cacheVersions.delete(cacheKey);
      }
    });

  const requestsForKey = activeRequests.get(cacheKey) || new Set();
  requestsForKey.add(entry);
  activeRequests.set(cacheKey, requestsForKey);
  inFlightRequests.set(cacheKey, entry);
  return entry.promise;
};

if (typeof window !== 'undefined') {
  ['exam-created', 'exam-updated', 'exam-submitted', 'storage'].forEach((eventName) => {
    window.addEventListener(eventName, invalidateFromEvent);
  });
}
