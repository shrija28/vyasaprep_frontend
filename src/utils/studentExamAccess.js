const submissionKeyMemory = new Map();
const activeAttemptMemory = new Map();

export const isInstitutionLinkedStudent = (profile = null) => {
  if (!profile) return false;

  const accountTypes = [
    profile?.student_subtype,
    profile?.account_type,
    profile?.user_type,
    profile?.role,
    profile?.type,
  ].map((value) => String(value || '').toLowerCase());

  if (accountTypes.some((type) => [
    'institutional',
    'institution_student',
    'institution',
    'institution_linked',
    'dual',
  ].includes(type))) {
    return true;
  }
  if (accountTypes.some((type) => [
    'direct_subscriber',
    'individual',
    'individual_student',
    'direct',
    'personal',
  ].includes(type))) {
    return false;
  }
  return Boolean(
    profile?.institution_id ||
    profile?.institution?.id ||
    profile?.institution_name ||
    profile?.institution?.name ||
    profile?.student?.institution_id ||
    profile?.student?.institution_name ||
    profile?.join_code
  );
};

export const flattenStudentExams = (data) => {
  if (Array.isArray(data?.subjects)) {
    return data.subjects.flatMap((group) => (group.exams || []).map((exam) => ({
      ...exam,
      subject: exam.subject || group.subject,
    })));
  }
  if (Array.isArray(data?.exams)) return data.exams;
  if (Array.isArray(data?.data)) return data.data;
  return Array.isArray(data) ? data : [];
};

export const getStudentExamState = (exam, now = Date.now()) => {
  if (!exam) return 'unavailable';

  const attemptsUsed = Number(exam.attempts_used);
  const statusStr = String(exam.status || '').toLowerCase();
  const attempted =
    exam.attempted === true ||
    exam.already_attempted === true ||
    exam.is_attempted === true ||
    ['attempted', 'already_attempted', 'completed', 'submitted'].includes(statusStr) ||
    attemptsUsed > 0 ||
    Boolean(exam.submission_id);

  const canAttempt =
    exam.can_attempt === true ||
    (exam.can_attempt !== false && !attempted);

  const startsAt = exam.scheduled_start ? Date.parse(exam.scheduled_start) : NaN;
  const endsAt = exam.scheduled_end ? Date.parse(exam.scheduled_end) : NaN;

  if (attempted && !canAttempt) return 'completed';
  if (Number.isFinite(startsAt) && startsAt > now) return 'upcoming';
  if (Number.isFinite(endsAt) && endsAt < now) return 'expired';
  if (attempted && canAttempt) return 'retake';
  if (!attempted && canAttempt) return 'available';
  return 'unavailable';
};

export const getExamDurationSeconds = (exam, fallbackSeconds = 80 * 60) => {
  const durationMinutes = Number(exam?.duration_minutes);
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0) {
    return fallbackSeconds;
  }
  return Math.min(durationMinutes * 60, 2_147_483_647);
};

export const buildRecoveredSubmissionResult = (submission) => {
  if (!submission || typeof submission !== 'object' || !submission.id) return null;

  const answers = submission.answers && typeof submission.answers === 'object'
    ? submission.answers
    : {};
  const aiAnalysis = submission.ai_analysis || answers.__ai_analysis__ || null;
  const summary = aiAnalysis?.summary && typeof aiAnalysis.summary === 'object'
    ? aiAnalysis.summary
    : {};
  const snapshot = answers.__question_reviews__;
  const questionReviews = Array.isArray(submission.question_reviews)
    ? submission.question_reviews
    : Array.isArray(snapshot?.question_reviews)
      ? snapshot.question_reviews
      : [];
  const score = summary.earned ?? summary.score ?? submission.score ?? null;
  const totalMarks = summary.total_marks ?? summary.total ?? submission.total_marks ?? null;
  const percentage = summary.percentage ?? submission.percentage ?? submission.score_pct ?? null;

  return {
    submission_id: String(submission.id),
    submission,
    idempotent_replay: true,
    ai_analysis: aiAnalysis,
    detailed_reviews: submission.detailed_reviews || aiAnalysis?.detailed_reviews || [],
    question_reviews: questionReviews,
    score,
    total_marks: totalMarks,
    percentage,
    correct_count: submission.correct_count ?? summary.correct_count ?? null,
    incorrect_count: submission.incorrect_count ?? summary.incorrect_count ?? summary.wrong_count ?? null,
    unanswered_count: submission.unanswered_count ?? summary.unanswered_count ?? null,
    total_questions: submission.total_questions ?? summary.total_questions ?? summary.question_count ?? null,
    time_taken_sec: submission.time_taken_sec ?? null,
  };
};

export const fetchCompletedSubmissionResult = async (fetcher, examSetId) => {
  const response = await fetcher(
    `/api/student/exams/${encodeURIComponent(examSetId)}/status`,
    { credentials: 'include' }
  );
  if (!response.ok) {
    throw new Error('Unable to restore the completed exam result.');
  }
  const data = await response.json().catch(() => ({}));
  return data.completed
    ? buildRecoveredSubmissionResult(data.submission)
    : null;
};

export const fetchStudentExamHistory = async (fetcher) => {
  const response = await fetcher('/api/student/dashboard-stats', { credentials: 'include' });
  if (!response.ok) throw new Error('Unable to load previous exam results.');
  const data = await response.json();
  const history = Array.isArray(data?.examHistory)
    ? data.examHistory
    : Array.isArray(data?.exam_history)
      ? data.exam_history
      : null;
  if (!history) throw new Error('The previous exam results response was invalid.');
  return history;
};

export const getOrCreateSubmissionIdempotencyKey = ({
  storage,
  storageKey,
  createKey,
  onStorageError = () => {},
}) => {
  let key = null;
  try {
    key = storage?.getItem(storageKey);
  } catch (error) {
    onStorageError(error);
  }
  if (!key) key = submissionKeyMemory.get(storageKey) || null;
  if (!key) {
    key = createKey();
    submissionKeyMemory.set(storageKey, key);
  }
  try {
    if (storage) {
      storage.setItem(storageKey, key);
    }
  } catch (error) {
    onStorageError(error);
  }
  return key;
};

export const clearSubmissionIdempotencyKey = ({
  storage,
  storageKey,
  onStorageError = () => {},
}) => {
  submissionKeyMemory.delete(storageKey);
  try {
    storage?.removeItem(storageKey);
  } catch (error) {
    onStorageError(error);
  }
};

const getActiveAttemptKey = ({ studentId, examId, examSetId }) => (
  `vyasaprep_active_attempt:${encodeURIComponent(studentId)}:${encodeURIComponent(examId)}:${encodeURIComponent(examSetId)}`
);

const isMatchingActiveAttempt = (attempt, { studentId, examId, examSetId }) => (
  attempt &&
  String(attempt.studentId) === String(studentId) &&
  String(attempt.examId) === String(examId) &&
  String(attempt.examSetId) === String(examSetId)
);

export const saveStudentExamAttempt = ({
  storage,
  studentId,
  examId,
  examSetId,
  attempt,
  onStorageError = () => {},
}) => {
  if (!studentId || !examId || !examSetId || !attempt) return false;
  const key = getActiveAttemptKey({ studentId, examId, examSetId });
  const record = {
    ...attempt,
    studentId: String(studentId),
    examId: String(examId),
    examSetId: String(examSetId),
  };
  activeAttemptMemory.set(key, record);
  let persisted = false;
  try {
    storage?.setItem(key, JSON.stringify(record));
    persisted = Boolean(storage);
  } catch (error) {
    onStorageError(error);
  }
  return persisted;
};

export const restoreStudentExamAttempt = ({
  storage,
  studentId,
  examId,
  examSetId,
  durationSeconds,
  now = Date.now(),
  onStorageError = () => {},
}) => {
  if (!studentId || !examId || !examSetId || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return null;
  }
  const scope = { studentId, examId, examSetId };
  const key = getActiveAttemptKey(scope);
  let record = null;
  try {
    const stored = storage?.getItem(key);
    if (stored) record = JSON.parse(stored);
  } catch (error) {
    onStorageError(error);
  }
  if (!isMatchingActiveAttempt(record, scope)) {
    record = activeAttemptMemory.get(key) || null;
  }
  if (!isMatchingActiveAttempt(record, scope)) return null;

  const startedAt = Number(record.startedAt);
  if (!Number.isFinite(startedAt) || startedAt <= 0) return null;
  const elapsedSeconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return {
    ...record,
    startedAt,
    durationSeconds,
    remainingSeconds: Math.max(0, durationSeconds - elapsedSeconds),
    answers: record.answers && typeof record.answers === 'object' && !Array.isArray(record.answers)
      ? record.answers
      : {},
  };
};

export const clearStudentExamAttempt = ({
  storage,
  studentId,
  examId,
  examSetId,
  onStorageError = () => {},
}) => {
  if (!studentId || !examId || !examSetId) return;
  const key = getActiveAttemptKey({ studentId, examId, examSetId });
  activeAttemptMemory.delete(key);
  try {
    storage?.removeItem(key);
  } catch (error) {
    onStorageError(error);
  }
};

export const getQuestionReviewStatus = (review) => {
  const status = String(review?.status || '').trim().toLowerCase();
  if (['correct', 'wrong', 'unanswered', 'ungradable'].includes(status)) return status;
  if (review?.is_correct === true) return 'correct';
  if (review?.is_correct === false) {
    const answer = review.student_answer ?? review.student_answer_raw;
    return answer === null || answer === undefined || String(answer).trim() === ''
      ? 'unanswered'
      : 'wrong';
  }
  return 'unknown';
};

const hasActualResult = (record) => {
  const score = record?.score_pct ?? record?.percentage ?? record?.score_obtained ?? record?.score;
  if (score === null || score === undefined || score === '') return false;
  if (Number.isFinite(Number(score))) return true;
  return typeof score === 'string' && score.trim().endsWith('%') && Number.isFinite(Number.parseFloat(score));
};

export const findStudentExamResult = (exam, history = []) => {
  if (!exam || !Array.isArray(history)) return null;

  const assignedSetId = String(exam.assigned_set_id || '');
  const submissionId = String(exam.submission_id || '');
  if (!assignedSetId && !submissionId) return null;

  return history.find((record) => {
    if (!hasActualResult(record)) return false;
    const recordSetId = String(record.exam_set_id || '');
    const recordSubmissionId = String(record.submission_id || record.attempt_id || record.id || '');
    return (assignedSetId && recordSetId === assignedSetId) ||
      (submissionId && recordSubmissionId === submissionId);
  }) || null;
};